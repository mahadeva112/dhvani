import type { EditedSubtitle } from '../types.ts';
import { partsOf, partEnd, partTime, type SyncBank, type SyncEditPart, type SyncEdits } from './syncEditModel.ts';
import { wrapBalanced } from './subtitleCues.ts';

/*
 * Captions that follow the dub: when a line of the dub is moved, trimmed, cut
 * or joined on the timeline, its captions go with it. Each caption is read as
 * a stretch of its line's own audio (seconds into the line, where Sync placed
 * it), and that stretch is found again in the line's new parts:
 *
 *   moved or trimmed   the caption keeps its words and takes the new times
 *   cut (a new part)   the caption is cut there, its words shared by length
 *   moved apart        a caption over two pieces pulled apart is cut at the new gap;
 *                      a bit of it that only grazed the other piece is let go
 *   joined             two captions meeting at the cut that went are one again
 *   removed            a caption whose audio is gone goes too
 *
 * Copies (Alt + drag) are left out: the line is measured where its own parts are.
 *
 * A line with new audio (a retake, or another Sync's bank) has other line
 * seconds: a caption's stretch is carried over by where it sat in the line's
 * speech, and it is neither cut nor joined, only put where its words are now.
 */

export interface CaptionLimits {
  maxChars: number;
  maxLines: number;
  fill?: boolean;
}

type Line = SyncBank['lines'][number];
/** A caption's stretch of its line's audio, on the timeline. */
type Piece = { id: string; t0: number; t1: number; l0: number; l1: number; fresh: boolean };
type Placed = { cue: EditedSubtitle; key: string | null; l0: number; l1: number };

const EPS = 1e-4;
/** Line seconds within which two captions are taken to meet at the same cut. */
const MEET = 0.02;
/** Timeline seconds a gap between two of a caption's pieces must grow by to count as pulled apart. */
const APART = 0.05;
/** A piece of a caption pulled apart this short (seconds, and share of the caption) only grazed that part: it is let go. */
const GRAZE_S = 0.4;
const GRAZE_SHARE = 0.25;

const tokens = (text: string) => text.split(/\s+/).filter(Boolean);
const wrap = (text: string, limits: CaptionLimits) => wrapBalanced(text, limits.maxChars, limits.maxLines, { fill: limits.fill !== false });

/** A line's own parts (no copies), by line key. */
const layoutOf = (bank: SyncBank, edits: SyncEdits | null | undefined) => {
  const out = new Map<string, SyncEditPart[]>();
  for (const line of bank.lines) out.set(line.key, partsOf(edits, line, bank.sampleRate).filter((p) => !p.copy));
  return out;
};

/** Seconds into the line at timeline time `t` inside part `p`. */
const lineTime = (p: SyncEditPart, t: number) => p.from + (t - p.start) * p.rate;

/** True when one part plays line time `at` with room on both sides: no cut there. */
const playsThrough = (parts: SyncEditPart[], at: number) => parts.some((p) => p.from + MEET < at && at < p.to - MEET);

/**
 * The captions moved, cut and joined as the dub went from `before` to
 * `after`; null when nothing about them changed.
 */
export const followDubEdits = (
  captions: EditedSubtitle[],
  bank: SyncBank,
  before: SyncEdits | null | undefined,
  after: SyncEdits | null | undefined,
  limits: CaptionLimits,
  /** The bank `after` is on, when it is not `bank` (Sync again, a retake). */
  afterBank: SyncBank = bank
): EditedSubtitle[] | null => {
  if (captions.length === 0) return null;
  const was = layoutOf(bank, before);
  const now = layoutOf(afterBank, after);
  const oldLines = new Map<string, Line>(bank.lines.map((line) => [line.key, line]));
  const linesByKey = new Map<string, Line>(afterBank.lines.map((line) => [line.key, line]));
  if (
    was.size === now.size &&
    [...was].every(([key, parts]) => {
      const oldLine = oldLines.get(key);
      const newLine = linesByKey.get(key);
      // The same line object (one bank, as in every frame of a drag) needs no JSON to compare.
      return JSON.stringify(parts) === JSON.stringify(now.get(key)) && (oldLine === newLine || JSON.stringify(oldLine) === JSON.stringify(newLine));
    })
  )
    return null;
  /** Lines whose audio is not what it was: another bank, or a new take on the line. */
  const remapped = new Set<string>();
  for (const [key, line] of linesByKey) {
    const old = oldLines.get(key);
    if (old && (old.hash !== line.hash || old.length !== line.length || old.bankStart !== line.bankStart)) remapped.add(key);
  }
  /** Old line seconds as new ones: the same share of the speech. */
  const carry = (key: string, l: number) => {
    const old = oldLines.get(key)!;
    const line = linesByKey.get(key)!;
    if (old.hash === line.hash && old.length === line.length) return l;
    const oldSpeech = old.speech > 0 ? old.speech : old.length / bank.sampleRate;
    const newSpeech = line.speech > 0 ? line.speech : line.length / afterBank.sampleRate;
    const oldLead = old.speech > 0 ? old.lead : 0;
    const newLead = line.speech > 0 ? line.lead : 0;
    return Math.max(0, newLead + ((l - oldLead) / oldSpeech) * newSpeech);
  };

  const placed: Placed[] = [];
  for (const cue of captions) {
    // The line it is said on: the one whose parts it covers most.
    let key: string | null = null;
    let most = 0;
    for (const [k, parts] of was) {
      const covered = parts.reduce((sum, p) => sum + Math.max(0, Math.min(cue.end, partEnd(p)) - Math.max(cue.start, p.start)), 0);
      if (covered > most + EPS) {
        most = covered;
        key = k;
      }
    }
    if (!key || !linesByKey.has(key)) {
      placed.push({ cue, key: null, l0: 0, l1: 0 });
      continue;
    }
    const over = (was.get(key) ?? []).filter((p) => Math.min(cue.end, partEnd(p)) - Math.max(cue.start, p.start) > EPS).sort((a, b) => a.start - b.start);
    const oldIds = new Set(over.map((p) => p.id));
    let l0 = Infinity;
    let l1 = -Infinity;
    for (const p of over) {
      l0 = Math.min(l0, lineTime(p, Math.max(cue.start, p.start)));
      l1 = Math.max(l1, lineTime(p, Math.min(cue.end, partEnd(p))));
    }
    // Time the caption shows before its first part starts or after its last ends goes with it.
    let lead = Math.max(0, over[0].start - cue.start);
    let tail = Math.max(0, cue.end - Math.max(...over.map(partEnd)));
    const remap = remapped.has(key);
    if (remap) {
      l0 = carry(key, l0);
      l1 = carry(key, l1);
    }

    // Its stretch of the line in the new parts. A part that plays the same line time again (a duplicate) is skipped.
    const taken: SyncEditPart[] = [];
    const candidates = [...(now.get(key) ?? [])].sort((a, b) => Number(oldIds.has(b.id)) - Number(oldIds.has(a.id)) || a.start - b.start);
    for (const p of candidates) if (!taken.some((q) => p.from < q.to - EPS && q.from < p.to - EPS)) taken.push(p);
    const pieces: Piece[] = taken
      .map((p) => {
        const lo = Math.max(l0, p.from);
        const hi = Math.min(l1, p.to);
        return hi - lo > EPS ? { id: p.id, t0: partTime(p, lo), t1: partTime(p, hi), l0: lo, l1: hi, fresh: !remap && !oldIds.has(p.id) } : null;
      })
      .filter((piece): piece is Piece => piece !== null)
      .sort((a, b) => a.l0 - b.l0);
    // Its audio is gone: the line was removed, or trimmed past it.
    if (pieces.length === 0) continue;

    // A part that was not under it before starts a caption of its own: the line was cut there.
    // So does a gap that opened between two of its pieces: one of them was moved away from the other.
    const oldTime = (l: number) => {
      const p = over.find((q) => q.from - EPS <= l && l <= q.to + EPS);
      return p ? partTime(p, l) : null;
    };
    let groups: Piece[][] = [];
    for (const piece of pieces) {
      const prev = groups[groups.length - 1]?.[groups[groups.length - 1].length - 1];
      const wasAt = prev ? [oldTime(prev.l1), oldTime(piece.l0)] : null;
      const pulled = Boolean(!remap && prev && wasAt && wasAt[0] !== null && wasAt[1] !== null && piece.t0 - prev.t1 > wasAt[1] - wasAt[0] + APART);
      if (groups.length === 0 || piece.fresh || pulled) groups.push([piece]);
      else groups[groups.length - 1].push(piece);
    }
    // A bit that only grazed the other piece (a caption starting a moment before a cut) does not keep it: it goes with the rest.
    if (groups.length > 1) {
      const weightOf = (g: Piece[]) => g.reduce((sum, piece) => sum + (piece.l1 - piece.l0), 0);
      const whole = groups.reduce((sum, g) => sum + weightOf(g), 0);
      const kept = groups.filter((g) => !(weightOf(g) < GRAZE_S && weightOf(g) < GRAZE_SHARE * whole));
      if (kept.length > 0 && kept.length < groups.length) {
        // The time it showed before or after its audio belonged to the bit let go.
        if (kept[0] !== groups[0]) lead = 0;
        if (kept[kept.length - 1] !== groups[groups.length - 1]) tail = 0;
        groups = kept;
      }
    }
    const words = tokens(cue.text);
    const cut = groups.length > 1 && words.length >= groups.length;
    // Too few words to share out: it goes whole with its biggest piece, never stretched over a gap.
    const biggest = groups.reduce((best, g) => (g.reduce((s, p) => s + p.l1 - p.l0, 0) > best.reduce((s, p) => s + p.l1 - p.l0, 0) ? g : best), groups[0]);
    if (!cut && groups.length > 1) {
      if (biggest !== groups[0]) lead = 0;
      if (biggest !== groups[groups.length - 1]) tail = 0;
    }
    const parts = cut ? groups : groups.length > 1 ? [biggest] : [groups.flat()];
    const weights = parts.map((g) => g.reduce((sum, piece) => sum + (piece.l1 - piece.l0), 0));
    const total = weights.reduce((a, b) => a + b, 0) || 1;
    let used = 0;
    let share = 0;
    parts.forEach((group, n) => {
      const last = n === parts.length - 1;
      let text = cue.text;
      if (cut) {
        share += weights[n];
        // Each piece gets words by its share of the line, at least one, leaving one for every piece after it.
        const upTo = last ? words.length : Math.min(words.length - (parts.length - 1 - n), Math.max(used + 1, Math.round((share / total) * words.length)));
        text = wrap(words.slice(used, upTo).join(' '), limits);
        used = upTo;
      }
      const start = Math.min(...group.map((piece) => piece.t0)) - (n === 0 ? lead : 0);
      const end = Math.max(...group.map((piece) => piece.t1)) + (last ? tail : 0);
      const { auto: _auto, words: _words, ...kept } = cue;
      // Where it belongs on the voice holds for the line's take and the caption's start: not for new audio or a later piece.
      const placedCue = cut ? { ...kept, start: Math.max(0, start), end, text } : { ...cue, start: Math.max(0, start), end };
      if (placedCue.voice && (remap || (cut && n > 0))) delete placedCue.voice;
      placed.push({
        cue: placedCue,
        key,
        l0: Math.min(...group.map((piece) => piece.l0)),
        l1: Math.max(...group.map((piece) => piece.l1)),
      });
    });
  }

  // Two captions of one line meeting where a cut was and is no more: the parts were joined, so the captions are too.
  placed.sort((a, b) => a.cue.start - b.cue.start);
  const out: Placed[] = [];
  for (const item of placed) {
    const prev = out[out.length - 1];
    if (prev && item.key !== null && !remapped.has(item.key) && prev.key === item.key && Math.abs(prev.l1 - item.l0) < MEET) {
      const at = (prev.l1 + item.l0) / 2;
      if (!playsThrough(was.get(item.key) ?? [], at) && playsThrough(now.get(item.key) ?? [], at)) {
        const a = prev.cue;
        const b = item.cue;
        out[out.length - 1] = {
          cue: {
            ...a,
            start: Math.min(a.start, b.start),
            end: Math.max(a.end, b.end),
            text: wrap(`${a.text} ${b.text}`, limits),
            ...(a.estimated || b.estimated ? { estimated: true } : {}),
          },
          key: item.key,
          l0: prev.l0,
          l1: item.l1,
        };
        delete out[out.length - 1].cue.auto;
        delete out[out.length - 1].cue.words;
        continue;
      }
    }
    out.push(item);
  }
  const next = out.map((item) => item.cue);
  return JSON.stringify(next) === JSON.stringify(captions) ? null : next;
};

/*
 * Link off: the dub and its captions move on their own. A caption moved away
 * from its voice (or left where it was when its line moved) keeps where it
 * belongs: its line and the second of the line's take it starts on. How far
 * it is from there now is shown on it, and it can be put back.
 */

export type VoiceAnchor = NonNullable<EditedSubtitle['voice']>;

/** Where on the dub `cue` belongs as it sits now: the line it covers most, and the second of its take under its start. */
export const voiceAnchor = (cue: EditedSubtitle, bank: SyncBank, edits: SyncEdits | null | undefined): VoiceAnchor | null => {
  const layout = layoutOf(bank, edits);
  let key: string | null = null;
  let most = 0;
  for (const [k, parts] of layout) {
    const covered = parts.reduce((sum, p) => sum + Math.max(0, Math.min(cue.end, partEnd(p)) - Math.max(cue.start, p.start)), 0);
    if (covered > most + EPS) {
      most = covered;
      key = k;
    }
  }
  const line = key ? bank.lines.find((l) => l.key === key) : null;
  if (!key || !line) return null;
  const parts = (layout.get(key) ?? []).filter((p) => !p.muted);
  if (parts.length === 0) return null;
  // The part under its start, or the nearest one when it starts in a gap.
  const distance = (p: SyncEditPart) => (cue.start < p.start ? p.start - cue.start : cue.start > partEnd(p) ? cue.start - partEnd(p) : 0);
  const part = parts.reduce((best, p) => (distance(p) < distance(best) ? p : best), parts[0]);
  const at = lineTime(part, Math.min(Math.max(cue.start, part.start), partEnd(part)));
  return { line: key, at: Math.round(at * 1000) / 1000, hash: line.hash };
};

/** Where `voice` is heard on the timeline now; null when that take is gone or no part plays that second any more. */
export const voiceStart = (voice: VoiceAnchor, bank: SyncBank, edits: SyncEdits | null | undefined): number | null => {
  const line = bank.lines.find((l) => l.key === voice.line);
  if (!line || line.hash !== voice.hash) return null;
  const part = partsOf(edits, line, bank.sampleRate).find((p) => !p.copy && p.from - MEET <= voice.at && voice.at <= p.to + MEET);
  return part ? partTime(part, Math.min(Math.max(voice.at, part.from), part.to)) : null;
};

/** Seconds a caption is off its voice (later +, earlier −), or null when it is on it or that is not known. */
export const voiceOffset = (cue: EditedSubtitle, bank: SyncBank | null | undefined, edits: SyncEdits | null | undefined): number | null => {
  if (!cue.voice || !bank) return null;
  const at = voiceStart(cue.voice, bank, edits);
  if (at === null) return null;
  const off = cue.start - at;
  return Math.abs(off) < 0.005 ? null : off;
};

/** The captions at `indices` with where they belong kept, as they sit on `edits` now (one already kept stays). */
export const anchorCaptions = (cues: EditedSubtitle[], indices: Iterable<number>, bank: SyncBank, edits: SyncEdits | null | undefined): EditedSubtitle[] => {
  const out = [...cues];
  for (const n of indices) {
    const cue = out[n];
    if (!cue || cue.voice) continue;
    const voice = voiceAnchor(cue, bank, edits);
    if (voice) out[n] = { ...cue, voice };
  }
  return out;
};

/** The caption put back on its voice, its length kept; null when where that is is not known. */
export const backOnVoice = (cue: EditedSubtitle, bank: SyncBank, edits: SyncEdits | null | undefined): EditedSubtitle | null => {
  if (!cue.voice) return null;
  const at = voiceStart(cue.voice, bank, edits);
  if (at === null) return null;
  const { voice: _voice, ...rest } = cue;
  const round = (t: number) => Math.round(t * 1000) / 1000;
  return { ...rest, start: round(at), end: round(at + (cue.end - cue.start)) };
};

/** Indices of the captions over lines whose parts are not where they were: what a change of the dub would carry with Link on. */
export const captionsOverChangedLines = (cues: EditedSubtitle[], bank: SyncBank, before: SyncEdits | null | undefined, after: SyncEdits | null | undefined): number[] => {
  const was = layoutOf(bank, before);
  const now = layoutOf(bank, after);
  const changed = [...was.keys()].filter((key) => JSON.stringify(was.get(key)) !== JSON.stringify(now.get(key)));
  const out: number[] = [];
  cues.forEach((cue, n) => {
    if (changed.some((key) => (was.get(key) ?? []).some((p) => Math.min(cue.end, partEnd(p)) - Math.max(cue.start, p.start) > EPS))) out.push(n);
  });
  return out;
};

/** True when the captions differ in more than their times: a cut, a join, or one gone. */
export const captionsReshaped = (a: EditedSubtitle[], b: EditedSubtitle[]) =>
  a.length !== b.length || a.some((cue, n) => cue.text !== b[n].text);

/**
 * The hand-edited synced subtitles moved with a change to the dub: the
 * `subtitleEdits` to save with it, or null when they stay as they are (no
 * hand-edited list, no dub before or after, or nothing about them changed).
 */
export const followCaptionEdits = <E extends { cues: EditedSubtitle[] }>(
  subtitleEdits: Record<string, E> | null | undefined,
  key: string,
  before: { bank: SyncBank | null | undefined; edits: SyncEdits | null | undefined },
  after: { bank: SyncBank | null | undefined; edits: SyncEdits | null | undefined },
  limits: CaptionLimits
) => {
  const edit = subtitleEdits?.[key];
  if (!edit?.cues?.length || !before.bank || !after.bank) return null;
  const cues = followDubEdits(edit.cues, before.bank, before.edits, after.edits, limits, after.bank);
  return cues ? ({ ...subtitleEdits, [key]: { ...edit, cues } } as Record<string, E>) : null;
};
