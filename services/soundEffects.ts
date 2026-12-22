/*
 * The sound effects at hand: worked out here, sample by sample, so they are
 * free, need no internet and belong to nobody (services/soundFiles.ts: as files,
 * and any other sound made by ElevenLabs).
 */

export const SOUND_RATE = 48000;
const RATE = SOUND_RATE;
const TAU = Math.PI * 2;

/** The same noise each time, so a sound is always the same sound. */
const noiseFrom = (seed: number) => {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x80000000 - 1;
  };
};

/** Noise through a band that moves: `freq` and `q` at each time; one side of the stereo. */
const band = (n: number, seed: number, freq: (t: number) => number, q: number) => {
  const next = noiseFrom(seed);
  const out = new Float32Array(n);
  let low = 0;
  let mid = 0;
  for (let i = 0; i < n; i++) {
    // A state variable filter: steady while its frequency sweeps.
    const g = Math.tan((Math.PI * Math.min(RATE * 0.45, freq(i / RATE))) / RATE);
    const k = 1 / q;
    const a = 1 / (1 + g * (g + k));
    const high = (next() - (g + k) * mid - low) * a;
    const b = g * high + mid;
    const l = g * b + low;
    mid = g * high + b;
    low = g * b + l;
    out[i] = b * k;
  }
  return out;
};

type Draw = (t: number, i: number) => number;
type Recipe = { seconds: number; left: Draw; right?: Draw };

/** Up to `peak` seconds and away again, both ends at nothing. */
const swell = (t: number, peak: number, end: number, sharp = 2) => (t < peak ? (t / peak) ** sharp : Math.max(0, 1 - (t - peak) / (end - peak)) ** sharp);
const fall = (t: number, half: number) => 2 ** (-t / half);
/** A tone whose pitch moves: its phase is the sum of what it passed. */
const glide = (n: number, freq: (t: number) => number) => {
  const out = new Float32Array(n);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    out[i] = Math.sin(phase);
    phase += (TAU * freq(i / RATE)) / RATE;
  }
  return out;
};
const samples = (seconds: number) => Math.round(seconds * RATE);

const whoosh = (seconds: number, low: number, high: number, peak: number, q = 1.2): Recipe => {
  const n = samples(seconds);
  const sweep = (t: number) => low + (high - low) * swell(t, peak, seconds, 1.5);
  const a = band(n, 11, sweep, q);
  const b = band(n, 29, sweep, q);
  // It passes from left to right.
  return { seconds, left: (t, i) => a[i] * swell(t, peak, seconds) * Math.cos((t / seconds) * 0.9), right: (t, i) => b[i] * swell(t, peak, seconds) * Math.sin(0.65 + (t / seconds) * 0.9) };
};
const bell = (seconds: number, notes: { f: number; at: number }[], half: number): Recipe => ({
  seconds,
  left: (t) =>
    notes.reduce((sum, { f, at }) => {
      const u = t - at;
      if (u < 0) return sum;
      return sum + Math.min(1, u * 400) * (Math.sin(TAU * f * u) * fall(u, half) + 0.35 * Math.sin(TAU * f * 2.76 * u) * fall(u, half / 3) + 0.15 * Math.sin(TAU * f * 5.4 * u) * fall(u, half / 6));
    }, 0),
});
const impact = (seconds: number, from: number, to: number, half: number, click: number): Recipe => {
  const n = samples(seconds);
  const body = glide(n, (t) => to + (from - to) * fall(t, 0.03));
  const air = band(n, 5, (t) => 200 + 2600 * fall(t, 0.05), 0.8);
  return { seconds, left: (t, i) => Math.min(1, t * 1500) * (body[i] * fall(t, half) + click * air[i] * fall(t, 0.05)) };
};
const tap = (seconds: number, freq: number, half: number, seed: number): Recipe => {
  const air = band(samples(seconds), seed, () => freq, 2.5);
  return { seconds, left: (t, i) => Math.min(1, t * 4000) * air[i] * fall(t, half) };
};

const RECIPES: { id: string; name: string; group: string; make: () => Recipe }[] = [
  { id: 'whoosh-soft', name: 'Soft whoosh', group: 'Whoosh', make: () => whoosh(0.9, 180, 1400, 0.45) },
  { id: 'whoosh-fast', name: 'Fast whoosh', group: 'Whoosh', make: () => whoosh(0.4, 300, 3800, 0.2) },
  { id: 'whoosh-deep', name: 'Deep whoosh', group: 'Whoosh', make: () => whoosh(1.4, 60, 500, 0.8) },
  { id: 'swish', name: 'Swish', group: 'Whoosh', make: () => whoosh(0.25, 1500, 7000, 0.1, 1.6) },
  { id: 'boom', name: 'Boom', group: 'Hits', make: () => impact(2.4, 130, 38, 0.38, 0.5) },
  { id: 'thud', name: 'Thud', group: 'Hits', make: () => impact(0.6, 180, 62, 0.07, 0.7) },
  { id: 'drum', name: 'Low drum', group: 'Hits', make: () => impact(1.2, 210, 82, 0.18, 0.35) },
  {
    id: 'riser', name: 'Riser', group: 'Build and fall', make: () => {
      const s = 2.5;
      const n = samples(s);
      const a = band(n, 7, (t) => 200 * 2 ** ((t / s) * 5), 2);
      const b = band(n, 17, (t) => 200 * 2 ** ((t / s) * 5), 2);
      const tone = glide(n, (t) => 110 * 2 ** ((t / s) * 2));
      const up = (t: number) => (t / s) ** 2 * Math.min(1, (s - t) * 60);
      return { seconds: s, left: (t, i) => up(t) * (a[i] + 0.3 * tone[i]), right: (t, i) => up(t) * (b[i] + 0.3 * tone[i]) };
    },
  },
  {
    id: 'downer', name: 'Fall', group: 'Build and fall', make: () => {
      const s = 2;
      const n = samples(s);
      const a = band(n, 7, (t) => 5000 * 2 ** (-(t / s) * 5), 2);
      const tone = glide(n, (t) => 320 * 2 ** (-(t / s) * 2.5));
      return { seconds: s, left: (t, i) => Math.min(1, t * 40) * (1 - t / s) ** 1.5 * (a[i] + 0.4 * tone[i]) };
    },
  },
  { id: 'click', name: 'Click', group: 'Small', make: () => tap(0.08, 2600, 0.006, 3) },
  { id: 'tick', name: 'Tick', group: 'Small', make: () => tap(0.06, 5200, 0.004, 9) },
  {
    id: 'pop', name: 'Pop', group: 'Small', make: () => {
      const tone = glide(samples(0.14), (t) => 380 + 620 * Math.min(1, t / 0.05));
      return { seconds: 0.14, left: (t, i) => Math.min(1, t * 1200) * tone[i] * fall(t, 0.022) * Math.min(1, (0.14 - t) * 200) };
    },
  },
  {
    id: 'key', name: 'Key press', group: 'Small', make: () => {
      const down = tap(0.14, 1900, 0.008, 21);
      const up = tap(0.06, 3100, 0.005, 33);
      return { seconds: 0.14, left: (t, i) => down.left(t, i) + (t >= 0.075 ? 0.45 * up.left(t - 0.075, Math.min(samples(0.06) - 1, i - samples(0.075))) : 0) };
    },
  },
  { id: 'ding', name: 'Ding', group: 'Bells', make: () => bell(1.8, [{ f: 1318.5, at: 0 }], 0.28) },
  { id: 'chime', name: 'Chime', group: 'Bells', make: () => bell(2.4, [{ f: 784, at: 0 }, { f: 1046.5, at: 0.12 }, { f: 1568, at: 0.24 }], 0.36) },
  { id: 'temple', name: 'Temple bell', group: 'Bells', make: () => bell(4.5, [{ f: 293.7, at: 0 }], 0.9) },
];

export interface SoundEffect {
  id: string;
  name: string;
  group: string;
}
export const SOUND_EFFECTS: SoundEffect[] = RECIPES.map(({ id, name, group }) => ({ id, name, group }));

/** Its loudest sample, −6 dB: beside a voice at its usual level, not over it. */
const PEAK = 0.5;

/** The two sides of a sound, at 48 kHz. */
export const soundEffectSamples = (id: string): Float32Array[] => {
  const recipe = RECIPES.find((r) => r.id === id);
  if (!recipe) throw new Error('No such sound.');
  const { seconds, left, right } = recipe.make();
  const n = samples(seconds);
  const sides = (right ? [left, right] : [left]).map((draw) => {
    const out = new Float32Array(n);
    // The last 5 ms come to nothing, so no sound ends in a click.
    for (let i = 0; i < n; i++) out[i] = draw(i / RATE, i) * Math.min(1, (n - 1 - i) / 240);
    return out;
  });
  let top = 0;
  for (const side of sides) for (let i = 0; i < n; i++) top = Math.max(top, Math.abs(side[i]));
  for (const side of sides) for (let i = 0; i < n; i++) side[i] *= PEAK / (top || 1);
  return sides.length === 2 ? sides : [sides[0], sides[0]];
};
