/**
 * Video edit's sound settings, one copy of the sums for the preview
 * (services/soundWorklet.ts runs this in an AudioWorklet) and the MP4
 * (server/lib/soundRender.js runs it on the files), so what plays is what
 * the MP4 gets.
 *
 * Three buses, the dub, the original and the music (and those the user made),
 * and each sound track before it joins its bus, go through a chain of their
 * own: low cut, hum, the AI voice clean-up (voiceClean.js), noise and echo, de-ess, gate, EQ, compressor, the match
 * to a room (soundRoom.js), gain, left to right, the volume line. The original and the music then dip under the dub, all are
 * added up, and the master chain does the rest: gain automation, multiband
 * compression, EQ, compressor, a start-to-end ramp, a limiter.
 *
 * Every setting starts off, and one that is off touches no sample. Nothing
 * here is ever turned on by itself.
 */

import { Delay, Fft, FilterBank, biquad } from './soundParts.js';
import { Air, Ring, cleanRoom, ringKeep, toneFilters } from './soundRoom.js';
import { VOICE_LATENCY, VoiceClean } from './voiceClean.js';

export { biquad };

const finite = (v, fallback) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const within = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const fromDb = (db) => 10 ** (db / 20);

/* ---------- settings ---------- */

/** The EQ's points, low to high: a shelf at each end, bells between. */
export const EQ_BANDS = [
  { hz: 120, label: '120', type: 'lowshelf' },
  { hz: 400, label: '400', type: 'peak' },
  { hz: 1000, label: '1k', type: 'peak' },
  { hz: 3000, label: '3k', type: 'peak' },
  { hz: 8000, label: '8k', type: 'highshelf' },
];
export const EQ_MAX_DB = 15;
export const SOUND_TRACKS = ['dub', 'original', 'music'];
/** A bus the user made, beside the dub's, the original's and the music's: its id starts with this. */
export const OWN_BUS = 'bus:';
export const isOwnBus = (id) => typeof id === 'string' && id.startsWith(OWN_BUS);
export const MAX_OWN_BUSES = 6;

/** A compressor as it starts: `threshold` 0 is off. */
export const COMP_START = { threshold: 0, ratio: 3, attack: 15, release: 180, makeup: 0 };

export const cleanEq = (raw) => {
  if (!Array.isArray(raw)) return undefined;
  const eq = EQ_BANDS.map((_, i) => Math.round(within(finite(raw[i], 0), -EQ_MAX_DB, EQ_MAX_DB) * 10) / 10);
  return eq.some((v) => v !== 0) ? eq : undefined;
};

export const cleanComp = (raw) => {
  if (!raw || typeof raw !== 'object') return undefined;
  const comp = {
    threshold: within(finite(raw.threshold, 0), -48, 0),
    ratio: within(finite(raw.ratio, 3), 1.5, 20),
    attack: within(finite(raw.attack, 15), 1, 200),
    release: within(finite(raw.release, 180), 20, 1000),
    makeup: within(finite(raw.makeup, 0), 0, 24),
  };
  return Object.keys(comp).some((k) => comp[k] !== COMP_START[k]) ? comp : undefined;
};

/** A track's volume line: points of level at the timeline's own seconds, in order; undefined with none. */
export const cleanLine = (raw) => {
  if (!Array.isArray(raw)) return undefined;
  const line = raw
    .filter((p) => p && Number.isFinite(p.t) && Number.isFinite(p.db))
    .map((p) => ({ t: Math.round(Math.max(0, p.t) * 1000) / 1000, db: Math.round(within(p.db, -60, 12) * 10) / 10 }))
    .sort((a, b) => a.t - b.t)
    .filter((p, n, all) => n === 0 || p.t - all[n - 1].t >= 0.005)
    .slice(0, 2000);
  return line.length ? line : undefined;
};

/** One track's settings made safe, with only what differs from off; undefined when nothing does. */
export const cleanTrackSound = (raw) => {
  if (!raw || typeof raw !== 'object') return undefined;
  const out = {};
  const put = (key, lo, hi, off = 0) => {
    const v = within(finite(raw[key], off), lo, hi);
    if (v !== off) out[key] = v;
  };
  put('gain', -60, 12);
  put('pan', -100, 100);
  put('voiceClean', 0, 100);
  put('noise', 0, 100);
  put('hum', 0, 100);
  put('echo', 0, 100);
  put('deEss', 0, 100);
  if (raw.humHz === 60) out.humHz = 60;
  if (finite(raw.lowCut, 0) >= 20) out.lowCut = within(raw.lowCut, 20, 300);
  if (finite(raw.gate, 0) < 0) out.gate = within(raw.gate, -80, -1);
  const eq = cleanEq(raw.eq);
  if (eq) out.eq = eq;
  const comp = cleanComp(raw.comp);
  if (comp) out.comp = comp;
  // The original and the music: whether they dip under the dub, and by how much, when it is not the mix's own.
  if (typeof raw.duck === 'boolean') out.duck = raw.duck;
  if (typeof raw.duckDb === 'number' && Number.isFinite(raw.duckDb)) out.duckDb = within(raw.duckDb, -24, -3);
  const room = cleanRoom(raw.room);
  if (room) out.room = room;
  const line = cleanLine(raw.line);
  if (line) out.line = line;
  return Object.keys(out).length ? out : undefined;
};

/** Every track's settings, and the master's EQ and compressor; undefined when all are off. */
export const cleanSound = (raw) => {
  if (!raw || typeof raw !== 'object') return undefined;
  const out = {};
  for (const track of [...SOUND_TRACKS, ...Object.keys(raw).filter(isOwnBus).slice(0, MAX_OWN_BUSES)]) {
    const sound = cleanTrackSound(raw[track]);
    if (sound) out[track] = sound;
  }
  const master = cleanTrackSound({ eq: raw.master?.eq, comp: raw.master?.comp });
  if (master) out.master = master;
  return Object.keys(out).length ? out : undefined;
};

const anyBand = (bands) => Array.isArray(bands) && bands.some((v) => Number.isFinite(v) && v < 0);

/** Whether any sound of the mix goes through the AI voice clean-up: its program is loaded only then. */
export const voiceCleanNeeded = (mix, strips = mix?.strips) => Object.values(mix?.sound ?? {}).some((s) => s?.voiceClean > 0) || Boolean(strips?.some((s) => s?.sound?.voiceClean > 0));

/** Whether the mix has a setting this file does (else the MP4's sound is mixed as it always was, by ffmpeg). */
export const soundNeeded = (mix) => {
  if (cleanSound(mix?.sound)) return true;
  if (mix?.strips?.some((s) => cleanTrackSound(s?.sound))) return true;
  const m = mix?.master;
  return Boolean(m && (anyBand(m.bands) || m.ceilingDb || m.startDb || m.endDb || m.bed || m.bass || m.mid || m.treble || m.threshold || m.voice || m.highPass || m.gateDb || m.automation?.length));
};

/* ---------- the EQ ---------- */

const eqFilters = (eq, sr) => (eq ? EQ_BANDS.map((b, i) => biquad(b.type, b.hz, sr, { gain: eq[i], q: b.type === 'peak' ? 1 : Math.SQRT1_2 })) : []);

/** The EQ's level at a frequency, dB: what the graph draws. */
export const eqGainAt = (eq, hz, sampleRate = 48000) => {
  if (!eq) return 0;
  const w = (2 * Math.PI * hz) / sampleRate;
  let db = 0;
  for (const [b0, b1, b2, a1, a2] of eqFilters(eq, sampleRate)) {
    const re = (x0, x1, x2) => x0 + x1 * Math.cos(w) + x2 * Math.cos(2 * w);
    const im = (x1, x2) => x1 * Math.sin(w) + x2 * Math.sin(2 * w);
    db += 10 * Math.log10((re(b0, b1, b2) ** 2 + im(b1, b2) ** 2) / (re(1, a1, a2) ** 2 + im(a1, a2) ** 2));
  }
  return db;
};

/* ---------- compressor, gate, de-ess ---------- */

/**
 * ffmpeg's acompressor (and sidechaincompress, given a `key`), its own sums:
 * RMS detection with the channels averaged, a soft knee of 2.83. The mix's
 * duck and compressor have always been those, so projects sound as they did.
 */
export class Compressor {
  constructor(sampleRate) {
    this.sr = sampleRate;
    this.slope = 0;
    this.on = false;
  }
  set({ threshold, ratio, attack, release, makeup = 0 }) {
    const knee = 2.82843;
    this.on = true;
    this.ratio = ratio;
    this.up = Math.min(1, 1 / ((attack * this.sr) / 4000));
    this.down = Math.min(1, 1 / ((release * this.sr) / 4000));
    this.thres = Math.log(threshold);
    this.kneeStart = Math.log(threshold / Math.sqrt(knee));
    this.kneeStop = Math.log(threshold * Math.sqrt(knee));
    this.from = (threshold / Math.sqrt(knee)) ** 2;
    this.squeezed = (this.kneeStop - this.thres) / ratio + this.thres;
    this.makeup = fromDb(makeup);
  }
  run(bufs, n, key = bufs) {
    if (!this.on) return;
    const { up, down, ratio, thres, kneeStart, kneeStop, squeezed, from, makeup } = this;
    let lin = this.slope;
    const keys = key.length;
    for (let i = 0; i < n; i++) {
      let level = 0;
      for (let ch = 0; ch < keys; ch++) level += Math.abs(key[ch][i]);
      level /= keys;
      level *= level;
      lin += (level - lin) * (level > lin ? up : down);
      let gain = makeup;
      if (lin > from) {
        const s = Math.log(lin) * 0.5;
        let g = (s - thres) / ratio + thres;
        if (s < kneeStop) {
          // The knee: a smooth curve from no change to the full ratio.
          const width = kneeStop - kneeStart;
          const t = (s - kneeStart) / width;
          const m0 = width;
          const m1 = width / ratio;
          const t2 = t * t;
          const t3 = t2 * t;
          g = kneeStart + m0 * t + (-3 * kneeStart - 2 * m0 + 3 * squeezed - m1) * t2 + (2 * kneeStart + m0 - 2 * squeezed + m1) * t3;
        }
        gain *= Math.exp(g - s);
      }
      if (gain !== 1) for (let ch = 0; ch < bufs.length; ch++) bufs[ch][i] *= gain;
    }
    this.slope = lin < 1e-20 ? 0 : lin;
  }
}

/** Turns down what is quieter than the threshold (3 dB for each dB under it, 24 dB at most). */
class Gate {
  constructor(sr) {
    this.up = 1 - Math.exp(-1 / (0.005 * sr));
    this.down = 1 - Math.exp(-1 / (0.09 * sr));
    this.power = 0;
  }
  run(bufs, n, threshold) {
    let p = this.power;
    for (let i = 0; i < n; i++) {
      let e = 0;
      for (const b of bufs) e += b[i] * b[i];
      e /= bufs.length;
      p += (e - p) * (e > p ? this.up : this.down);
      const under = 10 * Math.log10(p + 1e-12) - threshold;
      if (under < 0) {
        const g = fromDb(Math.max(-24, under * 2));
        for (const b of bufs) b[i] *= g;
      }
    }
    this.power = p < 1e-20 ? 0 : p;
  }
}

/** Softens sharp s sounds: the top of the voice is turned down only while it stands out from the rest. */
class DeEsser {
  constructor(sr, channels) {
    // Split at 5.5 kHz (Linkwitz-Riley, 4th order): the two halves add up to a flat whole.
    const lp = biquad('lowpass', 5500, sr);
    const hp = biquad('highpass', 5500, sr);
    this.low = new FilterBank(channels);
    this.low.set([lp, lp]);
    this.high = new FilterBank(channels);
    this.high.set([hp, hp]);
    this.up = 1 - Math.exp(-1 / (0.0015 * sr));
    this.down = 1 - Math.exp(-1 / (0.04 * sr));
    this.top = 0;
    this.all = 0;
    this.tops = Array.from({ length: channels }, () => new Float32Array(0));
  }
  run(bufs, n, amount) {
    if (this.tops[0].length < n) this.tops = this.tops.map(() => new Float32Array(n));
    const tops = this.tops;
    bufs.forEach((b, ch) => tops[ch].set(b.subarray(0, n)));
    this.low.run(bufs, n);
    this.high.run(tops, n);
    for (let i = 0; i < n; i++) {
      let top = 0;
      let all = 0;
      for (let ch = 0; ch < bufs.length; ch++) {
        top += tops[ch][i] ** 2;
        all += (tops[ch][i] + bufs[ch][i]) ** 2;
      }
      this.top += (top - this.top) * (top > this.top ? this.up : this.down);
      this.all += (all - this.all) * (all > this.all ? this.up : this.down);
      const over = this.all < 1e-7 ? 0 : 10 * Math.log10((this.top + 1e-12) / this.all) + 10;
      const g = over > 0 ? fromDb(-Math.min(16 * amount, over * 1.8 * amount)) : 1;
      for (let ch = 0; ch < bufs.length; ch++) bufs[ch][i] += g * tops[ch][i];
    }
  }
}

/* ---------- noise and echo ---------- */

/** How long a window noise and echo are heard in: about 21 ms. It holds the sound back by as much. */
export const spectralSize = (sampleRate) => (sampleRate > 50000 ? 2048 : 1024);

/**
 * Takes out steady noise and a room's echo. The noise is what stays in each
 * band when nobody speaks: the quietest level of the last second and a half,
 * digital silence not counted. The echo is what is left ringing 50 ms after a
 * sound. Each band is then turned down by how much of it is noise or echo,
 * never below a floor set by the amount, so nothing is gated to dead silence.
 * Both channels share one gain, so the stereo picture stays.
 */
class Spectral {
  constructor(sr) {
    const size = spectralSize(sr);
    this.size = size;
    this.hop = size / 4;
    this.fft = new Fft(size);
    this.window = new Float64Array(size);
    for (let i = 0; i < size; i++) this.window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size);
    const bins = size / 2 + 1;
    this.bins = bins;
    this.in = [new Float32Array(size), new Float32Array(size)];
    this.out = [new Float64Array(size), new Float64Array(size)];
    this.at = 0;
    this.count = 0;
    this.re = new Float64Array(size);
    this.im = new Float64Array(size);
    this.power = new Float64Array(bins);
    this.smooth = new Float64Array(bins);
    this.clean = new Float64Array(bins);
    this.gain = new Float64Array(bins).fill(1);
    this.raw = new Float64Array(bins).fill(1);
    this.low = new Float64Array(bins).fill(Infinity);
    this.lows = Array.from({ length: 6 }, () => new Float64Array(bins).fill(Infinity));
    this.lowAt = 0;
    this.lowCount = 0;
    this.lowFrames = Math.max(8, Math.round((0.25 * sr) / this.hop));
    this.tail = new Float64Array(bins);
    const late = Math.max(1, Math.round((0.048 * sr) / this.hop));
    this.tails = Array.from({ length: late }, () => new Float64Array(bins));
    this.tailAt = 0;
    // A room of about half a second: 60 dB of ring in that time.
    this.decay = 10 ** ((-6 * this.hop) / (0.5 * sr));
    this.lateShare = 10 ** ((-6 * 0.048) / 0.5);
    this.heard = false;
  }
  run(bufs, n, noise, echo) {
    const L = bufs[0];
    const R = bufs[1];
    for (let i = 0; i < n; i++) {
      const at = this.at;
      const l = L[i];
      const r = R[i];
      L[i] = this.out[0][at];
      R[i] = this.out[1][at];
      this.out[0][at] = 0;
      this.out[1][at] = 0;
      this.in[0][at] = l;
      this.in[1][at] = r;
      this.at = at + 1 === this.size ? 0 : at + 1;
      if (++this.count === this.hop) {
        this.count = 0;
        this.frame(noise, echo);
      }
    }
  }
  frame(noise, echo) {
    const { size, bins, re, im, window, power, smooth, gain, raw, clean, low, lows, tail } = this;
    let total = 0;
    for (let i = 0, j = this.at; i < size; i++) {
      re[i] = this.in[0][j] * window[i];
      im[i] = this.in[1][j] * window[i];
      total += re[i] * re[i] + im[i] * im[i];
      if (++j === size) j = 0;
    }
    if (total === 0) return;
    this.fft.run(re, im);
    // Left in the real part and right in the imaginary one: bins k and -k together hold both channels' power.
    for (let k = 0; k < bins; k++) {
      const m = k === 0 ? 0 : size - k;
      const mm = m === size ? 0 : m;
      power[k] = (re[k] * re[k] + im[k] * im[k] + re[mm] * re[mm] + im[mm] * im[mm]) * 0.5;
    }
    const silent = total / size < 1e-9;
    const late = this.tails[this.tailAt];
    if (!silent) {
      const keep = this.heard ? 0.85 : 0;
      this.heard = true;
      for (let k = 0; k < bins; k++) {
        smooth[k] = keep * smooth[k] + (1 - keep) * power[k];
        if (smooth[k] < low[k]) low[k] = smooth[k];
      }
      if (++this.lowCount >= this.lowFrames) {
        this.lowCount = 0;
        lows[this.lowAt].set(low);
        this.lowAt = (this.lowAt + 1) % lows.length;
        low.set(smooth);
      }
    }
    const over = 1.6 * (1 + 1.5 * noise);
    const floor = Math.min(fromDb(-30 * noise), fromDb(-18 * echo));
    for (let k = 0; k < bins; k++) {
      let bad = 0;
      if (noise > 0) {
        let least = low[k];
        for (let s = 0; s < lows.length; s++) if (lows[s][k] < least) least = lows[s][k];
        if (least !== Infinity) bad += least * over;
      }
      if (echo > 0) bad += late[k] * this.lateShare * echo * 1.4;
      if (bad <= 0) {
        raw[k] = 1;
        clean[k] = power[k];
        continue;
      }
      const post = power[k] / bad;
      const prior = 0.94 * (clean[k] / bad) + 0.06 * Math.max(0, post - 1);
      const g = Math.max(floor, prior / (1 + prior));
      raw[k] = g;
      clean[k] = g * g * power[k];
    }
    for (let k = 0; k < bins; k++) {
      tail[k] = Math.max(power[k], tail[k] * this.decay);
      late[k] = tail[k];
    }
    this.tailAt = (this.tailAt + 1) % this.tails.length;
    // Neighbouring bands move together a little, so no single band chirps.
    for (let k = 0; k < bins; k++) gain[k] = 0.25 * raw[k > 0 ? k - 1 : 0] + 0.5 * raw[k] + 0.25 * raw[k < bins - 1 ? k + 1 : k];
    for (let k = 0; k < bins; k++) {
      const g = gain[k];
      re[k] *= g;
      im[k] *= g;
      if (k > 0 && k < size / 2) {
        re[size - k] *= g;
        im[size - k] *= g;
      }
    }
    this.fft.run(re, im, true);
    for (let i = 0, j = this.at; i < size; i++) {
      const w = window[i] / 1.5;
      this.out[0][j] += re[i] * w;
      this.out[1][j] += im[i] * w;
      if (++j === size) j = 0;
    }
  }
}

/* ---------- one track ---------- */

/** A level that glides to where it is set, so a slider moved while it plays never clicks. */
class Glide {
  constructor(sr, value, instant) {
    this.value = value;
    this.to = value;
    this.step = instant ? 1 : 1 - Math.exp(-1 / (0.015 * sr));
  }
  next() {
    if (this.value !== this.to) {
      this.value += (this.to - this.value) * this.step;
      if (Math.abs(this.to - this.value) < 1e-5) this.value = this.to;
    }
    return this.value;
  }
}

/** A track's chain, over left and right. */
class TrackChain {
  constructor(sr, instant, turn = 0) {
    this.sr = sr;
    this.turn = turn;
    this.s = {};
    this.lowCut = new FilterBank(2);
    this.hum = new FilterBank(2);
    this.eq = new FilterBank(2);
    this.comp = new Compressor(sr);
    this.gate = new Gate(sr);
    this.deEss = null;
    this.spectral = null;
    this.voice = null;
    this.left = new Glide(sr, 1, instant);
    this.right = new Glide(sr, 1, instant);
    this.instant = instant;
    this.tone = new FilterBank(2);
    this.ring = null;
    this.ringBy = new Glide(sr, 0, instant);
    this.keep = new Glide(sr, 1, instant);
    this.air = null;
    this.airBy = new Glide(sr, 0, instant);
    this.line = null;
  }
  get heavy() {
    return this.s.noise > 0 || this.s.echo > 0;
  }
  /** How many samples late the track comes out: what the clean-ups hold back. */
  get late() {
    return (this.heavy ? spectralSize(this.sr) : 0) + (this.s.voiceClean > 0 ? VOICE_LATENCY : 0);
  }
  /** `level`: the level around it (the original's own, the music and original together), as a gain. */
  set(sound, level = 1) {
    const s = sound ?? {};
    const sr = this.sr;
    this.s = s;
    this.lowCut.set(s.lowCut ? [biquad('highpass', s.lowCut, sr)] : []);
    // Mains hum: the note and its overtones, each a narrow dip.
    const base = s.humHz === 60 ? 60 : 50;
    this.hum.set(s.hum > 0 ? Array.from({ length: 8 }, (_, i) => biquad('peak', base * (i + 1), sr, { q: 18 + 6 * i, gain: -0.36 * s.hum })) : []);
    this.eq.set(eqFilters(s.eq, sr));
    if (s.comp?.threshold < 0) this.comp.set({ ...s.comp, threshold: fromDb(s.comp.threshold) });
    else this.comp.on = false;
    if (this.heavy) this.spectral ??= new Spectral(sr);
    else this.spectral = null;
    if (s.voiceClean > 0) this.voice ??= new VoiceClean(this.turn);
    else this.voice = null;
    if (s.deEss > 0) this.deEss ??= new DeEsser(sr, 2);
    else this.deEss = null;
    const gain = level * fromDb(s.gain ?? 0);
    const pan = (s.pan ?? 0) / 100;
    // The match: its tone, its ring, its hush, each as much as asked.
    const room = s.room?.off ? undefined : s.room;
    this.tone.set(room?.tone && room.toneBy !== 0 ? toneFilters(room.tone, room.toneBy ?? 100, sr) : []);
    const ringBy = room?.wet ? (room.roomBy ?? 100) / 100 : 0;
    if (ringBy > 0) (this.ring ??= new Ring(sr, this.instant)).set(room);
    else if (this.instant) this.ring = null;
    this.ringBy.to = ringBy;
    this.keep.to = ringBy > 0 ? ringKeep(room.wet, ringBy) : 1;
    const airBy = room?.air ? (room.airBy ?? 100) / 100 : 0;
    if (airBy > 0) (this.air ??= new Air(sr)).set(room.air, room.wide ?? 0);
    else if (this.instant) this.air = null;
    this.airTo = airBy;
    this.line = s.line ?? null;
    this.left.to = gain * Math.min(1, 1 - pan);
    this.right.to = gain * Math.min(1, 1 + pan);
  }
  /** `t`: the timeline's time at the first sample; `still`: the player stands, so a place's hush is not heard either. */
  run(bufs, n, t = 0, still = false) {
    const { s } = this;
    this.lowCut.run(bufs, n);
    this.hum.run(bufs, n);
    this.voice?.run(bufs, n, s.voiceClean / 100);
    this.spectral?.run(bufs, n, (s.noise ?? 0) / 100, (s.echo ?? 0) / 100);
    this.deEss?.run(bufs, n, s.deEss / 100);
    if (s.gate) this.gate.run(bufs, n, s.gate);
    this.eq.run(bufs, n);
    this.comp.run(bufs, n);
    this.tone.run(bufs, n);
    if (this.ring) {
      this.ring.run(bufs, n, this.ringBy);
      for (let i = 0; i < n; i++) {
        const g = this.keep.next();
        bufs[0][i] *= g;
        bufs[1][i] *= g;
      }
      if (this.ringBy.to === 0 && this.ringBy.value === 0 && this.keep.value === 1) this.ring = null;
    }
    if (this.air) {
      this.airBy.to = still ? 0 : this.airTo;
      this.air.run(bufs, n, this.airBy);
      if (this.airTo === 0 && this.airBy.value === 0) this.air = null;
    }
    const [L, R] = bufs;
    const { left, right } = this;
    if (left.value !== 1 || left.to !== 1 || right.value !== 1 || right.to !== 1) {
      for (let i = 0; i < n; i++) {
        L[i] *= left.next();
        R[i] *= right.next();
      }
    }
    if (this.line) levelAlong(bufs, n, t - this.late / this.sr, this.sr, (time) => lineAt(this.line, time));
  }
}

/* ---------- the master ---------- */

/** Three bands split at 200 Hz and 4 kHz (Linkwitz-Riley, 4th order), each compressed by its own threshold. */
class Multiband {
  constructor(sr, channels) {
    const twice = (type, hz) => {
      const bank = new FilterBank(channels);
      const c = biquad(type, hz, sr);
      bank.set([c, c]);
      return bank;
    };
    this.low = twice('lowpass', 200);
    this.rest = twice('highpass', 200);
    this.mid = twice('lowpass', 4000);
    this.high = twice('highpass', 4000);
    // The low band goes through the 4 kHz split too, so the three add up to a flat whole.
    this.lowA = twice('lowpass', 4000);
    this.lowB = twice('highpass', 4000);
    this.comps = [0, 1, 2].map(() => new Compressor(sr));
    this.channels = channels;
    this.room = 0;
  }
  set(bands) {
    this.comps.forEach((comp, i) => {
      if (Number.isFinite(bands[i]) && bands[i] < 0) comp.set({ threshold: fromDb(bands[i]), ratio: 3, attack: 12, release: 150 });
      else comp.on = false;
    });
  }
  run(bufs, n) {
    if (this.room < n) {
      const make = () => Array.from({ length: this.channels }, () => new Float32Array(n));
      this.b = [make(), make(), make(), make()];
      this.room = n;
    }
    const [low, lowHigh, mid, high] = this.b;
    bufs.forEach((x, ch) => {
      low[ch].set(x.subarray(0, n));
      mid[ch].set(x.subarray(0, n));
    });
    this.low.run(low, n);
    this.rest.run(mid, n);
    mid.forEach((x, ch) => high[ch].set(x));
    this.mid.run(mid, n);
    this.high.run(high, n);
    low.forEach((x, ch) => lowHigh[ch].set(x));
    this.lowA.run(low, n);
    this.lowB.run(lowHigh, n);
    low.forEach((x, ch) => {
      for (let i = 0; i < n; i++) x[i] += lowHigh[ch][i];
    });
    this.comps[0].run(low, n);
    this.comps[1].run(mid, n);
    this.comps[2].run(high, n);
    bufs.forEach((x, ch) => {
      for (let i = 0; i < n; i++) x[i] = low[ch][i] + mid[ch][i] + high[ch][i];
    });
  }
}

/** Keeps every sample under a ceiling, turning down 5 ms ahead of a peak so it never distorts. */
class Limiter {
  constructor(sr, channels) {
    this.length = Math.round(0.005 * sr);
    this.delay = new Delay(this.length, channels);
    // The gain asked for at each sample, its least over the look-ahead, then averaged over it.
    this.wants = new Float32Array(this.length).fill(1);
    this.eased = new Float64Array(this.length).fill(1);
    this.sum = this.length;
    this.at = 0;
    this.least = 1;
    this.leastAge = 0;
    this.hold = 1;
    this.back = 1 - Math.exp(-1 / (0.05 * sr));
  }
  run(bufs, n, ceiling) {
    const { length, wants, eased } = this;
    const gains = this.gains?.length >= n ? this.gains : (this.gains = new Float32Array(n));
    for (let i = 0; i < n; i++) {
      let peak = 0;
      for (const b of bufs) {
        const a = Math.abs(b[i]);
        if (a > peak) peak = a;
      }
      const want = peak > ceiling ? ceiling / peak : 1;
      wants[this.at] = want;
      if (want <= this.least) {
        this.least = want;
        this.leastAge = 0;
      } else if (++this.leastAge >= length) {
        this.least = 1;
        for (let k = 0; k < length; k++) {
          const j = (this.at - k + length) % length;
          if (wants[j] < this.least) {
            this.least = wants[j];
            this.leastAge = k;
          }
        }
        if (this.least === 1) this.leastAge = 0;
      }
      this.hold = this.least < this.hold ? this.least : this.hold + (this.least - this.hold) * this.back;
      this.sum += this.hold - eased[this.at];
      eased[this.at] = this.hold;
      gains[i] = Math.min(1, this.sum / length);
      this.at = this.at + 1 === length ? 0 : this.at + 1;
    }
    this.delay.run(bufs, n);
    for (const b of bufs) {
      for (let i = 0; i < n; i++) {
        const v = b[i] * gains[i];
        b[i] = v > ceiling ? ceiling : v < -ceiling ? -ceiling : v;
      }
    }
  }
}

const levelOf = (p) => p.db ?? p.v;
/** A line of points, { t, db } or the master's { t, v }, at `t`: straight between them, held at the ends. */
const lineAt = (points, t) => {
  let lo = 0;
  let hi = points.length - 1;
  if (t <= points[0].t) return levelOf(points[0]);
  if (t >= points[hi].t) return levelOf(points[hi]);
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (points[mid].t <= t) lo = mid;
    else hi = mid;
  }
  const a = points[lo];
  const b = points[hi];
  return levelOf(a) + ((levelOf(b) - levelOf(a)) * (t - a.t)) / Math.max(1e-6, b.t - a.t);
};
/** A level that changes over time, worked out every 64 samples and straight between. */
const levelAlong = (bufs, n, t, sr, dbAt) => {
  let from = fromDb(dbAt(t));
  for (let i = 0; i < n; i += 64) {
    const m = Math.min(64, n - i);
    const to = fromDb(dbAt(t + (i + m) / sr));
    const step = (to - from) / m;
    if (from !== 1 || step !== 0) for (const b of bufs) for (let k = 0; k < m; k++) b[i + k] *= from + step * k;
    from = to;
  }
};

/** The compressor's ratio for a dip of about `db` under speech at the dub's usual level. */
export const duckRatio = (db = -9) => Math.min(20, Math.max(1.5, 1 + Math.abs(Number(db) || 9) / 2.2));

/** How many channels a layout has, and ffmpeg's name for it. */
export const layoutChannels = (layout) => (layout === '7.1.4' ? 12 : layout === '5.1' ? 6 : 2);

/** The whole mix: the buses in, and the sound tracks that join them; the finished sound out. */
export class SoundMixer {
  /** `instant`: settings take hold at once (a file), not over 15 ms (while it plays). */
  constructor(sampleRate, { layout = null, instant = false } = {}) {
    this.sr = sampleRate;
    this.layout = layout === '5.1' || layout === '7.1.4' ? layout : null;
    this.channels = layoutChannels(this.layout);
    this.instant = instant;
    this.chains = 0;
    this.tracks = {};
    this.waits = {};
    this.ducks = {};
    this.own = {};
    this.strips = [];
    this.stripAlign = 0;
    for (const t of SOUND_TRACKS) this.bus(t);
    this.multiband = null;
    this.limiter = null;
    this.eq = new FilterBank(this.channels);
    this.comp = new Compressor(sampleRate);
    this.align = 0;
    this.gain = new Glide(sampleRate, 1, instant);
    this.set({});
  }

  /** How many samples the sound comes out late. */
  get latency() {
    return this.stripAlign + this.align + (this.limiter ? this.limiter.length : 0);
  }

  /** A bus's chain, made the first time it is asked for. */
  bus(id) {
    this.waits[id] ??= null;
    this.ducks[id] ??= new Compressor(this.sr);
    return (this.tracks[id] ??= new TrackChain(this.sr, this.instant, this.chains++));
  }

  /**
   * `mix`: Video edit's mix (services/videoEdit.ts VideoMix). `listen`: what is
   * muted while listening ({ dub, original, music, and any own bus }), never in
   * a file. `strips`: the sound tracks that come in by themselves, each
   * { id, bus, sound }; without them the music comes in as one.
   */
  set(mix, { span = null, listen = null, strips = [] } = {}) {
    const m = mix.master ?? {};
    const sound = cleanSound(mix.sound) ?? {};
    const db = (v) => fromDb(within(finite(v, 0), -60, 12));
    const heard = (t) => (listen?.[t] === false ? 0 : 1);
    const bed = db(m.bed);
    const swing = m.layout === 'stereo' ? { dub: finite(m.voicePan, 0), bed: finite(m.bedPan, 0) } : { dub: 0, bed: 0 };
    const withPan = (s, pan) => (pan ? { ...s, pan: within((s?.pan ?? 0) + pan, -100, 100) } : s);
    this.on = { dub: true, original: Boolean(mix.original), music: mix.tracks !== false };
    this.tracks.dub.set(withPan(sound.dub, swing.dub), heard('dub'));
    this.tracks.original.set(withPan(sound.original, swing.bed), this.on.original ? bed * fromDb(finite(mix.originalDb, 0)) * heard('original') : 0);
    this.tracks.music.set(withPan(sound.music, swing.bed), this.on.music ? bed * heard('music') : 0);
    // The user's own buses: only those a track goes to.
    const owned = [...new Set(strips.map((s) => s.bus).filter(isOwnBus))].slice(0, MAX_OWN_BUSES);
    for (const id of Object.keys(this.own)) if (!owned.includes(id)) for (const kept of [this.own, this.tracks, this.waits, this.ducks]) delete kept[id];
    for (const id of owned) {
      this.own[id] ??= [new Float32Array(0), new Float32Array(0)];
      this.bus(id).set(withPan(sound[id], swing.bed), this.on.music ? bed * heard(id) : 0);
    }
    this.all = [...SOUND_TRACKS, ...owned];
    this.beds = ['original', 'music', ...owned];
    for (const t of this.beds) {
      const on = sound[t]?.duck ?? mix.duck !== false;
      if (on) this.ducks[t].set({ threshold: 0.02, ratio: duckRatio(sound[t]?.duckDb ?? mix.duckDb), attack: 40, release: 450 });
      else this.ducks[t].on = false;
    }
    // The sound tracks, each with its own chain, kept by its id as tracks come and go.
    const was = new Map(this.strips.map((s) => [s.id, s]));
    this.strips = strips.map(({ id, bus, sound: own }) => {
      const strip = was.get(id) ?? { id, chain: new TrackChain(this.sr, this.instant, this.chains++), wait: null };
      strip.bus = this.all.includes(bus) && bus !== 'original' ? bus : 'music';
      strip.chain.set(cleanTrackSound(own));
      return strip;
    });
    // Noise and echo hold a track back 21 ms, the voice clean-up 30: the others wait for it, so all stay together. First among the tracks, then among the buses.
    const holdBack = (chain, wait, by) => {
      const length = by - (chain?.late ?? 0);
      return (wait?.length ?? 0) === length ? wait : length ? new Delay(length, 2) : null;
    };
    this.stripAlign = Math.max(0, ...this.strips.map((s) => s.chain.late));
    for (const s of this.strips) s.wait = holdBack(s.chain, s.wait, this.stripAlign);
    this.direct ??= {};
    for (const t of SOUND_TRACKS) this.direct[t] = holdBack(null, this.direct[t], this.stripAlign);
    const align = Math.max(...this.all.map((t) => this.tracks[t].late));
    for (const t of this.all) this.waits[t] = holdBack(this.tracks[t], this.waits[t], align);
    this.align = align;
    if (anyBand(m.bands)) {
      this.multiband ??= new Multiband(this.sr, this.channels);
      this.multiband.set(m.bands);
    } else this.multiband = null;
    this.eq.set(eqFilters(sound.master?.eq, this.sr));
    if (sound.master?.comp?.threshold < 0) this.comp.set({ ...sound.master.comp, threshold: fromDb(sound.master.comp.threshold) });
    else this.comp.on = false;
    this.automation = Array.isArray(m.automation) && m.automation.length ? m.automation.filter((p) => Number.isFinite(p?.t) && Number.isFinite(p?.v)).slice(0, 48) : null;
    if (this.automation?.length === 0) this.automation = null;
    this.ramp = span && (m.startDb || m.endDb) ? { from: finite(m.startDb, 0), to: finite(m.endDb, 0), start: span.start, length: Math.max(0.01, span.end - span.start) } : null;
    this.ceiling = finite(m.ceilingDb, 0) < 0 ? fromDb(m.ceilingDb) : 0;
    if (this.ceiling) this.limiter ??= new Limiter(this.sr, this.channels);
    else this.limiter = null;
    this.rear = this.layout ? (finite(m.rearDb, -12) <= -60 ? 0 : fromDb(finite(m.rearDb, -12))) : 0;
    this.height = this.layout === '7.1.4' ? (finite(m.heightDb, -18) <= -60 ? 0 : fromDb(finite(m.heightDb, -18))) : 0;
  }

  /**
   * Mixes `n` samples. `buses`: { dub, original, music }, each [left, right], and
   * `strips`, the tracks in the order they were set, all changed in place. `t`:
   * the timeline's time at the first; `still`: the player stands.
   */
  run(buses, out, n, t = 0, still = false) {
    for (const id in this.own) {
      if (this.own[id][0].length < n) this.own[id] = [new Float32Array(n), new Float32Array(n)];
      for (const b of this.own[id]) b.fill(0, 0, n);
    }
    if (this.stripAlign) for (const track of SOUND_TRACKS) this.direct[track]?.run(buses[track], n);
    this.strips.forEach((strip, k) => {
      const bufs = buses.strips?.[k];
      if (!bufs) return;
      strip.chain.run(bufs, n, t, still);
      strip.wait?.run(bufs, n);
      const into = this.own[strip.bus] ?? buses[strip.bus];
      for (let ch = 0; ch < 2; ch++) for (let i = 0; i < n; i++) into[ch][i] += bufs[ch][i];
    });
    const early = t - this.stripAlign / this.sr;
    for (const track of this.all) {
      const bufs = this.own[track] ?? buses[track];
      this.tracks[track].run(bufs, n, early, still);
      this.waits[track]?.run(bufs, n);
    }
    const { dub, original, music } = buses;
    if (this.on.original) this.ducks.original.run(original, n, dub);
    if (this.on.music) {
      this.ducks.music.run(music, n, dub);
      // The own buses dip by themselves, then go with the music from here.
      for (const id in this.own) {
        this.ducks[id].run(this.own[id], n, dub);
        for (let ch = 0; ch < 2; ch++) for (let i = 0; i < n; i++) music[ch][i] += this.own[id][ch][i];
      }
    }
    const [L, R] = out;
    if (this.layout) {
      const [, , C, LFE, BL, BR] = out;
      for (let i = 0; i < n; i++) {
        const l = original[0][i] + music[0][i];
        const r = original[1][i] + music[1][i];
        L[i] = l;
        R[i] = r;
        C[i] = 0.5 * (dub[0][i] + dub[1][i]);
        LFE[i] = 0;
        BL[i] = l * this.rear;
        BR[i] = r * this.rear;
        if (out.length === 12) {
          out[6][i] = BL[i];
          out[7][i] = BR[i];
          out[8][i] = out[10][i] = l * this.height;
          out[9][i] = out[11][i] = r * this.height;
        }
      }
    } else {
      for (let i = 0; i < n; i++) {
        L[i] = dub[0][i] + original[0][i] + music[0][i];
        R[i] = dub[1][i] + original[1][i] + music[1][i];
      }
    }
    const at = early - this.align / this.sr;
    if (this.automation) levelAlong(out, n, at, this.sr, (time) => lineAt(this.automation, time));
    this.multiband?.run(out, n);
    this.eq.run(out, n);
    this.comp.run(out, n);
    if (this.ramp) {
      const { from, to, start, length } = this.ramp;
      levelAlong(out, n, at, this.sr, (time) => from + (to - from) * within((time - start) / length, 0, 1));
    }
    this.limiter?.run(out, n, this.ceiling);
  }
}

/* ---------- loudness ---------- */

/** Loudness as broadcast measures it (ITU BS.1770): the power of the K-weighted sound, in 100 ms steps. */
export class LoudnessMeter {
  constructor(sr, channels = 2) {
    const shelf = () => {
      const G = 3.999843853973347;
      const Q = 0.7071752369554196;
      const K = Math.tan((Math.PI * 1681.974450955533) / sr);
      const Vh = 10 ** (G / 20);
      const Vb = Vh ** 0.4996667741545416;
      const a0 = 1 + K / Q + K * K;
      return [(Vh + (Vb * K) / Q + K * K) / a0, (2 * (K * K - Vh)) / a0, (Vh - (Vb * K) / Q + K * K) / a0, (2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0];
    };
    const cut = () => {
      const Q = 0.5003270373238773;
      const K = Math.tan((Math.PI * 38.13547087602444) / sr);
      const a0 = 1 + K / Q + K * K;
      return [1, -2, 1, (2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0];
    };
    this.bank = new FilterBank(channels);
    this.bank.set([shelf(), cut()]);
    this.step = Math.round(sr * 0.1);
    this.count = 0;
    this.sum = 0;
    this.peak = 0;
    this.bufs = Array.from({ length: channels }, () => new Float32Array(0));
  }
  /** `onStep(power, peak)` for every 100 ms heard. */
  run(bufs, n, onStep) {
    if (this.bufs[0].length < n) this.bufs = this.bufs.map(() => new Float32Array(n));
    bufs.forEach((b, ch) => this.bufs[ch].set(b.subarray(0, n)));
    for (const b of bufs) {
      for (let i = 0; i < n; i++) {
        const a = Math.abs(b[i]);
        if (a > this.peak) this.peak = a;
      }
    }
    this.bank.run(this.bufs, n);
    for (let i = 0; i < n; i++) {
      for (const b of this.bufs) this.sum += b[i] * b[i];
      if (++this.count === this.step) {
        onStep(this.sum / this.step, this.peak);
        this.count = 0;
        this.sum = 0;
        this.peak = 0;
      }
    }
  }
}

export const lufsOf = (power) => (power > 0 ? -0.691 + 10 * Math.log10(power) : -Infinity);

/** The whole's loudness from its 100 ms steps in order (undefined where nothing was heard): 400 ms blocks, the quiet ones left out as the standard says. */
export const integratedLufs = (steps) => {
  const blocks = [];
  for (let i = 0; i + 3 < steps.length; i++) {
    if (steps[i] === undefined || steps[i + 1] === undefined || steps[i + 2] === undefined || steps[i + 3] === undefined) continue;
    blocks.push((steps[i] + steps[i + 1] + steps[i + 2] + steps[i + 3]) / 4);
  }
  const mean = (list) => list.reduce((s, v) => s + v, 0) / list.length;
  const loud = blocks.filter((p) => lufsOf(p) > -70);
  if (!loud.length) return -Infinity;
  const gate = lufsOf(mean(loud)) - 10;
  const kept = loud.filter((p) => lufsOf(p) > gate);
  return kept.length ? lufsOf(mean(kept)) : -Infinity;
};

/* ---------- listen and set ---------- */

/**
 * Settings for Clean up from the sound itself: `parts` are stretches of the
 * track, each its channels' samples. Only measures: the user asks for it, sees
 * what it set, and can change it.
 */
export const listenForCleanUp = (parts, sampleRate) => {
  const frame = Math.round(sampleRate * 0.03);
  const levels = [];
  const quiet = [];
  for (const channels of parts) {
    const x = channels[0];
    for (let at = 0; at + frame <= x.length; at += frame) {
      let e = 0;
      for (const ch of channels) for (let i = at; i < at + frame; i++) e += ch[i] * ch[i];
      e /= frame * channels.length;
      if (e > 1e-9) levels.push({ db: 10 * Math.log10(e), x, at });
    }
  }
  if (levels.length < 30) return null;
  const sorted = levels.map((l) => l.db).sort((a, b) => a - b);
  const at = (share) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))];
  const floor = at(0.08);
  const voice = at(0.9);
  const apart = voice - floor;
  for (const l of levels) if (l.db <= floor + 4) quiet.push(l);
  // How loud one frequency is against its neighbours, over a stretch long enough to tell 50 from 60.
  const tone = (x, hz) => {
    const w = (2 * Math.PI * hz) / sampleRate;
    let s1 = 0;
    let s2 = 0;
    for (let i = 0; i < x.length; i++) {
      const s = x[i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / x.length)) + 2 * Math.cos(w) * s1 - s2;
      s2 = s1;
      s1 = s;
    }
    return s1 * s1 + s2 * s2 - 2 * Math.cos(w) * s1 * s2;
  };
  const humOf = (hz) => {
    let sum = 0;
    let n = 0;
    for (const channels of parts) {
      const x = channels[0];
      if (x.length < sampleRate) continue;
      for (const k of [1, 2, 3]) {
        const here = tone(x, hz * k);
        const beside = (tone(x, hz * k - 7) + tone(x, hz * k + 7)) / 2;
        sum += 10 * Math.log10((here + 1e-9) / (beside + 1e-9));
        n++;
      }
    }
    return n ? sum / n : 0;
  };
  const hum50 = humOf(50);
  const hum60 = humOf(60);
  const hum = Math.max(hum50, hum60);
  // The bottom of the track and its sharp top, against the whole.
  const share = (type, hz) => {
    let part = 0;
    let all = 0;
    const peaks = [];
    for (const channels of parts) {
      const y = Float32Array.from(channels[0]);
      const f = new FilterBank(1);
      const c = biquad(type, hz, sampleRate);
      f.set([c, c]);
      f.run([y], y.length);
      for (let i = 0; i + frame <= y.length; i += frame) {
        let p = 0;
        let a = 0;
        for (let k = i; k < i + frame; k++) {
          p += y[k] * y[k];
          a += channels[0][k] * channels[0][k];
        }
        part += p;
        all += a;
        if (10 * Math.log10(a / frame + 1e-12) > voice - 25) peaks.push(10 * Math.log10((p + 1e-12) / (a + 1e-12)));
      }
    }
    peaks.sort((a, b) => a - b);
    return { db: 10 * Math.log10((part + 1e-12) / (all + 1e-12)), top: peaks.length ? peaks[Math.floor(peaks.length * 0.97)] : -60 };
  };
  const bottom = share('lowpass', 70);
  const sharp = share('highpass', 5500);
  // How fast the sound falls after a word: a dry room drops 25 dB within 100 ms, an echoing one rings on.
  const falls = [];
  for (let i = 1; i + 6 < levels.length; i++) {
    if (levels[i].db < voice - 6 || levels[i + 1].db > levels[i].db - 3) continue;
    let ends = i + 1;
    while (ends < i + 12 && ends + 1 < levels.length && levels[ends].x === levels[i].x && levels[ends + 1].db < levels[ends].db && levels[ends].db > floor + 6) ends++;
    const drop = levels[i].db - levels[ends].db;
    if (ends - i >= 2 && drop > 8) falls.push(drop / ((ends - i) * 0.03));
  }
  falls.sort((a, b) => a - b);
  const fall = falls.length >= 5 ? falls[Math.floor(falls.length / 2)] : Infinity;
  const step5 = (v) => Math.round(within(v, 0, 100) / 5) * 5;
  const out = {
    noise: apart >= 45 ? 0 : step5((48 - apart) * 2.2),
    hum: hum > 9 ? step5((hum - 4) * 4) : 0,
    echo: fall < 170 ? step5((190 - fall) * 0.5) : 0,
    deEss: sharp.top > -7 ? step5((sharp.top + 12) * 5) : 0,
    lowCut: bottom.db > -32 ? 80 : 0,
  };
  if (out.hum && hum60 > hum50) out.humHz = 60;
  return out;
};
