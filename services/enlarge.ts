/*
 * Enlarge: a picture made twice as large with its fine detail drawn in, a
 * piece at a time (services/enlargeRun.ts runs the model). Sums only.
 */

import { passSize } from '../server/lib/passSize.js';

/** The largest piece the model is given: past this its time grows faster than the picture. */
export const PIECE = 256;
/** How much neighbouring pieces share, so no seam is seen. */
export const SHARED = 16;
/** Seconds of work a pixel of the small picture is, on a usual graphics card; only for the first guess of the time. */
export const COST = 1.35e-5;

/** One way across, cut in pieces of one size (a multiple of 8, as the model wants) that share a little: where each starts, and that size. */
export const cutIn = (size: number, most = PIECE, shared = SHARED): { at: number[]; size: number } => {
  const count = Math.max(1, Math.ceil((size - shared) / (most - shared)));
  const piece = Math.min(most, Math.ceil((size + (count - 1) * shared) / count / 8) * 8);
  if (count === 1) return { at: [0], size: Math.max(8, Math.ceil(size / 8) * 8) };
  return { at: Array.from({ length: count }, (_, n) => Math.round((n * (size - piece)) / (count - 1))), size: piece };
};

/** How much a place of a piece counts against its neighbour's: all in the middle, less and less over what they share. */
export const say = (x: number, size: number, first: boolean, last: boolean, shared = SHARED): number =>
  Math.min(first ? 1 : (x + 0.5) / shared, last ? 1 : (size - x - 0.5) / shared, 1);

/** Pixels (r, g, b, a) of a piece at x, y as the model takes them; past the picture's edge, the edge goes on. */
export const pieceOf = (data: Uint8ClampedArray, w: number, h: number, x: number, y: number, pw: number, ph: number): Float32Array => {
  const out = new Float32Array(3 * pw * ph);
  for (let j = 0; j < ph; j++)
    for (let i = 0; i < pw; i++) {
      const at = (Math.min(h - 1, y + j) * w + Math.min(w - 1, x + i)) * 4;
      for (let c = 0; c < 3; c++) out[(c * ph + j) * pw + i] = data[at + c] / 255;
    }
  return out;
};

/** Adds a made piece (twice the size, 0 to 1) into the sum of all of them. `sum` holds r, g, b and the say of each pixel. */
export const addPiece = (sum: Float32Array, W: number, H: number, made: Float32Array, x: number, y: number, pw: number, ph: number, small: { w: number; h: number }) => {
  const [mw, mh] = [pw * 2, ph * 2];
  for (let j = 0; j < mh; j++) {
    const Y = y * 2 + j;
    if (Y >= H) break;
    const sy = say(j, mh, y === 0, y + ph >= small.h, SHARED * 2);
    for (let i = 0; i < mw; i++) {
      const X = x * 2 + i;
      if (X >= W) break;
      const k = sy * say(i, mw, x === 0, x + pw >= small.w, SHARED * 2);
      const at = (Y * W + X) * 4;
      for (let c = 0; c < 3; c++) sum[at + c] += made[(c * mh + j) * mw + i] * 255 * k;
      sum[at + 3] += k;
    }
  }
};

const BLOCK = 16;
/**
 * The made picture put in place of the plainly enlarged one in `data`, keeping
 * that one's colours: the two may differ in fine detail, never in how light or
 * what colour a part is (the page and the MP4 do not read a file quite alike).
 */
export const keepColours = (data: Uint8ClampedArray, sum: Float32Array, W: number, H: number) => {
  const [bw, bh] = [Math.ceil(W / BLOCK), Math.ceil(H / BLOCK)];
  const off = new Float32Array(bw * bh * 3);
  const count = new Float32Array(bw * bh);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const at = (y * W + x) * 4;
      const b = Math.floor(y / BLOCK) * bw + Math.floor(x / BLOCK);
      count[b]++;
      for (let c = 0; c < 3; c++) {
        sum[at + c] = Math.min(255, Math.max(0, sum[at + c] / (sum[at + 3] || 1)));
        off[b * 3 + c] += data[at + c] - sum[at + c];
      }
    }
  for (let b = 0; b < count.length; b++) for (let c = 0; c < 3; c++) off[b * 3 + c] /= count[b] || 1;
  for (let y = 0; y < H; y++) {
    const gy = Math.min(bh - 1, Math.max(0, (y + 0.5) / BLOCK - 0.5));
    const j = Math.min(Math.max(0, bh - 2), Math.floor(gy));
    const j1 = Math.min(bh - 1, j + 1);
    const fy = gy - j;
    for (let x = 0; x < W; x++) {
      const gx = Math.min(bw - 1, Math.max(0, (x + 0.5) / BLOCK - 0.5));
      const i = Math.min(Math.max(0, bw - 2), Math.floor(gx));
      const i1 = Math.min(bw - 1, i + 1);
      const fx = gx - i;
      const at = (y * W + x) * 4;
      for (let c = 0; c < 3; c++) {
        const top = off[(j * bw + i) * 3 + c] * (1 - fx) + off[(j * bw + i1) * 3 + c] * fx;
        const low = off[(j1 * bw + i) * 3 + c] * (1 - fx) + off[(j1 * bw + i1) * 3 + c] * fx;
        data[at + c] = sum[at + c] + top * (1 - fy) + low * fy;
      }
    }
  }
};

/** "About 6 min", "about 40 s". */
export const saidTime = (seconds: number): string => (seconds < 50 ? `about ${Math.max(5, Math.round(seconds / 5) * 5)} s` : seconds < 5400 ? `about ${Math.max(1, Math.round(seconds / 60))} min` : `about ${Math.round(seconds / 3600)} hours`);

/** What a stretch of a video comes to: twice as large, but no more than 3,840 pixels long, which is the most its frames can be drawn on at; null when that is hardly larger. */
export const largerSize = (w: number, h: number): { width: number; height: number } | null => {
  const to = passSize({ width: w * 2, height: h * 2 });
  return to.width / w >= 1.2 ? to : null;
};
