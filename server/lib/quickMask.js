/*
 * What a picture's see-through is multiplied by, and a colour taken out of it,
 * without `geq`. That filter reads its sum from text for every pixel of every
 * plane: a green screen made 3 frames of an MP4 a second, a mask 7 (measured
 * at 1080p, 2027-01-02). The same sums here are worked out once, on one line
 * of pixels, or as a matrix, and come out the same.
 */
const n6 = (v) => String(Math.round(v * 1e6) / 1e6);
let made = 0;

/** The picture with its alpha multiplied by the grey picture that `mask` (filters) makes of it. */
const alphaBy = (mask) => {
  const n = `qm${(made += 1)}`;
  return `format=gbrap,split=3[${n}a][${n}b][${n}c];[${n}b]alphaextract[${n}d];[${n}c]${mask}[${n}e];[${n}d][${n}e]blend=all_mode=multiply[${n}f];[${n}a][${n}f]alphamerge`;
};

/** A mask that never changes: `inside` (0 to 1, a geq sum in X, Y, W and H) worked out on the first picture, which stays. */
export const stillMask = (inside) => alphaBy(`trim=end_frame=1,format=gray,geq=lum='255*${inside}'`);

/** Any mask that moves: `inside` in X, Y and T, worked out for every pixel, but on the one grey plane there is need of. `enable`: when; outside that, nothing is masked. */
export const movingMask = (inside, enable = '') => alphaBy(`format=gray,lut=c0=255,geq=lum='255*${inside}'${enable ? `:${enable}` : ''}`);

/**
 * A mask with upright and level sides that may move: `across` in X and W,
 * `down` in Y and H (either may be null), each worked out on a single line
 * of a `width` by `height` picture and stretched over it. T is the time;
 * `enable` says when, and outside that nothing is masked.
 */
export const sidesMask = ({ across = null, down = null, width, height, enable = '' }) => {
  const line = (sum, w, h) => `scale=${w}:${h}:flags=neighbor,format=gray,lut=c0=255,geq=lum='255*${sum}'${enable ? `:${enable}` : ''},scale=${width}:${height}:flags=neighbor`;
  if (!across || !down) return alphaBy(across ? line(across, width, 1) : line(down, 1, height));
  const n = `qs${(made += 1)}`;
  return alphaBy(`split=2[${n}a][${n}b];[${n}a]${line(across, width, 1)}[${n}c];[${n}b]${line(down, 1, height)}[${n}d];[${n}c][${n}d]blend=all_mode=multiply`);
};

/**
 * A colour taken out (clipFx.js chromaMatrix): the spill and how solid each
 * pixel stays are sums of its red, green and blue, so one matrix does both,
 * in 16 bits. How solid may come out below 0 or above 1 on the way, so it is
 * squeezed into what a picture holds, and let out again where it is cut off.
 * `opaque`: nothing in the picture is see-through yet.
 */
export const colourOut = (m, { opaque = false } = {}) => {
  const k = m.alpha.slice(0, 3);
  const least = m.alpha[3] + k.reduce((s, v) => s + Math.min(0, v), 0);
  const span = m.alpha[3] + k.reduce((s, v) => s + Math.max(0, v), 0) - least || 1;
  const names = ['r', 'g', 'b'];
  const rows = m.rgb.flatMap((row, i) => names.map((c, j) => `${names[i]}${c}=${n6(row[j])}`));
  const solid = [...names.map((c, j) => `a${c}=${n6(k[j] / span)}`), `aa=${n6((m.alpha[3] - least) / span)}`];
  // Made without its alpha first: the matrix then has a full one to take its constant from.
  const out = `format=gbrp,format=gbrap16le,colorchannelmixer=${[...rows, ...solid].join(':')},lutrgb=a='clip((val/maxval*${n6(span)}+${n6(least)})*maxval,0,maxval)',format=gbrap`;
  if (opaque) return out;
  const n = `qc${(made += 1)}`;
  return `format=gbrap,split=2[${n}a][${n}b];[${n}b]${out}[${n}c];[${n}c][${n}a]blend=c0_mode=normal:c1_mode=normal:c2_mode=normal:c3_mode=multiply`;
};
