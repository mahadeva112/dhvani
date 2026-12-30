import { beatsOfBuffer, type MusicBeats } from './musicBeats.ts';

/*
 * Music made as long as it should be (Studio step 4, 2026-12-30), as Resolve's
 * Music Editor does: the song keeps its own beginning and its own end, and
 * what is taken out or played again in between is joined where the music on
 * both sides of the cut is most alike, on the same beat of the bar. Nothing is
 * stretched, so every sample is the song's own; it ends on its last note, at
 * most a couple of beats before the length asked for.
 */

/** A stretch of the file, one after another; `cross` seconds of it lie over the one before. */
export interface FitPiece {
  from: number;
  to: number;
  cross: number;
}
export interface MusicFit {
  pieces: FitPiece[];
  /** Seconds it comes to. */
  seconds: number;
  /** How alike the music is at the worst join, 0 to 1; 1 with none. */
  alike: number;
  /** No steady beat was found: the joins are long and soft instead. */
  loose: boolean;
}

const BANDS = 18;
const TONES = 12;
/** Beats heard on either side of a join: two bars, so the chords go on as they would have. */
const ROUND = 8;
/** The least music between two joins, in bars (or in grid steps where there is no beat). */
const LEAST_BARS = 4;
const JOIN = 0.05;
const SOFT_JOIN = 0.9;
const STEP = 0.5;
/** What a join costs by itself, and a bar short of the length asked for: a join of quite unlike music costs about 0.6. */
const EACH = 0.2;
const SHORT = 0.3;

/** What each beat sounds like: its notes, its colour, its loudness; every row of length 1 in its first two parts. */
const beatsHeard = async (channels: readonly Float32Array[], rate: number, times: number[]): Promise<Float32Array[]> => {
  const size = rate > 30000 ? 4096 : 2048;
  const bins = size / 2;
  const cos = new Float32Array(bins);
  const sin = new Float32Array(bins);
  for (let i = 0; i < bins; i++) {
    cos[i] = Math.cos((2 * Math.PI * i) / size);
    sin[i] = -Math.sin((2 * Math.PI * i) / size);
  }
  const window = Float32Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
  const re = new Float32Array(size);
  const im = new Float32Array(size);
  const transform = () => {
    for (let i = 1, j = 0; i < size; i++) {
      let bit = size >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) {
        [re[i], re[j]] = [re[j], re[i]];
        [im[i], im[j]] = [im[j], im[i]];
      }
    }
    for (let len = 2; len <= size; len <<= 1) {
      const step = size / len;
      for (let i = 0; i < size; i += len) {
        for (let k = 0; k < len / 2; k++) {
          const a = i + k;
          const b = a + len / 2;
          const x = re[b] * cos[k * step] - im[b] * sin[k * step];
          const y = re[b] * sin[k * step] + im[b] * cos[k * step];
          re[b] = re[a] - x;
          im[b] = im[a] - y;
          re[a] += x;
          im[a] += y;
        }
      }
    }
  };
  const tone = new Int8Array(bins);
  const band = new Int8Array(bins);
  const top = Math.log(9000 / 60);
  for (let k = 0; k < bins; k++) {
    const hz = (k * rate) / size;
    tone[k] = hz < 80 || hz > 2200 ? -1 : ((Math.round(12 * Math.log2(hz / 440)) % 12) + 12) % 12;
    band[k] = hz < 60 || hz > 9000 ? -1 : Math.min(BANDS - 1, Math.floor((Math.log(hz / 60) / top) * BANDS));
  }
  const length = channels[0].length;
  const rows: Float32Array[] = [];
  for (let n = 0; n + 1 < times.length; n++) {
    if (n % 40 === 39) await new Promise<void>((done) => setTimeout(done));
    const row = new Float32Array(TONES + BANDS + 1);
    const a = Math.round(times[n] * rate);
    const b = Math.round(times[n + 1] * rate);
    const looks = Math.max(1, Math.min(4, Math.floor((b - a) / (size / 2)) || 1));
    for (let look = 0; look < looks; look++) {
      const at = Math.round(a + ((b - a - size) * (looks === 1 ? 0.5 : look / (looks - 1))));
      for (let i = 0; i < size; i++) {
        const j = at + i;
        let v = 0;
        if (j >= 0 && j < length) for (const c of channels) v += c[j];
        re[i] = (v / channels.length) * window[i];
        im[i] = 0;
      }
      transform();
      for (let k = 1; k < bins; k++) {
        const p = re[k] * re[k] + im[k] * im[k];
        if (tone[k] >= 0) row[tone[k]] += Math.sqrt(p);
        if (band[k] >= 0) row[TONES + band[k]] += p;
      }
    }
    let loud = 0;
    for (let k = 0; k < BANDS; k++) {
      loud += row[TONES + k];
      row[TONES + k] = Math.log10(1e-5 + row[TONES + k] / looks);
    }
    const unit = (from: number, to: number) => {
      let sum = 0;
      for (let k = from; k < to; k++) sum += row[k] * row[k];
      const by = 1 / (Math.sqrt(sum) || 1);
      for (let k = from; k < to; k++) row[k] *= by;
    };
    let mean = 0;
    for (let k = 0; k < BANDS; k++) mean += row[TONES + k] / BANDS;
    for (let k = 0; k < BANDS; k++) row[TONES + k] -= mean;
    unit(0, TONES);
    unit(TONES, TONES + BANDS);
    row[TONES + BANDS] = Math.log10(1e-6 + loud / looks);
    rows.push(row);
  }
  return rows;
};

/** How unlike two beats are, 0 (the same) and up. */
const apart = (a: Float32Array | undefined, b: Float32Array | undefined) => {
  if (!a || !b) return a === b ? 0 : 1.2;
  let notes = 0;
  let colour = 0;
  for (let k = 0; k < TONES; k++) notes += a[k] * b[k];
  for (let k = TONES; k < TONES + BANDS; k++) colour += a[k] * b[k];
  return 1.1 * (1 - notes) + 0.7 * (1 - colour) + 0.5 * Math.min(1.5, Math.abs(a[TONES + BANDS] - b[TONES + BANDS]));
};

/**
 * Where to go on from so that the join is in step: the two sides are laid over
 * each other within 12 ms of the beat, where they agree best.
 */
const inStep = (x: Float32Array, rate: number, out: number, into: number): number => {
  const half = Math.round(0.03 * rate);
  const reach = Math.round(0.012 * rate);
  const a = Math.round(out * rate);
  const b = Math.round(into * rate);
  if (a - half < 0 || b - half - reach < 0 || a + half >= x.length || b + half + reach >= x.length) return into;
  let best = 0;
  let most = -Infinity;
  for (let d = -reach; d <= reach; d++) {
    let sum = 0;
    let own = 1e-9;
    for (let i = -half; i < half; i += 2) {
      sum += x[a + i] * x[b + d + i];
      own += x[b + d + i] ** 2;
    }
    const score = sum / Math.sqrt(own);
    if (score > most + 1e-9) {
      most = score;
      best = d;
    }
  }
  return into + best / rate;
};

/**
 * `from`–`to` of the file as long as `seconds`, or as near under it as its bars
 * allow. `take`: the best way first, then others (another part left out).
 * Null when it cannot be: the length is nearly its own, or too short for a
 * beginning and an end.
 */
export const fitMusic = async (
  channels: readonly Float32Array[],
  rate: number,
  { from, to }: { from: number; to: number },
  seconds: number,
  found: MusicBeats | null,
  take = 0
): Promise<MusicFit | null> => {
  const whole = to - from;
  if (!(seconds > 2) || !(whole > 4) || Math.abs(seconds - whole) < 0.02) return null;
  const inside = found ? found.beats.filter((b) => b > from + 0.05 && b < to - 0.05) : [];
  const soft = inside.length < 12;
  const bar = soft ? 1 : found!.bar;
  const grid = Math.max(STEP, whole / 160);
  // Beat n runs from times[n] to times[n + 1]; before the first and after the last lie the song's own start and end.
  const times = soft ? Array.from({ length: Math.floor(whole / grid) - 1 }, (_, n) => from + (n + 1) * grid) : [...inside];
  let shift = 0;
  if (!soft) {
    // Counted on into a quiet beginning and out over the last notes, where no beat is struck.
    const period = (inside[inside.length - 1] - inside[0]) / (inside.length - 1);
    let before = 0;
    while (times[0] - period > from + 0.05) {
      times.unshift(times[0] - period);
      before++;
    }
    while (times[times.length - 1] + period < to - 0.05) times.push(times[times.length - 1] + period);
    shift = (((found!.beats.indexOf(inside[0]) - found!.first - before) % bar) + bar * 1000) % bar;
  }
  const count = times.length - 1;
  const step = (times[count] - times[0]) / count;
  const head = times[0] - from;
  const tail = to - times[count];
  const target = seconds - head - tail;
  // Four bars at least between two joins, fewer when the whole is short.
  const least = Math.max(bar, Math.min(soft ? 12 : LEAST_BARS * bar, Math.floor(target / step / 3 / bar) * bar));
  if (target < step * least * 2) return null;
  const rows = await beatsHeard(channels, rate, times);
  /** Going from the end of beat a - 1 on into beat b instead of a. */
  const cost = new Map<number, number>();
  const joinCost = (a: number, b: number) => {
    const key = a * 65536 + b;
    let c = cost.get(key);
    if (c === undefined) {
      c = 0;
      let all = 0;
      for (let d = -ROUND; d < ROUND; d++) {
        // Nearer the join counts more, and what comes after it more than what was.
        const w = (d < 0 ? 0.7 : 1) / (1 + 0.35 * Math.abs(d + 0.5));
        c += w * apart(rows[a + d], rows[b + d]);
        all += w;
      }
      cost.set(key, (c /= all));
    }
    return c;
  };
  const spots: number[] = [];
  for (let b = 0; b <= count; b++) if ((b + shift) % bar === 0) spots.push(b);
  /** For each place to leave from, where it could go on, the likest first. */
  const exits = new Map<number, { to: number; cost: number }[]>();
  for (const a of spots) {
    if (a < least || a > count) continue;
    const list = spots.filter((b) => Math.abs(b - a) >= Math.min(least, 2 * bar) && b <= count - Math.min(least, count / 3)).map((b) => ({ to: b, cost: joinCost(a, b) }));
    exits.set(a, list.sort((p, q) => p.cost - q.cost).slice(0, soft ? 60 : 24));
  }
  /*
   * The cheapest way through: a state is how many bars have played and the
   * place about to play, straight after a join; from each, the music runs on
   * to every place it could leave from. `back` is the state before, `left`
   * where it left from.
   */
  const most = Math.round(target / step);
  const bars = Math.floor(most / bar) + 1;
  const place = new Map(spots.map((b, n) => [b, n]));
  // The song's own beginning, which may open part way into a bar.
  const own = spots.length;
  const wide = own + 1;
  const beatOf = [...spots, 0];
  const states = bars * wide;
  const price = new Float32Array(states).fill(Infinity);
  const back = new Int32Array(states).fill(-1);
  const left = new Int16Array(states);
  price[own] = 0;
  // From the very start the first whole bar comes after `lead` beats.
  const lead = (bar - shift) % bar;
  const played = (state: number) => Math.floor(state / wide) * bar + (state % wide === own ? 0 : lead);
  let since = performance.now();
  for (let state = 0; state < states; state++) {
    if (state % wide === 0 && performance.now() - since > 14) {
      await new Promise<void>((done) => setTimeout(done));
      since = performance.now();
    }
    if (price[state] === Infinity) continue;
    const b = beatOf[state % wide];
    const k = played(state);
    for (const a of spots) {
      if (a - b < least || k + a - b > most) continue;
      const row = Math.round((k + a - b - lead) / bar) * wide;
      for (const exit of exits.get(a) ?? []) {
        const next = row + place.get(exit.to)!;
        const c = price[state] + exit.cost + EACH;
        if (next < states && next > state && c < price[next]) {
          price[next] = c;
          back[next] = state;
          left[next] = a;
        }
      }
    }
  }
  const joinsOf = (state: number) => {
    const joins: { at: number; to: number; cost: number }[] = [];
    for (let s = state; back[s] >= 0; s = back[s]) joins.unshift({ at: left[s], to: beatOf[s % wide], cost: joinCost(left[s], beatOf[s % wide]) });
    return joins;
  };
  // Every bar short of what was asked for costs too; ways that join elsewhere are the other takes.
  const ends: { state: number; score: number }[] = [];
  for (let state = 0; state < states; state++) {
    if (price[state] === Infinity || back[state] < 0) continue;
    const k = played(state) + count - beatOf[state % wide];
    if (k <= most) ends.push({ state, score: price[state] + ((most - k) / bar) * (soft ? grid / 2 : 1) * SHORT });
  }
  ends.sort((p, q) => p.score - q.score);
  const seen = new Set<string>();
  const takes: ReturnType<typeof joinsOf>[] = [];
  for (const { state } of ends) {
    if (takes.length > take) break;
    const joins = joinsOf(state);
    const key = joins.map((j) => `${Math.round(j.at / (2 * bar))}>${Math.round(j.to / (2 * bar))}`).join();
    if (seen.has(key)) continue;
    seen.add(key);
    takes.push(joins);
  }
  const picked = takes[Math.min(take, takes.length - 1)];
  if (!picked) return null;
  const mono = channels.length === 1 ? channels[0] : Float32Array.from(channels[0], (v, i) => (v + channels[1][i]) / 2);
  const cross = soft ? SOFT_JOIN : JOIN;
  const pieces: FitPiece[] = [];
  let start = from;
  let over = 0;
  for (const join of picked) {
    const out = times[join.at];
    const into = soft ? times[join.to] : inStep(mono, rate, out, times[join.to]);
    pieces.push({ from: start, to: Math.min(to, out + cross / 2), cross: over });
    over = Math.min(cross, into - from + cross / 2);
    start = Math.max(from, into - cross / 2);
  }
  pieces.push({ from: start, to, cross: over });
  const total = pieces.reduce((sum, p) => sum + p.to - p.from - p.cross, 0);
  return { pieces, seconds: total, alike: Math.max(0, Math.min(1, 1 - Math.max(...picked.map((j) => j.cost)) / 1.2)), loose: soft };
};

/** The same for a decoded file. */
export const fitBuffer = async (buffer: AudioBuffer, range: { from: number; to: number }, seconds: number, take = 0) =>
  fitMusic(Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, c) => buffer.getChannelData(c)), buffer.sampleRate, range, seconds, await beatsOfBuffer(buffer), take);

/**
 * A clip's parts made anew so the song plays as `fit` has it, from where the
 * clip starts: each piece a part of the same file, laid a moment over the one
 * before with fades that add up to one. Its level, speed, volume line and its
 * own fades at the two ends stay.
 */
export const fittedParts = <T extends { id: string; start: number; from: number; to: number; rate: number; fadeIn: number; fadeOut: number }>(first: T, last: T, fit: MusicFit, newId: () => string): T[] => {
  const rate = first.rate || 1;
  let at = first.start;
  return fit.pieces.map((piece, n) => {
    const next = fit.pieces[n + 1];
    const start = at - piece.cross / rate;
    at = start + (piece.to - piece.from) / rate;
    const half = (piece.to - piece.from) / rate / 2;
    return {
      ...first,
      id: n === 0 ? first.id : newId(),
      start: Math.round(start * 1e6) / 1e6,
      from: piece.from,
      to: piece.to,
      fadeIn: Math.min(half, n === 0 ? first.fadeIn : piece.cross / rate),
      fadeOut: Math.min(half, next ? next.cross / rate : last.fadeOut),
    };
  });
};
