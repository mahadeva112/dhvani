/*
 * The beats of a piece of music (Studio step 2, 2026-12-30), for the marks on
 * the ruler and the magnet. How much new sound there is, 100 times a second,
 * band by band; the tempo that repeats best in that; then the row of beats
 * that lies best on the attacks and keeps to that tempo (Ellis, 2007). Which
 * of them opens a bar is where the low sounds come in.
 */

export interface MusicBeats {
  /** Seconds in the file. */
  beats: number[];
  /** Every `bar`th beat from `first` on opens a bar. */
  bar: number;
  first: number;
  bpm: number;
}

const RATE = 11025;
const SIZE = 512;
const HOP = 110;
const FPS = RATE / HOP;
const BANDS = 24;
const LOW_BANDS = 5;

/** Channels as one, at about 11 kHz: enough for beats, and quick. */
const lowRate = (channels: readonly Float32Array[], sampleRate: number): Float32Array => {
  const step = sampleRate / RATE;
  const n = Math.floor((channels[0]?.length ?? 0) / step);
  const out = new Float32Array(n);
  for (const data of channels)
    for (let i = 0; i < n; i++) {
      const a = Math.floor(i * step);
      const b = Math.max(a + 1, Math.floor((i + 1) * step));
      let sum = 0;
      for (let k = a; k < b; k++) sum += data[k];
      out[i] += sum / (b - a) / channels.length;
    }
  return out;
};

/** In place, radix 2. */
const fft = (re: Float32Array, im: Float32Array) => {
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
  for (let len = 2; len <= n; len <<= 1) {
    const step = (-2 * Math.PI) / len;
    for (let k = 0; k < len / 2; k++) {
      const c = Math.cos(step * k);
      const s = Math.sin(step * k);
      for (let i = k; i < n; i += len) {
        const j = i + len / 2;
        const x = re[j] * c - im[j] * s;
        const y = re[j] * s + im[j] * c;
        re[j] = re[i] - x;
        im[j] = im[i] - y;
        re[i] += x;
        im[i] += y;
      }
    }
  }
};

/** Bands as the ear has them: narrow below, wide above. */
const bandEdges = (): number[] => {
  const mel = (f: number) => 2595 * Math.log10(1 + f / 700);
  const hz = (m: number) => 700 * (10 ** (m / 2595) - 1);
  const top = mel(5000);
  const low = mel(40);
  return Array.from({ length: BANDS + 1 }, (_, i) => Math.max(1, Math.round((hz(low + ((top - low) * i) / BANDS) * SIZE) / RATE)));
};

/** The page goes on while a long song is read. */
const breathe = () => new Promise<void>((done) => setTimeout(done));

const attacks = async (sound: Float32Array): Promise<{ all: Float32Array; low: Float32Array; loud: Float32Array }> => {
  const frames = Math.max(0, Math.floor((sound.length - SIZE) / HOP) + 1);
  const all = new Float32Array(frames);
  const low = new Float32Array(frames);
  const loud = new Float32Array(frames);
  const edges = bandEdges();
  const window = Float32Array.from({ length: SIZE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE));
  const re = new Float32Array(SIZE);
  const im = new Float32Array(SIZE);
  let was = new Float32Array(BANDS);
  let now = new Float32Array(BANDS);
  let wasLoud = new Float32Array(BANDS);
  let nowLoud = new Float32Array(BANDS);
  for (let f = 0; f < frames; f++) {
    if (f % 1500 === 1499) await breathe();
    for (let i = 0; i < SIZE; i++) re[i] = sound[f * HOP + i] * window[i];
    im.fill(0);
    fft(re, im);
    for (let b = 0; b < BANDS; b++) {
      let sum = 0;
      const to = Math.max(edges[b] + 1, edges[b + 1]);
      for (let k = edges[b]; k < to; k++) sum += re[k] * re[k] + im[k] * im[k];
      now[b] = Math.log10(1e-4 + sum / (to - edges[b]));
      nowLoud[b] = Math.sqrt(sum);
      const rise = f > 0 ? Math.max(0, now[b] - was[b]) : 0;
      all[f] += rise;
      if (b < LOW_BANDS) low[f] += rise;
      if (f > 0) loud[f] += Math.max(0, nowLoud[b] - wasLoud[b]);
    }
    [was, now] = [now, was];
    [wasLoud, nowLoud] = [nowLoud, wasLoud];
  }
  return { all, low, loud };
};

/** What stands out from half a second around it, with a spread of 1. */
const standsOut = (x: Float32Array): Float32Array => {
  const half = Math.round(FPS / 4);
  const out = new Float32Array(x.length);
  const sums = new Float64Array(x.length + 1);
  for (let i = 0; i < x.length; i++) sums[i + 1] = sums[i] + x[i];
  let square = 0;
  for (let i = 0; i < x.length; i++) {
    const a = Math.max(0, i - half);
    const b = Math.min(x.length, i + half + 1);
    out[i] = Math.max(0, x[i] - (sums[b] - sums[a]) / (b - a));
    square += out[i] * out[i];
  }
  const spread = Math.sqrt(square / Math.max(1, x.length)) || 1;
  for (let i = 0; i < out.length; i++) out[i] /= spread;
  return out;
};

/** Frames from one beat to the next, and how well it repeats (0–1); hands and feet like about 120 a minute. */
const tempoOf = (sharp: Float32Array): { period: number; sure: number } => {
  // A little spread out: the beats of most tempos do not fall on whole frames.
  const x = sharp.map((v, i) => (2 * v + 1.4 * ((sharp[i - 1] ?? 0) + (sharp[i + 1] ?? 0)) + 0.5 * ((sharp[i - 2] ?? 0) + (sharp[i + 2] ?? 0))) / 5.8);
  const lo = Math.round((FPS * 60) / 210);
  const hi = Math.round((FPS * 60) / 55);
  const at = (lag: number) => {
    let sum = 0;
    for (let i = lag; i < x.length; i++) sum += x[i] * x[i - lag];
    return sum / Math.max(1, x.length - lag);
  };
  // What any row of attacks has with itself moved along, beat or no beat, taken off.
  let mean = 0;
  for (const v of x) mean += v / x.length;
  const own = at(0) - mean * mean || 1;
  const raw: number[] = [];
  for (let lag = 0; lag <= hi * 4 + 2; lag++) raw.push(lag >= lo - 1 ? at(lag) - mean * mean : 0);
  let best = lo;
  let most = -1;
  for (let lag = lo; lag <= hi; lag++) {
    // A tempo repeats at two and four beats as well.
    const two = Math.max(raw[lag * 2 - 1], raw[lag * 2], raw[lag * 2 + 1]);
    const four = Math.max(raw[lag * 4 - 2], raw[lag * 4 - 1], raw[lag * 4], raw[lag * 4 + 1], raw[lag * 4 + 2]);
    const near = Math.exp(-0.5 * (Math.log2((FPS * 60) / lag / 120) / 0.7) ** 2);
    const score = (raw[lag] + 0.4 * two + 0.2 * four) * near;
    if (score > most) {
      most = score;
      best = lag;
    }
  }
  // Between two frames: where the top of the hill is.
  const [a, b, c] = [raw[best - 1], raw[best], raw[best + 1]];
  const off = a - 2 * b + c < 0 ? (0.5 * (a - c)) / (a - 2 * b + c) : 0;
  return { period: best + Math.max(-0.5, Math.min(0.5, off)), sure: raw[best] / own };
};

const rowOf = (x: Float32Array, period: number): number[] => {
  const score = new Float32Array(x.length);
  const from = new Int32Array(x.length).fill(-1);
  const near = Math.max(1, Math.round(period / 2));
  const far = Math.round(period * 2);
  const cost = Float32Array.from({ length: far + 1 }, (_, d) => (d < near ? 0 : 100 * Math.log(d / period) ** 2));
  for (let i = 0; i < x.length; i++) {
    let best = 0;
    for (let d = near; d <= far && d <= i; d++) {
      const s = score[i - d] - cost[d];
      if (s > best) {
        best = s;
        from[i] = i - d;
      }
    }
    score[i] = x[i] + best;
  }
  let at = -1;
  for (let i = Math.max(0, x.length - Math.round(period * 1.5)); i < x.length; i++) if (at < 0 || score[i] > score[at]) at = i;
  const row: number[] = [];
  for (let i = at; i >= 0; i = from[i]) row.push(i);
  return row.reverse();
};

/** The beats of a sound; null where there is no steady beat to be found (speech, a drone, silence). */
export const findBeats = async (channels: readonly Float32Array[], sampleRate: number): Promise<MusicBeats | null> => {
  const sound = lowRate(channels, sampleRate);
  if (sound.length < RATE * 3) return null;
  const { all, low, loud } = await attacks(sound);
  // A held note changes a hair from one moment to the next: no attack at all.
  if ([...all].sort((a, b) => a - b)[Math.floor(all.length * 0.98)] < 1) return null;
  // Any attack counts, a loud one more: a hat between two beats is not a beat.
  const force = standsOut(loud);
  const x = standsOut(all).map((v, i) => (v + force[i]) / 2);
  let { period, sure } = tempoOf(x);
  await breathe();
  let row = rowOf(x, period);
  if (row.length < 6) return null;
  // Taken off where the music has not begun or is over: beats on nothing.
  const heard = (i: number) => {
    let most = 0;
    for (let k = Math.max(0, i - 3); k <= Math.min(x.length - 1, i + 3); k++) most = Math.max(most, x[k]);
    return most;
  };
  // Quick, and every second one weak: the hats between the beats were counted too.
  const fast = (FPS * 60) / period;
  if (fast > 108) {
    const mean = (odd: number) => {
      const those = row.filter((_, n) => n % 2 === odd).map((i) => Math.max(...force.subarray(Math.max(0, i - 3), i + 4)));
      return those.reduce((sum, v) => sum + v, 0) / Math.max(1, those.length);
    };
    const [a, b] = [mean(0), mean(1)];
    if (Math.max(a, b) > (fast > 125 ? 2 : 2.5) * Math.min(a, b)) {
      row = row.filter((_, n) => n % 2 === (a > b ? 0 : 1));
      period *= 2;
    }
  }
  const strength = row.map(heard);
  const first = strength.findIndex((v) => v > 0.6);
  const last = strength.length - 1 - [...strength].reverse().findIndex((v) => v > 0.6);
  if (first < 0) return null;
  row = row.slice(first, last + 1);
  if (row.length < 6) return null;
  // Speech has attacks but no row of them: about 0.04 for people talking, over 0.4 for drums.
  const on = row.reduce((sum, i) => sum + heard(i), 0) / row.length;
  const gaps = row.slice(1).map((v, n) => v - row[n]);
  const even = gaps.filter((g) => Math.abs(g - period) < period * 0.12).length / gaps.length;
  if (sure < 0.18 || on < 1.2 || even < 0.7) return null;
  const bass = standsOut(low);
  const lift = row.map((i) => Math.max(...bass.subarray(Math.max(0, i - 3), i + 4)));
  const opens = (bar: number) => {
    const mean = Array.from({ length: bar }, (_, k) => {
      const those = lift.filter((_, n) => n % bar === k);
      return those.reduce((sum, v) => sum + v, 0) / Math.max(1, those.length);
    });
    const top = mean.indexOf(Math.max(...mean));
    return { top, by: mean[top] - mean.reduce((sum, v) => sum + v, 0) / bar };
  };
  const [three, four] = [opens(3), opens(4)];
  const bar = row.length >= 24 && three.by > four.by * 1.5 && three.by > 0.3 ? 3 : 4;
  // The attack is in the middle of the frame it is first heard in, a little before the frame's own middle.
  const time = (i: number) => (i * HOP + SIZE / 2) / RATE;
  const sorted = [...gaps].sort((a, b) => a - b);
  return { beats: row.map((i) => Math.round(time(i) * 1000) / 1000), bar, first: (bar === 3 ? three : four).top, bpm: Math.round((FPS * 60) / (gaps.length > 8 ? (row[row.length - 1] - row[0]) / gaps.length : sorted[sorted.length >> 1])) };
};

/** A mark on the timeline: a beat, or one that opens a bar. */
export interface BeatMark {
  t: number;
  bar: boolean;
}

/** The beats of a file where a stretch of it plays: `from`–`to` of the file at `start`, `rate` times as fast. */
export const beatsAt = (found: MusicBeats, part: { start: number; from: number; to: number; rate: number }): BeatMark[] => {
  const rate = part.rate || 1;
  return found.beats.flatMap((b, n) => (b >= part.from - 1e-3 && b < part.to - 1e-3 ? [{ t: Math.round((part.start + (b - part.from) / rate) * 1000) / 1000, bar: (n - found.first) % found.bar === 0 }] : []));
};

const read = new WeakMap<AudioBuffer, Promise<MusicBeats | null>>();
/** Read once for each file, and kept while it is open. */
export const beatsOfBuffer = (buffer: AudioBuffer): Promise<MusicBeats | null> => {
  let found = read.get(buffer);
  if (!found) {
    found = findBeats(Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, c) => buffer.getChannelData(c)), buffer.sampleRate);
    read.set(buffer, found);
  }
  return found;
};
