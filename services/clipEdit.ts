import { halvesOfSecond } from './textEdit.ts';
import { textFrom, type TextItem } from './textOverlay.ts';
import { insertTrack, videoInsertEnd, type VideoInsert } from './videoEdit.ts';
import type { VideoLook } from './videoLooks.ts';

/*
 * Everyday edits of the clips over V1 (Mock A, 2026-12-24), as DaVinci
 * Resolve's: several clips ripple-deleted at once, and what a dragged edge
 * lands on.
 */

const ms = (v: number) => Math.round(v * 1000) / 1000;

/**
 * The clips `ids` taken off, and on each of their tracks what comes after
 * moves up by the time they took. Time a clip that stays still plays in is
 * not closed, so nothing that was apart ends up over another.
 */
export const rippleDeleteClips = (clips: VideoInsert[], ids: ReadonlySet<string>, limit: number): VideoInsert[] => {
  const gone = clips.filter((c) => ids.has(c.id));
  const staying = clips.filter((c) => !ids.has(c.id));
  if (gone.length === 0) return clips;
  const empty = new Map<number, [number, number][]>();
  for (const clip of gone) {
    const track = insertTrack(clip);
    let spans: [number, number][] = [[clip.start, videoInsertEnd(clip, limit)]];
    for (const other of staying) {
      if (insertTrack(other) !== track) continue;
      const end = videoInsertEnd(other, limit);
      spans = spans.flatMap(([a, b]): [number, number][] => (end <= a || other.start >= b ? [[a, b]] : ([[a, other.start], [end, b]] as [number, number][]).filter(([x, y]) => y - x > 1e-6)));
    }
    empty.set(track, [...(empty.get(track) ?? []), ...spans]);
  }
  return staying.map((clip) => {
    const by = (empty.get(insertTrack(clip)) ?? []).reduce((sum, [a, b]) => sum + (clip.start >= b - 1e-6 ? b - a : 0), 0);
    return by > 1e-6 ? { ...clip, start: ms(Math.max(0, clip.start - by)) } : clip;
  });
};

/** Something on the timeline an edge can land on, and what it is ("dub start"). */
export interface SnapMark {
  t: number;
  name: string;
}

/** The nearest of `marks` within `within` seconds of any of `edges`, and how far to move to be on it; null when none is near. */
export const nearestMark = (edges: number[], marks: SnapMark[], within: number): { mark: SnapMark; by: number } | null => {
  let best: { mark: SnapMark; by: number } | null = null;
  for (const mark of marks)
    for (const edge of edges) {
      const by = mark.t - edge;
      if (Math.abs(by) < (best ? Math.abs(best.by) - 1e-9 : within)) best = { mark, by };
    }
  return best;
};

/**
 * Where the Blade cuts for a pointer at `t`: on the mark near it (the playhead,
 * another track's edge, a marker…), else on a whole frame. The line drawn and
 * the cut made are both this time, so a cut lands where it was shown.
 */
export const bladeTime = (t: number, marks: SnapMark[] | null, within: number, rate: number): { t: number; on: string | null } => {
  const near = marks && nearestMark([t], marks, within);
  return near ? { t: Math.max(0, near.mark.t), on: near.mark.name } : { t: Math.max(0, Math.round(t * rate) / rate), on: null };
};

/**
 * A clip and its neighbour on the track (`way` 1: the one after, -1: the one
 * before) in each other's place, what is empty between them kept between
 * them. Nothing else moves; a transition made for the old cut goes. Null at
 * the end of the track.
 */
export const swapClips = (clips: VideoInsert[], id: string, way: 1 | -1): VideoInsert[] | null => {
  const clip = clips.find((c) => c.id === id);
  if (!clip) return null;
  const row = clips.filter((c) => insertTrack(c) === insertTrack(clip)).sort((a, b) => a.start - b.start);
  const at = row.indexOf(clip);
  const [left, right] = way === 1 ? [clip, row[at + 1]] : [row[at - 1], clip];
  if (!left || !right) return null;
  const end = videoInsertEnd(right, Infinity);
  const plain = { dissolve: undefined, dip: undefined, wipe: undefined };
  return clips.map((c) =>
    c === right ? { ...c, ...plain, start: left.start } : c === left ? { ...c, ...plain, start: cutMs(end - (videoInsertEnd(left, Infinity) - left.start)) } : c
  );
};

const cutMs = (v: number) => Math.round(v * 1000) / 1000;
/** The shortest half of a text or a look a cut may leave, seconds. */
const MIN_HALF = 0.2;

/**
 * A text cut in two at `at`: the first half keeps its way in, the second its
 * way out, so nothing plays twice at the cut. Null too near an end, and for a
 * text whose animation runs over its whole time (it would start again).
 */
export const splitText = (item: TextItem, at: number, id: string): [TextItem, TextItem] | null => {
  if (at < item.start + MIN_HALF - 1e-6 || at > item.end - MIN_HALF + 1e-6 || !textCuts(item)) return null;
  // A second subtitle shares its words out, as a caption does.
  if (item.sub2) return halvesOfSecond(item, at, id);
  const t = cutMs(at);
  return [{ ...item, end: t, animOut: 'none' }, { ...textFrom(item, t), id, animIn: 'none' }];
};
/** Whether a text can be cut in two: no animation, keyframe or word change is timed from its start. */
export const textCuts = (item: TextItem): boolean => !(item.preset || item.build || item.keys || item.swaps?.length || item.comp || item.lottie || item.copy || item.kinetic);

/** A look cut in two at `at`, its window's tracked points going on where they were; null too near an end. */
export const splitLook = (look: VideoLook, at: number, id: string): [VideoLook, VideoLook] | null => {
  if (at < look.start + MIN_HALF - 1e-6 || at > look.end - MIN_HALF + 1e-6) return null;
  const t = cutMs(at);
  const points = look.window?.points;
  return [{ ...look, end: t }, { ...look, id, start: t, ...(points?.length && { window: { ...look.window!, points: points.map((p) => ({ ...p, t: p.t - (t - look.start) })) } }) }];
};

/** Where playing starts again and ends in a loop: the In–Out range when one is set, else what is picked, else all of it. */
export const loopRange = (range: { start: number; end: number }, length: number, picked: { start: number; end: number } | null): { start: number; end: number; of: 'range' | 'picked' | 'all' } => {
  if (range.start > 0.001 || range.end < length - 0.002) return { start: range.start, end: Math.min(range.end, length), of: 'range' };
  if (picked && picked.end - picked.start >= 0.2) return { start: Math.max(0, picked.start), end: Math.min(length, picked.end), of: 'picked' };
  return { start: 0, end: length, of: 'all' };
};
