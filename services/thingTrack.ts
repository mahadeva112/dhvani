import { isSheet, onPlane, squareTo, type Plane } from './plane.ts';
import type { Gray } from './spotTrack.ts';

/*
 * Following a thing in the picture (a hand, a sign, a car, a face) by the box
 * drawn round it: where it goes, how much bigger or smaller it gets and how
 * far it turns, frame by frame, to a fraction of a pixel.
 *
 * Two steps for each frame. First its corners (places with detail) are found
 * again in the next frame, each on its own (Lucas-Kanade, from a small copy of
 * the picture up to the whole), and the one move, size and turn most of them
 * agree on is taken: a corner that went behind something has no say. Then the
 * box as it was drawn is laid on the frame there and nudged until it matches
 * best, so small errors never add up over a long shot.
 *
 * Where the match is poor the thing is hidden: it is looked for round where
 * it was last, and followed again once it is back. No browser parts, so it
 * can be tested.
 */

/** A thing's place in a frame: its box's middle in pixels, its size (1 as drawn) and its turn, radians clockwise. */
export interface Pose {
  x: number;
  y: number;
  s: number;
  r: number;
}

export interface TrackStep extends Pose {
  /** How well it matched, 0–1 (1 the same picture). */
  match: number;
  /** Not seen in this frame: the pose is where it was last. */
  lost: boolean;
  /** Its box's four corners as a flat thing's are seen from here (top left, top right, bottom right, bottom left; x, y pairs in pixels). */
  quad?: number[];
}

/** The picture at 1, 1/2, 1/4… of its size, for moves longer than a corner's own surroundings. */
export const pyramid = (g: Gray, levels = 4): Gray[] => {
  const out = [g];
  while (out.length < levels) {
    const a = out[out.length - 1];
    const w = a.w >> 1;
    const h = a.h >> 1;
    if (w < 24 || h < 24) break;
    // A small blur across each way first, so fine detail does not turn into false patterns.
    const px = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      const y1 = 2 * y;
      const y0 = Math.max(0, y1 - 1) * a.w;
      const y2 = Math.min(a.h - 1, y1 + 1) * a.w;
      const y3 = Math.min(a.h - 1, y1 + 2) * a.w;
      for (let x = 0; x < w; x++) {
        const x1 = 2 * x;
        const x0 = Math.max(0, x1 - 1);
        const x2 = Math.min(a.w - 1, x1 + 1);
        const x3 = Math.min(a.w - 1, x1 + 2);
        const row = (r: number) => a.px[r + x0] + 3 * a.px[r + x1] + 3 * a.px[r + x2] + a.px[r + x3];
        px[y * w + x] = (row(y0) + 3 * row(y1 * a.w) + 3 * row(y2) + row(y3)) / 64;
      }
    }
    out.push({ w, h, px });
  }
  return out;
};

/** The brightness at x, y between pixels; the edge's own past the edge. */
const at = (g: Gray, x: number, y: number) => {
  const cx = x < 0 ? 0 : x > g.w - 1.001 ? g.w - 1.001 : x;
  const cy = y < 0 ? 0 : y > g.h - 1.001 ? g.h - 1.001 : y;
  const x0 = cx | 0;
  const y0 = cy | 0;
  const fx = cx - x0;
  const fy = cy - y0;
  const i = y0 * g.w + x0;
  return (g.px[i] * (1 - fx) + g.px[i + 1] * fx) * (1 - fy) + (g.px[i + g.w] * (1 - fx) + g.px[i + g.w + 1] * fx) * fy;
};

const HALF = 7;
const SIDE = 2 * HALF + 1;

/** One corner found again from frame `a` to frame `b` (both as pyramids), starting from a guess of where it went; null when it can't be. */
export const flow = (a: Gray[], b: Gray[], x: number, y: number, gx: number, gy: number): [number, number] | null => {
  const levels = Math.min(a.length, b.length);
  let dx = (gx - x) / 2 ** (levels - 1);
  let dy = (gy - y) / 2 ** (levels - 1);
  const I = new Float32Array(SIDE * SIDE);
  const Ix = new Float32Array(SIDE * SIDE);
  const Iy = new Float32Array(SIDE * SIDE);
  for (let l = levels - 1; l >= 0; l--) {
    const k = 1 / 2 ** l;
    const A = a[l];
    const B = b[l];
    const px = (x + 0.5) * k - 0.5;
    const py = (y + 0.5) * k - 0.5;
    let xx = 0;
    let xy = 0;
    let yy = 0;
    for (let j = -HALF, n = 0; j <= HALF; j++)
      for (let i = -HALF; i <= HALF; i++, n++) {
        I[n] = at(A, px + i, py + j);
        const ix = (Ix[n] = (at(A, px + i + 1, py + j) - at(A, px + i - 1, py + j)) / 2);
        const iy = (Iy[n] = (at(A, px + i, py + j + 1) - at(A, px + i, py + j - 1)) / 2);
        xx += ix * ix;
        xy += ix * iy;
        yy += iy * iy;
      }
    const det = xx * yy - xy * xy;
    if (det < 1e-7) {
      if (l === 0) return null;
      dx *= 2;
      dy *= 2;
      continue;
    }
    for (let step = 0; step < 12; step++) {
      let ex = 0;
      let ey = 0;
      for (let j = -HALF, n = 0; j <= HALF; j++)
        for (let i = -HALF; i <= HALF; i++, n++) {
          const d = I[n] - at(B, px + dx + i, py + dy + j);
          ex += d * Ix[n];
          ey += d * Iy[n];
        }
      const ux = (yy * ex - xy * ey) / det;
      const uy = (xx * ey - xy * ex) / det;
      dx += ux;
      dy += uy;
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) return null;
      if (ux * ux + uy * uy < 1e-4) break;
    }
    if (l > 0) {
      dx *= 2;
      dy *= 2;
    }
  }
  const nx = x + dx;
  const ny = y + dy;
  return nx < 0 || ny < 0 || nx > b[0].w - 1 || ny > b[0].h - 1 ? null : [nx, ny];
};

/** Up to `most` places with detail both ways inside a box (its middle, size and turn), spread out over it. */
export const corners = (g: Gray, box: { x: number; y: number; w: number; h: number; r: number }, most = 60): [number, number][] => {
  const cos = Math.cos(box.r);
  const sin = Math.sin(box.r);
  const step = Math.max(1, Math.sqrt((box.w * box.h) / 2600));
  const found: { x: number; y: number; v: number }[] = [];
  for (let v = -box.h / 2 + 1; v <= box.h / 2 - 1; v += step)
    for (let u = -box.w / 2 + 1; u <= box.w / 2 - 1; u += step) {
      const x = Math.round(box.x + u * cos - v * sin);
      const y = Math.round(box.y + u * sin + v * cos);
      if (x < 5 || y < 5 || x > g.w - 6 || y > g.h - 6) continue;
      let xx = 0;
      let xy = 0;
      let yy = 0;
      for (let j = -3; j <= 3; j++)
        for (let i = -3; i <= 3; i++) {
          const k = (y + j) * g.w + x + i;
          const ix = g.px[k + 1] - g.px[k - 1];
          const iy = g.px[k + g.w] - g.px[k - g.w];
          xx += ix * ix;
          xy += ix * iy;
          yy += iy * iy;
        }
      const least = (xx + yy) / 2 - Math.sqrt(((xx - yy) / 2) ** 2 + xy * xy);
      if (least > 0.004) found.push({ x, y, v: least });
    }
  found.sort((p, q) => q.v - p.v);
  const floor = (found[0]?.v ?? 0) * 0.01;
  const apart = Math.max(3, Math.sqrt((box.w * box.h) / most) * 0.7);
  const out: [number, number][] = [];
  for (const p of found) {
    if (p.v < floor) break;
    if (out.every(([x, y]) => Math.hypot(x - p.x, y - p.y) >= apart)) out.push([p.x, p.y]);
    if (out.length >= most) break;
  }
  return out;
};

/** x → a·x − b·y + tx, y → b·x + a·y + ty: a move, a size and a turn in one. */
interface Similar {
  a: number;
  b: number;
  tx: number;
  ty: number;
}
const apply = (m: Similar, x: number, y: number): [number, number] => [m.a * x - m.b * y + m.tx, m.b * x + m.a * y + m.ty];

type Pair = { from: [number, number]; to: [number, number] };

const fitAll = (pairs: Pair[]): Similar | null => {
  const n = pairs.length;
  if (!n) return null;
  let [fx, fy, tx, ty] = [0, 0, 0, 0];
  for (const p of pairs) {
    fx += p.from[0] / n;
    fy += p.from[1] / n;
    tx += p.to[0] / n;
    ty += p.to[1] / n;
  }
  let [d, a, b] = [0, 0, 0];
  for (const p of pairs) {
    const [x, y, u, v] = [p.from[0] - fx, p.from[1] - fy, p.to[0] - tx, p.to[1] - ty];
    d += x * x + y * y;
    a += x * u + y * v;
    b += x * v - y * u;
  }
  if (d < 1e-6) return { a: 1, b: 0, tx: tx - fx, ty: ty - fy };
  a /= d;
  b /= d;
  return { a, b, tx: tx - a * fx + b * fy, ty: ty - b * fx - a * fy };
};

/** The one move, size and turn most pairs agree on (within `near` pixels), and how many do. */
export const fitMost = (pairs: Pair[], near: number): { move: Similar; agree: number } | null => {
  if (pairs.length < 2) return null;
  let seed = 7;
  const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  let best: Pair[] = [];
  for (let n = 0; n < 80; n++) {
    const i = Math.floor(next() * pairs.length);
    const j = Math.floor(next() * pairs.length);
    if (i === j || Math.hypot(pairs[i].from[0] - pairs[j].from[0], pairs[i].from[1] - pairs[j].from[1]) < 4) continue;
    const m = fitAll([pairs[i], pairs[j]]);
    if (!m) continue;
    const size = Math.hypot(m.a, m.b);
    // No thing doubles or halves between two frames.
    if (size < 0.7 || size > 1.4) continue;
    const agree = pairs.filter((p) => {
      const [x, y] = apply(m, p.from[0], p.from[1]);
      return Math.hypot(x - p.to[0], y - p.to[1]) <= near;
    });
    if (agree.length > best.length) best = agree;
    if (best.length === pairs.length) break;
  }
  const move = best.length >= 2 ? fitAll(best) : null;
  return move ? { move, agree: best.length } : null;
};

/** The thing as it was drawn: a grid of brightness over its box, and the way each point changes. */
interface Look {
  /** The grid's points from the box's middle, in the first frame's pixels. */
  u: Float32Array;
  v: Float32Array;
  px: Float32Array;
  /** Each point's say: the middle counts most, the box's rim (often what is behind it) least. */
  weight: Float32Array;
  mean: number;
  spread: number;
}

const GRID = 34;
const lookOf = (g: Gray, pose: Pose, w: number, h: number): Look => {
  const across = Math.max(8, Math.round(GRID * Math.min(1.6, Math.sqrt(w / h))));
  const down = Math.max(8, Math.round(GRID * Math.min(1.6, Math.sqrt(h / w))));
  const n = across * down;
  const look: Look = { u: new Float32Array(n), v: new Float32Array(n), px: new Float32Array(n), weight: new Float32Array(n), mean: 0, spread: 0 };
  const cos = Math.cos(pose.r) * pose.s;
  const sin = Math.sin(pose.r) * pose.s;
  for (let j = 0, k = 0; j < down; j++)
    for (let i = 0; i < across; i++, k++) {
      const p = (i + 0.5) / across - 0.5;
      const q = (j + 0.5) / down - 0.5;
      look.u[k] = p * w;
      look.v[k] = q * h;
      look.weight[k] = Math.exp(-(p * p + q * q) * 5);
      look.px[k] = at(g, pose.x + look.u[k] * cos - look.v[k] * sin, pose.y + look.u[k] * sin + look.v[k] * cos);
    }
  settle(look);
  return look;
};
const settle = (look: Look) => {
  let [sum, total, sq] = [0, 0, 0];
  for (let k = 0; k < look.px.length; k++) {
    sum += look.px[k] * look.weight[k];
    total += look.weight[k];
  }
  look.mean = sum / total;
  for (let k = 0; k < look.px.length; k++) sq += look.weight[k] * (look.px[k] - look.mean) ** 2;
  look.spread = Math.sqrt(sq / total);
};

/** How alike the look is to the frame at `pose`, −1 to 1, whatever the light; from every `skip`th of its points. */
const matchAt = (g: Gray, look: Look, pose: Pose, skip = 1): number => {
  const cos = Math.cos(pose.r) * pose.s;
  const sin = Math.sin(pose.r) * pose.s;
  let [sum, sq, both, total] = [0, 0, 0, 0];
  for (let k = 0; k < look.px.length; k += skip) {
    const p = at(g, pose.x + look.u[k] * cos - look.v[k] * sin, pose.y + look.u[k] * sin + look.v[k] * cos);
    const w = look.weight[k];
    sum += w * p;
    sq += w * p * p;
    both += w * p * (look.px[k] - look.mean);
    total += w;
  }
  const spread = Math.sqrt(Math.max(0, sq / total - (sum / total) ** 2));
  return spread < 1e-4 || look.spread < 1e-4 ? 0 : both / total / (spread * look.spread);
};

/** Solves `m`·x = `v` (as many of each as `v` has) in place; false when it can't be. */
const solve = (m: Float64Array, v: Float64Array) => {
  const n = v.length;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r * n + c]) > Math.abs(m[p * n + c])) p = r;
    if (Math.abs(m[p * n + c]) < 1e-12) return false;
    if (p !== c) {
      for (let k = 0; k < n; k++) [m[p * n + k], m[c * n + k]] = [m[c * n + k], m[p * n + k]];
      [v[p], v[c]] = [v[c], v[p]];
    }
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = m[r * n + c] / m[c * n + c];
      for (let k = c; k < n; k++) m[r * n + k] -= f * m[c * n + k];
      v[r] -= f * v[c];
    }
  }
  for (let c = 0; c < n; c++) v[c] /= m[c * n + c];
  return true;
};

/** `pose` nudged until the look lies best on the frame (its light evened out first), for errors of a few pixels. */
const nudge = (g: Gray, look: Look, start: Pose, steps = 14): Pose => {
  let pose = { ...start };
  const reach = Math.max(1, Math.hypot(look.u[0], look.v[0]));
  const seen = new Float32Array(look.px.length);
  for (let n = 0; n < steps; n++) {
    const cos = Math.cos(pose.r);
    const sin = Math.sin(pose.r);
    let [sum, sq, total] = [0, 0, 0];
    for (let k = 0; k < seen.length; k++) {
      const [u, v] = [look.u[k] * pose.s, look.v[k] * pose.s];
      const p = (seen[k] = at(g, pose.x + u * cos - v * sin, pose.y + u * sin + v * cos));
      sum += look.weight[k] * p;
      sq += look.weight[k] * p * p;
      total += look.weight[k];
    }
    const mean = sum / total;
    const gain = Math.sqrt(Math.max(1e-10, sq / total - mean * mean)) / Math.max(1e-5, look.spread);
    const m = new Float64Array(16);
    const e = new Float64Array(4);
    for (let k = 0; k < seen.length; k++) {
      const [u, v] = [look.u[k] * pose.s, look.v[k] * pose.s];
      const [ox, oy] = [u * cos - v * sin, u * sin + v * cos];
      const [x, y] = [pose.x + ox, pose.y + oy];
      const gx = (at(g, x + 1, y) - at(g, x - 1, y)) / 2;
      const gy = (at(g, x, y + 1) - at(g, x, y - 1)) / 2;
      const off = (look.px[k] - look.mean) * gain + mean - seen[k];
      // A point far off (something in front of it) is mostly left out.
      const w = look.weight[k] / (1 + (off / (0.6 * look.spread * gain + 0.02)) ** 2);
      // The size and turn in pixels at the box's corner, so all four numbers are alike.
      const J = [gx, gy, (gx * ox + gy * oy) / reach, (gy * ox - gx * oy) / reach];
      for (let i = 0; i < 4; i++) {
        e[i] += w * J[i] * off;
        for (let j = 0; j < 4; j++) m[i * 4 + j] += w * J[i] * J[j];
      }
    }
    const firm = (m[0] + m[5]) * 0.002 + 1e-9;
    for (let i = 0; i < 4; i++) m[i * 5] += firm;
    if (!solve(m, e)) break;
    const cap = (d: number, most: number) => Math.min(most, Math.max(-most, d));
    pose = { x: pose.x + cap(e[0], 4), y: pose.y + cap(e[1], 4), s: pose.s * (1 + cap(e[2] / reach, 0.1)), r: pose.r + cap(e[3] / reach, 0.15) };
    if (Math.abs(e[0]) + Math.abs(e[1]) + Math.abs(e[2]) + Math.abs(e[3]) < 0.01) break;
  }
  return pose;
};

const boxCorners = (p: Pose, w: number, h: number): number[] => {
  const [cos, sin] = [Math.cos(p.r) * p.s, Math.sin(p.r) * p.s];
  return [[-w, -h], [w, -h], [w, h], [-w, h]].flatMap(([u, v]) => [p.x + (u * cos - v * sin) / 2, p.y + (u * sin + v * cos) / 2]);
};

/** The brightness of the look's points on the frame, laid as a sheet with these corners; with its mean and spread there. */
const sheetSeen = (g: Gray, look: Look, plane: Plane, w: number, h: number, seen: Float32Array, xs: Float64Array, ys: Float64Array) => {
  let [sum, sq, total] = [0, 0, 0];
  for (let k = 0; k < seen.length; k++) {
    const [x, y] = onPlane(plane, look.u[k] / w + 0.5, look.v[k] / h + 0.5);
    xs[k] = x;
    ys[k] = y;
    const p = (seen[k] = at(g, x, y));
    sum += look.weight[k] * p;
    sq += look.weight[k] * p * p;
    total += look.weight[k];
  }
  const mean = sum / total;
  return { mean, spread: Math.sqrt(Math.max(1e-10, sq / total - mean * mean)) };
};

/**
 * The four corners nudged, each on its own, until the look lies best on the
 * frame: how a flat thing turned away from the camera is seen. They are held
 * lightly to where they were expected, for a thing with little detail near a
 * corner says little of it. Null when what comes out is no sheet, or no match.
 */
const nudgeSheet = (g: Gray, look: Look, w: number, h: number, start: number[]): number[] | null => {
  let quad = [...start];
  const n = look.px.length;
  const [seen, xs, ys] = [new Float32Array(n), new Float64Array(n), new Float64Array(n)];
  const STEP = 0.25;
  for (let round = 0; round < 12; round++) {
    const plane = squareTo(quad);
    if (!plane) return null;
    const { mean, spread } = sheetSeen(g, look, plane, w, h, seen, xs, ys);
    const gain = spread / Math.max(1e-5, look.spread);
    // How each point moves with each corner, by trying it.
    const tried = quad.map((_, i) => squareTo(quad.map((v, j) => (j === i ? v + STEP : v))));
    if (tried.some((p) => !p)) return null;
    const m = new Float64Array(64);
    const e = new Float64Array(8);
    const J = new Float64Array(8);
    for (let k = 0; k < n; k++) {
      const [x, y] = [xs[k], ys[k]];
      const gx = (at(g, x + 1, y) - at(g, x - 1, y)) / 2;
      const gy = (at(g, x, y + 1) - at(g, x, y - 1)) / 2;
      const off = (look.px[k] - look.mean) * gain + mean - seen[k];
      // The rim counts here: it is what tells the corners.
      const say = (0.35 + look.weight[k]) / (1 + (off / (0.6 * look.spread * gain + 0.02)) ** 2);
      for (let i = 0; i < 8; i++) {
        const [a, b] = onPlane(tried[i]!, look.u[k] / w + 0.5, look.v[k] / h + 0.5);
        J[i] = (gx * (a - x) + gy * (b - y)) / STEP;
      }
      for (let i = 0; i < 8; i++) {
        e[i] += say * J[i] * off;
        for (let j = 0; j < 8; j++) m[i * 8 + j] += say * J[i] * J[j];
      }
    }
    let trace = 0;
    for (let i = 0; i < 8; i++) trace += m[i * 9] / 8;
    for (let i = 0; i < 8; i++) {
      const held = trace * 0.004 + 1e-9;
      m[i * 9] += held;
      e[i] += held * (start[i] - quad[i]);
    }
    if (!solve(m, e)) return null;
    const next = quad.map((v, i) => v + Math.min(3, Math.max(-3, e[i])));
    if (!next.every(Number.isFinite) || !isSheet(next)) return null;
    quad = next;
    if (e.reduce((sum, d) => sum + Math.abs(d), 0) < 0.02) break;
  }
  const { mean, spread } = sheetSeen(g, look, squareTo(quad)!, w, h, seen, xs, ys);
  let [both, total] = [0, 0];
  for (let k = 0; k < n; k++) {
    both += look.weight[k] * (seen[k] - mean) * (look.px[k] - look.mean);
    total += look.weight[k];
  }
  return both / total / (spread * Math.max(1e-5, look.spread)) > SEEN ? quad : null;
};

/** Below this a frame does not show the thing. */
const SEEN = 0.55;
/** To be taken as the thing again after it was hidden, it has to look more like it than that. */
const BACK = 0.72;

/**
 * Follows one thing, a frame at a time, from the frame its box was drawn on:
 * give the frames after it in order (or the ones before it, going back).
 */
export class ThingTracker {
  /** The box as drawn, in pixels. */
  readonly w: number;
  readonly h: number;
  private first: Look;
  /** How it has looked lately: a thing that turns to the side is still itself. */
  private lately: Look;
  private last: Gray[];
  private pose: Pose;
  private speed = { x: 0, y: 0 };
  private hidden = 0;
  private quad: number[];
  private flat: boolean;

  /** `flat`: its four corners are followed too, each on its own. */
  constructor(frame: Gray, box: { x: number; y: number; w: number; h: number }, flat = false) {
    this.w = Math.max(8, box.w);
    this.h = Math.max(8, box.h);
    this.pose = { x: box.x, y: box.y, s: 1, r: 0 };
    this.first = lookOf(frame, this.pose, this.w, this.h);
    this.lately = lookOf(frame, this.pose, this.w, this.h);
    this.last = pyramid(frame);
    this.flat = flat;
    this.quad = boxCorners(this.pose, this.w, this.h);
  }

  /** The corners in this frame: gone along as the whole thing did, then each to where it is. */
  private corners4(frame: Gray, was: Pose, fresh: boolean): number[] {
    const now = this.pose;
    const [k, turn] = [now.s / was.s, now.r - was.r];
    const [cos, sin] = [Math.cos(turn) * k, Math.sin(turn) * k];
    const box = boxCorners(now, this.w, this.h);
    const carried = fresh ? box : this.quad.map((_, i) => {
      const n = i - (i % 2);
      const [dx, dy] = [this.quad[n] - was.x, this.quad[n + 1] - was.y];
      return i % 2 ? now.y + dx * sin + dy * cos : now.x + dx * cos - dy * sin;
    });
    // From where it was expected; failing that, from the plain box, as after a stretch it could not be told in.
    this.quad = nudgeSheet(frame, this.first, this.w, this.h, carried) ?? (fresh ? null : nudgeSheet(frame, this.first, this.w, this.h, box)) ?? carried;
    return this.quad;
  }

  /** Whether there is anything in the box to hold on to: a plain wall has nothing. */
  get holds() {
    return this.first.spread > 0.012 && corners(this.last[0], { ...this.pose, w: this.w, h: this.h, r: 0 }).length >= 3;
  }

  next(frame: Gray): TrackStep {
    const now = pyramid(frame);
    const guess = this.hidden ? null : this.byCorners(now);
    const tries = [guess, { ...this.pose, x: this.pose.x + this.speed.x, y: this.pose.y + this.speed.y }, this.pose].filter((p): p is Pose => Boolean(p) && this.inside(p as Pose, frame));
    let best: { pose: Pose; match: number } | null = null;
    if (!this.hidden) {
      for (const p of tries) {
        const found = this.settleOn(frame, p);
        if (!best || found.match > best.match) best = found;
        if (best.match > 0.9) break;
      }
      // Its corners agree but it looks another way now (it turned, or the light changed): they are believed for this frame.
      if (guess && this.trust > 0.6 && (!best || best.match < SEEN)) best = { pose: guess, match: Math.max(best?.match ?? 0, SEEN) };
    }
    if (!best || best.match < SEEN) best = this.search(frame, now);
    this.last = now;
    if (!best || best.match < SEEN) {
      this.hidden++;
      return { ...this.pose, match: Math.max(0, best?.match ?? 0), lost: true };
    }
    const was = this.pose;
    this.pose = best.pose;
    // After it was hidden, how far it jumped says nothing of how fast it goes.
    const fresh = this.hidden > 0;
    this.speed = this.hidden ? { x: 0, y: 0 } : { x: (best.pose.x - was.x) * 0.7 + this.speed.x * 0.3, y: (best.pose.y - was.y) * 0.7 + this.speed.y * 0.3 };
    this.hidden = 0;
    this.renew(frame, best.match);
    return { ...this.pose, match: Math.min(1, best.match), lost: false, ...(this.flat && { quad: this.corners4(frame, was, fresh) }) };
  }

  /** The share of corners that agreed last. */
  private trust = 0;

  private byCorners(now: Gray[]): Pose | null {
    const { x, y, s, r } = this.pose;
    const points = corners(this.last[0], { x, y, w: this.w * s, h: this.h * s, r });
    const pairs: Pair[] = [];
    for (const [px, py] of points) {
      const to = flow(this.last, now, px, py, px + this.speed.x, py + this.speed.y);
      if (!to) continue;
      // There and back: a corner that does not come home was not the same one.
      const home = flow(now, this.last, to[0], to[1], px, py);
      if (home && Math.hypot(home[0] - px, home[1] - py) < 0.7) pairs.push({ from: [px, py], to });
    }
    const fit = fitMost(pairs, 1.2);
    this.trust = fit ? fit.agree / Math.max(1, points.length) : 0;
    if (!fit || fit.agree < 3) return null;
    const [nx, ny] = apply(fit.move, x, y);
    return { x: nx, y: ny, s: s * Math.hypot(fit.move.a, fit.move.b), r: r + Math.atan2(fit.move.b, fit.move.a) };
  }

  /** A thing's size stays within reason of how it was drawn, and some of it in the frame. */
  private inside(p: Pose, g: Gray) {
    return p.s > 0.12 && p.s < 8 && p.x > -this.w * p.s * 0.25 && p.y > -this.h * p.s * 0.25 && p.x < g.w + this.w * p.s * 0.25 && p.y < g.h + this.h * p.s * 0.25;
  }

  /** The best of the looks laid from `p`: as it was drawn first, for that one never drifts. */
  private settleOn(g: Gray, p: Pose): { pose: Pose; match: number } {
    const one = nudge(g, this.first, p);
    const a = this.near(one, p) && this.inside(one, g) ? matchAt(g, this.first, one) : -1;
    if (a > 0.86) return { pose: one, match: a };
    const two = nudge(g, this.lately, p);
    const b = this.near(two, p) && this.inside(two, g) ? matchAt(g, this.lately, two) : -1;
    return a >= b - 0.06 ? { pose: one, match: a } : { pose: two, match: b };
  }

  /** A nudge is for a few pixels: one that ran off is not one. */
  private near(p: Pose, from: Pose) {
    const reach = Math.max(6, Math.min(this.w, this.h) * from.s * 0.35);
    return Math.hypot(p.x - from.x, p.y - from.y) < reach && Math.abs(Math.log(p.s / from.s)) < 0.3 && Math.abs(p.r - from.r) < 0.5;
  }

  /** Looks for it round where it was last, wider the longer it is hidden. */
  private search(frame: Gray, now: Gray[]): { pose: Pose; match: number } | null {
    const level = Math.min(now.length - 1, Math.max(0, Math.floor(Math.log2(Math.max(1, (Math.min(this.w, this.h) * this.pose.s) / 14)))));
    const k = 1 / 2 ** level;
    const g = now[level];
    const small = (p: Pose): Pose => ({ x: (p.x + 0.5) * k - 0.5, y: (p.y + 0.5) * k - 0.5, s: p.s * k, r: p.r });
    const reach = Math.min(Math.max(frame.w, frame.h), Math.max(this.w, this.h) * this.pose.s * 0.6 + 12 + this.hidden * Math.max(4, frame.w / 90)) * k;
    const step = Math.max(1, Math.min(this.w, this.h) * this.pose.s * k * 0.12);
    const from = small(this.pose);
    const best: { pose: Pose; match: number }[] = [];
    for (let dy = -reach; dy <= reach; dy += step)
      for (let dx = -reach; dx <= reach; dx += step) {
        const p = { ...from, x: from.x + dx, y: from.y + dy };
        if (p.x < 0 || p.y < 0 || p.x >= g.w || p.y >= g.h) continue;
        // A first look at a few of its points (7 shares nothing with the grid's width, so they are spread over it).
        const m = Math.max(matchAt(g, this.first, p, 7), matchAt(g, this.lately, p, 7));
        if (m < 0.3) continue;
        const close = best.findIndex((b) => Math.hypot(b.pose.x - p.x, b.pose.y - p.y) < step * 2.5);
        if (close >= 0) {
          if (best[close].match < m) best[close] = { pose: p, match: m };
        } else best.push({ pose: p, match: m });
        if (best.length > 24) best.sort((a, b) => b.match - a.match).length = 12;
      }
    let out: { pose: Pose; match: number } | null = null;
    for (const b of best.sort((a, c) => c.match - a.match).slice(0, 4)) {
      const found = this.settleOn(frame, { ...this.pose, x: (b.pose.x + 0.5) / k - 0.5, y: (b.pose.y + 0.5) / k - 0.5 });
      if (!out || found.match > out.match) out = found;
    }
    return out && out.match >= BACK ? out : null;
  }

  /** How it looks lately, a little more like this frame; not while something may be over it. */
  private renew(g: Gray, match: number) {
    if (match < 0.7) return;
    const now = lookOf(g, this.pose, this.w, this.h);
    if (now.spread < 1e-3) return;
    for (let k = 0; k < now.px.length; k++) this.lately.px[k] = this.lately.px[k] * 0.9 + ((now.px[k] - now.mean) * (this.first.spread / now.spread) + this.first.mean) * 0.1;
    settle(this.lately);
  }
}
