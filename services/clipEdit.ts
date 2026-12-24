import { insertTrack, videoInsertEnd, type VideoInsert } from './videoEdit.ts';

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

/** Where playing starts again and ends in a loop: the In–Out range when one is set, else what is picked, else all of it. */
export const loopRange = (range: { start: number; end: number }, length: number, picked: { start: number; end: number } | null): { start: number; end: number; of: 'range' | 'picked' | 'all' } => {
  if (range.start > 0.001 || range.end < length - 0.002) return { start: range.start, end: Math.min(range.end, length), of: 'range' };
  if (picked && picked.end - picked.start >= 0.2) return { start: Math.max(0, picked.start), end: Math.min(length, picked.end), of: 'picked' };
  return { start: 0, end: length, of: 'all' };
};
