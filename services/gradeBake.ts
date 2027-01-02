import { curveTables, unpackLut, type CubeLut } from './colourTools.ts';
import { hueCorners } from './hueCurves.ts';
import { mixChanged, runMix, runWarp, warpChanged } from './colourWarp.ts';
import type { GradeWheel, LookGrade, LookMath } from './videoLooks.ts';

/*
 * The colour sums that no matrix and straight line can hold (Studio step 3,
 * 2026-12-30): Log wheels, HDR wheels, a camera's log to normal colour. Each
 * works on a whole list of colours at once, red green blue one after another
 * (0–1), so a table of 33 steps a side is made while a wheel is dragged. The
 * preview and the MP4 both read that table.
 */

/** How many steps a side a grade's table has; more where a colour is picked, whose edge is sharp. */
export const TABLE = 33;
export const FINE_TABLE = 49;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / Math.max(1e-6, b - a));
  return t * t * (3 - 2 * t);
};
const HEX = /^#[0-9a-f]{6}$/i;
/** How far a colour leans from grey, each channel. */
const lean = (hex: string): [number, number, number] => {
  if (!HEX.test(hex)) return [0, 0, 0];
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const mean = (c[0] + c[1] + c[2]) / 3;
  return [c[0] - mean, c[1] - mean, c[2] - mean];
};

const grids = new Map<number, Float32Array>();
/** Every colour of a table, red changing fastest: what is run to make one. */
export const gridOf = (size: number): Float32Array => {
  let grid = grids.get(size);
  if (!grid) {
    grid = new Float32Array(size ** 3 * 3);
    let i = 0;
    for (let b = 0; b < size; b++)
      for (let g = 0; g < size; g++)
        for (let r = 0; r < size; r++) {
          grid[i++] = r / (size - 1);
          grid[i++] = g / (size - 1);
          grid[i++] = b / (size - 1);
        }
    grids.set(size, grid);
  }
  return grid.slice();
};

/* ---------- Log wheels ---------- */

/** Shadows, midtones and highlights each by themselves (Resolve's Log wheels): what is under `low` and over `top` is left to the other two. */
export interface LogWheels {
  shadow: GradeWheel;
  mid: GradeWheel;
  high: GradeWheel;
  offset: GradeWheel;
  low: number;
  top: number;
}
const NONE: GradeWheel = { master: 0, color: '#ffffff' };
export const NEUTRAL_LOG: LogWheels = { shadow: NONE, mid: NONE, high: NONE, offset: NONE, low: 0.333, top: 0.55 };
export const LOG_WHEELS = ['shadow', 'mid', 'high', 'offset'] as const;
export const logChanged = (l: LogWheels | undefined) => Boolean(l) && LOG_WHEELS.some((k) => l![k].master !== 0 || l![k].color !== '#ffffff');

const num = (v: unknown, lo: number, hi: number, none: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : none);
const cleanWheel = (raw: unknown, reach: number): GradeWheel => {
  const w = (raw && typeof raw === 'object' ? raw : {}) as Partial<GradeWheel>;
  return { master: num(w.master, -reach, reach, 0), color: typeof w.color === 'string' && HEX.test(w.color) ? w.color.toLowerCase() : '#ffffff' };
};
export const cleanLog = (raw: unknown): LogWheels | undefined => {
  if (!raw || typeof raw !== 'object') return undefined;
  const l = raw as Partial<LogWheels>;
  const low = num(l.low, 0.05, 0.9, 0.333);
  const out: LogWheels = { shadow: cleanWheel(l.shadow, 1), mid: cleanWheel(l.mid, 1), high: cleanWheel(l.high, 1), offset: cleanWheel(l.offset, 1), low, top: Math.round(num(l.top, low + 0.05, 0.95, Math.max(0.55, low + 0.05)) * 1000) / 1000 };
  return logChanged(out) || out.low !== NEUTRAL_LOG.low || out.top !== NEUTRAL_LOG.top ? out : undefined;
};

/** One channel's value through the Log wheels: the same for every colour that has it. */
const logLine = (l: LogWheels, channel: number, steps: number): Float32Array => {
  const add = LOG_WHEELS.map((k) => 0.25 * l[k].master + 0.35 * lean(l[k].color)[channel]);
  const soft = Math.min(0.12, (l.top - l.low) / 2);
  const line = new Float32Array(steps + 1);
  for (let i = 0; i <= steps; i++) {
    const x = i / steps;
    const under = 1 - smooth(l.low - soft, l.low + soft, x);
    const over = smooth(l.top - soft, l.top + soft, x);
    line[i] = clamp01(x + under * add[0] + (1 - under) * (1 - over) * add[1] + over * add[2] + add[3]);
  }
  return line;
};
const throughLine = (line: Float32Array, v: number) => {
  const at = clamp01(v) * (line.length - 1);
  const i = Math.min(line.length - 2, Math.floor(at));
  return line[i] + (at - i) * (line[i + 1] - line[i]);
};
export const runLog = (l: LogWheels, buf: Float32Array) => {
  const lines = [0, 1, 2].map((c) => logLine(l, c, 1024));
  for (let i = 0; i < buf.length; i++) buf[i] = throughLine(lines[i % 3], buf[i]);
};

/* ---------- HDR wheels ---------- */

export const ZONES = ['black', 'dark', 'shadow', 'light', 'highlight', 'specular'] as const;
export type ZoneId = (typeof ZONES)[number];
/** What a zone does, and where it is: everything under `range` stops from mid-grey (the first three), or over it (the rest). */
export interface HdrZone {
  /** Stops lighter or darker. */
  exposure: number;
  color: string;
  /** 0–2, 1 as it is. */
  sat: number;
  range: number;
  /** How softly it ends, 0–1. */
  fall: number;
}
export interface HdrWheels {
  zones: Partial<Record<ZoneId, HdrZone>>;
  /** All of it. */
  global: Pick<HdrZone, 'exposure' | 'color' | 'sat'>;
}
export const ZONE_AT: Record<ZoneId, number> = { black: -4, dark: -1.5, shadow: 1, light: -1, highlight: 0.75, specular: 1.75 };
export const isLow = (z: ZoneId) => z === 'black' || z === 'dark' || z === 'shadow';
export const plainZone = (z: ZoneId): HdrZone => ({ exposure: 0, color: '#ffffff', sat: 1, range: ZONE_AT[z], fall: 0.25 });
export const NEUTRAL_HDR: HdrWheels = { zones: {}, global: { exposure: 0, color: '#ffffff', sat: 1 } };
const does = (z: Pick<HdrZone, 'exposure' | 'color' | 'sat'>) => z.exposure !== 0 || z.color !== '#ffffff' || z.sat !== 1;
export const hdrChanged = (h: HdrWheels | undefined) => Boolean(h) && (does(h!.global) || ZONES.some((z) => h!.zones[z] && does(h!.zones[z]!)));
export const cleanHdr = (raw: unknown): HdrWheels | undefined => {
  if (!raw || typeof raw !== 'object') return undefined;
  const h = raw as { zones?: Record<string, Partial<HdrZone>>; global?: Partial<HdrZone> };
  const part = (v: Partial<HdrZone> | undefined) => ({ exposure: num(v?.exposure, -6, 6, 0), color: typeof v?.color === 'string' && HEX.test(v.color) ? v.color.toLowerCase() : '#ffffff', sat: num(v?.sat, 0, 2, 1) });
  const zones: HdrWheels['zones'] = {};
  for (const z of ZONES) {
    const v = h.zones?.[z];
    if (!v) continue;
    const zone = { ...part(v), range: num(v.range, -7, 4, ZONE_AT[z]), fall: num(v.fall, 0, 1, 0.25) };
    if (does(zone) || zone.range !== ZONE_AT[z] || zone.fall !== 0.25) zones[z] = zone;
  }
  const out = { zones, global: part(h.global) };
  return hdrChanged(out) || Object.keys(zones).length > 0 ? out : undefined;
};

/** The screen's own curve: light is what the eye's values are worked out in here. */
const GAMMA = 2.4;
/** Mid-grey, as light. */
const GREY = 0.18;
export const runHdr = (h: HdrWheels, buf: Float32Array) => {
  const zones = ZONES.filter((z) => h.zones[z] && does(h.zones[z]!)).map((id) => ({ ...h.zones[id]!, low: isLow(id), lean: lean(h.zones[id]!.color), soft: 0.15 + h.zones[id]!.fall * 3 }));
  const all = { ...h.global, lean: lean(h.global.color) };
  for (let i = 0; i < buf.length; i += 3) {
    let r = Math.pow(clamp01(buf[i]), GAMMA);
    let g = Math.pow(clamp01(buf[i + 1]), GAMMA);
    let b = Math.pow(clamp01(buf[i + 2]), GAMMA);
    const light = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const stops = Math.log2(Math.max(1e-5, light) / GREY);
    let up = all.exposure;
    let sat = all.sat;
    let lr = all.lean[0];
    let lg = all.lean[1];
    let lb = all.lean[2];
    for (const z of zones) {
      const w = z.low ? 1 - smooth(z.range - z.soft, z.range + z.soft, stops) : smooth(z.range - z.soft, z.range + z.soft, stops);
      if (w <= 0) continue;
      up += w * z.exposure;
      sat *= 1 + w * (z.sat - 1);
      lr += w * z.lean[0];
      lg += w * z.lean[1];
      lb += w * z.lean[2];
    }
    // A lean of a third of the wheel is about a stop between its colour and the one across.
    r *= 2 ** (up + 1.6 * lr);
    g *= 2 ** (up + 1.6 * lg);
    b *= 2 ** (up + 1.6 * lb);
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    buf[i] = Math.pow(clamp01(y + sat * (r - y)), 1 / GAMMA);
    buf[i + 1] = Math.pow(clamp01(y + sat * (g - y)), 1 / GAMMA);
    buf[i + 2] = Math.pow(clamp01(y + sat * (b - y)), 1 / GAMMA);
  }
};

/* ---------- A camera's log to normal colour ---------- */

type Primaries = [[number, number], [number, number], [number, number]];
interface Camera {
  id: string;
  label: string;
  hint: string;
  gamut: Primaries;
  /** A recorded value (0–1) as light, mid-grey 0.18. */
  light: (x: number) => number;
}
export const REC2020: Primaries = [[0.708, 0.292], [0.17, 0.797], [0.131, 0.046]];
/** ARRI's LogC4 is one curve of its own numbers. */
const LOGC4 = (() => {
  const a = (2 ** 18 - 16) / 117.45;
  const b = (1023 - 95) / 1023;
  const c = 95 / 1023;
  return { a, b, c, s: (7 * Math.LN2 * 2 ** (7 - (14 * c) / b)) / (a * b), t: (2 ** (14 * (-c / b) + 6) - 64) / a };
})();
/**
 * From the makers' own papers: Sony (S-Log3), Panasonic (V-Log), Canon (C-Log 2
 * and 3, version 1.2), ARRI (LogC3 at EI 800, LogC4), Apple (Log Profile),
 * Blackmagic (Film Generation 5), DJI (D-Log), Fujifilm (F-Log, F-Log2), Nikon
 * (N-Log), RED (Log3G10). DJI's D-Log M is not among them: its numbers were
 * never published.
 */
export const CAMERAS: Camera[] = [
  {
    id: 'slog3', label: 'Sony S-Log3', hint: 'S-Gamut3.Cine', gamut: [[0.766, 0.275], [0.225, 0.8], [0.089, -0.087]],
    light: (x) => (x >= 171.2102946929 / 1023 ? 10 ** ((x * 1023 - 420) / 261.5) * 0.19 - 0.01 : ((x * 1023 - 95) * 0.01125) / (171.2102946929 - 95)),
  },
  { id: 'vlog', label: 'Panasonic V-Log', hint: 'V-Gamut', gamut: [[0.73, 0.28], [0.165, 0.84], [0.1, -0.03]], light: (x) => (x < 0.181 ? (x - 0.125) / 5.6 : 10 ** ((x - 0.598206) / 0.241514) - 0.00873) },
  {
    id: 'clog3', label: 'Canon C-Log 3', hint: 'Cinema Gamut', gamut: [[0.74, 0.27], [0.17, 1.14], [0.08, -0.1]],
    light: (x) => 0.9 * (x < 0.097465473 ? -(10 ** ((0.12783901 - x) / 0.36726845) - 1) / 14.98325 : x <= 0.15277891 ? (x - 0.12512219) / 1.9754798 : (10 ** ((x - 0.12240537) / 0.36726845) - 1) / 14.98325),
  },
  { id: 'logc3', label: 'ARRI LogC3', hint: 'Wide Gamut 3', gamut: [[0.684, 0.313], [0.221, 0.848], [0.0861, -0.102]], light: (x) => (x > 5.367655 * 0.010591 + 0.092809 ? (10 ** ((x - 0.385537) / 0.24719) - 0.052272) / 5.555556 : (x - 0.092809) / 5.367655) },
  { id: 'logc4', label: 'ARRI LogC4', hint: 'Wide Gamut 4', gamut: [[0.7347, 0.2653], [0.1424, 0.8576], [0.0991, -0.0308]], light: (x) => (x >= 0 ? (2 ** ((14 * (x - LOGC4.c)) / LOGC4.b + 6) - 64) / LOGC4.a : x * LOGC4.s + LOGC4.t) },
  {
    id: 'applelog', label: 'Apple Log', hint: 'iPhone 15 Pro and later', gamut: REC2020,
    light: (x) => (x >= 47.28711236 * (0.01 + 0.05641088) ** 2 ? 2 ** ((x - 0.69336945) / 0.08550479) - 0.00964052 : Math.sqrt(Math.max(0, x) / 47.28711236) - 0.05641088),
  },
  {
    id: 'bmdfilm5', label: 'Blackmagic Film', hint: 'Generation 5', gamut: [[0.7177215, 0.3171181], [0.228041, 0.861569], [0.1005841, -0.0820452]],
    light: (x) => (x < 8.283605932402494 * 0.005 + 0.09246575342465753 ? (x - 0.09246575342465753) / 8.283605932402494 : Math.exp((x - 0.5300133392291939) / 0.08692876065491224) - 0.005494072432257808),
  },
  {
    id: 'clog2', label: 'Canon C-Log 2', hint: 'Cinema Gamut', gamut: [[0.74, 0.27], [0.17, 1.14], [0.08, -0.1]],
    light: (x) => 0.9 * (x < 0.092864125 ? -(10 ** ((0.092864125 - x) / 0.24136077) - 1) / 87.09937546 : (10 ** ((x - 0.092864125) / 0.24136077) - 1) / 87.09937546),
  },
  { id: 'dlog', label: 'DJI D-Log', hint: 'D-Gamut, not D-Log M', gamut: [[0.71, 0.31], [0.21, 0.88], [0.09, -0.08]], light: (x) => (x <= 0.14 ? (x - 0.0929) / 6.025 : (10 ** (3.89616 * x - 2.27752) - 0.0108) / 0.9892) },
  { id: 'flog', label: 'Fujifilm F-Log', hint: 'F-Gamut', gamut: REC2020, light: (x) => (x < 0.100537775223865 ? (x - 0.092864) / 8.735631 : (10 ** ((x - 0.790453) / 0.344676) - 0.009468) / 0.555556) },
  { id: 'flog2', label: 'Fujifilm F-Log2', hint: 'F-Gamut', gamut: REC2020, light: (x) => (x < 0.100686685370811 ? (x - 0.092864) / 8.799461 : (10 ** ((x - 0.384316) / 0.245281) - 0.064829) / 5.555556) },
  { id: 'nlog', label: 'Nikon N-Log', hint: 'N-Gamut', gamut: REC2020, light: (x) => (x < 452 / 1023 ? ((x * 1023) / 650) ** 3 - 0.0075 : Math.exp((x * 1023 - 619) / 150)) },
  {
    id: 'log3g10', label: 'RED Log3G10', hint: 'REDWideGamutRGB', gamut: [[0.780308, 0.304253], [0.121595, 1.493994], [0.095612, -0.084589]],
    light: (x) => (x < 0 ? x / 15.1927 : (10 ** (x / 0.224282) - 1) / 155.975327) - 0.01,
  },
];
export const cameraOf = (id: unknown): Camera | undefined => CAMERAS.find((c) => c.id === id);

const D65: [number, number] = [0.3127, 0.329];
const REC709: Primaries = [[0.64, 0.33], [0.3, 0.6], [0.15, 0.06]];
export const inverse3 = (a: number[]) => {
  const c = [a[4] * a[8] - a[5] * a[7], a[2] * a[7] - a[1] * a[8], a[1] * a[5] - a[2] * a[4], a[5] * a[6] - a[3] * a[8], a[0] * a[8] - a[2] * a[6], a[2] * a[3] - a[0] * a[5], a[3] * a[7] - a[4] * a[6], a[1] * a[6] - a[0] * a[7], a[0] * a[4] - a[1] * a[3]];
  const det = a[0] * c[0] + a[1] * c[3] + a[2] * c[6];
  return c.map((v) => v / det);
};
export const times3 = (a: number[], b: number[]) => [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]));
/** Red, green and blue of these primaries as XYZ, white at D65. */
export const toXyz = (p: Primaries): number[] => {
  const cols = p.map(([x, y]) => [x / y, 1, (1 - x - y) / y]);
  const m = [0, 1, 2].flatMap((r) => cols.map((c) => c[r]));
  const white = [D65[0] / D65[1], 1, (1 - D65[0] - D65[1]) / D65[1]];
  const inv = inverse3(m);
  const s = [0, 1, 2].map((r) => inv[r * 3] * white[0] + inv[r * 3 + 1] * white[1] + inv[r * 3 + 2] * white[2]);
  return m.map((v, i) => v * s[i % 3]);
};

/** Light as a screen shows it: Rec.709's curve, with what is over it (a lamp, a window) rolled off instead of cut. */
const KNEE = 0.62;
const shown = (x: number) => {
  const y = x < 0.018 ? 4.5 * Math.max(0, x) : 1.099 * Math.pow(x, 0.45) - 0.099;
  const over = (y - KNEE) / (1 - KNEE);
  return over <= 0 ? y : KNEE + (1 - KNEE) * (over / (1 + over));
};
export const runCamera = (id: string, buf: Float32Array) => {
  const camera = cameraOf(id);
  if (!camera) return;
  const m = times3(inverse3(toXyz(REC709)), toXyz(camera.gamut));
  for (let i = 0; i < buf.length; i += 3) {
    const r = camera.light(buf[i]);
    const g = camera.light(buf[i + 1]);
    const b = camera.light(buf[i + 2]);
    buf[i] = shown(m[0] * r + m[1] * g + m[2] * b);
    buf[i + 1] = shown(m[3] * r + m[4] * g + m[5] * b);
    buf[i + 2] = shown(m[6] * r + m[7] * g + m[8] * b);
  }
};

/* ---------- Tables ---------- */

/** Colours through a table, read in tetrahedra, as ffmpeg's lut3d and the preview's shader read it. */
export const runTable = (lut: CubeLut, buf: Float32Array) => {
  const n = lut.size;
  const d = lut.data;
  for (let i = 0; i < buf.length; i += 3) {
    const x = clamp01(buf[i]) * (n - 1);
    const y = clamp01(buf[i + 1]) * (n - 1);
    const z = clamp01(buf[i + 2]) * (n - 1);
    const x0 = Math.min(n - 2, Math.floor(x));
    const y0 = Math.min(n - 2, Math.floor(y));
    const z0 = Math.min(n - 2, Math.floor(z));
    const fx = x - x0;
    const fy = y - y0;
    const fz = z - z0;
    const o = ((z0 * n + y0) * n + x0) * 3;
    const sx = 3;
    const sy = n * 3;
    const sz = n * n * 3;
    for (let c = 0; c < 3; c++) {
      const p = o + c;
      const v0 = d[p];
      const v1 = d[p + sx + sy + sz];
      let v: number;
      if (fx > fy) {
        if (fy > fz) v = (1 - fx) * v0 + (fx - fy) * d[p + sx] + (fy - fz) * d[p + sx + sy] + fz * v1;
        else if (fx > fz) v = (1 - fx) * v0 + (fx - fz) * d[p + sx] + (fz - fy) * d[p + sx + sz] + fy * v1;
        else v = (1 - fz) * v0 + (fz - fx) * d[p + sz] + (fx - fy) * d[p + sx + sz] + fy * v1;
      } else if (fz > fy) v = (1 - fz) * v0 + (fz - fy) * d[p + sz] + (fy - fx) * d[p + sy + sz] + fx * v1;
      else if (fz > fx) v = (1 - fy) * v0 + (fy - fz) * d[p + sy] + (fz - fx) * d[p + sy + sz] + fx * v1;
      else v = (1 - fy) * v0 + (fy - fx) * d[p + sy] + (fx - fz) * d[p + sx + sy] + fz * v1;
      buf[i + c] = v;
    }
  }
};

/** The matrix, the straight line and the power of a look (services/videoLooks.ts LookMath). */
export const runMath = ({ matrix: m, slope, intercept, gamma }: Pick<LookMath, 'matrix' | 'slope' | 'intercept' | 'gamma'>, buf: Float32Array) => {
  const bent = gamma.map((g) => Math.abs(g - 1) > 1e-4);
  for (let i = 0; i < buf.length; i += 3) {
    const r = buf[i];
    const g = buf[i + 1];
    const b = buf[i + 2];
    for (let c = 0; c < 3; c++) {
      const v = clamp01((m[c * 3] * r + m[c * 3 + 1] * g + m[c * 3 + 2] * b) * slope[c] + intercept[c]);
      buf[i + c] = bent[c] ? Math.pow(v, gamma[c]) : v;
    }
  }
};

const runHues = (corners: number[], buf: Float32Array) => {
  for (let i = 0; i < buf.length; i += 3) {
    const r = buf[i];
    const g = buf[i + 1];
    const b = buf[i + 2];
    const low = Math.min(r, g, b);
    // Red, yellow, green, cyan, blue, magenta: how much of each pure colour is in it.
    const w0 = Math.max(0, r - Math.max(g, b));
    const w1 = Math.max(0, Math.min(r, g) - b);
    const w2 = Math.max(0, g - Math.max(r, b));
    const w3 = Math.max(0, Math.min(g, b) - r);
    const w4 = Math.max(0, b - Math.max(r, g));
    const w5 = Math.max(0, Math.min(b, r) - g);
    for (let c = 0; c < 3; c++)
      buf[i + c] = clamp01(low + w0 * corners[c] + w1 * corners[3 + c] + w2 * corners[6 + c] + w3 * corners[9 + c] + w4 * corners[12 + c] + w5 * corners[15 + c]);
  }
};

/**
 * A grade in full on a list of colours, in Resolve's order: the camera first,
 * the LUT, the four wheels and Adjust (`math`, services/videoLooks.ts
 * gradeMath), Log, HDR, the RGB Mixer, the curves, the hue curves, and the
 * Warper last (services/colourWarp.ts).
 */
export const runGrade = (g: LookGrade, math: LookMath, buf: Float32Array) => {
  if (g.camera) runCamera(g.camera, buf);
  if (g.lut) {
    const table = unpackLut(g.lut);
    if (table) runTable(table, buf);
  }
  runMath(math, buf);
  if (g.log) runLog(g.log, buf);
  if (g.hdr) runHdr(g.hdr, buf);
  if (g.mix) runMix(g.mix, buf);
  if (g.curves) {
    const t = curveTables(g.curves, 1024);
    const lines = [Float32Array.from(t.r), Float32Array.from(t.g), Float32Array.from(t.b)];
    for (let i = 0; i < buf.length; i++) buf[i] = throughLine(lines[i % 3], buf[i]);
  }
  if (g.hues) runHues(hueCorners(g.hues, 1), buf);
  if (g.warp) runWarp(g.warp, buf);
};
/** Whether a grade needs a table: something no matrix, line and curve can say. */
export const needsTable = (g: Pick<LookGrade, 'camera' | 'log' | 'hdr' | 'mix' | 'warp'> | undefined | null) => Boolean(g && (g.camera || logChanged(g.log) || hdrChanged(g.hdr) || mixChanged(g.mix) || warpChanged(g.warp)));
