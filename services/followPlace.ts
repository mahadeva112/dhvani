import { centreAt, cropOrigin, cropSize, type VideoFrame } from './videoFrame.ts';
import type { ClipTransform } from './videoEdit.ts';

/*
 * Where a video's own picture lies in the frame at a moment, so a thing found
 * in the video (services/followRun.ts) is known in the frame the texts are
 * laid on, and a box drawn on the frame is known in the video: V1 through the
 * Frame's window and its own size and place, or a clip on a track.
 */

/** A picture in the frame: its middle (0–1 across and down), its width and height in frame heights, its turn in degrees. */
export interface Lay {
  x: number;
  y: number;
  w: number;
  h: number;
  r: number;
}

const turned = (x: number, y: number, deg: number): [number, number] => {
  const a = (deg * Math.PI) / 180;
  return [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
};

/** A point of the picture (0–1) as the frame has it (0–1); `aspect` is the frame's width ÷ height. */
export const onFrame = (lay: Lay, aspect: number, u: number, v: number): { x: number; y: number } => {
  const [dx, dy] = turned((u - 0.5) * lay.w, (v - 0.5) * lay.h, lay.r);
  return { x: lay.x + dx / aspect, y: lay.y + dy };
};
/** A point of the frame as the picture has it. */
export const onPicture = (lay: Lay, aspect: number, x: number, y: number): { x: number; y: number } => {
  const [dx, dy] = turned((x - lay.x) * aspect, y - lay.y, -lay.r);
  return { x: 0.5 + dx / lay.w, y: 0.5 + dy / lay.h };
};

type Size = { width: number; height: number };
type Move = Pick<ClipTransform, 'zoom' | 'x' | 'y' | 'rotation'>;

/** V1 in the frame at `t`: the Frame's window over it, then moved, sized and turned about the frame's middle. */
export const layV1 = (video: Size, frame: VideoFrame, move: Move, t: number): Lay => {
  const win = frame.ratio === 'source' ? { left: 0, top: 0, ...video } : (() => {
    const size = cropSize(video, frame.ratio);
    return { ...size, ...cropOrigin(video, size, centreAt(frame, t)) };
  })();
  const aspect = win.width / win.height;
  const k = move.zoom / win.height;
  const [dx, dy] = turned((video.width / 2 - win.left - win.width / 2) * k, (video.height / 2 - win.top - win.height / 2) * k, move.rotation);
  return { x: 0.5 + move.x + dx / aspect, y: 0.5 + move.y + dy, w: video.width * k, h: video.height * k, r: move.rotation };
};

/** A clip in a frame of `aspect`: fitted whole into it, then sized, moved and turned. */
export const layClip = (clip: Size, aspect: number, move: Move): Lay => {
  const own = clip.width / clip.height;
  const h = Math.min(1, aspect / own) * move.zoom;
  return { x: 0.5 + move.x, y: 0.5 + move.y, w: h * own, h, r: move.rotation };
};

/** A few letters that change when any of `parts` does: whether a path still fits how the picture lies. */
export const viewKey = (...parts: unknown[]): string => {
  let h = 5381;
  for (const c of JSON.stringify(parts) ?? '') h = (Math.imul(h, 33) ^ c.charCodeAt(0)) >>> 0;
  return h.toString(36);
};
