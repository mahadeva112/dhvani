/**
 * The way a place takes between its keys: a line, or a curve bent by the
 * handles of the keys at its ends (After Effects' motion path). A key's ease
 * says how far along the way it is, so a bend changes the way and not the pace.
 */
import type { Key, Keyed, Vec } from './model.ts';

const STEPS = 48;
const at0 = (v: Vec | undefined, d: number) => (v && Number.isFinite(v[d]) ? v[d] : 0);
export const isPlace = (v: unknown): v is Vec => Array.isArray(v) && v.length > 1 && v.every((x) => typeof x === 'number');
const bent = (a: Key<Vec>, b: Key<Vec>) => Boolean(a.o?.some((x) => x) || b.i?.some((x) => x));

/** The four points of the way from key a to key b. */
const points = (a: Key<Vec>, b: Key<Vec>): [Vec, Vec, Vec, Vec] => {
  const flat = !bent(a, b);
  return [a.v, a.v.map((x, d) => (flat ? x + ((b.v[d] ?? x) - x) / 3 : x + at0(a.o, d))), a.v.map((x, d) => { const y = b.v[d] ?? x; return flat ? y - (y - x) / 3 : y + at0(b.i, d); }), a.v.map((x, d) => b.v[d] ?? x)];
};
const on = ([p, q, r, s]: [Vec, Vec, Vec, Vec], u: number): Vec => {
  const w = 1 - u;
  return p.map((x, d) => w * w * w * x + 3 * w * w * u * q[d] + 3 * w * u * u * r[d] + u * u * u * s[d]);
};
const slope = ([p, q, r, s]: [Vec, Vec, Vec, Vec], u: number): Vec => {
  const w = 1 - u;
  return p.map((x, d) => 3 * w * w * (q[d] - x) + 6 * w * u * (r[d] - q[d]) + 3 * u * u * (s[d] - r[d]));
};
const length = (v: Vec) => Math.hypot(...v);

interface Leg {
  pts: [Vec, Vec, Vec, Vec];
  /** How far along the way each of STEPS + 1 even steps of the curve is. */
  far: number[];
}
// Keys keep their identity from frame to frame, so a way is measured once.
const legs = new WeakMap<Key<Vec>, { to: Key<Vec>; leg: Leg }>();
const legOf = (a: Key<Vec>, b: Key<Vec>): Leg => {
  const had = legs.get(a);
  if (had?.to === b) return had.leg;
  const pts = points(a, b);
  const far = [0];
  let last = a.v;
  for (let k = 1; k <= STEPS; k++) {
    const p = on(pts, k / STEPS);
    far.push(far[k - 1] + length(p.map((x, d) => x - last[d])));
    last = p;
  }
  const leg = { pts, far };
  legs.set(a, { to: b, leg });
  return leg;
};
/** The curve's own measure where the way is `d` long. */
const measureAt = ({ far }: Leg, d: number) => {
  if (d <= 0) return 0;
  if (d >= far[STEPS]) return 1;
  let lo = 0;
  let hi = STEPS;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (far[m] <= d) lo = m;
    else hi = m;
  }
  return (lo + (d - far[lo]) / Math.max(1e-9, far[hi] - far[lo])) / STEPS;
};
/** Which way it heads at `u`: a handle of no length has none of its own, so the way just beside it is asked. */
const headingOf = (leg: Leg, u: number): Vec | null => {
  for (const x of [u, u < 0.5 ? u + 0.002 : u - 0.002, 0.5]) {
    const s = slope(leg.pts, x);
    if (length(s) > 1e-6) return s;
  }
  return null;
};
/** Where a leg is when `p` of its way is gone; before its start and past its end (a spring, a back ease) it goes on straight. */
const alongLeg = (leg: Leg, p: number): Vec => {
  const whole = leg.far[STEPS];
  if (p >= 0 && p <= 1) return on(leg.pts, measureAt(leg, p * whole));
  const end = p < 0 ? 0 : 1;
  const way = headingOf(leg, end);
  const from = leg.pts[end ? 3 : 0];
  if (!way) return from;
  const over = ((p - end) * whole) / length(way);
  return from.map((x, d) => x + way[d] * over);
};

/** Where the way from key a to key b is at `p` of it; null when it is a plain line, which mixes as any numbers do. */
export const bentAt = (a: Key<unknown>, b: Key<unknown>, p: number): Vec | null =>
  isPlace(a.v) && isPlace(b.v) && bent(a as Key<Vec>, b as Key<Vec>) ? alongLeg(legOf(a as Key<Vec>, b as Key<Vec>), p) : null;

const wholeWay = (keys: Key<Vec>[]) => {
  const list = keys.slice(1).map((b, n) => legOf(keys[n], b));
  return { list, total: list.reduce((s, l) => s + l.far[STEPS], 0) };
};
const evenLeg = (keys: Key<Vec>[], p: number) => {
  const { list, total } = wholeWay(keys);
  let d = p * total;
  let n = 0;
  while (n < list.length - 1 && d > list[n].far[STEPS]) d -= list[n++].far[STEPS];
  const len = list[n].far[STEPS];
  return { leg: list[n], share: len > 0 ? d / len : p < 1 ? 0 : 1 };
};
/** Where a place at one speed curve is when `p` of the whole way is gone. */
export const evenAt = (keys: Key<Vec>[], p: number): Vec => {
  const { leg, share } = evenLeg(keys, p);
  return alongLeg(leg, share);
};

/**
 * The degrees a place heads in at `p` of its way: along the whole of it when
 * even, else from key n to the next. While it stands it keeps the heading it
 * came with (or, before it has moved, the one it will go with).
 */
export const heading = (place: Keyed<Vec>, n: number, p: number): number | null => {
  const keys = place.k;
  if (keys.length < 2) return null;
  const degrees = (v: Vec | null) => (v ? (Math.atan2(v[1], v[0]) * 180) / Math.PI : null);
  const q = clamp01(p);
  if (place.even) {
    const { leg, share } = evenLeg(keys, q);
    return degrees(headingOf(leg, measureAt(leg, clamp01(share) * leg.far[STEPS])));
  }
  const here = legOf(keys[n], keys[n + 1]);
  if (here.far[STEPS] > 1e-6) return degrees(headingOf(here, measureAt(here, q * here.far[STEPS])));
  for (let k = n - 1; k >= 0; k--) {
    const l = legOf(keys[k], keys[k + 1]);
    if (l.far[STEPS] > 1e-6) return degrees(headingOf(l, 1));
  }
  for (let k = n + 1; k < keys.length - 1; k++) {
    const l = legOf(keys[k], keys[k + 1]);
    if (l.far[STEPS] > 1e-6) return degrees(headingOf(l, 0));
  }
  return null;
};
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

const lerp = (a: Vec, b: Vec, u: number) => a.map((x, d) => x + (b[d] - x) * u);
/**
 * A new key on a curved way, `p` of it gone, keeping the way as it was: the
 * keys at both ends with their handles drawn in, and the handles of the new
 * one. Null on a plain line.
 */
export const splitWay = (a: Key<Vec>, b: Key<Vec>, p: number): { a: Key<Vec>; i: Vec; o: Vec; b: Key<Vec> } | null => {
  if (!bent(a, b)) return null;
  const leg = legOf(a, b);
  const u = measureAt(leg, clamp01(p) * leg.far[STEPS]);
  const [p0, p1, p2, p3] = leg.pts;
  const [q0, q1, q2] = [lerp(p0, p1, u), lerp(p1, p2, u), lerp(p2, p3, u)];
  const [r0, r1] = [lerp(q0, q1, u), lerp(q1, q2, u)];
  const mid = lerp(r0, r1, u);
  const off = (v: Vec, from: Vec) => v.map((x, d) => x - from[d]);
  return { a: { ...a, o: off(q0, p0) }, i: off(r0, mid), o: off(r1, mid), b: { ...b, i: off(q2, p3) } };
};

/** The way as points to draw, `per` for each leg. */
export const wayPoints = (keys: Key<Vec>[], per = 40): Vec[] =>
  keys.length < 2 ? keys.map((k) => k.v) : [keys[0].v, ...keys.slice(1).flatMap((b, n) => { const leg = legOf(keys[n], b); return Array.from({ length: per }, (_, k) => on(leg.pts, (k + 1) / per)); })];

/**
 * Handles that bend straight keys into one smooth way: at each key between two
 * others along the line from the one before to the one after, a third of the
 * way to each; the first and the last lean towards their neighbour's handle.
 */
export const smoothWay = (keys: Key<Vec>[]): Key<Vec>[] => {
  if (keys.length < 2) return keys;
  const out = keys.map((k) => ({ ...k }));
  const dims = keys[0].v.map((_, d) => d);
  const gap = (a: Vec, b: Vec) => length(dims.map((d) => (b[d] ?? 0) - (a[d] ?? 0)));
  for (let n = 1; n < keys.length - 1; n++) {
    const [p, q, r] = [keys[n - 1].v, keys[n].v, keys[n + 1].v];
    const across = dims.map((d) => (r[d] ?? 0) - (p[d] ?? 0));
    const len = length(across) || 1;
    out[n].i = across.map((x) => round((-x / len) * gap(p, q) * 0.36));
    out[n].o = across.map((x) => round((x / len) * gap(q, r) * 0.36));
  }
  if (keys.length === 2) {
    // With no key between, an arc a fifth of the way high, bulging upwards.
    const [p, q] = [keys[0].v, keys[1].v];
    const [dx, dy] = [q[0] - p[0], q[1] - p[1]];
    const side = dx >= 0 ? 1 : -1;
    const lift = (k: number) => dims.map((d) => round(d === 0 ? k * dx * 0.33 + side * dy * 0.27 : d === 1 ? k * dy * 0.33 - side * dx * 0.27 : k * ((q[d] ?? 0) - (p[d] ?? 0)) * 0.33));
    out[0].o = lift(1);
    out[1].i = lift(-1);
    return out;
  }
  const last = keys.length - 1;
  const lean = (from: Vec, to: Vec, handle: Vec) => dims.map((d) => round(((to[d] ?? 0) + (handle[d] ?? 0) - (from[d] ?? 0)) * 0.36));
  out[0].o = lean(keys[0].v, keys[1].v, out[1].i!);
  out[last].i = lean(keys[last].v, keys[last - 1].v, out[last - 1].o!);
  return out;
};
const round = (x: number) => Math.round(x * 100) / 100;
/** The keys with their handles off: a line from each to the next. */
export const straightWay = <T>(keys: Key<T>[]): Key<T>[] => keys.map(({ i: _i, o: _o, ...k }) => k);
export const isBentWay = (keys: Key<unknown>[]) => keys.some((k) => k.i?.some((x) => x) || k.o?.some((x) => x));
