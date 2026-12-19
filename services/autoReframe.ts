import type { PersonMask } from './personMasks';
import type { FrameKey } from './videoFrame';

/*
 * Auto reframe (pack 8): the Frame's window follows the speaker, from the
 * person cut-outs MediaPipe makes on this computer. Like a camera operator,
 * not a tracker: inside a shot the window holds still while the speaker
 * stays in its middle, and only glides when they really move; at a shot
 * change it jumps, as a cut does.
 */

/** Where the speaker is in one frame: their head and shoulders' centre, 0–1 across and down; null when nobody is in it. */
export interface SubjectSample {
  t: number;
  x: number | null;
  y: number | null;
}

/** Less than this share of the frame is a person: nobody there. */
const SEEN = 0.012;
/** The head and shoulders: this much of the person's height from the top of them. */
const HEAD_BAND = 0.38;

/**
 * The speaker's head-and-shoulders centre in a cut-out, or null when there
 * is nobody. With several people, the one with the most of them inside a
 * window `windowShare` of the frame wide: the nearest or the biggest.
 */
export const subjectIn = (mask: PersonMask, windowShare = 1): { x: number; y: number } | null => {
  const { width: w, height: h, data } = mask;
  if (!(w > 1 && h > 1) || data.length < w * h) return null;
  const rows = new Float64Array(h);
  let total = 0;
  for (let y = 0; y < h; y++) {
    let sum = 0;
    for (let x = 0; x < w; x++) sum += data[y * w + x];
    rows[y] = sum / 255;
    total += rows[y];
  }
  if (total / (w * h) < SEEN) return null;
  // The top of the person: the first row with a little of them in it.
  const rowMin = Math.max(1, w * 0.01);
  let top = 0;
  while (top < h - 1 && rows[top] < rowMin) top++;
  let bottom = h - 1;
  while (bottom > top && rows[bottom] < rowMin) bottom--;
  const bandEnd = Math.min(h, top + Math.max(2, Math.ceil((bottom - top + 1) * HEAD_BAND)));
  const cols = new Float64Array(w);
  for (let y = top; y < bandEnd; y++) for (let x = 0; x < w; x++) cols[x] += data[y * w + x] / 255;
  // The window across holding the most of them.
  const span = Math.max(1, Math.min(w, Math.round(w * Math.min(1, Math.max(0.05, windowShare)))));
  let run = 0;
  for (let x = 0; x < span; x++) run += cols[x];
  let best = run;
  let from = 0;
  for (let x = span; x < w; x++) {
    run += cols[x] - cols[x - span];
    if (run > best) {
      best = run;
      from = x - span + 1;
    }
  }
  if (!(best > 0)) return null;
  let sx = 0;
  let sy = 0;
  let mass = 0;
  for (let y = top; y < bandEnd; y++) {
    for (let x = from; x < from + span; x++) {
      const v = data[y * w + x] / 255;
      sx += v * (x + 0.5);
      sy += v * (y + 0.5);
      mass += v;
    }
  }
  if (!(mass > 0)) return null;
  return { x: sx / mass / w, y: sy / mass / h };
};

/** A window `share` of the picture wide (or tall) can sit with its centre only this far in from each side. */
const keepIn = (v: number, share: number) => (share >= 1 ? 0.5 : Math.min(1 - share / 2, Math.max(share / 2, v)));

const median = (values: number[]) => {
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Each value the mean of those within `seconds` of it. */
const smooth = (points: { t: number; v: number }[], seconds: number) =>
  points.map((p) => {
    let sum = 0;
    let n = 0;
    for (const q of points) {
      if (Math.abs(q.t - p.t) <= seconds) {
        sum += q.v;
        n++;
      }
    }
    return { t: p.t, v: sum / n };
  });

/** The fewest points that keep a line within `tolerance` of all of them (Ramer–Douglas–Peucker over time). */
export const simplifyLine = (points: { t: number; v: number }[], tolerance: number): { t: number; v: number }[] => {
  if (points.length <= 2) return points;
  const a = points[0];
  const b = points[points.length - 1];
  let worst = -1;
  let at = 0;
  for (let n = 1; n < points.length - 1; n++) {
    const p = points[n];
    const k = b.t > a.t ? (p.t - a.t) / (b.t - a.t) : 0;
    const off = Math.abs(p.v - (a.v + (b.v - a.v) * k));
    if (off > worst) {
      worst = off;
      at = n;
    }
  }
  if (worst <= tolerance) return [a, b];
  return [...simplifyLine(points.slice(0, at + 1), tolerance).slice(0, -1), ...simplifyLine(points.slice(at), tolerance)];
};

/** How a shot's window moves along one direction: still at one place, or along a few points. */
const pathFor = (points: { t: number; v: number }[], share: number, fallback: number): { t: number; v: number }[] | number => {
  if (share >= 1) return 0.5;
  if (points.length === 0) return keepIn(fallback, share);
  const values = points.map((p) => p.v);
  // The speaker stays in the window's middle half: hold it still where most of them is.
  if (Math.max(...values) - Math.min(...values) <= share * 0.5) return keepIn(median(values), share);
  const line = smooth(points, 1).map((p) => ({ t: p.t, v: keepIn(p.v, share) }));
  return simplifyLine(line, share * 0.08);
};

/** Two keys this close make a jump: the frame before a shot change keeps the old place, the change shows the new. */
const JUMP = 0.001;

const ms = (t: number) => Math.round(t * 1000) / 1000;

/**
 * The Frame's keyframes that follow the speaker over `span`, from samples
 * of where they are, a shot at a time (`shots`: where shots change).
 * `share` is the window's size in shares of the picture across and down.
 * A shot with nobody in it keeps the place of the shot before.
 */
export const reframeKeys = (
  samples: SubjectSample[],
  shots: number[],
  share: { across: number; down: number },
  span: { start: number; end: number }
): FrameKey[] => {
  if (!(span.end > span.start)) return [];
  const edges = [span.start, ...[...shots].filter((t) => t > span.start + JUMP && t < span.end - JUMP).sort((a, b) => a - b), span.end];
  const keys: FrameKey[] = [];
  let last = { x: 0.5, y: 0.5 };
  for (let n = 0; n + 1 < edges.length; n++) {
    const from = edges[n];
    const to = edges[n + 1];
    const inShot = samples.filter((s) => s.t >= from - 1e-6 && s.t < to - 1e-6 && s.x !== null && s.y !== null);
    const xs = pathFor(inShot.map((s) => ({ t: s.t, v: s.x as number })), share.across, last.x);
    const ys = pathFor(inShot.map((s) => ({ t: s.t, v: s.y as number })), share.down, last.y);
    // The times this shot needs a key at: its two ends, and every turn of either line.
    const end = n + 2 < edges.length ? to - JUMP : to;
    const turns = [from, end, ...(Array.isArray(xs) ? xs.map((p) => p.t) : []), ...(Array.isArray(ys) ? ys.map((p) => p.t) : [])]
      .filter((t) => t >= from && t <= end)
      .map(ms);
    const times = [...new Set(turns)].sort((a, b) => a - b);
    const at = (path: { t: number; v: number }[] | number, t: number) => {
      if (typeof path === 'number') return path;
      if (t <= path[0].t) return path[0].v;
      const tail = path[path.length - 1];
      if (t >= tail.t) return tail.v;
      for (let k = 0; k + 1 < path.length; k++) {
        const a = path[k];
        const b = path[k + 1];
        if (t >= a.t && t <= b.t) return b.t > a.t ? a.v + ((b.v - a.v) * (t - a.t)) / (b.t - a.t) : a.v;
      }
      return tail.v;
    };
    const shotKeys = times.map((t) => ({ t, x: ms(at(xs, t)), y: ms(at(ys, t)) }));
    // A still shot after a still shot at the same place: no keys needed between them.
    for (const k of shotKeys) {
      const prev = keys[keys.length - 1];
      const before = keys[keys.length - 2];
      if (prev && before && prev.x === k.x && prev.y === k.y && before.x === k.x && before.y === k.y) keys[keys.length - 1] = k;
      else keys.push(k);
    }
    const tail = shotKeys[shotKeys.length - 1];
    if (tail) last = { x: tail.x, y: tail.y };
  }
  return keys;
};

/** How often a frame is looked at: twice a second, once a second past a quarter of an hour. */
export const sampleStep = (seconds: number) => (seconds > 900 ? 1 : 0.5);

/** The times to look at over `span`, skipping the pieces left out of the MP4. */
export const sampleTimes = (span: { start: number; end: number }, removed: { start: number; end: number }[] = [], step = sampleStep(span.end - span.start)) => {
  const out: number[] = [];
  for (let t = span.start + step / 2; t < span.end; t += step) {
    if (removed.some((r) => t >= r.start && t < r.end)) continue;
    out.push(ms(t));
  }
  return out;
};

/**
 * Keys for a text that follows the person (Track): where they are each
 * sample, plus where the text sits from them at its first sight of them, as
 * the text's x and y keys (seconds from the text's `start`). Frames with
 * nobody hold the last place; the path is eased over three samples and cut
 * to the fewest keys within a two-hundredth of the frame.
 */
export const trackKeys = (
  samples: SubjectSample[],
  start: number,
  text: { x: number; y: number }
): { x: { t: number; v: number }[]; y: { t: number; v: number }[] } | null => {
  const seen = samples.filter((s) => s.x !== null && s.y !== null);
  if (seen.length === 0) return null;
  const first = seen[0];
  const dx = text.x - (first.x as number);
  const dy = text.y - (first.y as number);
  let last = { x: first.x as number, y: first.y as number };
  const held = samples.map((s) => {
    if (s.x !== null && s.y !== null) last = { x: s.x, y: s.y };
    return { t: Math.max(0, s.t - start), x: last.x + dx, y: last.y + dy };
  });
  const eased = held.map((p, n) => {
    const near = held.slice(Math.max(0, n - 1), n + 2);
    return { t: p.t, x: near.reduce((a, q) => a + q.x, 0) / near.length, y: near.reduce((a, q) => a + q.y, 0) / near.length };
  });
  const keep = (vs: { t: number; v: number }[]) => simplifyLine(vs, 0.005).map((k) => ({ t: Math.round(k.t * 1000) / 1000, v: Math.round(k.v * 10000) / 10000 }));
  return { x: keep(eased.map((p) => ({ t: p.t, v: p.x }))), y: keep(eased.map((p) => ({ t: p.t, v: p.y }))) };
};
