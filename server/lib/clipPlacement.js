/**
 * Where a Video edit clip's picture lands in a frame: the server's copy of
 * services/videoEdit.ts `layerPlacement` (the preview draws the same with
 * CSS), used by the MP4 and the Resolve timeline. Fitted inside the frame,
 * the crop's shares cut off its own picture, scaled by `zoom` about the
 * fitted middle, turned `rotation` degrees clockwise, moved by `x`, `y`
 * shares of the frame.
 */

const finite = (v, fallback) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const within = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** The clip's settings with every field there and in range, as videoEdit.ts clamps them. */
export const clipLook = (clip = {}) => ({
  transform: {
    zoom: within(finite(clip.transform?.zoom, 1), 0.05, 8),
    x: within(finite(clip.transform?.x, 0), -2, 2),
    y: within(finite(clip.transform?.y, 0), -2, 2),
    rotation: within(finite(clip.transform?.rotation, 0), -360, 360),
    // Turned in depth (3D), degrees; left out when flat.
    ...(within(finite(clip.transform?.tiltX, 0), -80, 80) && { tiltX: within(finite(clip.transform?.tiltX, 0), -80, 80) }),
    ...(within(finite(clip.transform?.tiltY, 0), -80, 80) && { tiltY: within(finite(clip.transform?.tiltY, 0), -80, 80) }),
  },
  crop: {
    left: within(finite(clip.crop?.left, 0), 0, 0.45),
    right: within(finite(clip.crop?.right, 0), 0, 0.45),
    top: within(finite(clip.crop?.top, 0), 0, 0.45),
    bottom: within(finite(clip.crop?.bottom, 0), 0, 0.45),
  },
  opacity: within(finite(clip.opacity, 1), 0, 1),
});

/** A share `u` (0–1) of the way between two keyframes, as the first one's ease `e` shapes it. As services/videoEdit.ts easeShare. */
export const easeShare = (e, u) => {
  const p = Math.min(1, Math.max(0, u));
  switch (e) {
    case 'in':
      return p * p;
    case 'out':
      return 1 - (1 - p) * (1 - p);
    case 'inOut':
      return p * p * (3 - 2 * p);
    case 'hold':
      return 0;
    default:
      return p;
  }
};

/** The value at `t` between keyframes (as each one's ease says), held outside them; `fallback` with none. As services/videoEdit.ts keyValue. */
export const keyValue = (list, t, fallback) => {
  if (!list || list.length === 0) return fallback;
  if (t <= list[0].t) return list[0].v;
  const last = list[list.length - 1];
  if (t >= last.t) return last.v;
  for (let n = 1; n < list.length; n++) {
    const a = list[n - 1];
    const b = list[n];
    if (t < b.t) return b.t - a.t > 0 ? a.v + (b.v - a.v) * easeShare(a.e, (t - a.t) / (b.t - a.t)) : b.v;
  }
  return last.v;
};

/** Same numbers as videoEdit.ts `layerPlacement`: fitted size (w, h), the kept part's size after zoom, and its middle in frame pixels. */
export const layerPlacement = ({ transform, crop }, clipSize, frame) => {
  const fit = Math.min(frame.width / clipSize.width, frame.height / clipSize.height);
  const w = clipSize.width * fit;
  const h = clipSize.height * fit;
  const { zoom, x, y, rotation } = transform;
  const { left, right, top, bottom } = crop;
  const dx = ((left - right) / 2) * w * zoom;
  const dy = ((top - bottom) / 2) * h * zoom;
  const r = (rotation * Math.PI) / 180;
  return {
    w,
    h,
    keptWidth: w * (1 - left - right) * zoom,
    keptHeight: h * (1 - top - bottom) * zoom,
    centerX: frame.width / 2 + x * frame.width + dx * Math.cos(r) - dy * Math.sin(r),
    centerY: frame.height / 2 + y * frame.height + dx * Math.sin(r) + dy * Math.cos(r),
  };
};

/**
 * The part of the kept picture that can land inside the frame once turned,
 * in the kept picture's own pixels from its middle (u right, v down), with a
 * couple of pixels to spare; null when none of it does. Lets the MP4 scale
 * only what shows (a clip zoomed 8× is not drawn at 8× its size).
 */
export const visiblePart = (place, rotation, frame, spare = 2) => {
  const r = (rotation * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  const us = [];
  const vs = [];
  for (const [fx, fy] of [[0, 0], [frame.width, 0], [0, frame.height], [frame.width, frame.height]]) {
    const X = fx - place.centerX;
    const Y = fy - place.centerY;
    us.push(X * cos + Y * sin);
    vs.push(-X * sin + Y * cos);
  }
  const halfW = place.keptWidth / 2;
  const halfH = place.keptHeight / 2;
  const u0 = Math.max(-halfW, Math.min(...us) - spare);
  const u1 = Math.min(halfW, Math.max(...us) + spare);
  const v0 = Math.max(-halfH, Math.min(...vs) - spare);
  const v1 = Math.min(halfH, Math.max(...vs) + spare);
  if (!(u1 > u0 && v1 > v0)) return null;
  return { u0, u1, v0, v1 };
};
