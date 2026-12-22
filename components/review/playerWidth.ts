/**
 * How wide Review's video column is (Mock A of docs/review-player-bigger-mocks.html,
 * 2026-12-22): as wide as the picture is at the column's full height, so an
 * upright video fills it from top to bottom with no black sides, and what it
 * does not need goes to the script.
 */

/** Kept under the picture for the line being said, so the picture never moves as lines change: two lines of each language. */
export const LINE_ROOM = 104;
/** The narrowest the player goes, by itself or dragged. */
export const PLAYER_MIN = 260;
/** Between the list and the player. */
const GAP = 16;
/** What the list keeps beside a player at its own width, and beside one dragged wider. */
const LIST_KEEPS = 620;
const LIST_KEEPS_DRAGGED = 540;

export const playerWidth = ({
  aspect,
  height,
  room,
  lineRoom = LINE_ROOM,
}: {
  /** The picture's width over its height. */
  aspect: number;
  /** The column's height. */
  height: number;
  /** The list and the player together. */
  room: number;
  /** Under the picture; 0 with the script lines off. */
  lineRoom?: number;
}): { width: number; max: number } => {
  // Past this width the picture would run out of height: more column would only be black sides.
  const full = Math.max(0, height - lineRoom) * aspect;
  const within = (share: number, listKeeps: number) =>
    Math.round(Math.max(PLAYER_MIN, Math.min(full, room * share, room - GAP - listKeeps)));
  return { width: within(0.49, LIST_KEEPS), max: within(0.56, LIST_KEEPS_DRAGGED) };
};
