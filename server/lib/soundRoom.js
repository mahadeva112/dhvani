import { Fft, FilterBank, biquad } from './soundParts.js';

/*
 * Match the room (Audio, 2026-12-30): a dub is recorded dry, the original was
 * said in a hall, a car or a garden. Asked to, this hears both and says what
 * sets them apart, in three parts that are each the user's to change:
 *
 *   tone   how bright or dull the original's voice is against the dub's
 *   room   how long the place rings, and how much of it the microphone heard
 *   air    the place's own hush, what is heard when nobody speaks
 *
 * The same sums play it in the preview and write it in the MP4 (soundMix.js).
 * Nothing is matched by itself: without a match a track is not touched.
 */

const within = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const num = (v, fallback) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const dbOf = (power) => 10 * Math.log10(power + 1e-14);

/** How much the ring turns the whole down, so a voice is as loud in the room as out of it: a gain for a share of `by`. */
export const ringKeep = (wet, by) => 1 / Math.sqrt(1 + by * by * 10 ** ((0.3 * wet[0] + 0.5 * wet[1] + 0.2 * wet[2]) / 10));

/** The bands tone and air are kept in, two thirds of an octave each. */
export const ROOM_BANDS = [80, 125, 200, 315, 500, 800, 1250, 2000, 3150, 5000, 8000, 12500];
const EDGE = 2 ** (1 / 3);
/** The room rings in three: lows, the voice's middle, and its top. */
const SPLIT = [500, 2500];
const RING_LOW = 0.12;
const RING_HIGH = 3;
export const NO_ROOM_DB = -40;

const three = (raw, lo, hi, fallback) => (Array.isArray(raw) && raw.length === 3 ? raw.map((v) => Math.round(within(num(v, fallback), lo, hi) * 100) / 100) : undefined);
const bands = (raw, lo, hi) => (Array.isArray(raw) && raw.length === ROOM_BANDS.length ? raw.map((v) => Math.round(within(num(v, 0), lo, hi) * 10) / 10) : undefined);

/** A match made safe; undefined when there is none. */
export const cleanRoom = (raw) => {
  if (!raw || typeof raw !== 'object') return undefined;
  const out = {};
  const tone = bands(raw.tone, -15, 15);
  if (tone?.some(Boolean)) out.tone = tone;
  const decay = three(raw.decay, RING_LOW, RING_HIGH, 0.4);
  const wet = three(raw.wet, NO_ROOM_DB, 12, NO_ROOM_DB);
  if (decay && wet?.some((v) => v > NO_ROOM_DB)) Object.assign(out, { decay, wet, wide: Math.round(within(num(raw.wide, 0), 0, 1) * 100) / 100 });
  const air = bands(raw.air, -120, -20);
  if (air?.some((v) => v > -110)) out.air = air;
  if (!Object.keys(out).length) return undefined;
  for (const [key, top] of [['toneBy', 150], ['roomBy', 150], ['airBy', 150]]) {
    const v = Math.round(within(num(raw[key], 100), 0, top));
    if (v !== 100) out[key] = v;
  }
  if (raw.off === true) out.off = true;
  if (typeof raw.heard === 'string' && raw.heard) out.heard = raw.heard.slice(0, 60);
  return out;
};

/* ---------- tone ---------- */

const TONE_Q = 2.1;
/** The level of a row of bells at a frequency, dB. */
const bellsAt = (filters, hz, sr) => {
  const w = (2 * Math.PI * hz) / sr;
  let db = 0;
  for (const [b0, b1, b2, a1, a2] of filters) {
    const re = (x0, x1, x2) => x0 + x1 * Math.cos(w) + x2 * Math.cos(2 * w);
    const im = (x1, x2) => x1 * Math.sin(w) + x2 * Math.sin(2 * w);
    db += 10 * Math.log10((re(b0, b1, b2) ** 2 + im(b1, b2) ** 2) / (re(1, a1, a2) ** 2 + im(a1, a2) ** 2));
  }
  return db;
};
const bells = (gains, sr) => gains.map((gain, i) => biquad('peak', ROOM_BANDS[i], sr, { q: TONE_Q, gain }));
/** The bells whose sum passes through `tone`: each one leans on its neighbours, so their own gains differ from it. */
export const toneFilters = (tone, by, sr) => {
  const want = tone.map((v) => (v * by) / 100);
  const gains = [...want];
  for (let n = 0; n < 12; n++) {
    const now = bells(gains, sr);
    ROOM_BANDS.forEach((hz, i) => (gains[i] = within(gains[i] + 0.8 * (want[i] - bellsAt(now, hz, sr)), -24, 24)));
  }
  return bells(gains, sr);
};
/** What the match's tone does at a frequency, dB: for its graph. */
export const toneGainAt = (tone, by, hz, sr = 48000) => bellsAt(toneFilters(tone, by, sr), hz, sr);

/* ---------- the room's ring ---------- */

/** The same row of numbers every time, about evenly spread from -1 to 1. */
const numbers = (seed) => {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 2 ** 31 - 1;
  };
};

/**
 * A room as a tail of noise dying away, each band at its own pace, laid over
 * the voice by convolution (in blocks, in the frequency domain). The tail
 * starts one block after the voice, about 11 ms, as a real room's does.
 */
export class Ring {
  constructor(sr, instant) {
    this.sr = sr;
    this.instant = instant;
    this.block = sr > 50000 ? 1024 : 512;
    this.size = 2 * this.block;
    this.fft = new Fft(this.size);
    this.input = new Float64Array(this.size);
    this.wet = [new Float32Array(this.block), new Float32Array(this.block)];
    this.at = 0;
    this.now = null;
    this.key = '';
    this.making = null;
    this.re = new Float64Array(this.size);
    this.im = new Float64Array(this.size);
    this.spectra = [];
    this.next = 0;
    this.quiet = Infinity;
  }
  set({ decay, wet, wide = 0 }) {
    const key = JSON.stringify([decay, wet, wide]);
    if (key === this.key) return;
    this.key = key;
    this.making = this.make(decay, wet, wide);
    if (this.instant || !this.now) while (this.step());
  }
  /** Makes one more piece of a new tail; the old one is heard until it is whole. */
  step() {
    if (!this.making) return false;
    const { value, done } = this.making.next();
    if (done) {
      this.now = value;
      this.making = null;
      return false;
    }
    return true;
  }
  *make(decay, wet, wide) {
    const { sr, block, size } = this;
    const longest = Math.max(...decay);
    const count = Math.max(1, Math.ceil((longest * sr) / block));
    const twice = (type, hz) => {
      const bank = new FilterBank(2);
      const c = biquad(type, hz, sr);
      bank.set([c, c]);
      return bank;
    };
    const lows = [twice('lowpass', SPLIT[0])];
    const mids = [twice('highpass', SPLIT[0]), twice('lowpass', SPLIT[1])];
    const highs = [twice('highpass', SPLIT[1])];
    const rate = decay.map((s) => -6.9078 / (s * sr));
    // The tail's whole energy is `wet` against the voice's, whatever its length.
    const level = decay.map((s, b) => (wet[b] <= NO_ROOM_DB ? 0 : 10 ** (wet[b] / 20) * Math.sqrt((2 * 6.9078) / (s * sr))) * Math.sqrt(3));
    const rand = [numbers(0x2f6b1d35), numbers(0x7d1c94e3)];
    const share = 1 - wide;
    const own = Math.sqrt(1 - share * share);
    const swell = 0.004 * sr;
    const out = [];
    for (let p = 0; p < count; p++) {
      const rows = [lows, mids, highs].map((filters) => ({ filters, x: [new Float32Array(block), new Float32Array(block)] }));
      for (let i = 0; i < block; i++) {
        const l = rand[0]();
        const r = share * l + own * rand[1]();
        for (const { x } of rows) {
          x[0][i] = l;
          x[1][i] = r;
        }
      }
      const re = new Float64Array(size);
      const im = new Float64Array(size);
      rows.forEach(({ filters, x }, b) => {
        for (const f of filters) f.run(x, block);
        if (!level[b]) return;
        for (let i = 0; i < block; i++) {
          const t = p * block + i;
          const g = level[b] * Math.exp(rate[b] * t) * (t < swell ? t / swell : 1);
          re[i] += g * x[0][i];
          im[i] += g * x[1][i];
        }
      });
      // Left in the real part, right in the imaginary one: one transform makes both sides' wet sound.
      this.fft.run(re, im);
      out.push([Float32Array.from(re), Float32Array.from(im)]);
      yield;
    }
    return out;
  }
  /** Adds the ring of `bufs` to them, at `gain()` for each sample. */
  run(bufs, n, gain) {
    if (this.making) for (let k = 0; k < 4 && this.step(); k++);
    const [L, R] = bufs;
    const [wl, wr] = this.wet;
    const { block, input } = this;
    let at = this.at;
    for (let i = 0; i < n; i++) {
      input[block + at] = 0.5 * (L[i] + R[i]);
      const g = gain.next();
      L[i] += g * wl[at];
      R[i] += g * wr[at];
      if (++at === block) {
        at = 0;
        this.turn();
      }
    }
    this.at = at;
  }
  turn() {
    const { block, size, input, re, im, spectra, now } = this;
    let loud = 0;
    for (let i = block; i < size; i++) loud += input[i] * input[i];
    // Silence long enough for the whole tail to have died: nothing to add up.
    this.quiet = loud === 0 ? this.quiet + 1 : 0;
    re.set(input);
    im.fill(0);
    input.copyWithin(0, block);
    const room = now.length;
    if (this.quiet > room + 1) {
      this.wet[0].fill(0);
      this.wet[1].fill(0);
      return;
    }
    this.fft.run(re, im);
    while (spectra.length < room) spectra.splice(this.next, 0, [new Float32Array(size), new Float32Array(size)]);
    if (spectra.length > room + 64) {
      // A much shorter room: the oldest go, the newest stay in their order.
      const kept = [];
      for (let k = room; k > 0; k--) kept.push(spectra[(this.next - k + spectra.length * 2) % spectra.length]);
      spectra.splice(0, spectra.length, ...kept);
      this.next = 0;
    }
    const total = spectra.length;
    const [xr, xi] = spectra[this.next];
    xr.set(re);
    xi.set(im);
    re.fill(0);
    im.fill(0);
    for (let p = 0; p < room; p++) {
      const [ar, ai] = spectra[(this.next - p + total) % total];
      const [hr, hi] = now[p];
      for (let k = 0; k < size; k++) {
        re[k] += ar[k] * hr[k] - ai[k] * hi[k];
        im[k] += ar[k] * hi[k] + ai[k] * hr[k];
      }
    }
    this.next = (this.next + 1) % total;
    this.fft.run(re, im, true);
    for (let i = 0; i < block; i++) {
      this.wet[0][i] = re[block + i];
      this.wet[1][i] = im[block + i];
    }
  }
}

/* ---------- the air ---------- */

/** Which of the bands each frequency bin of an FFT belongs between, and how far: levels go straight between their middles. */
const spread = (levels, size, sr) => {
  const bins = size / 2 + 1;
  const out = new Float64Array(bins);
  // A band's power is over its whole width: per bin, it is shared among them.
  const width = ROOM_BANDS.map((hz) => (hz * (EDGE - 1 / EDGE) * size) / sr);
  const each = levels.map((db, i) => db - 10 * Math.log10(width[i]));
  for (let k = 1; k < bins; k++) {
    const hz = (k * sr) / size;
    let i = 0;
    while (i < ROOM_BANDS.length - 1 && hz > ROOM_BANDS[i + 1]) i++;
    const j = Math.min(ROOM_BANDS.length - 1, i + 1);
    const t = i === j ? 0 : within(Math.log(hz / ROOM_BANDS[i]) / Math.log(ROOM_BANDS[j] / ROOM_BANDS[i]), 0, 1);
    out[k] = each[i] + (each[j] - each[i]) * t;
  }
  return out;
};

/** A place's hush: noise with the place's own colour, never the same moment twice, never a loop. */
export class Air {
  constructor(sr) {
    this.sr = sr;
    this.size = sr > 50000 ? 2048 : 1024;
    this.half = this.size / 2;
    this.fft = new Fft(this.size);
    this.window = Float64Array.from({ length: this.size }, (_, i) => Math.sin((Math.PI * (i + 0.5)) / this.size));
    this.re = new Float64Array(this.size);
    this.im = new Float64Array(this.size);
    this.tail = [new Float64Array(this.half), new Float64Array(this.half)];
    this.out = [new Float32Array(this.half), new Float32Array(this.half)];
    this.at = this.half;
    this.rand = numbers(0x51ab3c77);
    this.key = '';
  }
  set(levels, wide) {
    const key = JSON.stringify([levels, wide]);
    if (key === this.key) return;
    this.key = key;
    this.wide = wide;
    // Power in a bin as the amplitude that gives it: two halves of the spectrum, and the window's own share.
    this.amp = spread(levels, this.size, this.sr).map((db, k) => (k === 0 ? 0 : Math.sqrt(10 ** (db / 10) / 2) * this.size));
  }
  frame() {
    const { size, half, re, im, amp, rand, window } = this;
    re.fill(0);
    im.fill(0);
    const both = this.wide > 0.02;
    for (let k = 1; k < half; k++) {
      const a = Math.PI * rand();
      if (both) {
        // Free phases on both halves: left and right are two noises of one colour.
        const b = Math.PI * rand();
        re[k] = amp[k] * Math.cos(a) * Math.SQRT2;
        im[k] = amp[k] * Math.sin(a) * Math.SQRT2;
        re[size - k] = amp[k] * Math.cos(b) * Math.SQRT2;
        im[size - k] = amp[k] * Math.sin(b) * Math.SQRT2;
      } else {
        re[k] = re[size - k] = amp[k] * Math.cos(a);
        im[k] = amp[k] * Math.sin(a);
        im[size - k] = -im[k];
      }
    }
    this.fft.run(re, im, true);
    const sides = [re, both ? im : re];
    for (let ch = 0; ch < 2; ch++) {
      for (let i = 0; i < half; i++) {
        this.out[ch][i] = this.tail[ch][i] + sides[ch][i] * window[i];
        this.tail[ch][i] = sides[ch][half + i] * window[half + i];
      }
    }
  }
  /** Adds the hush, at `gain()` for each sample. */
  run([L, R], n, gain) {
    for (let i = 0; i < n; i++) {
      if (this.at === this.half) {
        this.frame();
        this.at = 0;
      }
      const g = gain.next();
      L[i] += g * this.out[0][this.at];
      R[i] += g * this.out[1][this.at];
      this.at++;
    }
  }
}

/* ---------- listening ---------- */

const HOP = 0.01;

/** Each band's power every 10 ms, over stretches of a sound; `parts` are their channels' samples. */
export const bandLevels = (parts, sr) => {
  const size = sr > 50000 ? 2048 : sr > 30000 ? 1024 : 512;
  const hop = Math.round(sr * HOP);
  const fft = new Fft(size);
  const window = Float64Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
  let energy = 0;
  for (const w of window) energy += w * w;
  const scale = 1 / (size * energy);
  const edges = ROOM_BANDS.map((hz) => [Math.max(1, Math.ceil((hz / EDGE) * (size / sr))), Math.max(1, Math.ceil(hz * EDGE * (size / sr)))]);
  const wide = ROOM_BANDS.map((hz) => Math.min(hz * (EDGE - 1 / EDGE) * (size / sr), size / 2));
  const levels = ROOM_BANDS.map(() => []);
  const starts = [];
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  let mid = 0;
  let side = 0;
  for (const channels of parts) {
    const L = channels[0];
    const R = channels[1] ?? L;
    starts.push(levels[0].length);
    for (let at = 0; at + size <= L.length; at += hop) {
      for (let i = 0; i < size; i++) {
        const l = L[at + i];
        const r = R[at + i];
        re[i] = l * window[i];
        im[i] = r * window[i];
        mid += (l + r) ** 2;
        side += (l - r) ** 2;
      }
      fft.run(re, im);
      edges.forEach(([a, b], n) => {
        let p = 0;
        const last = Math.max(a + 1, Math.min(b, size / 2 - 1));
        for (let k = a; k < last; k++) p += re[k] * re[k] + im[k] * im[k] + re[size - k] * re[size - k] + im[size - k] * im[size - k];
        // Both channels' power, meaned; a low band is narrower or wider than its whole bins, and is told as if it were not.
        levels[n].push((p * scale * 0.5 * wide[n]) / (last - a));
      });
    }
  }
  return { levels: levels.map((l) => Float64Array.from(l)), starts, wide: mid + side > 0 ? Math.min(1, (3 * side) / (mid + side)) : 0 };
};

const sorted = (list) => Float64Array.from(list).sort();
const at = (list, share) => (list.length ? list[Math.min(list.length - 1, Math.floor(list.length * share))] : 0);
const sum = (rows) => {
  const out = new Float64Array(rows[0].length);
  for (const row of rows) for (let i = 0; i < out.length; i++) out[i] += row[i];
  return out;
};
/** Each step meaned with its neighbours, never across two stretches. */
const eased = (x, starts, reach) => {
  const out = new Float64Array(x.length);
  starts.forEach((from, s) => {
    const to = starts[s + 1] ?? x.length;
    for (let i = from; i < to; i++) {
      let e = 0;
      let n = 0;
      for (let k = Math.max(from, i - reach); k <= Math.min(to - 1, i + reach); k++) {
        e += x[k];
        n++;
      }
      out[i] = e / n;
    }
  });
  return out;
};
/** How loud the speech is in a band: the mean of what is within 20 dB of its loud moments. */
const speechOf = (x) => {
  const loud = at(sorted(x), 0.95);
  let e = 0;
  let n = 0;
  for (const v of x) {
    if (v < loud / 100) continue;
    e += v;
    n++;
  }
  return n ? e / n : 0;
};
/** What stays when nobody speaks; 0 where the pauses are digital silence. */
const hushOf = (x, starts) => at(sorted(eased(x, starts, 4)), 0.05);

/** How much louder than its power each band is heard (BS.1770's weighting), dB. */
const EAR = [-1.5, -0.7, -0.3, 0, 0, 0.1, 0.6, 2.2, 3.5, 4, 4, 4];
const GROUPS = [[2, 3], [4, 5, 6], [7, 8, 9]];
const LAGS = [4, 8, 13, 20, 30];
const SHARES = [0.6, 0.75, 0.86, 0.94];

/**
 * How a sound falls: for each wait after a loud moment, how far down it has
 * got by then, in the slower and the quicker cases. A dry voice drops 30 dB
 * in a tenth of a second; in a hall it cannot. Levels are against the speech,
 * and nothing under `floor` counts, so a noisy place does not look like a hall.
 */
const fallsOf = (x, starts, floor) => {
  const speech = speechOf(x);
  const lowest = 10 ** (floor / 10) * speech;
  const db = Float64Array.from(x, (v) => 10 * Math.log10(Math.max(v, lowest) / speech));
  const out = [];
  for (const lag of LAGS) {
    const drops = [];
    starts.forEach((from, s) => {
      const to = (starts[s + 1] ?? db.length) - lag;
      for (let i = from; i < to; i++) if (db[i] > -9) drops.push(db[i] - db[i + lag]);
    });
    const list = sorted(drops);
    for (const share of SHARES) out.push(at(list, share));
  }
  return out;
};

const RINGS = [0.15, 0.2, 0.27, 0.36, 0.48, 0.64, 0.85, 1.1, 1.5, 2, 2.7];
const WETS = [NO_ROOM_DB, -24, -21, -18, -15, -12, -9, -6, -3, 0, 3, 6];

/** A sound's power with a room's added: the tail starts one step later and dies by 60 dB in `ring` seconds. */
const ringing = (x, starts, ring, wet) => {
  if (wet <= NO_ROOM_DB) return x;
  const keep = 10 ** ((-6 * HOP) / ring);
  const share = 10 ** (wet / 10) * (1 - keep);
  const out = new Float64Array(x.length);
  let tail = 0;
  let next = 0;
  for (let i = 0; i < x.length; i++) {
    if (i === starts[next]) {
      tail = 0;
      next++;
    }
    tail *= keep;
    out[i] = x[i] + share * tail;
    tail += x[i];
  }
  return out;
};

/**
 * What the dub needs to sound as if said where the original was: `original`
 * and `dub` are { parts, rate }, stretches where somebody speaks. Null when
 * either is too short or too quiet to tell. `sure` is how clear the room was,
 * 0 to 1: under music or a crowd it is a guess.
 */
export const listenForRoom = (original, dub) => {
  const there = bandLevels(original.parts, original.rate);
  const here = bandLevels(dub.parts, dub.rate);
  if (there.levels[0].length < 200 || here.levels[0].length < 200) return null;
  const voice = (set) => sum(set.levels.slice(2, 10));
  const loudThere = speechOf(voice(there));
  const loudHere = speechOf(voice(here));
  if (loudThere < 1e-8 || loudHere < 1e-8) return null;
  // The original's hush in every band, against its own speech.
  const hush = there.levels.map((x) => hushOf(x, there.starts));

  /* The room: the ring and its share that make the dub fall as the original does. */
  const tries = GROUPS.map((group) => {
    const a = eased(sum(group.map((b) => there.levels[b])), there.starts, 1);
    const b = eased(sum(group.map((n) => here.levels[n])), here.starts, 1);
    const speech = speechOf(a);
    const noise = hushOf(a, there.starts) / speech;
    const own = hushOf(b, here.starts) / speechOf(b);
    // As far down as both can be followed.
    const floor = within(Math.max(dbOf(noise), dbOf(own)) + 4, -34, -6);
    const wanted = fallsOf(a, there.starts, floor);
    const cost = (ring, wet) => {
      const x = ringing(b, here.starts, ring, wet);
      const level = noise * speechOf(x);
      const got = fallsOf(Float64Array.from(x, (v) => v + level), here.starts, floor);
      let e = 0;
      got.forEach((v, i) => (e += Math.abs(v - wanted[i])));
      return e / got.length;
    };
    return { cost, floor };
  });
  const grid = [];
  for (const wet of WETS) for (const ring of wet <= NO_ROOM_DB ? [0.15] : RINGS) grid.push({ ring, wet, each: tries.map(({ cost }) => cost(ring, wet)) });
  const whole = (g) => 0.25 * g.each[0] + 0.45 * g.each[1] + 0.3 * g.each[2];
  const best = grid.reduce((a, b) => (whole(b) < whole(a) ? b : a));
  const dry = grid[0];
  // A room is only added where it brings the two clearly nearer.
  const gain = whole(dry) - whole(best);
  const depth = tries.reduce((s, t) => s - t.floor, 0) / 3;
  const out = {};
  let ring = null;
  // A tail this short and this faint is the voices' own difference, not a place.
  const faint = best.ring <= 0.2 && (best.wet <= -9 || gain < 2);
  if (best.wet > NO_ROOM_DB && !faint && gain > 0.35 && gain > 0.12 * whole(dry)) {
    // Each band near the whole's answer: its own ring and share, weighed against wandering off.
    const own = GROUPS.map((_, b) => {
      let pick = { ring: best.ring, wet: best.wet };
      let least = Infinity;
      for (const g of grid) {
        if (g.wet <= NO_ROOM_DB || g.ring > best.ring * 1.8 || g.ring < best.ring / 1.8 || Math.abs(g.wet - best.wet) > 6) continue;
        const off = 0.25 * Math.abs(Math.log2(g.ring / best.ring)) + 0.04 * Math.abs(g.wet - best.wet);
        if (g.each[b] + off < least) {
          least = g.each[b] + off;
          pick = g;
        }
      }
      return pick;
    });
    ring = own;
    out.decay = own.map((g) => g.ring);
    out.wet = own.map((g) => g.wet);
    out.wide = there.wide;
  }

  /* The tone: the dub with its room against the original's speech, band by band, its hush taken out. */
  const group = (b) => (ROOM_BANDS[b] < SPLIT[0] ? 0 : ROOM_BANDS[b] < SPLIT[1] ? 1 : 2);
  const activeThere = voice(there);
  const activeHere = voice(here);
  const spoken = (x, loud, starts, all) => {
    let e = 0;
    let n = 0;
    for (let i = 0; i < x.length; i++) {
      if (all[i] < loud / 30) continue;
      e += x[i];
      n++;
    }
    return n ? e / n : 0;
  };
  const diff = ROOM_BANDS.map((_, b) => {
    const a = Math.max(0, spoken(there.levels[b], loudThere, there.starts, activeThere) - hush[b]);
    const g = ring?.[group(b)];
    const x = g ? ringing(here.levels[b], here.starts, g.ring, g.wet) : here.levels[b];
    const c = spoken(x, loudHere, here.starts, activeHere);
    // Drowned in the hush: the original says nothing about this band.
    if (a <= hush[b] * 0.25 || c <= 1e-13) return null;
    return dbOf(a) - dbOf(c);
  });
  const known = diff.map((v, i) => (v === null ? null : { v, w: ROOM_BANDS[i] >= 250 && ROOM_BANDS[i] <= 4000 ? 1 : 0.15 })).filter(Boolean);
  if (known.length >= 5) {
    const mean = known.reduce((s, k) => s + k.v * k.w, 0) / known.reduce((s, k) => s + k.w, 0);
    const full = diff.map((v, i) => {
      if (v !== null) return v - mean;
      // Nothing known here: as the nearest band that is.
      for (let d = 1; d < diff.length; d++) for (const j of [i - d, i + d]) if (j >= 0 && j < diff.length && diff[j] !== null) return (diff[j] - mean) * 0.5;
      return 0;
    });
    const tone = full.map((v, i) => 0.25 * (full[i - 1] ?? v) + 0.5 * v + 0.25 * (full[i + 1] ?? v)).map((v, i) => (i < 2 ? within(v, -8, 5) : within(v, -12, 12)));
    if (tone.some((v) => Math.abs(v) >= 1)) {
      // The voice as loud with it as without, as an ear weighs it: a match changes how it sounds, not how loud it is.
      const spokenHere = here.levels.map((x, b) => spoken(x, loudHere, here.starts, activeHere) * 10 ** (EAR[b] / 10));
      const all = (by) => spokenHere.reduce((s, p, b) => s + p * 10 ** (by[b] / 10), 0);
      const kept = dbOf(all(tone.map(() => 0))) - dbOf(all(tone));
      out.tone = tone.map((v) => Math.round(within(v + kept, -15, 15) * 10) / 10);
    }
  }

  /* The air: the original's hush, as far under the dub as it was under the original. */
  const bring = dbOf(loudHere) - dbOf(loudThere);
  const air = hush.map((p) => dbOf(p) + bring);
  const under = dbOf(sum(hush.slice(2, 10).map((p) => [p]))[0]) - dbOf(loudThere);
  if (under > -62 && under < -12) out.air = air.map((v) => Math.round(within(v, -120, -20) * 10) / 10);
  // How far the best room still is from the original, against how far down it could be followed: a hall fits closely, music under the voice does not.
  const sure = within((0.13 - whole(best) / depth) / 0.05, 0, 1);
  return { room: cleanRoom(out) ?? null, sure, ring: ring ? ring[1].ring : 0, under };
};

/** A room's ring in a word, as people say it. */
export const roomName = (seconds) => (seconds <= 0 ? 'Dry' : seconds < 0.3 ? 'Small room' : seconds < 0.55 ? 'Room' : seconds < 1 ? 'Large room' : seconds < 1.7 ? 'Hall' : 'Large hall');
