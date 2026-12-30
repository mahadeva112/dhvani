import { shiftMasks } from './clipMasks.ts';
import { MAX_SPEED, MIN_SPEED, insertSpeed, insertTrack, keyBase, openStretchAt, shiftKeys, videoInsertEnd, type VideoInsert } from './videoEdit.ts';
import { openGaps } from './v1Clips.ts';

/*
 * Replace and Fit to Fill (Resolve's F11 and Shift + F11): a stretch of a file
 * put where a clip is, or into a gap, so that it takes exactly that place.
 */

const ms = (v: number) => Math.round(v * 1000) / 1000;

/** A place to fill: its track, its time, and the clip there now (a gap has none). */
export interface FillSpot {
  track: number;
  start: number;
  end: number;
  clip: VideoInsert | null;
}

/**
 * What Replace and Fit to Fill go into: the picked clip, else the gap the
 * playhead is in on the lowest unlocked track that has one (a clip after it
 * closes it), else V1's own gap there, filled on V1 itself, or on the first
 * track with room when a clip is there.
 */
export const fillSpot = (
  clips: VideoInsert[],
  picked: string | null,
  t: number,
  limit: number,
  { locked = [], gaps = [] }: { locked?: readonly number[]; gaps?: readonly { start: number; end: number }[] } = {}
): FillSpot | null => {
  const chosen = clips.find((c) => c.id === picked);
  if (chosen) return locked.includes(insertTrack(chosen)) ? null : { track: insertTrack(chosen), start: chosen.start, end: videoInsertEnd(chosen, limit), clip: chosen };
  const tracks = [...new Set(clips.map(insertTrack))].sort((a, b) => a - b).filter((n) => n > 1 && !locked.includes(n));
  for (const track of tracks) {
    const open = openStretchAt(clips, [], t, limit, track);
    if (open && clips.some((c) => insertTrack(c) === track && Math.abs(c.start - open.end) < 0.002)) return { track, ...open, clip: null };
  }
  // A clip on V1 fills its part of the gap.
  const gap = openGaps(gaps, clips).find((g) => t >= g.start - 1e-6 && t < g.end - 1e-6 && g.end - g.start >= 0.1);
  if (!gap) return null;
  for (let track = 1; ; track++) {
    if (locked.includes(track) || clips.some((c) => insertTrack(c) === track && c.start < gap.end - 1e-6 && videoInsertEnd(c, limit) > gap.start + 1e-6)) continue;
    return { track, start: ms(gap.start), end: ms(gap.end), clip: null };
  }
};

/** The speed that makes `from`–`to` of a file last as long as the spot, and whether a clip can play that fast or slow. */
export const fitSpeed = (from: number, to: number, spot: Pick<FillSpot, 'start' | 'end'>): { speed: number; ok: boolean } => {
  const speed = (to - from) / Math.max(1e-6, spot.end - spot.start);
  return { speed, ok: speed >= MIN_SPEED - 1e-6 && speed <= MAX_SPEED + 1e-6 };
};

/** Fit to Fill: `from`–`to` of the file, sped up or slowed down to last exactly as long as the spot. */
export const fitClip = (id: string, file: File, duration: number, from: number, to: number, spot: FillSpot): VideoInsert | null => {
  const { speed, ok } = fitSpeed(from, to, spot);
  if (!ok) return null;
  // Kept to six places: a rounded speed would leave the clip a frame short of a long spot.
  const exact = Math.round(speed * 1e6) / 1e6;
  return { id, file, duration, track: spot.track, start: ms(spot.start), from: ms(from), length: ms(spot.end - spot.start), ...(Math.abs(exact - 1) > 1e-6 && { speed: exact }) };
};

/** `clip` with other times or another file, its keyframes kept at the same moments of the timeline. */
export const keepKeysInPlace = (was: VideoInsert, next: VideoInsert): VideoInsert => {
  const by = keyBase(was) - keyBase(next);
  return { ...next, ...(was.keys && { keys: shiftKeys(was.keys, by) ?? undefined }), ...(was.masks && { masks: shiftMasks(was.masks, by) }) };
};

/**
 * Replace: another file from `from` in the clip's place. It keeps its place,
 * length, speed, look, fades and keyframes. A file with too little left after
 * `from` starts earlier; one shorter than the clip ends it where it ends.
 */
export const replaceClip = (old: VideoInsert, id: string, file: File, duration: number, from: number, limit: number): VideoInsert => {
  const length = videoInsertEnd(old, limit) - old.start;
  const held = Boolean(old.freeze && !old.still);
  const speed = old.freeze ? 1 : insertSpeed(old);
  const { detached: _d, still: _s, color: _c, box: _b, blur: _bl, reversed: _r, ...kept } = old;
  const need = held ? 0.04 : length * speed;
  const start = Math.max(0, Math.min(from, duration - need));
  const next: VideoInsert = {
    ...kept,
    id,
    file,
    duration,
    from: ms(start),
    length: ms(Math.min(length, held ? length : (duration - start) / speed)),
    freeze: held ? true : undefined,
  };
  return keepKeysInPlace(old, next);
};

/** Where the file's stretch `from`–`to` ends up when a clip is replaced: for the preview on the timeline. */
export const fillLabel = (mode: 'fit' | 'replace', from: number, to: number, spot: FillSpot): string => {
  const length = spot.end - spot.start;
  if (mode === 'replace') return `Replace · ${length.toFixed(1)} s`;
  const { speed, ok } = fitSpeed(from, to, spot);
  return `${(to - from).toFixed(1)} s → ${length.toFixed(1)} s · ${Math.round(speed * 100)} %${ok ? '' : ' (25 to 400 % only)'}`;
};

/** The stretches of the timeline between V1's pieces where V1 shows nothing. */
export const v1Gaps = (runs: readonly { at: number; from: number; to: number }[] | null | undefined): { start: number; end: number }[] => {
  const list = [...(runs ?? [])].sort((a, b) => a.at - b.at);
  return list.flatMap((r, i) => {
    const end = r.at + (r.to - r.from);
    const next = list[i + 1];
    return next && next.at - end > 0.02 ? [{ start: end, end: next.at }] : [];
  });
};

