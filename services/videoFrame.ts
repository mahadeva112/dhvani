/*
 * Video edit's Frame: the MP4 cut to another shape (9:16 for Reels and
 * Shorts, 1:1, 4:5) by keeping a window of the picture, and where that
 * window sits, held still or gliding between keyframes. Captions and texts
 * are placed on the window, so they stay inside it.
 */

export type FrameRatio = 'source' | '9:16' | '1:1' | '4:5';

export const FRAME_RATIOS: { id: FrameRatio; label: string; hint: string }[] = [
  { id: 'source', label: 'Original', hint: 'The video as it is' },
  { id: '9:16', label: '9:16', hint: 'Reels, Shorts, TikTok' },
  { id: '1:1', label: '1:1', hint: 'Square posts' },
  { id: '4:5', label: '4:5', hint: 'Instagram feed' },
];

/** Where the window's centre is at a moment, 0–1 across and down the picture. */
export interface FrameKey {
  t: number;
  x: number;
  y: number;
}

export interface VideoFrame {
  ratio: FrameRatio;
  /** The centre when there are no keyframes. */
  x: number;
  y: number;
  /** Keyframes in time order: the window glides between them and holds before the first and after the last. */
  keys: FrameKey[];
}

export const DEFAULT_FRAME: VideoFrame = { ratio: 'source', x: 0.5, y: 0.5, keys: [] };

const unit = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : fallback);

export const normalizeFrame = (raw: Partial<VideoFrame> | null | undefined): VideoFrame => {
  const r = raw || {};
  const ratio = FRAME_RATIOS.some((f) => f.id === r.ratio) ? (r.ratio as FrameRatio) : 'source';
  const keys = Array.isArray(r.keys)
    ? r.keys
        .filter((k) => k && typeof k.t === 'number' && Number.isFinite(k.t) && k.t >= 0)
        .map((k) => ({ t: Math.round(k.t * 1000) / 1000, x: unit(k.x, 0.5), y: unit(k.y, 0.5) }))
        .sort((a, b) => a.t - b.t)
    : [];
  return { ratio, x: unit(r.x, 0.5), y: unit(r.y, 0.5), keys };
};

/** The shape as width over height; null keeps the video's own. */
export const ratioValue = (ratio: FrameRatio): number | null =>
  ratio === '9:16' ? 9 / 16 : ratio === '1:1' ? 1 : ratio === '4:5' ? 4 / 5 : null;

/** The window kept from a `width` × `height` picture for a shape: as large as fits, even numbers. */
export const cropSize = (video: { width: number; height: number }, ratio: FrameRatio) => {
  const r = ratioValue(ratio);
  const even = (n: number) => Math.max(2, Math.floor(n / 2) * 2);
  if (!r) return { width: even(video.width), height: even(video.height) };
  if (r < video.width / video.height) return { width: even(video.height * r), height: even(video.height) };
  return { width: even(video.width), height: even(video.width / r) };
};

/** The window's centre at `t`: straight between keyframes, held before the first and after the last. */
export const centreAt = (frame: VideoFrame, t: number): { x: number; y: number } => {
  const keys = frame.keys;
  if (keys.length === 0) return { x: frame.x, y: frame.y };
  if (t <= keys[0].t) return { x: keys[0].x, y: keys[0].y };
  const last = keys[keys.length - 1];
  if (t >= last.t) return { x: last.x, y: last.y };
  for (let n = 0; n + 1 < keys.length; n++) {
    const a = keys[n];
    const b = keys[n + 1];
    if (t >= a.t && t <= b.t) {
      const k = b.t > a.t ? (t - a.t) / (b.t - a.t) : 0;
      return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
    }
  }
  return { x: last.x, y: last.y };
};

/** The window's top-left corner in pixels for a centre, kept inside the picture. */
export const cropOrigin = (video: { width: number; height: number }, crop: { width: number; height: number }, centre: { x: number; y: number }) => ({
  left: Math.round(Math.min(Math.max(centre.x * video.width - crop.width / 2, 0), video.width - crop.width)),
  top: Math.round(Math.min(Math.max(centre.y * video.height - crop.height / 2, 0), video.height - crop.height)),
});

/**
 * The window's corner over the kept stretch, for ffmpeg: one point at each
 * keyframe inside the trim and one at each end, times from the trim's start.
 * Straight lines between corners match straight lines between centres,
 * since each corner is already inside the picture.
 */
export const cropPath = (
  frame: VideoFrame,
  video: { width: number; height: number },
  crop: { width: number; height: number },
  trim: { start: number; end: number }
): { t: number; x: number; y: number }[] => {
  const times = [trim.start, ...frame.keys.map((k) => k.t).filter((t) => t > trim.start && t < trim.end), trim.end];
  return times.map((t) => {
    const { left, top } = cropOrigin(video, crop, centreAt(frame, t));
    return { t: Math.round((t - trim.start) * 1000) / 1000, x: left, y: top };
  });
};

/** Sets (or moves) the keyframe at `t`, within a frame's width of an existing one. */
export const setKeyAt = (frame: VideoFrame, t: number, centre: { x: number; y: number }): VideoFrame => {
  const near = frame.keys.findIndex((k) => Math.abs(k.t - t) < 0.04);
  const key = { t: Math.round(t * 1000) / 1000, x: unit(centre.x, 0.5), y: unit(centre.y, 0.5) };
  const keys = near >= 0 ? frame.keys.map((k, n) => (n === near ? { ...key, t: k.t } : k)) : [...frame.keys, key].sort((a, b) => a.t - b.t);
  return { ...frame, keys };
};
