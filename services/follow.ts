import { SAME, frontOf, isSheet, onPlane, planeBack, planeBetween, planeTimes, type Plane, type Quad } from './plane.ts';

/*
 * A text (or a mask) stuck to a thing in the picture: where that thing is in
 * every frame of the video, how big and how far turned, found once
 * (services/followRun.ts) and kept with it. It is laid on top of its own
 * place, size and keyframes, as a layer parented to a tracked null in After
 * Effects: moved by hand it stays stuck, just somewhere else on the thing.
 *
 * It steps with the video's own frames and never between them: a text drawn
 * halfway between two frames would shake against the thing it is on.
 */

export interface Follow {
  /** Four numbers a frame, back to back: the thing's middle across and down (0–1 of the picture), its size (1 where it was picked) and its turn in degrees. */
  path: number[];
  /** Frames a second. */
  fps: number;
  /** The first frame's moment on its owner's clock (a text's: seconds from its start). */
  from: number;
  /** The frame it was picked on: there, the owner sits just where it was put. */
  ref: number;
  /** The picture's width ÷ height, so a turn is round. */
  aspect: number;
  /** The box drawn round the thing, shares of the picture. */
  box: { w: number; h: number };
  /** Grows and shrinks with it. */
  size: boolean;
  /** Turns with it. */
  turn: boolean;
  /** How much small shakes are evened out, 0–1. */
  smooth: number;
  /** Out of sight while the thing is. */
  hide?: boolean;
  /** Where the four corners of the box went, as a flat thing's are seen: eight numbers a frame, shares of the picture. */
  quad?: number[];
  /** Laid flat on the thing: a text on a sign leans and turns with it, as if it were printed there. */
  flat?: boolean;
  /** It stands in the scene: worked out from how the camera moves (services/cameraTrack.ts), not from a thing's looks. */
  scene?: boolean;
  /** The flat thing's own corners where it was picked, set by hand; without them the box is taken as seen from the front there. */
  corners?: number[];
  /** Stretches of frames it was not seen in, first and last. */
  lost?: [number, number][];
  /** How the picture lay in the frame when it was found (services/followRun.ts viewKey): changed since, it has to be found again. */
  view?: string;
}

/** What is done to the owner at a moment: moved, sized and turned about the thing's middle. */
interface Laid {
  /** The thing's middle where it was picked, and now. */
  x0: number;
  y0: number;
  x: number;
  y: number;
  scale: number;
  /** Degrees, clockwise. */
  turn: number;
}

/** The longest that is kept: three minutes at 30 a second. */
export const MOST_FRAMES = 5400;
/** And of its corners: a minute. */
export const MOST_CORNERS = 1800;
const round = (v: number, n: number) => Math.round(v * 10 ** n) / 10 ** n;

export const followFrames = (f: Follow) => Math.floor(f.path.length / 4);
/** The frame that shows at `t` on the owner's clock (a hair early counts as the next: frame times are rounded). */
export const followFrameAt = (f: Follow, t: number) => Math.min(followFrames(f) - 1, Math.max(0, Math.floor((t - f.from) * f.fps + 0.02)));
/** When a frame starts, on the owner's clock. */
export const followFrameTime = (f: Follow, n: number) => f.from + n / f.fps;

const evened = new WeakMap<number[], { smooth: number; path: number[] }>();
/** The path (or the corners, eight a frame) with its shakes evened out: each frame the mean of those round it, the nearest counting most; up to about a third of a second either way. */
const evenPath = (f: Follow, list = f.path, each = 4): number[] => {
  if (!(f.smooth > 0)) return list;
  const kept = evened.get(list);
  if (kept?.smooth === f.smooth) return kept.path;
  const n = followFrames(f);
  const sigma = f.smooth * f.fps * 0.16;
  const reach = Math.ceil(sigma * 2.5);
  const path = new Array<number>(n * each);
  for (let i = 0; i < n; i++) {
    // As far each way as there are frames on both sides, so its ends stay where they are.
    const r = Math.min(reach, i, n - 1 - i);
    const sum = new Array<number>(each).fill(0);
    let total = 0;
    for (let d = -r; d <= r; d++) {
      const w = Math.exp(-((d / sigma) ** 2) / 2);
      total += w;
      for (let k = 0; k < each; k++) sum[k] += list[(i + d) * each + k] * w;
    }
    for (let k = 0; k < each; k++) path[i * each + k] = sum[k] / total;
  }
  evened.set(list, { smooth: f.smooth, path });
  return path;
};

const laidAt = (f: Follow, t: number): Laid => {
  const p = evenPath(f);
  const [i, r] = [followFrameAt(f, t) * 4, Math.min(followFrames(f) - 1, f.ref) * 4];
  return { x0: p[r], y0: p[r + 1], x: p[i], y: p[i + 1], scale: f.size ? p[i + 2] / Math.max(1e-6, p[r + 2]) : 1, turn: f.turn ? p[i + 3] - p[r + 3] : 0 };
};

/** Whether it is laid flat on the thing now, and there is what that takes. */
export const isFlat = (f: Follow | undefined): f is Follow & { quad: number[] } => Boolean(f?.flat && f.quad);
/** Corners in even units: across counted in picture heights, as down is. */
const evenUnits = (q: Quad, aspect: number) => q.map((v, k) => (k % 2 ? v : v * aspect));
const cornersAt = (f: Follow & { quad: number[] }, n: number) => evenUnits(evenPath(f, f.quad, 8).slice(n * 8, n * 8 + 8), f.aspect);

const planes = new WeakMap<Follow, { n: number; plane: Plane; back: Plane }>();
/**
 * How the picture's own plane is seen at `t` on a flat thing: from where a
 * point was put to where it is drawn, in picture heights. With corners set by
 * hand, what is put on it is first leant from the front to how it lies there.
 */
export const flatPlane = (f: Follow & { quad: number[] }, t: number): { plane: Plane; back: Plane } => {
  const n = followFrameAt(f, t);
  const kept = planes.get(f);
  if (kept?.n === n) return kept;
  const moved = planeBetween(cornersAt(f, Math.min(followFrames(f) - 1, f.ref)), cornersAt(f, n)) ?? SAME;
  const own = f.corners && evenUnits(f.corners, f.aspect);
  const leant = own ? planeBetween(frontOf(own), own) ?? SAME : SAME;
  const plane = planeTimes(moved, leant);
  const made = { n, plane, back: planeBack(plane) ?? SAME };
  planes.set(f, made);
  return made;
};
/** The flat thing's corners at `t`, shares of the picture: those set by hand, or its box's. */
export const sheetAt = (f: Follow & { quad: number[] }, t: number): number[] => {
  const n = followFrameAt(f, t);
  if (!f.corners) return evenPath(f, f.quad, 8).slice(n * 8, n * 8 + 8);
  const moved = planeBetween(cornersAt(f, Math.min(followFrames(f) - 1, f.ref)), cornersAt(f, n)) ?? SAME;
  return [0, 1, 2, 3].flatMap((k) => (([x, y]) => [x / f.aspect, y])(onPlane(moved, f.corners![k * 2] * f.aspect, f.corners![k * 2 + 1])));
};
/** One of its corners put at x, y as seen at `t`: kept as it was where the thing was picked. Null when they would be no sheet then. */
export const setSheetCorner = (f: Follow & { quad: number[] }, t: number, corner: number, x: number, y: number): Follow | null => {
  const now = sheetAt(f, t).map((v, k) => (k === corner * 2 ? x : k === corner * 2 + 1 ? y : v));
  if (!isSheet(evenUnits(now, f.aspect))) return null;
  const back = planeBetween(cornersAt(f, followFrameAt(f, t)), cornersAt(f, Math.min(followFrames(f) - 1, f.ref))) ?? SAME;
  return { ...f, corners: [0, 1, 2, 3].flatMap((k) => (([a, b]) => [round(a / f.aspect, 5), round(b, 5)])(onPlane(back, now[k * 2] * f.aspect, now[k * 2 + 1]))) };
};
const byPlane = (m: Plane, aspect: number, x: number, y: number) => {
  const [a, b] = onPlane(m, x * aspect, y);
  // How much bigger things are drawn there, from a small step each way.
  const [ax, ay] = onPlane(m, x * aspect + 1e-3, y);
  const [bx, by] = onPlane(m, x * aspect, y + 1e-3);
  return { x: a / aspect, y: b, scale: Math.sqrt(Math.abs((ax - a) * (by - b) - (ay - b) * (bx - a))) * 1e3, turn: (Math.atan2(ay - b, ax - a) * 180) / Math.PI };
};

/** Where a point put at x, y goes with the thing at `t`, and how much bigger and further turned (degrees) what sits there is. */
export const followPoint = (f: Follow, t: number, x: number, y: number): { x: number; y: number; scale: number; turn: number } => {
  if (isFlat(f)) return byPlane(flatPlane(f, t).plane, f.aspect, x, y);
  const m = laidAt(f, t);
  const a = (m.turn * Math.PI) / 180;
  const [cos, sin] = [Math.cos(a) * m.scale, Math.sin(a) * m.scale];
  const [dx, dy] = [(x - m.x0) * f.aspect, y - m.y0];
  return { x: m.x + (dx * cos - dy * sin) / f.aspect, y: m.y + dx * sin + dy * cos, scale: m.scale, turn: m.turn };
};

/** The other way: where to put a point so that it is at x, y at `t`. */
export const unfollowPoint = (f: Follow, t: number, x: number, y: number): { x: number; y: number } => {
  if (isFlat(f)) {
    const [a, b] = onPlane(flatPlane(f, t).back, x * f.aspect, y);
    return { x: a / f.aspect, y: b };
  }
  const m = laidAt(f, t);
  const a = (-m.turn * Math.PI) / 180;
  const [cos, sin] = [Math.cos(a) / m.scale, Math.sin(a) / m.scale];
  const [dx, dy] = [(x - m.x) * f.aspect, y - m.y];
  return { x: m.x0 + (dx * cos - dy * sin) / f.aspect, y: m.y0 + dx * sin + dy * cos };
};

/** How much of the owner shows at `t`, 0–1: with `hide`, it goes over a tenth of a second when the thing does, and comes back with it. */
export const followShows = (f: Follow, t: number): number => {
  if (!f.hide || !f.lost?.length) return 1;
  const n = followFrameAt(f, t);
  const fade = Math.max(1, f.fps * 0.1);
  let shows = 1;
  for (const [a, b] of f.lost) shows = Math.min(shows, n < a ? (a - n) / fade : n > b ? (n - b) / fade : 0);
  return Math.max(0, shows);
};

/** The path on the owner's clock once its start has moved to `by` seconds later: the thing stays where it is on the timeline. */
export const laterFollow = (f: Follow, by: number): Follow => (Math.abs(by) < 1e-6 ? f : { ...f, from: round(f.from - by, 5) });

/** Whether the path covers `from` to `to` on the owner's clock (half a frame either way is nothing). */
export const followCovers = (f: Follow, from: number, to: number) => f.from <= from + 0.5 / f.fps && followFrameTime(f, followFrames(f)) >= to - 0.5 / f.fps;

/** Where the thing is in one frame, or null where it was not seen. */
export type Found = { x: number; y: number; s: number; r: number; quad?: number[] } | null;

/**
 * A path from what was found, frame by frame: through a stretch where it was
 * hidden it goes straight on to where it came out, and past the first and last
 * frames it was seen in it stays. Null when it was hardly seen at all.
 */
export const makeFollow = (found: Found[], about: Pick<Follow, 'fps' | 'from' | 'ref' | 'aspect' | 'box'> & Partial<Follow>): Follow | null => {
  const seen = found.flatMap((p, n) => (p ? [n] : []));
  if (seen.length < 2) return null;
  const path: number[] = [];
  const lost: [number, number][] = [];
  const quad: number[] = [];
  // Told for every frame it was seen in, and for no longer than is light to keep.
  const corners = found.length <= MOST_CORNERS && seen.every((n) => found[n]!.quad?.length === 8);
  let next = 0;
  found.forEach((p, n) => {
    if (!p) {
      if (lost.length && lost[lost.length - 1][1] === n - 1) lost[lost.length - 1][1] = n;
      else lost.push([n, n]);
    }
    while (next < seen.length && seen[next] < n) next++;
    const b = found[seen[Math.min(next, seen.length - 1)]]!;
    const a = found[seen[Math.max(0, next - 1)]]!;
    const [from, to] = [seen[Math.max(0, next - 1)], seen[Math.min(next, seen.length - 1)]];
    const k = p || to <= from ? 1 : Math.min(1, Math.max(0, (n - from) / (to - from)));
    const at = p ?? { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, s: a.s * (b.s / a.s) ** k, r: a.r + (b.r - a.r) * k };
    path.push(round(at.x, 5), round(at.y, 5), round(at.s, 4), round((at.r * 180) / Math.PI, 3));
    if (corners) quad.push(...(p?.quad ?? a.quad!.map((v, i) => v + (b.quad![i] - v) * k)).map((v) => round(v, 5)));
  });
  return { size: true, turn: false, smooth: 0, ...about, path, ...(corners && { quad }), ...(lost.length && { lost }) };
};

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/** A saved one made safe; undefined for anything else. */
export const normalizeFollow = (raw: unknown): Follow | undefined => {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Partial<Follow>;
  if (!Array.isArray(r.path) || r.path.length < 8 || r.path.length % 4 || !r.path.every(isNumber)) return undefined;
  if (!isNumber(r.fps) || r.fps < 1 || r.fps > 240 || !isNumber(r.from) || !isNumber(r.aspect) || !(r.aspect > 0.05 && r.aspect < 20)) return undefined;
  const path = r.path.length > MOST_FRAMES * 4 ? r.path.slice(0, MOST_FRAMES * 4) : r.path;
  for (let i = 2; i < path.length; i += 4) if (!(path[i] > 0)) return undefined;
  const frames = path.length / 4;
  const within = (v: unknown, lo: number, hi: number, d: number) => (isNumber(v) ? Math.min(hi, Math.max(lo, v)) : d);
  const lost = (Array.isArray(r.lost) ? r.lost : []).filter((s): s is [number, number] => Array.isArray(s) && Number.isInteger(s[0]) && Number.isInteger(s[1]) && s[0] >= 0 && s[1] >= s[0] && s[1] < frames);
  return {
    path,
    fps: r.fps,
    from: r.from,
    ref: Math.round(within(r.ref, 0, frames - 1, 0)),
    aspect: r.aspect,
    box: { w: within(r.box?.w, 0.001, 1, 0.1), h: within(r.box?.h, 0.001, 1, 0.1) },
    size: r.size !== false,
    turn: r.turn === true,
    smooth: within(r.smooth, 0, 1, 0),
    ...(r.hide === true && { hide: true }),
    ...(r.scene === true && { scene: true }),
    ...(Array.isArray(r.quad) && r.quad.length === frames * 8 && r.quad.every(isNumber) && { quad: r.quad, ...(r.flat === true && { flat: true }) }),
    ...(Array.isArray(r.corners) && r.corners.length === 8 && r.corners.every(isNumber) && isSheet(r.corners) && { corners: r.corners }),
    ...(lost.length && { lost }),
    ...(typeof r.view === 'string' && r.view.length < 4000 && { view: r.view }),
  };
};
