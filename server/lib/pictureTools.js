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

/** How far a glow spreads, and how large grain is, unless said (0–1). */
export const HALATION_SPREAD = 0.35;
export const BLOOM_SPREAD = 0.4;
/** Sharpen, vignette, grain, background blur and a film's glow made safe, 0–1 each; undefined with none. A spread or size is kept only beside what it is of. */
export const cleanPictureFx = (raw) => {
  if (!raw || typeof raw !== 'object') return undefined;
  const one = (v) => (fin(v) ? Math.round(within(v, 0, 1) * 100) / 100 : 0);
  const out = { sharpen: one(raw.sharpen), vignette: one(raw.vignette), grain: one(raw.grain), blur: one(raw.blur), halation: one(raw.halation), bloom: one(raw.bloom) };
  const kept = Object.fromEntries(Object.entries(out).filter(([, v]) => v > 0));
  if (kept.halation && fin(raw.halationSpread) && one(raw.halationSpread) !== HALATION_SPREAD) kept.halationSpread = one(raw.halationSpread);
  if (kept.bloom && fin(raw.bloomSpread) && one(raw.bloomSpread) !== BLOOM_SPREAD) kept.bloomSpread = one(raw.bloomSpread);
  if (kept.grain && one(raw.grainSize) > 0) kept.grainSize = one(raw.grainSize);
  return Object.keys(kept).length > 0 ? kept : undefined;
};
/** What is not an amount: it does not get weaker with the look's strength. */
export const FX_SHAPES = new Set(['halationSpread', 'bloomSpread', 'grainSize']);

/**
 * A film's glow round what is bright (2026-12-31): bloom first, light spilled
 * in the lens, in its own colour; then halation, light that went through the
 * film and came back red. Each is the bright part of the picture (a sum of its
 * red, green and blue less `from`, by row), blurred by `sigma` (a share of the
 * picture's height) and laid on as light is (screen).
 */
export const glowsOf = (fx) => {
  const out = [];
  const light = [0.2126, 0.7152, 0.0722];
  const lit = (from, tint, own) =>
    tint.map((v, c) => {
      const k = v / (1 - from);
      return { mix: light.map((w, i) => r4(k * ((1 - own) * w + (i === c ? own : 0)))), less: r4(k * from) };
    });
  if (fx?.bloom) out.push({ name: 'bloom', sigma: r4(0.008 + 0.075 * (fx.bloomSpread ?? BLOOM_SPREAD)), rows: lit(0.45, [1, 1, 1].map((v) => v * fx.bloom * 0.75), 0.5) });
  if (fx?.halation) out.push({ name: 'halation', sigma: r4(0.002 + 0.02 * (fx.halationSpread ?? HALATION_SPREAD)), rows: lit(0.6, [1, 0.3, 0.1].map((v) => v * fx.halation), 0) });
  return out;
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

/** Grain's specks: about a pixel each, up to three. */
export const grainScale = (size) => 1 + 2 * (size ?? 0);

let chains = 0;
/** Glow is worked out on a picture this many times smaller: what is blurred has nothing finer in it. */
const smaller = (px) => (px >= 24 ? 8 : px >= 10 ? 4 : px >= 4 ? 2 : 1);
/**
 * Sharpen, a film's glow, grain and vignette as a chain of ffmpeg filters; ''
 * with none. `enable` is a timeline condition, or '' for all of it. `width`
 * and `height` are the picture's; `deep` keeps more than 8 bits where the
 * filters can. They have no see-through of their own (videoExport.js keeps a
 * clip's beside them).
 */
export const pictureFilters = (fx, enable = '', { width = 1920, height = 1080, deep = false } = {}) => {
  if (!fx) return '';
  const on = enable ? `:${enable}` : '';
  const out = [];
  // Brightness alone, as the preview's: 219 steps of it from black to white.
  if (fx.sharpen) out.push('format=yuv444p', `unsharp=5:5:${(fx.sharpen * 1.6).toFixed(2)}:5:5:0${on}`);
  const rgb = deep ? 'gbrp12le' : 'gbrp';
  for (const { sigma, rows } of glowsOf(fx)) {
    const n = (chains += 1);
    const px = sigma * height;
    const by = smaller(px);
    const names = ['r', 'g', 'b'];
    // Mixed so that white stays white, and made as bright as it is to be in the line after it: past white it would be cut.
    const most = Math.max(1, ...rows.map((r) => r.mix[0] + r.mix[1] + r.mix[2]));
    const mix = rows.flatMap((r, c) => r.mix.map((v, i) => `${names[c]}${names[i]}=${r4(v / most)}`)).join(':');
    const line = rows.map((r, c) => `${names[c]}='clip((val/maxval*${r4(most)}-${r.less})*maxval,0,maxval)'`).join(':');
    out.push(
      `format=${rgb},split=2[gl${n}a][gl${n}b];[gl${n}b]colorchannelmixer=${mix},lutrgb=${line}` +
        (by > 1 ? `,scale=${Math.ceil(width / by)}:${Math.ceil(height / by)}:flags=area` : '') +
        `,gblur=sigma=${(px / by).toFixed(3)}:steps=4` +
        (by > 1 ? `,scale=${width}:${height}:flags=bicubic` : '') +
        `,format=${rgb},setsar=1[gl${n}c];[gl${n}a]setsar=1[gl${n}d];[gl${n}d][gl${n}c]blend=all_mode=screen${on}`
    );
  }
  if (fx.grain) {
    const span = Math.max(1, Math.round(grainSpan(fx.grain) * 219));
    const size = grainScale(fx.grainSize);
    if (size === 1) out.push('format=yuv444p', `noise=c0s=${span}:c0f=t+u${on}`);
    else {
      // Larger specks: made on a smaller grey picture, then laid over this one. Made larger they lose some of their depth.
      const n = (chains += 1);
      out.push(
        `format=yuv444p,split=2[gr${n}a][gr${n}b];[gr${n}b]scale=${Math.ceil(width / size)}:${Math.ceil(height / size)}:flags=neighbor,lutyuv=y=128:u=128:v=128,noise=c0s=${Math.min(100, Math.round(span * 1.35))}:c0f=t+u` +
          `,scale=${width}:${height}:flags=bicubic,format=yuv444p,setsar=1[gr${n}c];[gr${n}a]setsar=1[gr${n}d];[gr${n}d][gr${n}c]blend=c0_mode=grainmerge${on}`
      );
    }
  }
  // Back to red, green and blue. The vignette must have them too: on a video's own brightness, where black is 16, it would sink the blacks.
  if (fx.sharpen || fx.grain || fx.vignette) out.push('format=rgb24');
  if (fx.vignette) out.push(`vignette=a=${vignetteAngle(fx.vignette).toFixed(4)}${on}`, 'format=rgb24');
  return out.join(',');
};
