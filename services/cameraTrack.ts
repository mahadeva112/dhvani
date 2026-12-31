import { seenFrom, solveCamera, type Solved, type Track } from './cameraSolve.ts';
import type { Found } from './follow.ts';
import type { Gray } from './spotTrack.ts';
import { corners, flow, pyramid } from './thingTrack.ts';

/*
 * Stand in the scene (Studio step 5): the whole picture's corners are followed
 * through a shot, where the camera was is worked out from them
 * (services/cameraSolve.ts), and the place a box was drawn on becomes a sheet
 * in the scene: facing the camera as it was then, or lying on what is there (a
 * floor, a wall). What is laid on that sheet stays in its place as the camera
 * goes by, also where there is nothing to hold on to, unlike a thing followed
 * by its own looks. No browser parts, so it can be tested.
 */

const [ACROSS, DOWN] = [12, 7];
/** Corners kept in sight in each part of the picture. */
const EACH = 4;
/** A corner led back must come out where it started, within this many pixels. */
const BACK = 0.8;

/** The corners of a whole shot, a frame at a time from the first on. */
export class CornerTracks {
  readonly tracks: Track[] = [];
  private live: { track: number; x: number; y: number; vx: number; vy: number }[] = [];
  private last: Gray[] | null = null;
  private frame = -1;
  readonly w: number;
  readonly h: number;
  constructor(w: number, h: number) {
    this.w = w;
    this.h = h;
  }

  private share(x: number, y: number): [number, number] {
    return [(x + 0.5) / this.w - 0.5, (y + 0.5 - this.h / 2) / this.w];
  }

  /** The next frame; null where there is no picture. */
  next(gray: Gray | null): void {
    this.frame++;
    if (!gray) {
      this.last = null;
      this.live = [];
      return;
    }
    const now = pyramid(gray);
    if (this.last) {
      const was = this.last;
      // Something new goes as most of the picture does.
      const mid = (list: number[]) => (list.length ? list.sort((a, b) => a - b)[list.length >> 1] : 0);
      const old = this.live.filter((c) => Number.isFinite(c.vx));
      const [mx, my] = [mid(old.map((c) => c.vx)), mid(old.map((c) => c.vy))];
      this.live = this.live.filter((c) => {
        const [vx, vy] = Number.isFinite(c.vx) ? [c.vx, c.vy] : [mx, my];
        const to = flow(was, now, c.x, c.y, c.x + vx, c.y + vy);
        if (!to || to[0] < 8 || to[1] < 8 || to[0] > this.w - 9 || to[1] > this.h - 9) return false;
        const back = flow(now, was, to[0], to[1], c.x, c.y);
        if (!back || Math.hypot(back[0] - c.x, back[1] - c.y) > BACK) return false;
        [c.vx, c.vy] = [to[0] - c.x, to[1] - c.y];
        [c.x, c.y] = to;
        this.tracks[c.track].xy.push(...this.share(c.x, c.y));
        return true;
      });
    }
    this.last = now;
    this.fill(gray);
  }

  /** New corners where the picture has few. */
  private fill(gray: Gray) {
    const [cw, ch] = [this.w / ACROSS, this.h / DOWN];
    const held = Array.from({ length: ACROSS * DOWN }, () => [] as { x: number; y: number }[]);
    const cell = (x: number, y: number) => Math.min(DOWN - 1, Math.floor(y / ch)) * ACROSS + Math.min(ACROSS - 1, Math.floor(x / cw));
    for (const c of this.live) held[cell(c.x, c.y)].push(c);
    held.forEach((list, k) => {
      if (list.length >= EACH / 2) return;
      const box = { x: ((k % ACROSS) + 0.5) * cw, y: (Math.floor(k / ACROSS) + 0.5) * ch, w: cw, h: ch, r: 0 };
      for (const [x, y] of corners(gray, box, EACH + 2)) {
        if (list.length >= EACH) break;
        if (x < 10 || y < 10 || x > this.w - 11 || y > this.h - 11 || list.some((c) => Math.hypot(c.x - x, c.y - y) < 9)) continue;
        const track = this.tracks.length;
        this.tracks.push({ first: this.frame, xy: [...this.share(x, y)] });
        const c = { track, x, y, vx: NaN, vy: NaN };
        this.live.push(c);
        list.push(c);
      }
    });
  }

  /** Those followed long enough to say something. */
  kept(least = 8): Track[] {
    return this.tracks.filter((t) => t.xy.length >= least * 2);
  }
}

type Vec = [number, number, number];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec): Vec => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const less = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const plus = (a: Vec, b: Vec, k = 1): Vec => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];

/** The flat most of some points lie on: its way out and how far it is; null when they lie on none. */
const flatOf = (pts: Vec[], near: number): { n: Vec; d: number; agree: number } | null => {
  let best: { n: Vec; d: number; agree: number } | null = null;
  let seed = 41;
  const roll = () => Math.floor((((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296) * pts.length));
  for (let i = 0; i < 240; i++) {
    const [a, b, c] = [pts[roll()], pts[roll()], pts[roll()]];
    const n = cross(less(b, a), less(c, a));
    if (Math.hypot(...n) < 1e-7) continue;
    const u = unit(n);
    const d = dot(u, a);
    const agree = pts.filter((p) => Math.abs(dot(u, p) - d) < near).length;
    if (!best || agree > best.agree) best = { n: u, d, agree };
  }
  if (!best || best.agree < 5 || best.agree < pts.length * 0.4) return null;
  // Once more by all that agree: the way they spread the least.
  const on = pts.filter((p) => Math.abs(dot(best!.n, p) - best!.d) < near);
  const mid = on.reduce<Vec>((m, p) => plus(m, p, 1 / on.length), [0, 0, 0]);
  let n = best.n;
  for (let round = 0; round < 3; round++) {
    // Steepest along two ways across it, each a straight fit.
    const e1 = unit(Math.abs(n[0]) < 0.9 ? cross(n, [1, 0, 0]) : cross(n, [0, 1, 0]));
    const e2 = cross(n, e1);
    let [aa, ab, bb, ah, bh] = [1e-12, 0, 1e-12, 0, 0];
    for (const p of on) {
      const q = less(p, mid);
      const [a, b, h] = [dot(q, e1), dot(q, e2), dot(q, n)];
      aa += a * a;
      ab += a * b;
      bb += b * b;
      ah += a * h;
      bh += b * h;
    }
    const det = aa * bb - ab * ab;
    if (det < 1e-14) break;
    const [sa, sb] = [(ah * bb - bh * ab) / det, (bh * aa - ah * ab) / det];
    n = unit(plus(plus(n, e1, -sa), e2, -sb));
  }
  return { n, d: dot(n, mid), agree: on.length };
};

/** How a text is put in the scene. */
export type SceneWay = 'stand' | 'lie';
export interface SceneBox {
  /** Its middle and size, shares of the picture. */
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * The sheet a box drawn on the ref frame is in the scene, corner by corner
 * (top left on, as it is read). `lie`: on the flat thing in the box; when
 * nothing flat is found there it stands, and `way` says so.
 */
export const sheetIn = (solved: Solved, box: SceneBox, aspect: number, way: SceneWay): { sheet: Vec[]; way: SceneWay } | null => {
  const { f, points } = solved;
  // From the middle, in picture widths.
  const [bx, by, bw, bh] = [box.x - 0.5, (box.y - 0.5) / aspect, box.w, box.h / aspect];
  const seen = points
    .filter((p) => p.z > 0.05)
    .map((p) => {
      const [u, v] = [(f * p.x) / p.z, (f * p.y) / p.z];
      return { at: [p.x, p.y, p.z] as Vec, out: Math.max(Math.abs(u - bx) / bw, Math.abs(v - by) / bh), far: Math.hypot(u - bx, v - by) };
    });
  if (seen.length < 4) return null;
  const inside = seen.filter((p) => p.out <= 0.55);
  // Too little in the box itself: what is nearest round it.
  const round = inside.length >= 6 ? inside : [...seen].sort((a, b) => a.far - b.far).slice(0, 10);
  const depths = round.map((p) => p.at[2]).sort((a, b) => a - b);
  // The nearer part of what is there: a text stands before a thing, not behind it.
  const depth = depths[Math.floor(depths.length * 0.35)];
  const ray = (u: number, v: number): Vec => [u / f, v / f, 1];
  if (way === 'lie') {
    const pool = inside.length >= 8 ? inside : [...seen].sort((a, b) => a.far - b.far).slice(0, 18);
    const flat = flatOf(pool.map((p) => p.at), depth * 0.02);
    const middle = ray(bx, by);
    const along = flat ? dot(flat.n, middle) : 0;
    // Seen from its edge it is a line: nothing could be read on it.
    if (flat && Math.abs(along) > 0.06 && flat.d / along > 0.05) {
      const c = middle.map((v) => (v * flat.d) / along) as Vec;
      const n = along > 0 ? (flat.n.map((v) => -v) as Vec) : flat.n;
      // Across as the picture is across, up as near to the picture's up as the thing lets it.
      const right = unit(plus([1, 0, 0], n, -n[0]));
      const down = cross(right, n);
      const d2 = down[1] < 0 || (Math.abs(down[1]) < 1e-3 && down[2] > 0) ? (down.map((v) => -v) as Vec) : down;
      const [hw, hh] = [(bw / 2 / f) * c[2], (bh / 2 / f) * c[2]];
      const sheet = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => plus(plus(c, right, a * hw), d2, b * hh));
      if (sheet.every((p) => p[2] > 0.05)) return { sheet, way };
    }
  }
  const sheet = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => ray(bx + (a * bw) / 2, by + (b * bh) / 2).map((v) => v * depth) as Vec);
  return { sheet, way: 'stand' };
};

/** Where that sheet is seen in every frame, as a followed thing is told: null where the camera could not be, or it is behind it. */
export const sheetSeen = (solved: Solved, sheet: Vec[], aspect: number): Found[] => {
  const middle = sheet.reduce<Vec>((m, p) => plus(m, p, 0.25), [0, 0, 0]);
  return solved.cameras.map((cam) => {
    if (!cam) return null;
    const quad = sheet.map((p) => seenFrom(solved.f, cam, p));
    const at = seenFrom(solved.f, cam, middle);
    if (!at || quad.some((q) => !q)) return null;
    const { R, t } = cam;
    const z = R[6] * middle[0] + R[7] * middle[1] + R[8] * middle[2] + t[2];
    const q = quad as [number, number][];
    return {
      x: at[0] + 0.5,
      y: at[1] * aspect + 0.5,
      s: middle[2] / z,
      r: Math.atan2(R[3], R[0]),
      quad: q.flatMap(([u, v]) => [u + 0.5, v * aspect + 0.5]),
    };
  });
};

/** The camera of a shot whose corners were followed, or why there is none, in words. */
export const cameraOf = async (tracks: CornerTracks, frames: number, ref: number, rest?: () => Promise<void>, onShare?: (share: number) => void): Promise<Solved | { why: string }> => {
  const kept = tracks.kept();
  if (kept.length < 24) return { why: 'There is too little detail in the picture to tell how the camera moves: a plain wall, the sky, or a blurred shot.' };
  const solved = await solveCamera(kept, frames, ref, { rest, onShare });
  return solved ?? { why: 'How the camera moves could not be told here: too much of the picture moves by itself, or there is a cut close by.' };
};
