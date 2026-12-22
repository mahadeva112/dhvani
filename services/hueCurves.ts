/*
 * Hue curves (Colour's Curves tab): one colour's saturation, hue or light
 * changed and the rest left alone. A colour is a grey plus some of one of six
 * pure colours and some of its neighbour (red, yellow, green, cyan, blue,
 * magenta), so the whole change is where those six go: greys never move, and
 * a colour between two gets a share of each.
 *
 * That is exactly what a 2-step 3D LUT read in tetrahedra does, so the MP4
 * runs it as one (ffmpeg lut3d), and the preview's SVG filter does the same
 * sums with lighten, darken and difference (HueFilter in LookPanels.tsx).
 */

export const HUES = [
  { label: 'Red', color: '#ef4444' },
  { label: 'Yellow', color: '#eab308' },
  { label: 'Green', color: '#22c55e' },
  { label: 'Cyan', color: '#06b6d4' },
  { label: 'Blue', color: '#3b82f6' },
  { label: 'Magenta', color: '#d946ef' },
] as const;
export type HueCurve = 'sat' | 'hue' | 'light';
/** Each -1 to 1 for the six colours of HUES. */
export type HueCurves = Record<HueCurve, number[]>;

const within = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const r4 = (v: number) => Math.round(v * 1e4) / 1e4 || 0;
export const NO_HUES: HueCurves = { sat: [0, 0, 0, 0, 0, 0], hue: [0, 0, 0, 0, 0, 0], light: [0, 0, 0, 0, 0, 0] };

/** Saved curves made safe; undefined when they change nothing. */
export const cleanHues = (raw: unknown): HueCurves | undefined => {
  if (!raw || typeof raw !== 'object') return undefined;
  const side = (v: unknown) => HUES.map((_, i) => (Array.isArray(v) && Number.isFinite(v[i]) ? Math.round(within(v[i], -1, 1) * 100) / 100 : 0));
  const o = raw as Partial<Record<HueCurve, unknown>>;
  const out = { sat: side(o.sat), hue: side(o.hue), light: side(o.light) };
  return [...out.sat, ...out.hue, ...out.light].some(Boolean) ? out : undefined;
};

/** How far a full hue change turns a colour: to its neighbour. */
const TURN = 60;
/** A pure colour at a hue, 0–360. */
const pure = (hue: number) => {
  const h = (((hue / 60) % 6) + 6) % 6;
  const channel = (n: number) => {
    const k = (n + h) % 6;
    return 1 - within(Math.min(k, 4 - k), 0, 1);
  };
  return [channel(5), channel(3), channel(1)];
};

/** Where the six pure colours go, r g b each in HUES' order: 18 numbers, some outside 0–1. */
export const hueCorners = (c: HueCurves, strength = 1): number[] =>
  HUES.flatMap((_, i) => {
    const from = pure(i * 60);
    const turned = pure(i * 60 + c.hue[i] * TURN);
    const luma = 0.2126 * turned[0] + 0.7152 * turned[1] + 0.0722 * turned[2];
    const to = turned.map((v) => luma + (v - luma) * (1 + c.sat[i]) + 0.5 * c.light[i]);
    return to.map((v, n) => r4(from[n] + strength * (v - from[n])));
  });

/** One pixel (0–1) through the corners. */
export const huePixel = (corners: number[], r: number, g: number, b: number): [number, number, number] => {
  const low = Math.min(r, g, b);
  const only = [r - Math.max(g, b), g - Math.max(r, b), b - Math.max(r, g)].map((v) => Math.max(0, v));
  const pairs = [Math.min(r, g) - b, Math.min(g, b) - r, Math.min(b, r) - g].map((v) => Math.max(0, v));
  // HUES' order: red, yellow, green, cyan, blue, magenta.
  const w = [only[0], pairs[0], only[1], pairs[1], only[2], pairs[2]];
  return [0, 1, 2].map((c) => within(low + w.reduce((sum, v, k) => sum + v * corners[k * 3 + c], 0), 0, 1)) as [number, number, number];
};

/** The two matrices of the preview's filter, rows r g b: what is added, and what is taken away, of each pure colour's share. */
export const hueMatrices = (corners: number[]) => {
  // `only` holds red, green, blue; `pairs` holds cyan, magenta, yellow, in the r, g and b channels.
  const col = (k: number) => corners.slice(k * 3, k * 3 + 3);
  const rows = (ks: number[], part: (v: number) => number) => [0, 1, 2].map((c) => [...ks.map((k) => r4(part(col(k)[c]))), 0, 0].join(' ')).join('  ') + '  0 0 0 1 0';
  const plus = (v: number) => Math.max(0, v);
  const minus = (v: number) => Math.max(0, -v);
  return { only: { plus: rows([0, 2, 4], plus), minus: rows([0, 2, 4], minus) }, pairs: { plus: rows([3, 5, 1], plus), minus: rows([3, 5, 1], minus) } };
};
