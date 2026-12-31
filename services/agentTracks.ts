/*
 * The clips on sound tracks (A2, A3…) in Audio edit for AI apps (MCP tool
 * dhvani_app_track_clips): read them, move, trim, split, split at pauses, set,
 * remove, and new files laid side by side on one track. Each writes what the
 * timeline's own actions write (components/SyncEditTimeline.tsx), and all the
 * changes of one call are one step to undo.
 */

import {
  AUDIO_CLIP_PREFIX,
  MAX_EDIT_RATE,
  MIN_EDIT_RATE,
  MIN_PART_SECONDS,
  isAudioClip,
  partEnd,
  partLength,
  type AudioFileInfo,
  type AudioTrack,
  type SyncEditPart,
  type SyncEdits,
} from './syncEditModel.ts';
import { fittedParts, type MusicFit } from './musicFit.ts';
import { TRACK_SPLIT, tightenPart } from './tightenEdit.ts';

const MIN_GAIN_DB = -24;
const MAX_GAIN_DB = 12;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const ms = (t: number) => Math.round(t * 1000) / 1000;
let counter = 0;
const stamp = () => `${Date.now().toString(36)}${(counter++).toString(36)}`;

export interface TracksCtx {
  edits: SyncEdits;
  tracks: AudioTrack[];
  files: Record<string, AudioFileInfo>;
  /** Tracks the user locked, by id. */
  locked?: string[];
  /** A file's samples, one wave of all its channels; only Split at pauses asks for them. */
  samplesOf?: (fileId: string) => { samples: Float32Array; sampleRate: number } | null;
}

export type TrackOp =
  | { op: 'move'; clipId: string; to?: number; by?: number; trackId?: string }
  | { op: 'trim'; clipId: string; edge: 'start' | 'end'; at: number }
  | { op: 'split'; clipId: string; at: number }
  | { op: 'splitAtPauses'; clipId: string; minPause?: number; keepSilence?: boolean }
  | { op: 'set'; clipId: string; gainDb?: number; fadeIn?: number; fadeOut?: number; rate?: number; muted?: boolean }
  | { op: 'remove'; clipId: string }
  | { op: 'fitMusic'; clipId: string; seconds?: number; until?: number; version?: number; /** Worked out before (fitOf): how the song is put together. */ fit?: MusicFit }
  | { op: 'renameTrack'; trackId: string; name: string }
  | { op: 'removeTrack'; trackId: string };

const number = (value: unknown, what: string) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`Give ${what} as a number.`);
  return value;
};

/** A track by its id or its name. */
export const trackOf = (tracks: AudioTrack[], asked: unknown): AudioTrack => {
  const name = String(asked ?? '').trim().toLowerCase();
  const track = tracks.find((t) => t.id === asked) ?? tracks.find((t) => t.name.trim().toLowerCase() === name);
  if (!track) throw new Error(`No sound track ${asked}. Tracks: ${tracks.map((t) => `${t.id} (${t.name})`).join(', ') || 'none'}.`);
  return track;
};

/** Refuses a track nothing may be changed on: locked by the user, or a video clip's own sound. */
export const openTrack = (track: AudioTrack, locked: string[] = []) => {
  if (locked.includes(track.id)) throw new Error(`${track.name} is locked in the app: ask the user to unlock it (the padlock on its name) first.`);
  if (track.videoInsertId) throw new Error(`${track.name} is a video clip's own sound and follows it: change the clip with dhvani_app_clips.`);
  return track;
};

const clipsOn = (ctx: Pick<TracksCtx, 'edits' | 'files'>, trackId: string) =>
  Object.entries(ctx.edits)
    .filter(([key, edit]) => isAudioClip(key) && edit.audio?.track === trackId)
    .flatMap(([, edit]) => edit.parts.map((part) => ({ part, file: ctx.files[edit.audio!.file] })))
    .sort((a, b) => a.part.start - b.part.start);

const LIST_MOST = 200;
/** The tracks and their clips as the timeline draws them; `from` and `to` keep to a stretch of it, `trackId` to one track. */
export const tracksState = (ctx: TracksCtx, only: { trackId?: string; from?: number; to?: number } = {}) => {
  const from = only.from ?? 0;
  const to = only.to ?? Infinity;
  const tracks = only.trackId ? [trackOf(ctx.tracks, only.trackId)] : ctx.tracks;
  return tracks.map((track) => {
    const clips = clipsOn(ctx, track.id).filter(({ part }) => partEnd(part) > from && part.start < to);
    return {
      trackId: track.id,
      name: track.name,
      gainDb: track.gainDb,
      ...(ctx.locked?.includes(track.id) ? { locked: true } : {}),
      ...(track.videoInsertId ? { followsVideoClip: true } : {}),
      total: clips.length,
      clips: clips.slice(0, LIST_MOST).map(({ part, file }) => ({
        clipId: part.id,
        file: file?.name ?? null,
        start: ms(part.start),
        end: ms(partEnd(part)),
        fileFrom: ms(part.from),
        fileTo: ms(part.to),
        ...(part.rate !== 1 ? { rate: part.rate } : {}),
        ...(part.gainDb ? { gainDb: part.gainDb } : {}),
        ...(part.fadeIn ? { fadeIn: part.fadeIn } : {}),
        ...(part.fadeOut ? { fadeOut: part.fadeOut } : {}),
        ...(part.muted ? { muted: true } : {}),
      })),
      ...(clips.length > LIST_MOST ? { more: `${clips.length - LIST_MOST} more: ask again with from ${ms(clips[LIST_MOST].part.start)}.` } : {}),
    };
  });
};

/** Clips of one track that play over each other: both are heard. */
export const overlapsOn = (ctx: Pick<TracksCtx, 'edits' | 'files'>, trackIds: Iterable<string>) => {
  const out: { trackId: string; clipIds: [string, string]; from: number; seconds: number }[] = [];
  for (const trackId of trackIds) {
    const parts = clipsOn(ctx, trackId).map(({ part }) => part).filter((part) => !part.muted);
    parts.forEach((a, i) => {
      for (let j = i + 1; j < parts.length && parts[j].start < partEnd(a) - 1e-3; j++) {
        const b = parts[j];
        out.push({ trackId, clipIds: [a.id, b.id], from: ms(b.start), seconds: ms(Math.min(partEnd(a), partEnd(b)) - b.start) });
      }
    });
  }
  return out;
};

/** What a fitMusic asks for: the clip's file, the song from where it starts, and the seconds of it to fill. */
export const fitAsked = (ctx: Pick<TracksCtx, 'edits' | 'files'>, op: Extract<TrackOp, { op: 'fitMusic' }>) => {
  for (const [key, edit] of Object.entries(ctx.edits)) {
    if (!isAudioClip(key) || !edit.audio || !edit.parts.some((p) => p.id === op.clipId)) continue;
    const first = [...edit.parts].sort((a, b) => a.start - b.start)[0];
    const file = ctx.files[edit.audio.file];
    const seconds = op.seconds !== undefined ? number(op.seconds, 'seconds') : op.until !== undefined ? number(op.until, 'until') - first.start : NaN;
    if (!(seconds > 0)) throw new Error('Give seconds (how long the song should be) or until (where on the timeline it should end).');
    return { file: edit.audio.file, range: { from: first.from, to: file?.duration ?? first.to }, seconds: seconds * first.rate, take: Math.max(0, Math.round((op.version ?? 1) - 1)) };
  }
  throw new Error(`No clip ${op.clipId} on a sound track; dhvani_app_track_clips without changes lists them.`);
};

/** The edits and tracks after `ops`, one after another; nothing is changed when any of them cannot be done. */
export const changeTracks = (ctx: TracksCtx, ops: TrackOp[]): { edits: SyncEdits; tracks: AudioTrack[]; touched: string[]; label: string } => {
  let edits = ctx.edits;
  let tracks = ctx.tracks;
  const touched = new Set<string>();
  const find = (clipId: unknown) => {
    for (const [key, edit] of Object.entries(edits)) {
      if (!isAudioClip(key) || !edit.audio) continue;
      const part = edit.parts.find((p) => p.id === clipId);
      if (!part) continue;
      const track = openTrack(trackOf(tracks, edit.audio.track), ctx.locked);
      touched.add(track.id);
      return { key, edit, part, track, file: ctx.files[edit.audio.file] };
    }
    throw new Error(`No clip ${clipId} on a sound track; dhvani_app_track_clips without changes lists them.`);
  };
  const put = (key: string, parts: SyncEditPart[]) => {
    if (parts.length > 0) edits = { ...edits, [key]: { ...edits[key], parts, locked: true } };
    else {
      const { [key]: _gone, ...rest } = edits;
      edits = rest;
    }
  };
  const swap = (key: string, id: string, next: SyncEditPart[]) => put(key, edits[key].parts.flatMap((p) => (p.id === id ? next : [p])));

  const run = (op: TrackOp) => {
    switch (op.op) {
      case 'move': {
        const { key, edit, part, track } = find(op.clipId);
        if (op.to === undefined && op.by === undefined && op.trackId === undefined) throw new Error('Give to (a time), by (seconds, + later) or trackId.');
        const start = op.to !== undefined ? number(op.to, 'to') : part.start + (op.by !== undefined ? number(op.by, 'by') : 0);
        if (start < -1e-6) throw new Error('A clip cannot start before 0:00.');
        const moved = { ...part, start: ms(Math.max(0, start)) };
        const onto = op.trackId === undefined ? track : openTrack(trackOf(tracks, op.trackId), ctx.locked);
        if (onto.id === track.id) return swap(key, part.id, [moved]);
        touched.add(onto.id);
        put(key, edit.parts.filter((p) => p.id !== part.id));
        edits = { ...edits, [`${AUDIO_CLIP_PREFIX}${stamp()}`]: { audio: { ...edit.audio!, track: onto.id }, parts: [moved], locked: true } };
        return;
      }
      case 'trim': {
        const { key, part, file } = find(op.clipId);
        const at = number(op.at, 'at');
        if (op.edge !== 'start' && op.edge !== 'end') throw new Error('edge is start or end.');
        if (op.edge === 'start') {
          const start = clamp(at, Math.max(0, part.start - part.from / part.rate), partEnd(part) - MIN_PART_SECONDS);
          const from = part.from + (start - part.start) * part.rate;
          return swap(key, part.id, [{ ...part, start, from, fadeIn: Math.min(part.fadeIn, (part.to - from) / part.rate / 2) }]);
        }
        const last = part.start + ((file?.duration ?? part.to) - part.from) / part.rate;
        const to = part.from + (clamp(at, part.start + MIN_PART_SECONDS, last) - part.start) * part.rate;
        return swap(key, part.id, [{ ...part, to, fadeOut: Math.min(part.fadeOut, (to - part.from) / part.rate / 2) }]);
      }
      case 'split': {
        const { key, part } = find(op.clipId);
        const at = number(op.at, 'at');
        if (!(at > part.start + MIN_PART_SECONDS && at < partEnd(part) - MIN_PART_SECONDS)) throw new Error(`${at} s is not inside clip ${op.clipId} (away from its edges).`);
        const cut = part.from + (at - part.start) * part.rate;
        const half = (p: SyncEditPart) => ({ ...p, fadeIn: Math.min(p.fadeIn, partLength(p) / 2), fadeOut: Math.min(p.fadeOut, partLength(p) / 2) });
        return swap(key, part.id, [half({ ...part, to: cut, fadeOut: 0 }), half({ ...part, id: `${key}#${stamp()}`, start: at, from: cut, fadeIn: 0 })]);
      }
      case 'splitAtPauses': {
        const { key, edit, part, file } = find(op.clipId);
        const sound = ctx.samplesOf?.(edit.audio!.file);
        if (!sound) throw new Error(`${file?.name ?? 'The clip\'s file'} is still loading in Dhvani; try again in a moment.`);
        const minPause = op.minPause === undefined ? TRACK_SPLIT.minPause : clamp(number(op.minPause, 'minPause'), 0.05, 30);
        const made = tightenPart(sound.samples, sound.sampleRate, part, { ...TRACK_SPLIT, minPause, silence: op.keepSilence ? 'keep' : 'remove' }, [], { inPlace: true });
        if (made.cuts.length === 0) throw new Error(`Clip ${op.clipId} has no pause longer than ${minPause} s to split at.`);
        return swap(key, part.id, made.parts);
      }
      case 'set': {
        const { key, part } = find(op.clipId);
        const next = { ...part };
        if (op.gainDb !== undefined) next.gainDb = Math.round(clamp(number(op.gainDb, 'gainDb'), MIN_GAIN_DB, MAX_GAIN_DB) * 2) / 2;
        if (op.rate !== undefined) next.rate = clamp(number(op.rate, 'rate'), MIN_EDIT_RATE, MAX_EDIT_RATE);
        if (op.muted !== undefined) next.muted = Boolean(op.muted);
        const most = partLength(next) / 2;
        next.fadeIn = Math.min(op.fadeIn === undefined ? next.fadeIn : Math.max(0, number(op.fadeIn, 'fadeIn')), most);
        next.fadeOut = Math.min(op.fadeOut === undefined ? next.fadeOut : Math.max(0, number(op.fadeOut, 'fadeOut')), most);
        return swap(key, part.id, [next]);
      }
      case 'fitMusic': {
        const { key, edit, part } = find(op.clipId);
        if (!op.fit) throw new Error('The song could not be made that long: it is that long already, or the length is too short for its beginning and its end.');
        const last = [...edit.parts].sort((a, b) => a.start - b.start)[edit.parts.length - 1];
        // The whole clip is put together anew: a song fitted before is fitted again from its beginning.
        const first = [...edit.parts].sort((a, b) => a.start - b.start)[0] ?? part;
        return put(key, fittedParts(first, last, op.fit, () => `${key}#${stamp()}`));
      }
      case 'remove': {
        const { key, part } = find(op.clipId);
        return swap(key, part.id, []);
      }
      case 'renameTrack': {
        const track = openTrack(trackOf(tracks, op.trackId), ctx.locked);
        const name = String(op.name ?? '').trim().slice(0, 60);
        if (!name) throw new Error('Give the track a name.');
        touched.add(track.id);
        tracks = tracks.map((t) => (t.id === track.id ? { ...t, name } : t));
        return;
      }
      case 'removeTrack': {
        const track = openTrack(trackOf(tracks, op.trackId), ctx.locked);
        edits = Object.fromEntries(Object.entries(edits).filter(([key, edit]) => !(isAudioClip(key) && edit.audio?.track === track.id)));
        tracks = tracks.filter((t) => t.id !== track.id);
        touched.delete(track.id);
        return;
      }
      default:
        throw new Error('op is move, trim, split, splitAtPauses, fitMusic, set, remove, renameTrack or removeTrack.');
    }
  };
  ops.forEach((op, n) => {
    try {
      run(op);
    } catch (err) {
      if (ops.length === 1) throw err;
      throw new Error(`Change ${n + 1} of ${ops.length}: ${(err as Error).message} Nothing was changed.`);
    }
  });
  return { edits, tracks, touched: [...touched].filter((id) => tracks.some((t) => t.id === id)), label: ops.length === 1 ? `Change a track (${ops[0].op})` : `${ops.length} changes on tracks` };
};

export interface NewTrackClip {
  file: AudioFileInfo;
  start: number;
  from?: number;
  length?: number;
  gainDb?: number;
}

/** Files laid on one track, each a clip of its own: the track asked for by id or name, or a new one of that name. */
export const layClips = (ctx: Pick<TracksCtx, 'edits' | 'tracks' | 'locked'>, asked: { trackId?: string; trackName?: string }, clips: NewTrackClip[]) => {
  const named = asked.trackName?.trim().toLowerCase();
  const held = asked.trackId ? trackOf(ctx.tracks, asked.trackId) : named ? ctx.tracks.find((t) => t.name.trim().toLowerCase() === named) : undefined;
  if (held) openTrack(held, ctx.locked);
  const track: AudioTrack = held ?? { id: `track-${stamp()}`, name: asked.trackName?.trim().slice(0, 60) || clips[0].file.name.replace(/\.[^.]+$/, '').trim() || 'Track', color: '#34d399', gainDb: 0 };
  const edits = { ...ctx.edits };
  const clipIds = clips.map(({ file, start, from = 0, length = file.duration, gainDb = 0 }) => {
    const to = Math.min(file.duration, from + length);
    if (!(Number.isFinite(start) && start >= 0 && from >= 0 && to - from >= MIN_PART_SECONDS)) throw new Error(`${file.name}: from and length are outside the file (${ms(file.duration)} s).`);
    const key = `${AUDIO_CLIP_PREFIX}${stamp()}`;
    const part: SyncEditPart = { id: `${key}:1`, start: ms(start), from, to, rate: 1, gainDb: Math.round(clamp(gainDb, MIN_GAIN_DB, MAX_GAIN_DB) * 2) / 2, fadeIn: 0, fadeOut: 0, muted: false };
    edits[key] = { audio: { file: file.id, track: track.id }, parts: [part], locked: true };
    return part.id;
  });
  return { edits, tracks: held ? ctx.tracks : [...ctx.tracks, track], track, clipIds };
};
