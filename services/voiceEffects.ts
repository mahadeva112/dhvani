/**
 * The voice changer's effects, on plain samples: made on this computer, free,
 * and always exactly as long as what went in, so a line keeps its place. The
 * level comes back as it was too (an effect changes the sound, not how loud
 * the line is). No Web Audio in here: it runs in a worker (voiceEffects.worker.ts)
 * and is tested as numbers.
 */

export type VoiceEffect = 'studio' | 'deep' | 'high' | 'radio' | 'whisper' | 'robot';

export const VOICE_EFFECTS: { id: VoiceEffect; label: string; hint: string }[] = [
  { id: 'studio', label: 'Studio', hint: 'Clear, close, even' },
  { id: 'deep', label: 'Deeper', hint: 'Lower pitch, fuller' },
  { id: 'high', label: 'Brighter', hint: 'Higher pitch, lighter' },
  { id: 'radio', label: 'Vintage radio', hint: 'Narrow, an old set' },
  { id: 'whisper', label: 'Whisper', hint: 'Breath in place of the voice' },
  { id: 'robot', label: 'Robot', hint: 'One flat tone' },
];

export const effectLabel = (id: string | undefined) => VOICE_EFFECTS.find((e) => e.id === id)?.label ?? 'Effect';

/* ---------- Filters (the Audio EQ Cookbook's) ---------- */

type Kind = 'lowpass' | 'highpass' | 'bandpass' | 'peaking' | 'lowshelf' | 'highshelf';

/** `samples` through one biquad filter, as a new array. */
const filter = (samples: Float32Array, rate: number, kind: Kind, freq: number, { q = Math.SQRT1_2, gainDb = 0 } = {}): Float32Array => {
  const w = (2 * Math.PI * Math.min(freq, rate * 0.45)) / rate;
  const cos = Math.cos(w);
  const alpha = Math.sin(w) / (2 * q);
  const a = 10 ** (gainDb / 40);
  const root = 2 * Math.sqrt(a) * alpha;
  const [b0, b1, b2, a0, a1, a2] = {
    lowpass: [(1 - cos) / 2, 1 - cos, (1 - cos) / 2, 1 + alpha, -2 * cos, 1 - alpha],
    highpass: [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2, 1 + alpha, -2 * cos, 1 - alpha],
    bandpass: [alpha, 0, -alpha, 1 + alpha, -2 * cos, 1 - alpha],
    peaking: [1 + alpha * a, -2 * cos, 1 - alpha * a, 1 + alpha / a, -2 * cos, 1 - alpha / a],
    lowshelf: [a * (a + 1 - (a - 1) * cos + root), 2 * a * (a - 1 - (a + 1) * cos), a * (a + 1 - (a - 1) * cos - root), a + 1 + (a - 1) * cos + root, -2 * (a - 1 + (a + 1) * cos), a + 1 + (a - 1) * cos - root],
    highshelf: [a * (a + 1 + (a - 1) * cos + root), -2 * a * (a - 1 + (a + 1) * cos), a * (a + 1 + (a - 1) * cos - root), a + 1 - (a - 1) * cos + root, 2 * (a - 1 - (a + 1) * cos), a + 1 - (a - 1) * cos - root],
  }[kind];
  const out = new Float32Array(samples.length);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < samples.length; i++) {
    const x = samples[i];
    const y = (b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    out[i] = y;
  }
  return out;
};

/* ---------- Level ---------- */

/** RMS of the parts that are speech, not the pauses; 0 for silence. */
const speechLevel = (samples: Float32Array, rate: number) => {
  const size = Math.max(1, Math.round(rate * 0.05));
  let sum = 0;
  let count = 0;
  for (let at = 0; at < samples.length; at += size) {
    const end = Math.min(samples.length, at + size);
    let part = 0;
    for (let i = at; i < end; i++) part += samples[i] * samples[i];
    if (part / (end - at) >= 1e-5) {
      sum += part;
      count += end - at;
    }
  }
  return count > 0 ? Math.sqrt(sum / count) : 0;
};

/** `samples` at `level`, held back where that would clip. */
const atLevel = (samples: Float32Array, rate: number, level: number) => {
  const now = speechLevel(samples, rate);
  if (!(now > 0) || !(level > 0)) return samples;
  let peak = 0;
  for (let i = 0; i < samples.length; i++) peak = Math.max(peak, Math.abs(samples[i]));
  const gain = Math.min(level / now, peak > 0 ? 0.98 / peak : Infinity);
  return samples.map((s) => s * gain);
};

/** Evens out loud and soft: what is over `share` of the speech level is held back by `ratio`. */
const compress = (samples: Float32Array, rate: number, ratio: number, share = 0.7) => {
  const threshold = speechLevel(samples, rate) * share;
  if (!(threshold > 0)) return samples;
  const attack = Math.exp(-1 / (0.005 * rate));
  const release = Math.exp(-1 / (0.15 * rate));
  const out = new Float32Array(samples.length);
  let envelope = 0;
  for (let i = 0; i < samples.length; i++) {
    const level = Math.abs(samples[i]);
    const hold = level > envelope ? attack : release;
    envelope = hold * envelope + (1 - hold) * level;
    out[i] = envelope > threshold ? samples[i] * (envelope / threshold) ** (1 / ratio - 1) : samples[i];
  }
  return out;
};

/* ---------- Pitch ---------- */

/** `samples` as `length` samples with the pitch kept: short windows laid down again, each where it carries on from the last best (WSOLA). */
export const stretchTo = (samples: Float32Array, rate: number, length: number): Float32Array => {
  const out = new Float32Array(length);
  const size = Math.round(rate * 0.04) & ~1;
  if (samples.length < size * 2 || length < size * 2) {
    for (let i = 0; i < length; i++) out[i] = samples[Math.min(samples.length - 1, Math.floor((i * samples.length) / length))] ?? 0;
    return out;
  }
  const hop = size / 2;
  const slack = Math.round(rate * 0.012);
  const window = Float32Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
  const step = Math.max(1, Math.round(rate / 12000));
  let from = 0;
  // The first window is laid down whole, so the start is not faded in.
  for (let i = 0; i < hop; i++) out[i] = samples[i];
  for (let at = 0; at < length; at += hop) {
    for (let i = 0; i < size && at + i < length; i++) out[at + i] += (samples[from + i] ?? 0) * (at === 0 && i < hop ? 0 : window[i]);
    const ideal = Math.round(((at + hop) * samples.length) / length);
    const follow = from + hop;
    let best = ideal;
    let most = -Infinity;
    for (let shift = -slack; shift <= slack; shift += step) {
      const start = ideal + shift;
      if (start < 0 || start + size > samples.length) continue;
      let match = 0;
      let energy = 1e-9;
      for (let i = 0; i < hop; i += step) {
        const s = samples[start + i];
        match += s * (samples[follow + i] ?? 0);
        energy += s * s;
      }
      const score = match / Math.sqrt(energy);
      if (score > most) {
        most = score;
        best = start;
      }
    }
    from = Math.max(0, Math.min(best, samples.length));
  }
  return out;
};

/** `samples` at `ratio` times the pitch, as long as before. */
export const shiftPitch = (samples: Float32Array, rate: number, ratio: number): Float32Array => {
  const longer = stretchTo(samples, rate, Math.max(1, Math.round(samples.length * ratio)));
  // Played `ratio` times as fast, anything over the new top would fold back down.
  const safe = ratio > 1 ? filter(longer, rate, 'lowpass', (rate * 0.45) / ratio) : longer;
  const out = new Float32Array(samples.length);
  const scale = safe.length / samples.length;
  for (let i = 0; i < out.length; i++) {
    const at = i * scale;
    const n = Math.floor(at);
    const t = at - n;
    const p0 = safe[Math.max(0, n - 1)];
    const p1 = safe[n] ?? 0;
    const p2 = safe[Math.min(safe.length - 1, n + 1)];
    const p3 = safe[Math.min(safe.length - 1, n + 2)];
    out[i] = p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
  }
  return out;
};

/* ---------- The words on another sound ---------- */

const BANDS = 22;

/** The voice's words spoken by `carrier`: how loud each band of the voice is, put on the same band of the carrier (a channel vocoder). */
const speakWith = (voice: Float32Array, carrier: Float32Array, rate: number) => {
  const low = 120;
  const high = Math.min(9000, rate * 0.42);
  const out = new Float32Array(voice.length);
  const smooth = Math.exp(-1 / (0.008 * rate));
  for (let b = 0; b < BANDS; b++) {
    const freq = low * (high / low) ** (b / (BANDS - 1));
    const said = filter(filter(voice, rate, 'bandpass', freq, { q: 5 }), rate, 'bandpass', freq, { q: 5 });
    const sound = filter(filter(carrier, rate, 'bandpass', freq, { q: 5 }), rate, 'bandpass', freq, { q: 5 });
    let envelope = 0;
    for (let i = 0; i < out.length; i++) {
      envelope = smooth * envelope + (1 - smooth) * Math.abs(said[i]);
      out[i] += envelope * sound[i];
    }
  }
  // A band of a band is very soft: brought back up, so the level is measured on speech and not on its loudest moments.
  const power = (sound: Float32Array) => Math.sqrt(sound.reduce((sum, v) => sum + v * v, 0) / Math.max(1, sound.length));
  const gain = power(voice) / (power(out) || 1);
  // The narrow bands ring on into a pause: closed as the voice itself stops.
  const open = speechLevel(voice, rate) * 0.15;
  let heard = 0;
  return out.map((v, i) => {
    heard = Math.max(Math.abs(voice[i]), heard * smooth);
    return v * gain * Math.min(1, heard / open);
  });
};

/** The same noise every time, so the same line gives the same take. */
const noise = (length: number) => {
  let seed = 22222;
  return Float32Array.from({ length }, () => {
    seed = (seed * 16807) % 2147483647;
    return (seed / 2147483647) * 2 - 1;
  });
};

const buzz = (length: number, rate: number, freq: number) =>
  Float32Array.from({ length }, (_, i) => {
    const phase = ((i * freq) / rate) % 1;
    return phase * 2 - 1;
  });

/** `samples` with `effect` on them: as many samples, at the same level. */
export const applyVoiceEffect = (samples: Float32Array, rate: number, effect: VoiceEffect): Float32Array => {
  const level = speechLevel(samples, rate);
  if (!(level > 0)) return samples.slice();
  const eq = (sound: Float32Array, ...bands: [Kind, number, { q?: number; gainDb?: number }?][]) => bands.reduce((s, [kind, freq, options]) => filter(s, rate, kind, freq, options), sound);
  const made = {
    studio: () => compress(eq(samples, ['highpass', 75], ['peaking', 250, { q: 1, gainDb: -2 }], ['peaking', 3400, { q: 1, gainDb: 3.5 }], ['highshelf', 9000, { gainDb: 2 }]), rate, 2.5),
    deep: () => eq(shiftPitch(samples, rate, 0.82), ['lowshelf', 200, { gainDb: 3 }]),
    high: () => eq(shiftPitch(samples, rate, 1.2), ['highpass', 120], ['highshelf', 3000, { gainDb: 2 }]),
    radio: () => compress(eq(samples, ['highpass', 380], ['highpass', 380], ['lowpass', 3200], ['lowpass', 3200], ['peaking', 1600, { q: 1, gainDb: 5 }]), rate, 4).map((s) => Math.tanh((s / level) * 0.9) * level),
    whisper: () => eq(speakWith(samples, noise(samples.length), rate), ['highpass', 300], ['highshelf', 3000, { gainDb: 4 }]),
    robot: () => speakWith(samples, buzz(samples.length, rate, 110), rate),
  }[effect]();
  return atLevel(made, rate, level);
};
