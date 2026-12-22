/*
 * Two recordings of the same moment lined up by their sound (Multicam's Sync
 * by sound). Each is its loudness 200 times a second (server/lib/
 * soundOutline.js); where one rises as the other rises, they are together.
 */

export const OUTLINE_RATE = 200;

const fft = (re: Float64Array, im: Float64Array, back = false) => {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1;
    const angle = ((back ? 2 : -2) * Math.PI) / size;
    const cos = new Float64Array(half);
    const sin = new Float64Array(half);
    for (let k = 0; k < half; k++) {
      cos[k] = Math.cos(angle * k);
      sin[k] = Math.sin(angle * k);
    }
    for (let i = 0; i < n; i += size)
      for (let k = 0; k < half; k++) {
        const a = i + k;
        const b = a + half;
        const x = re[b] * cos[k] - im[b] * sin[k];
        const y = re[b] * sin[k] + im[b] * cos[k];
        re[b] = re[a] - x;
        im[b] = im[a] - y;
        re[a] += x;
        im[a] += y;
      }
  }
};

/** How sharply it gets louder at each moment (dB in 20 ms), its average taken off: what two microphones agree on. */
const rises = (outline: ArrayLike<number>) => {
  const out = new Float64Array(outline.length);
  let sum = 0;
  for (let i = 4; i < outline.length; i++) {
    out[i] = Math.min(20, Math.max(0, outline[i] - outline[i - 4]));
    sum += out[i];
  }
  const mean = sum / Math.max(1, outline.length);
  for (let i = 0; i < out.length; i++) out[i] -= mean;
  return out;
};

/**
 * How far into `other` the start of `main` is, seconds (minus: `other`
 * starts later), and whether it can be trusted: the best place stands out
 * from every other one. Null when either is silent.
 */
export const alignSounds = (main: ArrayLike<number>, other: ArrayLike<number>): { offset: number; sure: boolean; score: number } | null => {
  const a = rises(main);
  const b = rises(other);
  const power = (x: Float64Array) => x.reduce((s, v) => s + v * v, 0);
  if (!(power(a) > 0) || !(power(b) > 0)) return null;
  let size = 1;
  while (size < a.length + b.length) size <<= 1;
  // Both are real: one transform holds them, one as its imaginary part.
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  re.set(a);
  im.set(b);
  fft(re, im);
  const cr = new Float64Array(size);
  const ci = new Float64Array(size);
  for (let k = 0; k < size; k++) {
    const m = (size - k) % size;
    const ar = (re[k] + re[m]) / 2;
    const ai = (im[k] - im[m]) / 2;
    const br = (im[k] + im[m]) / 2;
    const bi = (re[m] - re[k]) / 2;
    cr[k] = ar * br + ai * bi;
    ci[k] = ar * bi - ai * br;
  }
  fft(cr, ci, true);
  const at = (lag: number) => cr[((lag % size) + size) % size];
  // Less than 2 s (or half the shorter one) together says nothing.
  const need = Math.min(2 * OUTLINE_RATE, Math.min(a.length, b.length) / 2);
  const low = -(a.length - need);
  const high = b.length - need;
  let best = Math.ceil(low);
  for (let lag = Math.ceil(low); lag <= high; lag++) if (at(lag) > at(best)) best = lag;
  let second = 0;
  for (let lag = Math.ceil(low); lag <= high; lag++) if (Math.abs(lag - best) > OUTLINE_RATE / 4) second = Math.max(second, at(lag));
  const top = at(best);
  if (!(top > 0)) return null;
  const [l, r] = [at(best - 1), at(best + 1)];
  const bend = l - 2 * top + r;
  const part = bend < 0 ? Math.min(0.5, Math.max(-0.5, (0.5 * (l - r)) / bend)) : 0;
  return { offset: (best + part) / OUTLINE_RATE, sure: top > second * 1.4, score: second > 0 ? top / second : Infinity };
};
