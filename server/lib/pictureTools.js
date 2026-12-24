/*
 * Picture tools of a look (Mock A, 2026-12-24): one colour changed and the
 * rest left alone (DaVinci's Qualifier), sharpen, film grain and vignette.
 * The sums are here once, for the preview's SVG filter and the MP4's ffmpeg.
 *
 * One colour: a colour's place round the wheel is two straight sums of its
 * red, green and blue (`along` the picked hue, `across` it). What is within
 * `range` degrees either side is a wedge: inside when both its edges' sums
 * are above 0. So the mask is three sums, clamped and multiplied, which an
 * SVG filter does exactly and a 3D LUT does for the MP4. Greys have no place
 * on the wheel, so they are never in it.
 */

const within = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const fin = (v) => typeof v === 'number' && Number.isFinite(v);
const r4 = (v) => Math.round(v * 1e4) / 1e4 || 0;

/** How much colour takes the mask from none to all: its soft edge. */
const EDGE = 0.045;

/** A saved picked colour made safe; undefined when it is off or changes nothing (`show` keeps it: its mask is being looked at). */
export const cleanKey = (raw) => {
  if (!raw || typeof raw !== 'object' || !fin(raw.hue)) return undefined;
  return {
    hue: Math.round(((raw.hue % 360) + 360) % 360),
    range: Math.round(within(fin(raw.range) ? raw.range : 25, 5, 90)),
    shift: Math.round(within(fin(raw.shift) ? raw.shift : 0, -180, 180)),
    sat: Math.round(within(fin(raw.sat) ? raw.sat : 0, -1, 1) * 100) / 100,
    light: Math.round(within(fin(raw.light) ? raw.light : 0, -1, 1) * 100) / 100,
    ...(raw.show === true && { show: true }),
  };
};

const times = (a, b) => [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]));

/** The picked colour as sums: three masks (r g b and a constant each) and what a colour inside becomes. */
export const keyMath = (key, strength = 1) => {
  const h = (key.hue * Math.PI) / 180;
  const w = (key.range * Math.PI) / 180;
  // Round the wheel: red at 0°, green at 120°, blue at 240°.
  const alpha = [1, -0.5, -0.5];
  const beta = [0, Math.sqrt(3) / 2, -Math.sqrt(3) / 2];
  const along = [0, 1, 2].map((i) => alpha[i] * Math.cos(h) + beta[i] * Math.sin(h));
  const across = [0, 1, 2].map((i) => beta[i] * Math.cos(h) - alpha[i] * Math.sin(h));
  const side = (sign) => [...[0, 1, 2].map((i) => r4((along[i] * Math.sin(w) + sign * across[i] * Math.cos(w)) / EDGE)), 0];
  const a = (key.shift * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const turn = [
    0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928,
    0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.14, 0.072 - c * 0.072 - s * 0.283,
    0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072,
  ];
  const k = 1 + key.sat;
  const sat = [0.213 + 0.787 * k, 0.715 - 0.715 * k, 0.072 - 0.072 * k, 0.213 - 0.213 * k, 0.715 + 0.285 * k, 0.072 - 0.072 * k, 0.213 - 0.213 * k, 0.715 - 0.715 * k, 0.072 + 0.928 * k];
  const light = 2 ** (key.light * 1.2);
  const identity = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  return {
    masks: [side(1), side(-1), [...along.map((v) => r4(v / EDGE)), -0.4]],
    matrix: times(turn, sat).map((v, i) => r4(identity[i] + strength * (v * light - identity[i]))),
    ...(key.show && { show: true }),
  };
};

/** How much of a pixel (0–1) is the picked colour. */
export const keyMask = (math, r, g, b) => math.masks.reduce((all, m) => all * within(m[0] * r + m[1] * g + m[2] * b + m[3], 0, 1), 1);
/** One pixel (0–1) with the picked colour changed. */
export const keyPixel = (math, r, g, b) => {
  const w = keyMask(math, r, g, b);
  if (w <= 0) return [r, g, b];
  const m = math.matrix;
  return [r, g, b].map((v, i) => within(v + w * (within(m[i * 3] * r + m[i * 3 + 1] * g + m[i * 3 + 2] * b, 0, 1) - v), 0, 1));
};

/** The picked colour as a .cube file for ffmpeg's lut3d, fine enough for the mask's soft edge. ffmpeg drops what is past a whole 1/255, so each value is half of one up: it then rounds. */
export const keyCube = (math, size = 49) => {
  const lines = [`LUT_3D_SIZE ${size}`];
  const n = size - 1;
  for (let b = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++) lines.push(keyPixel(math, r / n, g / n, b / n).map((v) => Math.min(1, v + 0.5 / 255).toFixed(5)).join(' '));
  return `${lines.join('\n')}\n`;
};
/** Sums from a request checked to be numbers, held in range; null when they are not. */
export const keySettings = (raw) => {
  const list = (v, n, most) => (Array.isArray(v) && v.length === n && v.every((x) => fin(Number(x))) ? v.map((x) => within(Number(x), -most, most)) : null);
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.masks) || raw.masks.length !== 3) return null;
  const masks = raw.masks.map((m) => list(m, 4, 100));
  const matrix = list(raw.matrix, 9, 10);
  return masks.every(Boolean) && matrix ? { masks, matrix } : null;
};

/** Sharpen, vignette, grain and background blur made safe, 0–1 each; undefined with none. */
export const cleanPictureFx = (raw) => {
  if (!raw || typeof raw !== 'object') return undefined;
  const one = (v) => (fin(v) ? Math.round(within(v, 0, 1) * 100) / 100 : 0);
  const out = { sharpen: one(raw.sharpen), vignette: one(raw.vignette), grain: one(raw.grain), blur: one(raw.blur) };
  const kept = Object.fromEntries(Object.entries(out).filter(([, v]) => v > 0));
  return Object.keys(kept).length > 0 ? kept : undefined;
};

/** The preview's sharpen: a pixel against its four neighbours, by this much each. */
export const sharpenKernel = (amount) => {
  const k = r4(amount * 0.7);
  return [0, -k, 0, -k, r4(1 + 4 * k), -k, 0, -k, 0];
};
/** Vignette: ffmpeg's own darkening, cos⁴ of this angle times the way from the middle to a corner. */
export const vignetteAngle = (amount) => r4(amount * 1.05);
/** What is left of the light `d` of the way (0–1) from the middle to a corner. */
export const vignetteLight = (amount, d) => (d >= 1.0001 ? 0 : Math.cos(vignetteAngle(amount) * d) ** 4);
/** Grain: how far, of full scale, a pixel goes between darkest and lightest speck. */
export const grainSpan = (amount) => amount * 0.3;

/**
 * Sharpen, grain and vignette as a chain of ffmpeg filters; '' with none.
 * `enable` is a timeline condition, or '' for all of it. They have no
 * see-through of their own (videoExport.js keeps a clip's beside them).
 */
export const pictureFilters = (fx, enable = '') => {
  if (!fx) return '';
  const on = enable ? `:${enable}` : '';
  const out = [];
  // Brightness alone, as the preview's: 219 steps of it from black to white.
  if (fx.sharpen || fx.grain) out.push('format=yuv444p');
  if (fx.sharpen) out.push(`unsharp=5:5:${(fx.sharpen * 1.6).toFixed(2)}:5:5:0${on}`);
  if (fx.grain) out.push(`noise=c0s=${Math.max(1, Math.round(grainSpan(fx.grain) * 219))}:c0f=t+u${on}`);
  // Back to red, green and blue. The vignette must have them too: on a video's own brightness, where black is 16, it would sink the blacks.
  if (out.length || fx.vignette) out.push('format=rgb24');
  if (fx.vignette) out.push(`vignette=a=${vignetteAngle(fx.vignette).toFixed(4)}${on}`, 'format=rgb24');
  return out.join(',');
};
