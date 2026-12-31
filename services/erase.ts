import type { Gray } from './spotTrack.ts';
import { corners, fitMost, flow, pyramid } from './thingTrack.ts';

/*
 * Remove a thing: what a thing hides is mostly to be seen in other frames, as
 * it or the camera moves. So how the scene goes by is followed round the
 * thing, the scene behind it is put together from the frames that show it (the
 * plate), and only what no frame ever shows is made up, once, by the AI
 * (services/eraseRun.ts). Each frame then gets its part of the plate, in its
 * own light. Made up frame by frame it would flicker and take a second each.
 *
 * All sums, no browser parts.
 */

/** x' = a x + b y + c, y' = d x + e y + f. */
export type Move = readonly [number, number, number, number, number, number];
export const STILL: Move = [1, 0, 0, 0, 1, 0];
export const moved = (m: Move, x: number, y: number): [number, number] => [m[0] * x + m[1] * y + m[2], m[3] * x + m[4] * y + m[5]];
/** First `b`, then `a`. */
export const after = (a: Move, b: Move): Move => [
  a[0] * b[0] + a[1] * b[3], a[0] * b[1] + a[1] * b[4], a[0] * b[2] + a[1] * b[5] + a[2],
  a[3] * b[0] + a[4] * b[3], a[3] * b[1] + a[4] * b[4], a[3] * b[2] + a[4] * b[5] + a[5],
];
export const back = ([a, b, c, d, e, f]: Move): Move => {
  const det = a * e - b * d || 1e-9;
  return [e / det, -b / det, (b * f - c * e) / det, -d / det, a / det, (c * d - a * f) / det];
};
/** The same move for a picture `k` times as large. */
export const larger = ([a, b, c, d, e, f]: Move, k: number): Move => [a, b, (c + 0.5) * k - 0.5 + (0.5 - 0.5 * k) * (a + b), d, e, (f + 0.5) * k - 0.5 + (0.5 - 0.5 * k) * (d + e)];

/** Where the thing is in a frame: its middle, size (pixels) and turn. */
export interface Hole {
  x: number;
  y: number;
  w: number;
  h: number;
  r: number;
}
/** How far a point is outside the hole's edge, in pixels; under 0 inside. */
export const outside = (hole: Hole, x: number, y: number): number => {
  const cos = Math.cos(hole.r);
  const sin = Math.sin(hole.r);
  const [dx, dy] = [x - hole.x, y - hole.y];
  const u = Math.abs(dx * cos + dy * sin) - hole.w / 2;
  const v = Math.abs(dy * cos - dx * sin) - hole.h / 2;
  return u > 0 && v > 0 ? Math.hypot(u, v) : Math.max(u, v);
};
export const wider = (hole: Hole, by: number): Hole => ({ ...hole, w: hole.w + 2 * by, h: hole.h + 2 * by });
/** The upright box round it. */
export const boxAround = (hole: Hole) => {
  const cos = Math.abs(Math.cos(hole.r));
  const sin = Math.abs(Math.sin(hole.r));
  const [w, h] = [hole.w * cos + hole.h * sin, hole.w * sin + hole.h * cos];
  return { x0: hole.x - w / 2, y0: hole.y - h / 2, x1: hole.x + w / 2, y1: hole.y + h / 2 };
};

/* ---------- how the scene goes by ---------- */

type Pair = { from: [number, number]; to: [number, number] };

/** The straight move (with its lean) that fits these pairs best; null when they do not hold one. */
const leanFit = (pairs: Pair[]): Move | null => {
  let [n, sx, sy, xx, xy, yy, u, v, xu, yu, xv, yv] = new Array(12).fill(0);
  const [mx, my] = [pairs.reduce((s, p) => s + p.from[0], 0) / pairs.length, pairs.reduce((s, p) => s + p.from[1], 0) / pairs.length];
  for (const { from, to } of pairs) {
    const [x, y] = [from[0] - mx, from[1] - my];
    n++;
    sx += x; sy += y; xx += x * x; xy += x * y; yy += y * y;
    u += to[0]; v += to[1]; xu += x * to[0]; yu += y * to[0]; xv += x * to[1]; yv += y * to[1];
  }
  const det = xx * yy - xy * xy;
  if (n < 6 || det < 1e-3 * xx * yy) return null;
  const [a, b] = [(xu * yy - yu * xy) / det, (yu * xx - xu * xy) / det];
  const [d, e] = [(xv * yy - yv * xy) / det, (yv * xx - xv * xy) / det];
  return [a, b, u / n - a * mx - b * my, d, e, v / n - d * mx - e * my];
};

/** How many places round the thing are followed. */
const PLACES = 60;

/**
 * The scene round the thing, from the first frame on: `next` gives the move
 * from the first frame's picture to this one's, or null once it is lost. Each
 * frame is held against one well back, so small errors do not add up.
 */
export class SceneMove {
  private key: { pyr: Gray[]; places: [number, number][]; from: Move } | null = null;
  private last: { pyr: Gray[]; move: Move; hole: Hole } | null = null;
  /** From the key's picture to the last one's. */
  private now: Move = STILL;

  private keyed(pyr: Gray[], hole: Hole, from: Move) {
    const g = pyr[0];
    // Near the thing first: that is the part whose move counts.
    const reach = Math.max(hole.w, hole.h, 0.12 * g.w);
    const near = wider(hole, 0.08 * Math.max(hole.w, hole.h) + 3);
    const box = { x: hole.x, y: hole.y, w: hole.w + 2 * reach, h: hole.h + 2 * reach, r: 0 };
    const found = corners(g, box, PLACES * 3).filter(([x, y]) => outside(near, x, y) > 8 && x > 9 && y > 9 && x < g.w - 10 && y < g.h - 10);
    const more = found.length >= 14 ? [] : corners(g, { x: g.w / 2, y: g.h / 2, w: g.w, h: g.h, r: 0 }, PLACES * 2).filter(([x, y]) => outside(near, x, y) > 8);
    this.key = { pyr, places: [...found, ...more].slice(0, PLACES), from };
    this.now = STILL;
  }

  private against(pyr: Gray[], hole: Hole): { move: Move; agree: number; of: number } | null {
    const key = this.key!;
    const near = wider(hole, 0.08 * Math.max(hole.w, hole.h) + 3);
    const pairs: Pair[] = [];
    for (const [x, y] of key.places) {
      const [gx, gy] = moved(this.now, x, y);
      if (gx < 8 || gy < 8 || gx > pyr[0].w - 9 || gy > pyr[0].h - 9 || outside(near, gx, gy) < 6) continue;
      const to = flow(key.pyr, pyr, x, y, gx, gy);
      if (to && outside(near, to[0], to[1]) > 4) pairs.push({ from: [x, y], to });
    }
    if (pairs.length < 3) return null;
    const most = fitMost(pairs, 1.2);
    if (!most) return null;
    const { a, b, tx, ty } = most.move;
    let move: Move = [a, -b, tx, b, a, ty];
    const agreed = pairs.filter((p) => Math.hypot(moved(move, ...p.from)[0] - p.to[0], moved(move, ...p.from)[1] - p.to[1]) < 1.6);
    const lean = agreed.length >= 10 ? leanFit(agreed) : null;
    if (lean) {
      const off = (m: Move) => agreed.reduce((s, p) => s + Math.hypot(moved(m, ...p.from)[0] - p.to[0], moved(m, ...p.from)[1] - p.to[1]), 0);
      if (off(lean) < off(move) * 0.9) move = lean;
    }
    return { move, agree: agreed.length, of: pairs.length };
  }

  next(gray: Gray, hole: Hole): Move | null {
    const pyr = pyramid(gray);
    if (!this.key) {
      this.keyed(pyr, hole, STILL);
      this.last = { pyr, move: STILL, hole };
      return STILL;
    }
    const good = (f: ReturnType<SceneMove['against']>) => Boolean(f && f.agree >= 4 && f.agree >= f.of * 0.45);
    let found = this.against(pyr, hole);
    // The key's places have gone out of sight, or look too different: the frame before is the key from here on.
    if ((!good(found) || found!.of < Math.min(12, this.key.places.length * 0.35)) && this.last) {
      this.keyed(this.last.pyr, this.last.hole, this.last.move);
      const again = this.against(pyr, hole);
      if (good(again)) found = again;
    }
    if (!good(found)) return null;
    this.now = found!.move;
    const move = after(found!.move, this.key.from);
    this.last = { pyr, move, hole };
    return move;
  }
}

/* ---------- the plate ---------- */

/** A picture in the first frame's own places: `x`, `y` where its corner is there. */
export interface Plate {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Red, green and blue, 0 to 255. */
  rgb: Float32Array;
  /** 1 where some frame shows it, 2 where it was made up, 0 where it is not known. */
  known: Uint8Array;
}
export interface Sample {
  data: Uint8ClampedArray;
  w: number;
  h: number;
  /** From the plate's places to this frame's. */
  move: Move;
  hole: Hole;
}

/** The part of the scene the thing hides over all frames, with `margin` more round it; null when it is nowhere. */
export const plateSpan = (frames: { move: Move; hole: Hole }[], margin: number) => {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { move, hole } of frames) {
    const b = boxAround(hole);
    const inv = back(move);
    for (const [x, y] of [[b.x0, b.y0], [b.x1, b.y0], [b.x0, b.y1], [b.x1, b.y1]]) {
      const [u, v] = moved(inv, x, y);
      x0 = Math.min(x0, u); y0 = Math.min(y0, v); x1 = Math.max(x1, u); y1 = Math.max(y1, v);
    }
  }
  if (!(x1 > x0)) return null;
  const x = Math.floor(x0 - margin);
  const y = Math.floor(y0 - margin);
  return { x, y, w: Math.ceil(x1 + margin) - x, h: Math.ceil(y1 + margin) - y };
};

/** The plate from the samples that show each place: the middle one of them, so somebody walking by leaves no trace. */
export const makePlate = async (span: { x: number; y: number; w: number; h: number }, samples: Sample[], rest: () => Promise<void> = async () => undefined): Promise<Plate> => {
  const plate: Plate = { ...span, rgb: new Float32Array(span.w * span.h * 3), known: new Uint8Array(span.w * span.h) };
  // As many samples as there are; those in time order, so the count tells nothing of which.
  const near = samples.map((s) => wider(s.hole, 3));
  const got = [0, 1, 2].map(() => new Float32Array(samples.length));
  for (let y = 0; y < span.h; y++) {
    if (y % 32 === 0) await rest();
    for (let x = 0; x < span.w; x++) {
      let n = 0;
      for (let k = 0; k < samples.length; k++) {
        const { data, w, h, move } = samples[k];
        const px = move[0] * (x + span.x) + move[1] * (y + span.y) + move[2];
        const py = move[3] * (x + span.x) + move[4] * (y + span.y) + move[5];
        if (!(px >= 0 && py >= 0 && px <= w - 1 && py <= h - 1) || outside(near[k], px, py) < 0) continue;
        const ix = Math.min(w - 2, Math.floor(px));
        const iy = Math.min(h - 2, Math.floor(py));
        const [fx, fy] = [px - ix, py - iy];
        const i = (iy * w + ix) * 4;
        for (let c = 0; c < 3; c++) got[c][n] = (data[i + c] * (1 - fx) + data[i + 4 + c] * fx) * (1 - fy) + (data[i + w * 4 + c] * (1 - fx) + data[i + w * 4 + 4 + c] * fx) * fy;
        n++;
      }
      if (!n) continue;
      const at = y * span.w + x;
      plate.known[at] = 1;
      for (let c = 0; c < 3; c++) {
        const list = got[c];
        for (let i = 1; i < n; i++) {
          const v = list[i];
          let j = i - 1;
          for (; j >= 0 && list[j] > v; j--) list[j + 1] = list[j];
          list[j + 1] = v;
        }
        plate.rgb[at * 3 + c] = n % 2 ? list[n >> 1] : (list[(n >> 1) - 1] + list[n >> 1]) / 2;
      }
    }
  }
  return plate;
};

/** The box round what the plate does not know but some frame needs; null when it knows all of it. */
export const unknownIn = (plate: Plate, frames: { move: Move; hole: Hole }[]): { x: number; y: number; w: number; h: number; need: Uint8Array } | null => {
  const need = new Uint8Array(plate.w * plate.h);
  let [x0, y0, x1, y1] = [Infinity, Infinity, -1, -1];
  for (let y = 0; y < plate.h; y++) {
    for (let x = 0; x < plate.w; x++) {
      const at = y * plate.w + x;
      if (plate.known[at]) continue;
      for (const { move, hole } of frames) {
        if (outside(hole, ...moved(move, x + plate.x, y + plate.y)) > 6) continue;
        need[at] = 1;
        x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
        break;
      }
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, need };
};

/* ---------- one frame ---------- */

const RAYS = 72;
/** How far outside the thing the plate is held against the frame, in pixels. */
const RING = [5, 9, 14];

/** The plate's colour at a place of the first frame's picture; false when it is not known there. */
const fromPlate = (plate: Plate, x: number, y: number, out: Float32Array | number[]): boolean => {
  const px = x - plate.x;
  const py = y - plate.y;
  if (!(px >= 0 && py >= 0 && px <= plate.w - 1 && py <= plate.h - 1)) return false;
  const ix = Math.min(plate.w - 2, Math.floor(px));
  const iy = Math.min(plate.h - 2, Math.floor(py));
  const [fx, fy] = [px - ix, py - iy];
  const i = iy * plate.w + ix;
  const { known, rgb, w } = plate;
  if (!known[i] || !known[i + 1] || !known[i + w] || !known[i + w + 1]) return false;
  for (let c = 0; c < 3; c++) out[c] = (rgb[i * 3 + c] * (1 - fx) + rgb[i * 3 + 3 + c] * fx) * (1 - fy) + (rgb[(i + w) * 3 + c] * (1 - fx) + rgb[(i + w) * 3 + 3 + c] * fx) * fy;
  return true;
};

export interface Ring {
  /** Places round the thing in the frame, and by how much the frame is brighter than the plate there (r, g, b). */
  at: { x: number; y: number; by: [number, number, number] }[];
  /** What light alone does not explain: the middle difference left between neighbours. */
  off: number;
  /** How much of the ring could be compared, 0 to 1. */
  share: number;
}

/** The frame held against the plate round the thing. */
export const ringOf = (plate: Plate, move: Move, hole: Hole, data: Uint8ClampedArray, w: number, h: number): Ring => {
  const inv = back(move);
  const cos = Math.cos(hole.r);
  const sin = Math.sin(hole.r);
  const got = [0, 0, 0];
  const at: Ring['at'] = [];
  const left: number[] = [];
  let asked = 0;
  for (let k = 0; k < RAYS; k++) {
    // Along the box's own edge, evenly.
    const round = 2 * (hole.w + hole.h);
    let s = (k / RAYS) * round;
    const side = s < hole.w ? 0 : s < hole.w + hole.h ? 1 : s < 2 * hole.w + hole.h ? 2 : 3;
    s -= [0, hole.w, hole.w + hole.h, 2 * hole.w + hole.h][side];
    const by: [number, number, number][] = [];
    let mid: [number, number] = [0, 0];
    for (const d of RING) {
      const [u, v] = side === 0 ? [s - hole.w / 2, -hole.h / 2 - d] : side === 1 ? [hole.w / 2 + d, s - hole.h / 2] : side === 2 ? [hole.w / 2 - s, hole.h / 2 + d] : [-hole.w / 2 - d, hole.h / 2 - s];
      const x = hole.x + u * cos - v * sin;
      const y = hole.y + u * sin + v * cos;
      const [ix, iy] = [Math.round(x), Math.round(y)];
      if (ix < 0 || iy < 0 || ix >= w || iy >= h) continue;
      asked++;
      const [px, py] = moved(inv, ix, iy);
      if (!fromPlate(plate, px, py, got)) continue;
      const i = (iy * w + ix) * 4;
      by.push([data[i] - got[0], data[i + 1] - got[1], data[i + 2] - got[2]]);
      mid = [x, y];
    }
    if (!by.length) continue;
    const middle = (c: number) => by.map((b) => b[c]).sort((p, q) => p - q)[by.length >> 1];
    at.push({ x: mid[0], y: mid[1], by: [middle(0), middle(1), middle(2)] });
    for (const b of by) left.push(b[1]);
  }
  // Light changes slowly round the thing: a place far from its neighbours' middle is something else (an edge a little off, somebody passing).
  const eased = at.map((_, i) => {
    const near = Array.from({ length: Math.min(9, at.length) }, (_, k) => at[(i + k - 4 + at.length * 9) % at.length].by);
    return [0, 1, 2].map((c) => near.map((b) => b[c]).sort((p, q) => p - q)[near.length >> 1]) as [number, number, number];
  });
  const off = at.map((a, i) => Math.abs(a.by[1] - eased[i][1])).sort((p, q) => p - q);
  const all = left.map((v) => Math.abs(v)).sort((p, q) => p - q);
  return { at: at.map((a, i) => ({ ...a, by: eased[i] })), off: off.length ? Math.max(off[Math.floor(off.length * 0.6)], 0.25 * all[all.length >> 1]) : Infinity, share: asked ? left.length / asked : 0 };
};

/** Over this, the plate is not what is behind the thing in this frame (water, leaves, a crowd): it is made up for the frame itself. */
export const PLATE_FITS = 7;
export const plateFits = (ring: Ring) => ring.share > 0.35 && ring.off < PLATE_FITS;

/** How soft the edge of what is put in is, in pixels. */
const SOFT = 5;

/**
 * Puts `colour` where the thing was, in the frame's own light (`ring`), with a
 * soft edge just outside it. `colour` gives r, g, b at a place of the frame,
 * or false where it has none.
 */
export const putIn = (data: Uint8ClampedArray, w: number, h: number, hole: Hole, ring: Ring['at'], colour: (x: number, y: number, out: number[]) => boolean) => {
  const b = boxAround(wider(hole, SOFT));
  const [x0, y0, x1, y1] = [Math.max(0, Math.floor(b.x0)), Math.max(0, Math.floor(b.y0)), Math.min(w - 1, Math.ceil(b.x1)), Math.min(h - 1, Math.ceil(b.y1))];
  if (x1 <= x0 || y1 <= y0) return;
  // The light, worked out on a coarse net and straight between: near a side it is that side's.
  const NET = 16;
  const net = new Float32Array((NET + 1) * (NET + 1) * 3);
  if (ring.length) {
    for (let j = 0; j <= NET; j++) {
      for (let i = 0; i <= NET; i++) {
        const [x, y] = [x0 + ((x1 - x0) * i) / NET, y0 + ((y1 - y0) * j) / NET];
        let sum = 0;
        const by = [0, 0, 0];
        for (const p of ring) {
          const k = 1 / ((p.x - x) ** 2 + (p.y - y) ** 2 + 4) ** 1.5;
          sum += k;
          for (let c = 0; c < 3; c++) by[c] += p.by[c] * k;
        }
        for (let c = 0; c < 3; c++) net[(j * (NET + 1) + i) * 3 + c] = by[c] / sum;
      }
    }
  }
  const got = [0, 0, 0];
  for (let y = y0; y <= y1; y++) {
    const gy = ((y - y0) / (y1 - y0)) * NET;
    const j = Math.min(NET - 1, Math.floor(gy));
    const fy = gy - j;
    for (let x = x0; x <= x1; x++) {
      const d = outside(hole, x, y);
      if (d >= SOFT || !colour(x, y, got)) continue;
      const share = d <= 0 ? 1 : 1 - d / SOFT;
      const gx = ((x - x0) / (x1 - x0)) * NET;
      const i = Math.min(NET - 1, Math.floor(gx));
      const fx = gx - i;
      const n = (j * (NET + 1) + i) * 3;
      const at = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) {
        const light = (net[n + c] * (1 - fx) + net[n + 3 + c] * fx) * (1 - fy) + (net[n + (NET + 1) * 3 + c] * (1 - fx) + net[n + (NET + 1) * 3 + 3 + c] * fx) * fy;
        data[at + c] += (got[c] + light - data[at + c]) * share;
      }
    }
  }
};

/** A frame with the thing taken out of it, from the plate. */
export const fromPlateInto = (plate: Plate, move: Move, hole: Hole, data: Uint8ClampedArray, w: number, h: number, ring: Ring) => {
  const inv = back(move);
  putIn(data, w, h, hole, ring.at, (x, y, out) => fromPlate(plate, ...moved(inv, x, y), out));
};

/* ---------- what the AI is shown ---------- */

export const SHOWN = 512;
/** A square of the picture round a box, with as much again of what is round it, inside the picture where it can be. */
export const squareRound = (box: { x: number; y: number; w: number; h: number }, w: number, h: number) => {
  const side = Math.max(Math.min(256, Math.max(w, h)), Math.max(box.w, box.h) * 2);
  const at = (mid: number, all: number) => (side >= all ? (all - side) / 2 : Math.min(all - side, Math.max(0, mid - side / 2)));
  return { x: at(box.x + box.w / 2, w), y: at(box.y + box.h / 2, h), side };
};
