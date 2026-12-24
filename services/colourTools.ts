/*
 * Colour pro (pack 7): curves, .cube LUTs and the sums the scopes run.
 *
 * Curves are points 0–1 per channel (and a master over all three), joined
 * by a monotone cubic (PCHIP), as ffmpeg's curves filter with interp=pchip
 * draws them; each channel's curve first, then the master (ffmpeg's order).
 *
 * A LUT is a .cube file's 3D table. The MP4 runs it exactly (ffmpeg lut3d,
 * tetrahedral). The preview's SVG filter cannot hold a 3D table, so it gets
 * a close stand-in: a 3 × 3 matrix and one curve per channel, fitted to the
 * table. The scopes use the table itself.
 */

import { keyPixel } from '../server/lib/pictureTools.js';
import { huePixel } from './hueCurves.ts';

/** A curve's points, x and y 0–1, in x order. */
export type CurvePoint = [number, number];
export interface GradeCurves {
  master: CurvePoint[];
  r: CurvePoint[];
  g: CurvePoint[];
  b: CurvePoint[];
}
export const CURVE_CHANNELS = ['master', 'r', 'g', 'b'] as const;
export type CurveChannel = (typeof CURVE_CHANNELS)[number];
export const STRAIGHT: CurvePoint[] = [
  [0, 0],
  [1, 1],
];
/** How many steps a curve is drawn with in the preview's table (and the scopes). */
export const TABLE_STEPS = 64;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const r4 = (v: number) => Math.round(v * 10000) / 10000;

/** A curve made safe: 2–16 points in range, in x order, one per x; straight with none. */
export const cleanCurve = (raw: unknown): CurvePoint[] => {
  if (!Array.isArray(raw)) return STRAIGHT;
  const pts = raw
    .filter((p): p is CurvePoint => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]))
    .map(([x, y]) => [r4(clamp01(x)), r4(clamp01(y))] as CurvePoint)
    .sort((a, b) => a[0] - b[0])
    .filter((p, n, all) => n === 0 || p[0] - all[n - 1][0] > 0.004)
    .slice(0, 16);
  return pts.length >= 2 ? pts : STRAIGHT;
};
export const isStraight = (pts: CurvePoint[] | undefined) => !pts || (pts.length === 2 && pts[0][0] === 0 && pts[0][1] === 0 && pts[1][0] === 1 && pts[1][1] === 1);
export const cleanCurves = (raw: unknown): GradeCurves | undefined => {
  if (!raw || typeof raw !== 'object') return undefined;
  const c = raw as Partial<Record<CurveChannel, unknown>>;
  const out: GradeCurves = { master: cleanCurve(c.master), r: cleanCurve(c.r), g: cleanCurve(c.g), b: cleanCurve(c.b) };
  return CURVE_CHANNELS.every((k) => isStraight(out[k])) ? undefined : out;
};

/**
 * The curve through `pts` as a function: monotone cubic (Fritsch–Carlson,
 * as ffmpeg's pchip), held flat before the first point and after the last.
 */
export const curveFn = (pts: CurvePoint[]): ((x: number) => number) => {
  const n = pts.length;
  if (n < 2) return (x) => x;
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const h = xs.slice(1).map((x, i) => x - xs[i]);
  const d = h.map((hi, i) => (ys[i + 1] - ys[i]) / hi);
  const m = new Array<number>(n).fill(0);
  if (n === 2) m[0] = m[1] = d[0];
  else {
    for (let i = 1; i < n - 1; i++) {
      if (d[i - 1] * d[i] <= 0) m[i] = 0;
      else {
        const w1 = 2 * h[i] + h[i - 1];
        const w2 = h[i] + 2 * h[i - 1];
        m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]);
      }
    }
    // Ends: the shape-keeping three-point formula.
    const end = (h0: number, h1: number, d0: number, d1: number) => {
      const v = ((2 * h0 + h1) * d0 - h0 * d1) / (h0 + h1);
      if (Math.sign(v) !== Math.sign(d0)) return 0;
      if (Math.sign(d0) !== Math.sign(d1) && Math.abs(v) > Math.abs(3 * d0)) return 3 * d0;
      return v;
    };
    m[0] = end(h[0], h[1], d[0], d[1]);
    m[n - 1] = end(h[n - 2], h[n - 3], d[n - 2], d[n - 3]);
  }
  return (x: number) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    while (i < n - 2 && x > xs[i + 1]) i++;
    const t = (x - xs[i]) / h[i];
    const t2 = t * t;
    const t3 = t2 * t;
    return clamp01((2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h[i] * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h[i] * m[i + 1]);
  };
};

/** The curves at `strength` (0–1): each point drawn that share of the way from the straight line. */
export const curvesAt = (c: GradeCurves, strength: number): GradeCurves => {
  const s = clamp01(strength);
  const at = (pts: CurvePoint[]) => pts.map(([x, y]) => [x, r4(x + s * (y - x))] as CurvePoint);
  return { master: at(c.master), r: at(c.r), g: at(c.g), b: at(c.b) };
};

/** Each channel's curve then the master, as one table per channel of `steps` + 1 values (the preview's feFuncX table). */
export const curveTables = (c: GradeCurves, steps = TABLE_STEPS) => {
  const master = curveFn(c.master);
  const table = (pts: CurvePoint[]) => {
    const f = curveFn(pts);
    return Array.from({ length: steps + 1 }, (_, i) => r4(master(f(i / steps))));
  };
  return { r: table(c.r), g: table(c.g), b: table(c.b) };
};

/** ffmpeg's curves points: "0/0 0.5/0.6 1/1". */
export const ffmpegPoints = (pts: CurvePoint[]) => pts.map(([x, y]) => `${r4(x)}/${r4(y)}`).join(' ');

// ---- LUTs ----

/** A .cube table: `size` steps a side, RGB triples with red changing fastest. */
export interface CubeLut {
  name: string;
  size: number;
  data: Float32Array;
}

/** A .cube file read; throws with a plain reason when it isn't one Dhvani can use. */
export const parseCube = (text: string, name = 'LUT'): CubeLut => {
  let size = 0;
  let min = [0, 0, 0];
  let max = [1, 1, 1];
  const values: number[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const [key, ...rest] = line.split(/\s+/);
    const upper = key.toUpperCase();
    if (upper === 'LUT_3D_SIZE') size = Number(rest[0]);
    else if (upper === 'LUT_1D_SIZE') throw new Error('This is a 1D LUT: Dhvani takes 3D .cube LUTs.');
    else if (upper === 'DOMAIN_MIN') min = rest.slice(0, 3).map(Number);
    else if (upper === 'DOMAIN_MAX') max = rest.slice(0, 3).map(Number);
    else if (upper === 'TITLE' || upper === 'LUT_3D_INPUT_RANGE') continue;
    else if (/^[-+.\d]/.test(key)) {
      const nums = [key, ...rest].slice(0, 3).map(Number);
      if (nums.length === 3 && nums.every(Number.isFinite)) values.push(...nums);
    }
  }
  if (!(size >= 2 && size <= 65)) throw new Error('No LUT_3D_SIZE (2–65) in this file.');
  if (values.length !== size * size * size * 3) throw new Error(`The table has ${values.length / 3} entries; a ${size}³ LUT needs ${size ** 3}.`);
  if (min.some((v) => v !== 0) || max.some((v) => v !== 1)) {
    // Another input range: kept as given (the table still maps its own steps), noted by the caller if it matters.
  }
  return { name, size, data: Float32Array.from(values, clamp01) };
};

/** A LUT as text a project can keep: 16-bit steps, base64. */
export const packLut = (lut: CubeLut): { name: string; size: number; data: string } => {
  const words = new Uint16Array(lut.data.length);
  for (let i = 0; i < words.length; i++) words[i] = Math.round(clamp01(lut.data[i]) * 65535);
  const bytes = new Uint8Array(words.buffer);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { name: lut.name, size: lut.size, data: btoa(bin) };
};
export const unpackLut = (packed: { name?: string; size: number; data: string }): CubeLut | null => {
  try {
    const bin = atob(packed.data);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const words = new Uint16Array(bytes.buffer);
    if (words.length !== packed.size ** 3 * 3) return null;
    return { name: packed.name ?? 'LUT', size: packed.size, data: Float32Array.from(words, (w) => w / 65535) };
  } catch {
    return null;
  }
};

/** The table blended with no change at `strength` (what the MP4 runs for a look below full strength). */
export const lutAt = (lut: CubeLut, strength: number): CubeLut => {
  const s = clamp01(strength);
  if (s >= 0.9999) return lut;
  const n = lut.size;
  const out = new Float32Array(lut.data.length);
  for (let b = 0; b < n; b++)
    for (let g = 0; g < n; g++)
      for (let r = 0; r < n; r++) {
        const i = ((b * n + g) * n + r) * 3;
        const id = [r, g, b].map((v) => v / (n - 1));
        for (let c = 0; c < 3; c++) out[i + c] = id[c] + s * (lut.data[i + c] - id[c]);
      }
  return { ...lut, data: out };
};

/** The table at a colour (trilinear between its steps). */
export const lutSample = (lut: CubeLut, r: number, g: number, b: number): [number, number, number] => {
  const n = lut.size;
  const f = (v: number) => clamp01(v) * (n - 1);
  const [x, y, z] = [f(r), f(g), f(b)];
  const [x0, y0, z0] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const [x1, y1, z1] = [Math.min(n - 1, x0 + 1), Math.min(n - 1, y0 + 1), Math.min(n - 1, z0 + 1)];
  const [dx, dy, dz] = [x - x0, y - y0, z - z0];
  const at = (i: number, j: number, k: number, c: number) => lut.data[((k * n + j) * n + i) * 3 + c];
  const out: [number, number, number] = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const c00 = at(x0, y0, z0, c) * (1 - dx) + at(x1, y0, z0, c) * dx;
    const c10 = at(x0, y1, z0, c) * (1 - dx) + at(x1, y1, z0, c) * dx;
    const c01 = at(x0, y0, z1, c) * (1 - dx) + at(x1, y0, z1, c) * dx;
    const c11 = at(x0, y1, z1, c) * (1 - dx) + at(x1, y1, z1, c) * dx;
    out[c] = (c00 * (1 - dy) + c10 * dy) * (1 - dz) + (c01 * (1 - dy) + c11 * dy) * dz;
  }
  return out;
};

/**
 * The preview's stand-in for a LUT: a matrix M then one table per channel T,
 * so out ≈ T(M · in). T is the table along the grey axis; M is fitted, by
 * least squares over the table, to T⁻¹(LUT(in)).
 */
export const lutApprox = (lut: CubeLut, steps = TABLE_STEPS): { matrix: number[]; tables: { r: number[]; g: number[]; b: number[] } } => {
  const grey = Array.from({ length: steps + 1 }, (_, i) => lutSample(lut, i / steps, i / steps, i / steps));
  const tables = { r: grey.map((v) => r4(v[0])), g: grey.map((v) => r4(v[1])), b: grey.map((v) => r4(v[2])) };
  // T⁻¹ per channel: the input whose grey-axis output is y (the table made rising first).
  const inverse = (table: number[]) => {
    const rising = table.map((v, i) => Math.max(v, ...table.slice(0, i)));
    return (y: number) => {
      if (y <= rising[0]) return 0;
      for (let i = 1; i < rising.length; i++) if (y <= rising[i]) return (i - 1 + (y - rising[i - 1]) / Math.max(1e-6, rising[i] - rising[i - 1])) / steps;
      return 1;
    };
  };
  const inv = [inverse(tables.r), inverse(tables.g), inverse(tables.b)];
  // Least squares: for each output channel c, M_c · in ≈ T_c⁻¹(LUT(in)_c), over a 9³ grid.
  const N = 9;
  const ata = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  const atb = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  for (let bi = 0; bi < N; bi++)
    for (let gi = 0; gi < N; gi++)
      for (let ri = 0; ri < N; ri++) {
        const v = [ri / (N - 1), gi / (N - 1), bi / (N - 1)];
        const out = lutSample(lut, v[0], v[1], v[2]);
        for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) ata[i * 3 + j] += v[i] * v[j];
        for (let c = 0; c < 3; c++) {
          const want = inv[c](out[c]);
          for (let i = 0; i < 3; i++) atb[c][i] += v[i] * want;
        }
      }
  const solve = (a: number[], b: number[]) => {
    const det = a[0] * (a[4] * a[8] - a[5] * a[7]) - a[1] * (a[3] * a[8] - a[5] * a[6]) + a[2] * (a[3] * a[7] - a[4] * a[6]);
    if (Math.abs(det) < 1e-9) return null;
    const inv3 = [
      (a[4] * a[8] - a[5] * a[7]) / det, (a[2] * a[7] - a[1] * a[8]) / det, (a[1] * a[5] - a[2] * a[4]) / det,
      (a[5] * a[6] - a[3] * a[8]) / det, (a[0] * a[8] - a[2] * a[6]) / det, (a[2] * a[3] - a[0] * a[5]) / det,
      (a[3] * a[7] - a[4] * a[6]) / det, (a[1] * a[6] - a[0] * a[7]) / det, (a[0] * a[4] - a[1] * a[3]) / det,
    ];
    return [0, 1, 2].map((r) => inv3[r * 3] * b[0] + inv3[r * 3 + 1] * b[1] + inv3[r * 3 + 2] * b[2]);
  };
  const rows = atb.map((b) => solve(ata, b));
  const matrix = rows.every(Boolean) ? (rows as number[][]).flat().map(r4) : [1, 0, 0, 0, 1, 0, 0, 0, 1];
  return { matrix, tables };
};

/** A .cube file's text (red fastest), for ffmpeg's lut3d. */
export const cubeText = (lut: CubeLut) => {
  const lines = [`TITLE "${lut.name.replace(/"/g, '')}"`, `LUT_3D_SIZE ${lut.size}`];
  for (let i = 0; i < lut.data.length; i += 3) lines.push(`${lut.data[i].toFixed(6)} ${lut.data[i + 1].toFixed(6)} ${lut.data[i + 2].toFixed(6)}`);
  return `${lines.join('\n')}\n`;
};

/** The sums of one look as a function on a pixel (0–1 RGB): what the MP4 runs, for the scopes. */
export const lookPixel = (math: {
  matrix: number[];
  slope: number[];
  intercept: number[];
  gamma: number[];
  curves?: GradeCurves;
  lut?: { name: string; size: number; data: string; strength: number };
  hues?: number[];
  key?: { masks: number[][]; matrix: number[] };
}): ((r: number, g: number, b: number) => [number, number, number]) => {
  const table = math.lut ? unpackLut(math.lut) : null;
  const lut = table ? lutAt(table, math.lut!.strength) : null;
  const curve = math.curves ? curveTables(math.curves, 255) : null;
  const m = math.matrix;
  return (r0, g0, b0) => {
    let [r, g, b] = lut ? lutSample(lut, r0, g0, b0) : [r0, g0, b0];
    const x = [m[0] * r + m[1] * g + m[2] * b, m[3] * r + m[4] * g + m[5] * b, m[6] * r + m[7] * g + m[8] * b];
    const out = x.map((v, c) => {
      let y = clamp01(v * math.slope[c] + math.intercept[c]);
      if (Math.abs(math.gamma[c] - 1) > 1e-4) y = Math.pow(y, math.gamma[c]);
      return y;
    });
    if (curve) {
      const at = (t: number[], v: number) => t[Math.round(clamp01(v) * 255)];
      [r, g, b] = [at(curve.r, out[0]), at(curve.g, out[1]), at(curve.b, out[2])];
    } else [r, g, b] = out;
    if (math.hues) [r, g, b] = huePixel(math.hues, r, g, b);
    return math.key ? (keyPixel(math.key, r, g, b) as [number, number, number]) : [r, g, b];
  };
};

/* ---------- colour wheels ---------- */

/** Hue (0–360) and saturation (0–1) of a colour: where the puck sits. */
export const wheelPlace = (hex: string): { hue: number; sat: number } => {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255);
  const max = Math.max(r, g, b);
  const span = max - Math.min(r, g, b);
  if (!Number.isFinite(n) || max === 0 || span === 0) return { hue: 0, sat: 0 };
  const hue = max === r ? ((g - b) / span) % 6 : max === g ? (b - r) / span + 2 : (r - g) / span + 4;
  return { hue: (hue * 60 + 360) % 360, sat: span / max };
};
/** The full-bright colour at a hue and saturation, as #rrggbb. */
export const wheelColor = (hue: number, sat: number): string => {
  const s = Math.min(1, Math.max(0, sat));
  const channel = (n: number) => {
    const k = (n + hue / 60) % 6;
    return Math.round((1 - s * Math.max(0, Math.min(k, 4 - k, 1))) * 255)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${channel(5)}${channel(3)}${channel(1)}`;
};
