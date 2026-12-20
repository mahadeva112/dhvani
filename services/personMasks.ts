/*
 * The person's cut of each frame, kept by frame number (no browser parts,
 * so it can be tested): the preview and the MP4 draw the same kept cuts.
 */

/** How sure the model is that each pixel is a person, 0–255, row by row, over the video's whole frame. */
export interface PersonMask {
  width: number;
  height: number;
  data: Uint8Array;
}

/** How much of the frame is a person, 0–1. */
export const personShare = (mask: PersonMask) => {
  let n = 0;
  for (let i = 0; i < mask.data.length; i++) if (mask.data[i] > 127) n++;
  return n / Math.max(1, mask.data.length);
};

/** A person is in the frame when at least this much of it is them. */
export const PERSON_SEEN = 0.015;

/** The usual frame rates a measured one is snapped to. */
const USUAL_FPS = [23.976, 24, 25, 29.97, 30, 48, 50, 59.94, 60];

/**
 * A video's frames per second from the times between frames it showed (s):
 * their median, snapped to the nearest usual rate when within 0.5 %. The
 * nearest, not the first close one: 24 is not 23.976, and that 0.1 % puts
 * the cut a frame behind the picture every 40 s of video. `fallback` when
 * there are too few steps to tell.
 */
export const fpsFromSteps = (steps: number[], fallback = 30): number => {
  const ok = steps.filter((d) => d > 0.004 && d < 0.2).sort((a, b) => a - b);
  if (ok.length < 4) return fallback;
  const fps = 1 / ok[Math.floor(ok.length / 2)];
  let best = USUAL_FPS[0];
  for (const r of USUAL_FPS) if (Math.abs(r - fps) < Math.abs(best - fps)) best = r;
  return Math.abs(best - fps) / best < 0.005 ? best : Math.round(fps * 1000) / 1000;
};

/** Which frame of a video at `fps` shows at `t` (a seek's time, or a shown frame's own time). */
export const frameAt = (t: number, fps: number) => Math.max(0, Math.floor(t * fps + 0.27));
/** The time to seek to for frame `n`: its middle, so that frame shows. */
export const frameTime = (n: number, fps: number) => (n + 0.5) / fps;

/**
 * How much each neighbouring frame (by distance, before and after) adds to a
 * frame's cut: edges move a little less from frame to frame, so they do not
 * flicker. A neighbour counts for less at every pixel where it disagrees with
 * the frame (the person moved there), so a fast hand is not smeared.
 */
const NEIGHBOURS: readonly [number, number][] = [
  [-2, 0.15],
  [-1, 0.4],
  [1, 0.4],
  [2, 0.15],
];

/** Box blur of a width × height float image: the mean over a (2r+1) square, edges using what is inside. */
const boxMean = (src: Float32Array, width: number, height: number, r: number): Float32Array => {
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    let sum = 0;
    for (let x = 0; x <= Math.min(r, width - 1); x++) sum += src[row + x];
    for (let x = 0; x < width; x++) {
      const lo = Math.max(0, x - r);
      const hi = Math.min(width - 1, x + r);
      tmp[row + x] = sum / (hi - lo + 1);
      if (x + r + 1 < width) sum += src[row + x + r + 1];
      if (x - r >= 0) sum -= src[row + x - r];
    }
  }
  for (let x = 0; x < width; x++) {
    let sum = 0;
    for (let y = 0; y <= Math.min(r, height - 1); y++) sum += tmp[y * width + x];
    for (let y = 0; y < height; y++) {
      const lo = Math.max(0, y - r);
      const hi = Math.min(height - 1, y + r);
      out[y * width + x] = sum / (hi - lo + 1);
      if (y + r + 1 < height) sum += tmp[(y + r + 1) * width + x];
      if (y - r >= 0) sum -= tmp[(y - r) * width + x];
    }
  }
  return out;
};

/**
 * Snaps a soft cut to the real edges of the picture (He's guided filter, with
 * the frame's own brightness as the guide): hair and shoulders follow what is
 * really there instead of the model's small, blurry guess. `guide` is the frame
 * at the cut's size, 0–1 per pixel; `mask` 0–255. Same size in and out.
 */
export const refineMask = (mask: PersonMask, guide: Float32Array, radius: number, eps: number): PersonMask => {
  const { width, height } = mask;
  const n = width * height;
  const p = new Float32Array(n);
  for (let i = 0; i < n; i++) p[i] = mask.data[i] / 255;
  const meanI = boxMean(guide, width, height, radius);
  const meanP = boxMean(p, width, height, radius);
  const ii = new Float32Array(n);
  const ip = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    ii[i] = guide[i] * guide[i];
    ip[i] = guide[i] * p[i];
  }
  const corrI = boxMean(ii, width, height, radius);
  const corrIP = boxMean(ip, width, height, radius);
  const a = new Float32Array(n);
  const b = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const varI = corrI[i] - meanI[i] * meanI[i];
    const cov = corrIP[i] - meanI[i] * meanP[i];
    a[i] = cov / (varI + eps);
    b[i] = meanP[i] - a[i] * meanI[i];
  }
  const meanA = boxMean(a, width, height, radius);
  const meanB = boxMean(b, width, height, radius);
  const data = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const q = meanA[i] * guide[i] + meanB[i];
    data[i] = q <= 0 ? 0 : q >= 1 ? 255 : Math.round(q * 255);
  }
  return { width, height, data };
};

/** A mask stretched to `width` × `height` (bilinear), for the guided filter to work at the picture's own detail. */
export const resizeMask = (mask: PersonMask, width: number, height: number): PersonMask => {
  if (mask.width === width && mask.height === height) return mask;
  const data = new Uint8Array(width * height);
  const sx = mask.width / width;
  const sy = mask.height / height;
  for (let y = 0; y < height; y++) {
    const fy = Math.max(0, Math.min(mask.height - 1, (y + 0.5) * sy - 0.5));
    const y0 = Math.floor(fy);
    const y1 = Math.min(mask.height - 1, y0 + 1);
    const ty = fy - y0;
    for (let x = 0; x < width; x++) {
      const fx = Math.max(0, Math.min(mask.width - 1, (x + 0.5) * sx - 0.5));
      const x0 = Math.floor(fx);
      const x1 = Math.min(mask.width - 1, x0 + 1);
      const tx = fx - x0;
      const top = mask.data[y0 * mask.width + x0] * (1 - tx) + mask.data[y0 * mask.width + x1] * tx;
      const bottom = mask.data[y1 * mask.width + x0] * (1 - tx) + mask.data[y1 * mask.width + x1] * tx;
      data[y * width + x] = Math.round(top * (1 - ty) + bottom * ty);
    }
  }
  return { width, height, data };
};

/**
 * Every frame cut so far of one video, by frame number, so a frame is cut
 * once and then drawn from here as often as it shows. The preview and the
 * MP4 both draw `maskFor`: the frame's cut softened with the one before.
 */
export class MaskStore {
  private raw = new Map<number, PersonMask | null>();
  private soft = new Map<number, PersonMask | null>();
  readonly fps: number;
  /** At most this many frames kept (the least lately used go first): about 80 KB each. */
  readonly cap: number;
  constructor(fps: number, cap = 1200) {
    this.fps = fps;
    this.cap = cap;
  }
  get size() {
    return this.raw.size;
  }
  has(n: number) {
    return this.raw.has(n);
  }
  set(n: number, mask: PersonMask | null) {
    this.raw.delete(n);
    this.raw.set(n, mask);
    for (let d = -2; d <= 2; d++) this.soft.delete(n + d);
    while (this.raw.size > this.cap) {
      const oldest = this.raw.keys().next().value as number;
      this.raw.delete(oldest);
      for (let d = -2; d <= 2; d++) this.soft.delete(oldest + d);
    }
  }
  /** The cut to draw for frame `n` (null: nobody could be cut there), or undefined while it is not cut yet. */
  maskFor(n: number): PersonMask | null | undefined {
    if (this.soft.has(n)) return this.soft.get(n);
    const own = this.raw.get(n);
    if (own === undefined) return undefined;
    // Just used: kept longest.
    this.raw.delete(n);
    this.raw.set(n, own);
    let out = own;
    if (own) {
      const near = NEIGHBOURS.flatMap(([d, w]) => {
        const m = this.raw.get(n + d);
        return m && m.width === own.width && m.height === own.height ? [{ m, w }] : [];
      });
      if (near.length > 0) {
        const data = new Uint8Array(own.data.length);
        for (let i = 0; i < data.length; i++) {
          const v = own.data[i];
          let sum = v;
          let weight = 1;
          for (const { m, w } of near) {
            const x = m.data[i];
            const agree = 1 - Math.abs(x - v) / 255;
            const k = w * agree * agree;
            sum += x * k;
            weight += k;
          }
          data[i] = Math.round(sum / weight);
        }
        out = { width: own.width, height: own.height, data };
      }
    }
    // Only the last few softened ones are kept: they are quick to make again.
    if (this.soft.size >= 24) this.soft.delete(this.soft.keys().next().value as number);
    this.soft.set(n, out);
    return out;
  }
}
