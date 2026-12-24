import { clipAfter, insertFileTime, insertLength, insertSpeed, insertFrom, insertTrack, rippleTrimVideoInsert, rollVideoInserts, videoInsertEnd, type VideoInsert, type VideoTracks } from './videoEdit.ts';
import { editEdge, type EdgeEdit, type EdgeResult, type V1Piece } from './v1Runs.ts';

/*
 * Trim mode (Resolve's, with its J K L trimming): one cut under the hand, the
 * last frame before it beside the first after it. Its left side, its right
 * side, or the cut itself goes earlier or later by keys, a frame, ten, or
 * running at a speed until it is stopped.
 */

export type TrimSide = 'left' | 'both' | 'right';
/** The next side, as U goes round them. */
export const nextSide = (side: TrimSide): TrimSide => (side === 'left' ? 'both' : side === 'both' ? 'right' : 'left');

/** A cut that can be trimmed: on V1 (track 1), or where two clips meet on a track. */
export interface TrimCut {
  track: number;
  at: number;
}

/** Every cut of the clips that can be trimmed: both on it, on a shown, unlocked track. */
export const clipCuts = (clips: VideoInsert[], limit: number, tracks?: VideoTracks | null): (TrimCut & { left: VideoInsert; right: VideoInsert })[] =>
  clips.flatMap((left) => {
    const track = insertTrack(left);
    if (tracks?.locked?.includes(track) || tracks?.hidden?.includes(track)) return [];
    const right = clipAfter(left, clips, limit);
    return right ? [{ track, at: right.start, left, right }] : [];
  });

/** V1's cuts that can be trimmed: two pieces in the MP4 that meet. */
export const v1Cuts = (pieces: V1Piece[]): (TrimCut & { left: V1Piece; right: V1Piece })[] =>
  pieces.flatMap((left, n) => {
    const right = pieces[n + 1];
    return right && !left.removed && !right.removed && Math.abs(right.start - left.end) < 1e-3 ? [{ track: 1, at: left.end, left, right }] : [];
  });

/** The cut nearest `t`; of two as near, the one on the higher track, which is the one seen. */
export const nearestCut = <T extends TrimCut>(cuts: T[], t: number): T | null =>
  [...cuts].sort((a, b) => Math.abs(a.at - t) - Math.abs(b.at - t) || b.track - a.track)[0] ?? null;

/** Two clips' cut trimmed by `d` on `side`: the clips after it, how far it went, and where the cut is then. */
export const trimClips = (clips: VideoInsert[], left: VideoInsert, right: VideoInsert, side: TrimSide, d: number): { clips: VideoInsert[]; by: number; at: number } => {
  const next = side === 'both' ? rollVideoInserts(left, right, d, clips) : rippleTrimVideoInsert(side === 'left' ? left : right, side === 'left' ? 'end' : 'start', d, clips);
  const a = next.find((c) => c.id === left.id)!;
  const b = next.find((c) => c.id === right.id)!;
  const by = side === 'right' ? (right.freeze ? insertLength(right) - insertLength(b) : (insertFrom(b) - insertFrom(right)) / insertSpeed(right)) : insertLength(a) - insertLength(left);
  return { clips: next, by, at: b.start };
};

/** The frames either side of two clips' cut once it is trimmed by `by`: the times in their own files. */
export const clipFrames = (left: VideoInsert, right: VideoInsert, side: TrimSide, by: number, limit: number, frame: number) => ({
  left: Math.max(0, insertFileTime(left, videoInsertEnd(left, limit)) + (side === 'right' || left.freeze ? 0 : by * insertSpeed(left)) - frame * insertSpeed(left)),
  right: insertFrom(right) + (side === 'left' || right.freeze ? 0 : by * insertSpeed(right)),
});

/** What V1's cut being trimmed on a side is as an edit of its edge. */
export const v1Edit = (left: V1Piece, right: V1Piece, side: TrimSide): EdgeEdit =>
  side === 'both' ? { kind: 'roll', at: left.start } : side === 'left' ? { kind: 'end', at: left.start, ripple: true } : { kind: 'start', at: right.start, ripple: true };

/** V1's cut trimmed by `d` on `side`: the edit, its result (null when it cannot move), how far, and where the cut is then. */
export const trimV1 = (pieces: V1Piece[], source: number, left: V1Piece, right: V1Piece, side: TrimSide, d: number): { edit: EdgeEdit; result: EdgeResult | null; by: number; at: number } => {
  const edit = v1Edit(left, right, side);
  const result = editEdge(pieces, source, edit, d);
  const by = result?.by ?? 0;
  return { edit, result, by, at: left.end + (side === 'right' ? 0 : by) };
};

/** J and L: the speed a trim runs at after a press, times a second; the same way again doubles it, up to four. */
export const nextRun = (now: number, dir: 1 | -1): number => (now !== 0 && Math.sign(now) === dir ? Math.max(-4, Math.min(4, now * 2)) : dir * 0.5);
