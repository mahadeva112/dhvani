/**
 * How wide Export subtitles' player column is (Mock B of
 * docs/export-subtitles-earlier-mocks.html, 2026-12-23): as wide as the
 * picture is at the height it has, so a reel's column is narrow and the
 * subtitles get what it does not need.
 */

/** The narrowest: the shape switch still fits on one line. */
export const PREVIEW_MIN = 380;
/** The widest: past this a landscape picture would take room the words use. */
export const PREVIEW_MAX = 600;
/** What the subtitle list keeps: its times, counts and buttons, and a line of words. */
export const LIST_KEEPS = 500;

export const subtitlePreviewWidth = ({
  aspect,
  height,
  padding,
  room,
}: {
  /** The picture's width over its height. */
  aspect: number;
  /** The height the picture has. */
  height: number;
  /** Beside the picture, both sides together. */
  padding: number;
  /** The list and the player together. */
  room: number;
}) => Math.round(Math.max(PREVIEW_MIN, Math.min(Math.max(0, height) * aspect + padding, PREVIEW_MAX, room - LIST_KEEPS)));
