import { STRAIGHT, cleanCurve, type CurvePoint } from './colourTools.ts';
import type { LookGrade } from './videoLooks.ts';

/*
 * Auto balance and Match a shot: both read a frame, small, and set the
 * ordinary Colour settings (temperature, tint, contrast and offset; or the
 * three colour curves and saturation), which stay the user's to change.
 */

/** A frame's pixels, 0–255 RGBA, as a canvas gives them. */
export type FramePixels = Uint8ClampedArray | Uint8Array | number[];

const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const within = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The value `share` of the way up a list. */
const at = (sorted: ArrayLike<number>, share: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(share * (sorted.length - 1))))];

/** The balance the Colour look's temperature and tint give (videoLooks.ts gradeMath). */
const balance = (t: number, u: number) => [1 + 0.12 * t + 0.05 * u, 1 - 0.1 * u, 1 - 0.12 * t + 0.05 * u];
const PIVOT = 0.435;

/** Settings that make the frame's near-greys grey and its darks and lights reach the ends; null for a frame with nothing to go by (black). */
export const autoBalance = (px: FramePixels): Pick<LookGrade, 'temperature' | 'tint' | 'contrast'> & { offset: number } | null => {
  const all: [number, number, number, number][] = [];
  for (let i = 0; i + 3 < px.length; i += 4) {
    const [r, g, b] = [px[i] / 255, px[i + 1] / 255, px[i + 2] / 255];
    all.push([r, g, b, luma(r, g, b)]);
  }
  // What should be grey: not deep shadow, not blown out, and not strongly coloured; the least coloured third of the frame.
  const seen = all.filter(([r, g, b, y]) => y > 0.12 && Math.max(r, g, b) < 0.985);
  if (seen.length < 20) return null;
  const colour = ([r, g, b]: number[]) => (Math.max(r, g, b) - Math.min(r, g, b)) / Math.max(r, g, b);
  const greys = [...seen].sort((a, b) => colour(a) - colour(b)).slice(0, Math.max(20, Math.round(seen.length / 3)));
  const mean = [0, 1, 2].map((c) => greys.reduce((s, p) => s + p[c], 0) / greys.length);
  let best = { t: 0, u: 0, off: Infinity };
  for (let t = -100; t <= 100; t += 2)
    for (let u = -100; u <= 100; u += 2) {
      const k = balance(t / 100, u / 100);
      const [r, g, b] = mean.map((v, c) => v * k[c]);
      const m = (r + g + b) / 3;
      // A small pull to no change, so a frame that is grey already stays as it is.
      const off = (r - m) ** 2 + (g - m) ** 2 + (b - m) ** 2 + 1e-9 * (t * t + u * u);
      if (off < best.off) best = { t, u, off };
    }
  const k = balance(best.t / 100, best.u / 100);
  const ys = Float32Array.from(all, ([r, g, b]) => luma(r * k[0], g * k[1], b * k[2])).sort();
  const low = at(ys, 0.01);
  const high = at(ys, 0.99);
  const contrast = Math.round(within(0.92 / Math.max(0.3, high - low), 0.85, 1.35) * 100) / 100;
  const offset = Math.round(within(0.95 - (contrast * (high - PIVOT) + PIVOT), -0.1, 0.1) * 100) / 100;
  return { temperature: best.t, tint: best.u, contrast, offset };
};

const SHARES = [0.02, 0.2, 0.5, 0.8, 0.98];

/** Curves and saturation that bring one frame's colours to another's: each channel's levels moved to where the other's lie. */
export const matchFrames = (from: FramePixels, to: FramePixels): Pick<LookGrade, 'curves' | 'saturation'> => {
  const levels = (px: FramePixels) =>
    [0, 1, 2].map((c) => {
      const v = new Float32Array(Math.floor(px.length / 4));
      for (let i = 0; i < v.length; i++) v[i] = px[i * 4 + c] / 255;
      return v.sort();
    });
  const a = levels(from);
  const b = levels(to);
  const curve = (c: number): CurvePoint[] => {
    const pts: CurvePoint[] = [];
    for (const s of SHARES) {
      const x = at(a[c], s);
      const y = at(b[c], s);
      const last = pts[pts.length - 1];
      if (x < 0.02 || x > 0.98) continue;
      if (last && x - last[0] < 0.04) continue;
      // Never folded or stretched past use: a step between 0.3 and 3 times as steep as no change.
      const lo = last ? last[1] + 0.3 * (x - last[0]) : 0;
      const hi = last ? last[1] + 3 * (x - last[0]) : 1;
      pts.push([x, within(y, lo, Math.min(1, hi))]);
    }
    if (!pts.length) return STRAIGHT;
    const first = pts[0];
    const end = pts[pts.length - 1];
    return cleanCurve([[0, within(first[1] - first[0], 0, 0.25)], ...pts, [1, within(end[1] + (1 - end[0]), 0.6, 1)]]);
  };
  const curves = { master: STRAIGHT, r: curve(0), g: curve(1), b: curve(2) };
  // How coloured each frame is, after the curves have done their part, roughly: the ratio of their mean colourfulness.
  const vivid = (px: FramePixels, k?: (c: number, v: number) => number) => {
    let sum = 0;
    let n = 0;
    for (let i = 0; i + 3 < px.length; i += 16) {
      const p = [0, 1, 2].map((c) => (k ? k(c, px[i + c] / 255) : px[i + c] / 255));
      sum += Math.max(...p) - Math.min(...p);
      n++;
    }
    return n ? sum / n : 0;
  };
  const line = (pts: CurvePoint[], x: number) => {
    for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) return pts[i - 1][1] + ((pts[i][1] - pts[i - 1][1]) * (x - pts[i - 1][0])) / Math.max(1e-6, pts[i][0] - pts[i - 1][0]);
    return pts[pts.length - 1][1];
  };
  const tables = [curves.r, curves.g, curves.b];
  const now = vivid(from, (c, v) => line(tables[c], v));
  const saturation = now > 0.01 ? Math.round(within(vivid(to) / now, 0.6, 1.5) * 100) / 100 : 1;
  return { curves, saturation };
};
