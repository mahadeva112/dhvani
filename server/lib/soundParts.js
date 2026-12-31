/*
 * The small parts the sound's sums are made of (soundMix.js, soundRoom.js):
 * filters, a delay, an FFT.
 */

/** A second-order filter's five numbers (Audio EQ Cookbook). */
export const biquad = (type, hz, sampleRate, { q = Math.SQRT1_2, gain = 0 } = {}) => {
  const w = (2 * Math.PI * Math.min(hz, sampleRate * 0.49)) / sampleRate;
  const c = Math.cos(w);
  const s = Math.sin(w);
  const alpha = s / (2 * q);
  const A = 10 ** (gain / 40);
  let b;
  let a;
  if (type === 'highpass') {
    b = [(1 + c) / 2, -(1 + c), (1 + c) / 2];
    a = [1 + alpha, -2 * c, 1 - alpha];
  } else if (type === 'lowpass') {
    b = [(1 - c) / 2, 1 - c, (1 - c) / 2];
    a = [1 + alpha, -2 * c, 1 - alpha];
  } else if (type === 'peak') {
    b = [1 + alpha * A, -2 * c, 1 - alpha * A];
    a = [1 + alpha / A, -2 * c, 1 - alpha / A];
  } else {
    const r = 2 * Math.sqrt(A) * alpha;
    const low = type === 'lowshelf' ? 1 : -1;
    b = [A * (A + 1 - low * (A - 1) * c + r), low * 2 * A * (A - 1 - low * (A + 1) * c), A * (A + 1 - low * (A - 1) * c - r)];
    a = [A + 1 + low * (A - 1) * c + r, -low * 2 * (A - 1 + low * (A + 1) * c), A + 1 + low * (A - 1) * c - r];
  }
  return [b[0] / a[0], b[1] / a[0], b[2] / a[0], a[1] / a[0], a[2] / a[0]];
};

/** Runs one filter over any number of channels, its memory kept between blocks. */
class Filter {
  constructor(coefs, channels) {
    this.c = coefs;
    this.z = Array.from({ length: channels }, () => [0, 0]);
  }
  run(bufs, n) {
    const [b0, b1, b2, a1, a2] = this.c;
    for (let ch = 0; ch < bufs.length; ch++) {
      const x = bufs[ch];
      const z = this.z[ch];
      let z1 = z[0];
      let z2 = z[1];
      for (let i = 0; i < n; i++) {
        const v = x[i];
        const y = b0 * v + z1;
        z1 = b1 * v - a1 * y + z2;
        z2 = b2 * v - a2 * y;
        x[i] = y;
      }
      // A filter ringing down to nothing would otherwise crawl through the tiniest numbers.
      z[0] = Math.abs(z1) < 1e-20 ? 0 : z1;
      z[1] = Math.abs(z2) < 1e-20 ? 0 : z2;
    }
  }
}

/** A list of filters whose numbers can change while it plays, each keeping its memory. */
export class FilterBank {
  constructor(channels) {
    this.channels = channels;
    this.filters = [];
  }
  set(list) {
    this.filters = list.map((coefs, i) => {
      const was = this.filters[i];
      if (!was) return new Filter(coefs, this.channels);
      was.c = coefs;
      return was;
    });
  }
  run(bufs, n) {
    for (const f of this.filters) f.run(bufs, n);
  }
}

/** Holds the sound back by a whole number of samples. */
export class Delay {
  constructor(length, channels) {
    this.length = length;
    this.bufs = Array.from({ length: channels }, () => new Float32Array(Math.max(1, length)));
    this.at = 0;
  }
  run(bufs, n) {
    if (!this.length) return;
    let at = this.at;
    for (let ch = 0; ch < bufs.length; ch++) {
      const line = this.bufs[ch];
      const x = bufs[ch];
      at = this.at;
      for (let i = 0; i < n; i++) {
        const v = line[at];
        line[at] = x[i];
        x[i] = v;
        if (++at === this.length) at = 0;
      }
    }
    this.at = at;
  }
}

/** A complex FFT of a fixed size, in place. */
export class Fft {
  constructor(size) {
    this.size = size;
    this.cos = new Float64Array(size / 2);
    this.sin = new Float64Array(size / 2);
    for (let i = 0; i < size / 2; i++) {
      this.cos[i] = Math.cos((2 * Math.PI * i) / size);
      this.sin[i] = Math.sin((2 * Math.PI * i) / size);
    }
    const bits = Math.log2(size);
    this.swap = new Uint32Array(size);
    for (let i = 0; i < size; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b);
      this.swap[i] = r;
    }
  }
  run(re, im, inverse = false) {
    const { size, cos, sin, swap } = this;
    for (let i = 0; i < size; i++) {
      const j = swap[i];
      if (j <= i) continue;
      let t = re[i];
      re[i] = re[j];
      re[j] = t;
      t = im[i];
      im[i] = im[j];
      im[j] = t;
    }
    const sign = inverse ? 1 : -1;
    for (let len = 2; len <= size; len <<= 1) {
      const half = len >> 1;
      const step = size / len;
      for (let i = 0; i < size; i += len) {
        for (let k = 0, w = 0; k < half; k++, w += step) {
          const wr = cos[w];
          const wi = sign * sin[w];
          const a = i + k;
          const b = a + half;
          const xr = re[b] * wr - im[b] * wi;
          const xi = re[b] * wi + im[b] * wr;
          re[b] = re[a] - xr;
          im[b] = im[a] - xi;
          re[a] += xr;
          im[a] += xi;
        }
      }
    }
    if (inverse) {
      for (let i = 0; i < size; i++) {
        re[i] /= size;
        im[i] /= size;
      }
    }
  }
}
