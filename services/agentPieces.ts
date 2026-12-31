/*
 * V1's pieces, its effects, the sound settings and cutting by words, for AI
 * apps (MCP tools dhvani_app_v1_pieces, v1_effects, sound and script_cuts).
 * Only sums here: the same helpers as Video edit's own timeline, Audio panel
 * and Script panel, so the project comes out as if it was done there by hand.
 */

import type { BatchJob } from '../types';
import {
  dropPiece, editEdge, editSound, liftMap, meetSound, piecesOf, resetSound, rippleMap, runGaps, runsEnd, runsOf, savedRuns, swapMap,
  type EdgeResult, type TimeMap, type V1Piece,
} from './v1Runs.ts';
import { effectSaid, effectsRefused } from './videoEffects.ts';
import { cleanV1Fx, maskStretch, setV1Fx, type V1Fx, type V1FxSettings } from './v1Fx.ts';
import { givenMasks, maskSaid } from './clipMasks.ts';
import { cleanFades, fadesOf, setFade } from './v1Fades.ts';
import { cleanVolume } from './volumeLine.ts';
import type { AudioTrack } from './syncEditModel.ts';
import { clampTrim, isMoved, isTrimmed, mainKeys, mainTransform, normalizeVideoMix, type SoundTrack, type TrackSound, type VideoMix, type VideoSpan, type VideoTrim } from './videoEdit.ts';
import { cutSpans, cutTest, fillersIn, pauseSpan, pausesOf, putAllBack, putBackSpans, removedSeconds, spansOfWords, wordsInOrder, type PlacedWord, type ScriptLine, type ScriptVoice } from './scriptCuts.ts';

type V1Job = Pick<BatchJob, 'videoRuns' | 'videoTrim'> & { videoTransform?: BatchJob['videoTransform'] };
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const seconds = (v: unknown, name: string): number => {
  const n = typeof v === 'number' ? v : NaN;
  if (!Number.isFinite(n)) throw new Error(`Give ${name} in seconds.`);
  return n;
};

/* ---------- V1's pieces ---------- */

export const v1PiecesOf = (job: V1Job, source: number) => piecesOf(runsOf(job.videoRuns, source), job.videoTrim);

/** V1 as an AI app reads it: its pieces numbered in order, and the empty stretches between them. */
export const v1State = (job: V1Job, source: number) => {
  const runs = runsOf(job.videoRuns, source);
  const faded = cleanFades(mainTransform(job.videoTransform).fades);
  return {
    videoSeconds: r3(source),
    end: r3(runsEnd(runs)),
    pieces: v1PiecesOf(job, source).map((p, n) => ({
      piece: n + 1,
      start: p.start,
      end: p.end,
      videoFrom: p.from,
      videoTo: r3(p.from + p.end - p.start),
      ...(p.removed && { leftOut: true }),
      ...(fadesOf(faded, p).in > 0 && { fadeIn: fadesOf(faded, p).in }),
      ...(fadesOf(faded, p).out > 0 && { fadeOut: fadesOf(faded, p).out }),
      ...(p.si || p.so ? { sound: { start: r3(p.start + (p.si ?? 0)), end: r3(p.end + (p.so ?? 0)) } } : {}),
    })),
    gaps: runGaps(runs),
  };
};

/** What an operation does: a map of the timeline (arrangeV1), or only V1's own sound (runs). */
export type PieceEdit = { label: string } & ({ map: TimeMap; edge?: EdgeResult; ripple?: boolean } | { runs: BatchJob['videoRuns'] });

export interface PieceOp {
  op: string;
  piece?: number;
  other?: number;
  to?: number;
  by?: number;
  at?: number;
  side?: string;
  ripple?: boolean;
}

/** V1's own settings with a piece fading in and out for so many seconds; one not given stays as it is. */
export const fadePiece = (job: V1Job, source: number, given: { piece?: number; fadeIn?: number; fadeOut?: number }): SavedTransform => {
  const pieces = v1PiecesOf(job, source);
  const piece = Number.isInteger(given.piece) ? pieces[given.piece! - 1] : pieces.length === 1 ? pieces[0] : undefined;
  if (!piece) throw new Error(`Give piece, 1 to ${pieces.length}, as action read numbers V1's pieces.`);
  if (given.fadeIn === undefined && given.fadeOut === undefined) throw new Error('Give fadeIn, fadeOut or both, in seconds (0 for none).');
  const { fades: was, ...rest } = mainTransform(job.videoTransform);
  let fades = cleanFades(was);
  if (given.fadeIn !== undefined) fades = setFade(fades, piece, 'in', Math.max(0, seconds(given.fadeIn, 'fadeIn')));
  if (given.fadeOut !== undefined) fades = setFade(fades, piece, 'out', Math.max(0, seconds(given.fadeOut, 'fadeOut')));
  const keys = mainKeys(job.videoTransform);
  return isMoved(rest) || keys || rest.fx?.length || rest.hdr || rest.rendered?.length || fades.length ? { ...rest, ...(fades.length > 0 && { fades }), ...(keys && { keys }) } : null;
};

export const pieceEdit = (job: V1Job, source: number, given: PieceOp): PieceEdit => {
  const pieces = v1PiecesOf(job, source);
  const pick = (n: unknown, name = 'piece'): V1Piece => {
    const p = Number.isInteger(n) ? pieces[(n as number) - 1] : undefined;
    if (!p) throw new Error(`Give ${name}, 1 to ${pieces.length}, as action read numbers V1's pieces. Cut V1 first with dhvani_app_v1_cut split.`);
    return p;
  };
  const side = (allowed: string[]) => {
    if (!allowed.includes(String(given.side))) throw new Error(`side is ${allowed.join(', ')}.`);
    return given.side as 'start' | 'end' | 'roll';
  };
  if (given.op === 'move') {
    const p = pick(given.piece);
    const { map } = dropPiece(pieces, p.start, p.end, Math.max(0, seconds(given.to, 'to')));
    if (!map) throw new Error('The piece is there already.');
    return { map, label: 'move a piece of V1' };
  }
  if (given.op === 'swap') {
    const [a, b] = [pick(given.piece), pick(given.other, 'other')].sort((x, y) => x.start - y.start);
    if (a === b) throw new Error('Give two different pieces to swap.');
    return { map: swapMap(a, b), label: 'swap two pieces of V1' };
  }
  if (given.op === 'delete') {
    const p = pick(given.piece);
    if (pieces.length < 2) throw new Error('That is all there is of V1: cut it first, one piece has to stay.');
    return { map: (given.ripple ? rippleMap : liftMap)(p.start, p.end), label: given.ripple ? 'ripple delete a piece of V1' : 'delete a piece of V1' };
  }
  if (given.op === 'close_gap') {
    const at = seconds(given.at, 'at');
    const gap = runGaps(runsOf(job.videoRuns, source)).find((g) => at >= g.start - 1e-3 && at < g.end);
    if (!gap) throw new Error(`V1 has no gap at ${at} s; action read lists them.`);
    return { map: rippleMap(gap.start, gap.end), label: 'close a gap in V1' };
  }
  if (given.op === 'trim') {
    const p = pick(given.piece);
    const kind = side(['start', 'end', 'roll']);
    const ripple = given.ripple === true && kind !== 'roll';
    const edge = editEdge(pieces, source, { kind, at: p.start, ripple }, seconds(given.by, 'by'));
    if (!edge) throw new Error(kind === 'roll' ? 'That cut cannot go that way: roll needs another piece right after this one, and video left on that side.' : 'That edge cannot go that way: the video has no more there, or another piece is beside it (ripple true moves that along).');
    return { map: edge.map, edge, ripple, label: kind === 'roll' ? 'roll a cut of V1' : `trim a piece of V1` };
  }
  if (given.op === 'sound_trim') {
    const n = pieces.indexOf(pick(given.piece));
    const kind = side(['start', 'end', 'roll']);
    const made = editSound(pieces, source, { kind, piece: n }, seconds(given.by, 'by'));
    if (!made) throw new Error('That end of the sound cannot go that way.');
    return { runs: savedRuns(made.runs, source), label: "trim V1's sound" };
  }
  if (given.op === 'sound_reset') return { runs: savedRuns(resetSound(pieces, source, pieces.indexOf(pick(given.piece))), source), label: "V1's sound back on its picture" };
  if (given.op === 'sound_meet') {
    const n = pieces.indexOf(pick(given.piece));
    if (!pieces[n + 1]) throw new Error('That is the last piece: there is no cut after it.');
    return { runs: savedRuns(meetSound(pieces, source, n), source), label: "V1's sound meets at the cut" };
  }
  throw new Error('action is read, move, swap, delete, close_gap, trim, sound_trim, sound_reset, sound_meet, cut_all or move_after.');
};

/* ---------- V1's effects ---------- */

type SavedTransform = BatchJob['videoTransform'];
export const v1EffectsState = (raw: SavedTransform) => ((mainTransform(raw).fx ?? []) as V1Fx[]).map((e) => ({ ...e, ...(e.effects && { effects: e.effects.map(effectSaid) }), ...(e.masks && { masks: e.masks.map(maskSaid) }) }));

/** V1's Transform with `patch` on a stretch of it; a setting given as null comes off, and `clear` takes them all off. */
export const withV1Effects = (raw: SavedTransform, span: VideoSpan, patch: Record<string, unknown>, clear = false): SavedTransform => {
  if (!(span.end - span.start >= 0.05)) throw new Error('Give a start and an end after it.');
  const off = { chroma: undefined, bg: undefined, glitch: undefined, motionBlur: undefined, stabilise: undefined, ramp: undefined, slow: undefined, effects: undefined, masks: undefined };
  const known = Object.keys(off);
  const wrong = Object.keys(patch).filter((k) => !known.includes(k));
  if (wrong.length) throw new Error(`No effect ${wrong.join(', ')}. They are ${known.join(', ')}.`);
  if (!clear && !Object.keys(patch).length) throw new Error(`Give set: one or more of ${known.join(', ')}.`);
  const clean = { ...(clear && off), ...Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, v === null || v === false ? undefined : v])) } as Partial<V1FxSettings>;
  // What cannot be drawn is told, not dropped without a word.
  for (const [k, v] of Object.entries(clean)) {
    if (v === undefined || k === 'bg' || k === 'slow' || k === 'masks') continue;
    if (k === 'effects') {
      const refused = effectsRefused(v);
      if (refused.length) throw new Error(`${refused.join('. ')}.`);
      continue;
    }
    if (!(k in (cleanV1Fx([{ id: 'x', start: 0, end: 10, [k]: v }])[0] ?? {}))) throw new Error(`${k} is not as it should be; see the tool's description.`);
  }
  const t = mainTransform(raw);
  if (clean.masks) {
    const at = maskStretch(t.fx, span, (span.start + span.end) / 2);
    clean.masks = givenMasks(clean.masks, at.masks);
    clean.masksFrom = at.masks && at.start <= span.start + 0.01 ? at.from : 0;
  }
  const fx = setV1Fx(t.fx, span, clean);
  const { fx: _old, ...rest } = t;
  const next = { ...rest, ...(fx.length && { fx }) };
  const keys = mainKeys(raw);
  return isMoved(next) || keys || fx.length || next.fades?.length || next.hdr || next.rendered?.length ? { ...next, ...(keys && { keys }) } : null;
};

/* ---------- sound ---------- */

const TRACKS: (SoundTrack | 'master')[] = ['dub', 'original', 'music', 'master'];
const TRACK_KEYS = ['gain', 'pan', 'voiceClean', 'noise', 'hum', 'humHz', 'echo', 'deEss', 'lowCut', 'gate', 'eq', 'comp', 'duck', 'duckDb', 'line', 'room'];
const MASTER_KEYS = ['eq', 'comp', 'ceilingDb', 'startDb', 'endDb', 'bands', 'automation', 'layout'];

/** What a strip's settings must look like, said plainly when they do not. */
const soundGiven = (set: Record<string, unknown>) => {
  if (set.line != null && !(Array.isArray(set.line) && set.line.length && set.line.every((p) => p && Number.isFinite(p.t) && p.t >= 0 && Number.isFinite(p.db)))) throw new Error('line is the volume line: [{t: seconds on the timeline, db: -60 to 12}, …], or null for none.');
  if (set.room != null && (typeof set.room !== 'object' || Object.keys(set.room as object).some((k) => !['toneBy', 'roomBy', 'airBy', 'off'].includes(k)))) throw new Error('room is changed with {toneBy, roomBy, airBy (0-150 %), off}; ask with matchRoom to make the match first; null takes it off.');
};

/**
 * One strip of the mix changed for an AI app: the dub, the original, the music
 * or the master, a bus the user made (by its name), or a sound track by itself
 * (by its id or name), which can also be sent to a bus with `bus`: "music",
 * "dub" or a bus's name, made when there is none.
 */
export const changeStrip = (mix: Partial<VideoMix> | null | undefined, tracks: AudioTrack[] | null | undefined, strip: string, set: Record<string, unknown>): { videoMix: VideoMix; syncAudioTracks?: AudioTrack[] } => {
  const now = normalizeVideoMix(mix);
  if (TRACKS.includes(strip as SoundTrack)) return { videoMix: withSound(now, strip, set) };
  const wanted = strip.trim().toLowerCase();
  const bus = now.buses?.find((b) => b.id === strip || b.name.toLowerCase() === wanted);
  if (bus) return { videoMix: withSound(now, bus.id, set) };
  const track = (tracks ?? []).find((t) => t.id === strip || t.name.trim().toLowerCase() === wanted);
  if (!track) throw new Error(`track is ${[...TRACKS, ...(now.buses ?? []).map((b) => b.name), ...(tracks ?? []).map((t) => `${t.id} (${t.name})`)].join(', ')}.`);
  const { bus: to, line, ...own } = set;
  const known = TRACK_KEYS.filter((k) => k !== 'duck' && k !== 'duckDb' && k !== 'gain');
  const wrong = Object.keys(own).filter((k) => !known.includes(k));
  if (wrong.length) throw new Error(`A sound track has no ${wrong.join(', ')}. It has bus, ${known.join(', ')}; its level is dhvani_app_audio_levels.`);
  soundGiven(set);
  let videoMix = now;
  let goes = track.bus;
  if (to !== undefined) {
    const name = String(to ?? 'music').trim();
    const found = now.buses?.find((b) => b.id === name || b.name.toLowerCase() === name.toLowerCase());
    if (/^music$/i.test(name)) goes = undefined;
    else if (/^dub$/i.test(name)) goes = 'dub';
    else if (found) goes = found.id;
    else {
      if ((now.buses?.length ?? 0) >= 6) throw new Error('There are six buses already, the most there can be.');
      const id = `bus:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}` as const;
      videoMix = normalizeVideoMix({ ...now, buses: [...(now.buses ?? []), { id, name }] });
      goes = id;
    }
  }
  // Its own sound goes through the same rules as a bus's.
  const sound = Object.keys(own).length ? withSound({ ...now, sound: { music: track.sound } }, 'music', own).sound?.music : track.sound;
  const next: AudioTrack = { ...track, bus: goes, sound, line: line === undefined ? track.line : cleanVolume(line) };
  return { videoMix, syncAudioTracks: tracks!.map((t) => (t === track ? (JSON.parse(JSON.stringify(next)) as AudioTrack) : t)) };
};

/** The project's mix with one track's (or the master's) settings changed; null takes a setting off. Nothing not asked for changes. */
export const withSound = (raw: Partial<VideoMix> | null | undefined, track: string, set: Record<string, unknown>): VideoMix => {
  if (!TRACKS.includes(track as SoundTrack) && !raw?.buses?.some((b) => b.id === track)) throw new Error(`track is ${TRACKS.join(', ')}.`);
  soundGiven(set);
  const known = track === 'master' ? MASTER_KEYS : TRACK_KEYS;
  const wrong = Object.keys(set).filter((k) => !known.includes(k));
  if (wrong.length) throw new Error(`${track} has no ${wrong.join(', ')}. It has ${known.join(', ')}.`);
  if (!Object.keys(set).length) throw new Error(`Give set: one or more of ${known.join(', ')}.`);
  if (set.eq != null && !(Array.isArray(set.eq) && set.eq.length === 5 && set.eq.every((v) => typeof v === 'number' && Number.isFinite(v)))) throw new Error('eq is five levels in dB, for 120 Hz, 400 Hz, 1 kHz, 3 kHz and 8 kHz.');
  if (track !== 'master' && track === 'dub' && (set.duck !== undefined || set.duckDb !== undefined)) throw new Error('Only the original and the music can dip under the dub.');
  const now = normalizeVideoMix(raw);
  const merge = (was: object | null | undefined, patch: Record<string, unknown>) => {
    const next: Record<string, unknown> = { ...was };
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) delete next[k];
      // A match that is there: how much of it, or off.
      else if (k === 'room') next[k] = { ...(next.room as object), ...(v as object) };
      else next[k] = k === 'comp' && typeof v === 'object' ? { threshold: -20, ratio: 3, attack: 10, release: 150, makeup: 0, ...(next.comp as object), ...(v as object) } : v;
    }
    return next;
  };
  if (track !== 'master') return normalizeVideoMix({ ...now, sound: { ...now.sound, [track]: merge(now.sound?.[track as SoundTrack], set) as TrackSound } });
  const own = Object.fromEntries(Object.entries(set).filter(([k]) => k === 'eq' || k === 'comp'));
  const rest = Object.fromEntries(Object.entries(set).filter(([k]) => k !== 'eq' && k !== 'comp'));
  return normalizeVideoMix({
    ...now,
    ...(Object.keys(own).length && { sound: { ...now.sound, master: merge(now.sound?.master, own) } }),
    ...(Object.keys(rest).length && { master: merge(now.master, rest) as unknown as VideoMix['master'] }),
  });
};

/* ---------- cutting by words ---------- */

export interface CutCtx {
  lines: ScriptLine[];
  trim: VideoTrim | null | undefined;
  length: number;
  dubbed: boolean;
  language: string;
  fps: number;
}
const said = (lines: ScriptLine[], voice: ScriptVoice, line: number, from: number, to: number) => lines[line][voice].slice(from, to + 1).map((w) => w.text).join(' ');
/** The words no pause may run over: with a dub, cutting by the original, the dub's too. */
const spokenOf = ({ lines, dubbed }: CutCtx, voice: ScriptVoice): PlacedWord[] => [...wordsInOrder(lines, voice), ...(voice === 'original' && dubbed ? wordsInOrder(lines, 'dub') : [])];

/** The script with each word numbered and whether it is cut out of the MP4. */
export const scriptCutState = (ctx: CutCtx, voice: ScriptVoice, from: number, to: number) => {
  const trim = clampTrim(ctx.trim ?? null, ctx.length);
  const isCut = cutTest(trim);
  const first = Math.max(1, Math.floor(from) || 1);
  return {
    voice,
    total: ctx.lines.length,
    lines: ctx.lines.slice(first - 1, Math.min(to || first + 99, first + 99)).map((l, n) => {
      const cut = l[voice].flatMap((w, i) => (isCut(w.start, w.end) ? [i + 1] : []));
      return { line: first + n, start: r3(l.start), ...(l.who && { speaker: l.who }), words: l[voice].map((w) => w.text), ...(cut.length && { cut }), ...(l.guessed[voice] && { timesGuessed: true }) };
    }),
    cutSeconds: r3(removedSeconds(trim)),
  };
};

export interface WordPick {
  line: number;
  from?: number;
  to?: number;
}
const pickedSpans = (ctx: CutCtx, voice: ScriptVoice, picks: unknown): VideoSpan[] => {
  if (!Array.isArray(picks) || !picks.length) throw new Error('Give words: [{line, from, to}], as action read numbers them (from and to left out: the whole line).');
  const want = new Map<number, [number, number][]>();
  for (const p of picks as WordPick[]) {
    const line = ctx.lines[Number(p?.line) - 1];
    const count = line?.[voice].length ?? 0;
    if (!count) throw new Error(`There is no line ${p?.line} with words in this script (1 to ${ctx.lines.length}).`);
    const from = p.from ?? 1;
    const to = p.to ?? p.from ?? count;
    if (!(Number.isInteger(from) && Number.isInteger(to) && from >= 1 && to >= from && to <= count)) throw new Error(`Line ${p.line} has words 1 to ${count}.`);
    want.set(p.line - 1, [...(want.get(p.line - 1) ?? []), [from - 1, to - 1]]);
  }
  return spansOfWords((w) => (want.get(w.line) ?? []).some(([a, b]) => w.word >= a && w.word <= b), wordsInOrder(ctx.lines, voice), ctx.fps);
};

/** Pauses that would be cut: between words only, `keep` seconds left beside each. */
export const openPauses = (ctx: CutCtx, voice: ScriptVoice, min: number, keep: number) => {
  const isCut = cutTest(clampTrim(ctx.trim ?? null, ctx.length));
  return pausesOf(spokenOf(ctx, voice), min, ctx.length).flatMap((p) => {
    const span = p.edge ? null : pauseSpan(p, keep, ctx.fps);
    return span && !isCut(span.start, span.end) ? [span] : [];
  });
};

/** Filler words still in: those the dub speaks over are only counted, for cutting them would cut the dub. */
export const openFillers = (ctx: CutCtx) => {
  const isCut = cutTest(clampTrim(ctx.trim ?? null, ctx.length));
  const dub = ctx.dubbed ? wordsInOrder(ctx.lines, 'dub') : [];
  const places: { line: number; from: number; to: number; text: string; at: number; underDub?: true }[] = [];
  for (const kind of fillersIn(ctx.lines, ctx.language))
    for (const { line, from, to } of kind.places) {
      const [a, b] = [ctx.lines[line].original[from], ctx.lines[line].original[to]];
      if (isCut(a.start, b.end)) continue;
      const under = dub.some((w) => w.start < b.end && w.end > a.start);
      places.push({ line: line + 1, from: from + 1, to: to + 1, text: said(ctx.lines, 'original', line, from, to), at: r3(a.start), ...(under && { underDub: true as const }) });
    }
  return places.sort((a, b) => a.at - b.at);
};

/** V1's trim after a cut by words, pauses or fillers, or after they are put back. */
export const scriptCut = (ctx: CutCtx, voice: ScriptVoice, args: { action?: unknown; words?: unknown; min?: unknown; keep?: unknown }): { trim: VideoTrim | null; cut: number } => {
  const now = clampTrim(ctx.trim ?? null, ctx.length);
  const all = spokenOf(ctx, voice);
  let spans: VideoSpan[];
  if (args.action === 'put_back' || args.action === 'put_all_back') {
    const next = args.action === 'put_all_back' ? putAllBack(now, ctx.length) : putBackSpans(now, pickedSpans(ctx, voice, args.words), ctx.length, all);
    return { trim: isTrimmed(next, ctx.length) ? next : null, cut: r3(removedSeconds(next) - removedSeconds(now)) };
  }
  if (args.action === 'cut') spans = pickedSpans(ctx, voice, args.words);
  else if (args.action === 'cut_pauses') spans = openPauses(ctx, voice, Math.max(0.2, Number(args.min) || 0.8), Math.max(0, args.keep === undefined ? 0.2 : Number(args.keep) || 0));
  else if (args.action === 'cut_fillers') spans = pickedSpansOrNone(ctx, openFillers(ctx).filter((f) => !f.underDub));
  else throw new Error('action is read, cut, put_back, put_all_back, cut_pauses or cut_fillers.');
  if (!spans.length) throw new Error(args.action === 'cut_pauses' ? 'There is no pause that long left to cut.' : args.action === 'cut_fillers' ? 'There is no filler word left that can be cut (one under the dub\'s speech stays).' : 'Those words have no place on the timeline.');
  const next = cutSpans(now, spans, ctx.length, all);
  if (!next) throw new Error('At least a second of the video has to stay in.');
  return { trim: next, cut: r3(removedSeconds(next) - removedSeconds(now)) };
};
const pickedSpansOrNone = (ctx: CutCtx, picks: WordPick[]) => (picks.length ? pickedSpans(ctx, 'original', picks) : []);
