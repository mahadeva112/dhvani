import { centreAt, cropOrigin, cropSize, type VideoFrame } from './videoFrame.ts';
import type { ClipKeys, ClipTransform } from './videoEdit.ts';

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

/**
 * The move that lays a clip with V1's own picture exactly where V1 lies, from
 * `start` to `end` of the timeline: one that stays, or keyframes (on the
 * clip's clock, from its start) where the Frame's window or V1 itself moves.
 */
export const asV1Lies = (video: Size, frame: VideoFrame, aspect: number, moveAt: (t: number) => Move, start: number, end: number): { transform: Move; keys?: ClipKeys } => {
  const at = (t: number): Move => {
    const lay = layV1(video, frame, moveAt(t), t);
    const r5 = (v: number) => Math.round(v * 1e5) / 1e5;
    return { zoom: r5(lay.h / Math.min(1, aspect / (video.width / video.height))), x: r5(lay.x - 0.5), y: r5(lay.y - 0.5), rotation: r5(lay.r) };
  };
  const names = ['zoom', 'x', 'y', 'rotation'] as const;
  const steps = Math.min(400, Math.max(1, Math.ceil((end - start) / 0.1)));
  const seen = Array.from({ length: steps + 1 }, (_, n) => ({ t: ((end - start) * n) / steps, move: at(start + ((end - start) * n) / steps) }));
  const keys: ClipKeys = {};
  for (const name of names) {
    if (seen.every((s) => Math.abs(s.move[name] - seen[0].move[name]) < 1e-4)) continue;
    // Only where it bends: a straight stretch is its two ends.
    const list = seen.filter((s, n) => n === 0 || n === steps || Math.abs(seen[n - 1].move[name] + seen[n + 1].move[name] - 2 * s.move[name]) > 1e-5);
    keys[name] = list.map((s) => ({ t: Math.round(s.t * 1000) / 1000, v: s.move[name] }));
  }
  return { transform: seen[0].move, ...(Object.keys(keys).length && { keys }) };
};

/** A few letters that change when any of `parts` does: whether a path still fits how the picture lies. */
export const viewKey = (...parts: unknown[]): string => {
  let h = 5381;
  for (const c of JSON.stringify(parts) ?? '') h = (Math.imul(h, 33) ^ c.charCodeAt(0)) >>> 0;
  return h.toString(36);
};
