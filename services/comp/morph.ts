/**
 * One shape into another when their points do not match: both are given the
 * same points, each where the other has one along its outline, and begin where
 * they lie nearest, so a circle melts into a star without a jump or a twist.
 * The shapes themselves are not changed: at either end it is the very outline.
 */
import type { PathData } from './model.ts';
import { reversePath } from './path.ts';

type P = [number, number];
interface Seg {
  p: [P, P, P, P];
  len: number;
}
const near = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const mid = (a: P, b: P, u: number): P => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
const on = ([a, b, c, d]: Seg['p'], u: number): P => {
  const w = 1 - u;
  return [0, 1].map((k) => w * w * w * a[k] + 3 * w * w * u * b[k] + 3 * w * u * u * c[k] + u * u * u * d[k]) as P;
};
const STEPS = 16;
const segOf = (p: Seg['p']): Seg => {
  let len = 0;
  let last = p[0];
  for (let k = 1; k <= STEPS; k++) {
    const q = on(p, k / STEPS);
    len += near(last, q);
    last = q;
  }
  return { p, len };
};
const segsOf = (path: PathData): Seg[] => {
  const n = path.v.length;
  const at = (k: number): P => [path.v[k][0], path.v[k][1]];
  const off = (k: number, h: P[] | undefined): P => [path.v[k][0] + (h?.[k]?.[0] ?? 0), path.v[k][1] + (h?.[k]?.[1] ?? 0)];
  const out: Seg[] = [];
  for (let k = 0; k < (path.c ? n : n - 1); k++) {
    const m = (k + 1) % n;
    // A line's handles are a third along it, so its points slide evenly as they are mixed.
    const line = !path.o?.[k]?.some((x) => x) && !path.i?.[m]?.some((x) => x);
    out.push(segOf(line ? [at(k), mid(at(k), at(m), 1 / 3), mid(at(k), at(m), 2 / 3), at(m)] : [at(k), off(k, path.o), off(m, path.i), at(m)]));
  }
  return out;
};
const cutSeg = (s: Seg, share: number): [Seg, Seg] => {
  // The curve's own measure at that share of its length.
  let u = share;
  let d = 0;
  let last = s.p[0];
  for (let k = 1; k <= STEPS; k++) {
    const q = on(s.p, k / STEPS);
    const step = near(last, q);
    if (d + step >= share * s.len) {
      u = (k - 1 + (share * s.len - d) / Math.max(1e-9, step)) / STEPS;
      break;
    }
    d += step;
    last = q;
  }
  const [a, b, c, e] = s.p;
  const [q0, q1, q2] = [mid(a, b, u), mid(b, c, u), mid(c, e, u)];
  const [r0, r1] = [mid(q0, q1, u), mid(q1, q2, u)];
  const m = mid(r0, r1, u);
  return [
    { p: [a, q0, r0, m], len: s.len * share },
    { p: [m, r1, q2, e], len: s.len * (1 - share) },
  ];
};
/** The outline cut at each of `shares` of its length (sorted, none at 0 or 1). */
const cutAt = (segs: Seg[], shares: number[]): Seg[] => {
  const total = segs.reduce((s, x) => s + x.len, 0) || 1;
  const out: Seg[] = [];
  let from = 0;
  let n = 0;
  for (const first of segs) {
    let s = first;
    const to = from + first.len / total;
    while (n < shares.length && shares[n] < to - 1e-9) {
      const part = ((shares[n] - from) * total) / Math.max(1e-9, s.len);
      if (part > 1e-6 && part < 1 - 1e-6) {
        const [a, b] = cutSeg(s, part);
        out.push(a);
        s = b;
        from = shares[n];
      }
      n++;
    }
    out.push(s);
    from = to;
  }
  return out;
};
/** Where the outline's own points are, as shares of its length. */
const corners = (segs: Seg[]) => {
  const total = segs.reduce((s, x) => s + x.len, 0) || 1;
  let d = 0;
  return segs.slice(0, -1).map((s) => (d += s.len) / total);
};
/** Its area, minus when it is drawn the other way round. */
const area = (segs: Seg[]) => segs.reduce((s, { p }) => s + [0, 1, 2, 3].reduce((t, k) => { const [a, b] = [on(p, k / 4), on(p, (k + 1) / 4)]; return t + a[0] * b[1] - b[0] * a[1]; }, 0), 0);
const LOOKS = 96;
const spread = (segs: Seg[]): P[] => {
  const cut = cutAt(segs, Array.from({ length: LOOKS - 1 }, (_, k) => (k + 1) / LOOKS));
  // Its own points are in there too: take the ones at even shares.
  const total = segs.reduce((s, x) => s + x.len, 0) || 1;
  const out: P[] = [];
  let d = 0;
  for (const s of cut) {
    if (out.length < LOOKS && d / total >= out.length / LOOKS - 1e-6) out.push(s.p[0]);
    d += s.len;
  }
  while (out.length < LOOKS) out.push(cut[cut.length - 1].p[3]);
  const cx = out.reduce((s, q) => s + q[0], 0) / LOOKS;
  const cy = out.reduce((s, q) => s + q[1], 0) / LOOKS;
  const size = Math.max(1e-6, ...out.map((q) => Math.hypot(q[0] - cx, q[1] - cy)));
  return out.map((q) => [(q[0] - cx) / size, (q[1] - cy) / size]);
};
/** The outline begun `share` of its length on. */
const begin = (segs: Seg[], share: number): Seg[] => {
  const s = ((share % 1) + 1) % 1;
  if (s < 1e-6 || s > 1 - 1e-6) return segs;
  const cut = cutAt(segs, [s]);
  const total = cut.reduce((x, y) => x + y.len, 0) || 1;
  let d = 0;
  const n = cut.findIndex((x) => { const here = d / total; d += x.len; return here >= s - 1e-6; });
  return n > 0 ? [...cut.slice(n), ...cut.slice(0, n)] : segs;
};
const pathOf = (segs: Seg[], c: boolean): PathData => {
  const off = (a: P, b: P): P => [a[0] - b[0], a[1] - b[1]];
  const v = segs.map((s) => s.p[0]);
  const o = segs.map((s) => off(s.p[1], s.p[0]));
  const i = segs.map((_, n) => { const s = segs[(n - 1 + segs.length) % segs.length]; return off(s.p[2], s.p[3]); });
  if (c) return { v, i, o, c };
  const last = segs[segs.length - 1];
  return { v: [...v, last.p[3]], i: [[0, 0], ...i.slice(1), off(last.p[2], last.p[3])], o: [...o, [0, 0]], c };
};

const TOGETHER = 0.004;
/** Both outlines with the same number of points, ready to mix. */
export const matchPaths = (a: PathData, b: PathData, turn?: number): [PathData, PathData] => {
  const closed = Boolean(a.c && b.c);
  let A = segsOf(closed ? a : { ...a });
  let B = segsOf(b);
  if (!A.length || !B.length) return [a, b];
  if (closed) {
    if (area(A) * area(B) < 0) B = segsOf(reversePath(b));
    const [pa, pb] = [spread(A), spread(B)];
    let best = 0;
    let least = Infinity;
    for (let k = 0; k < LOOKS; k++) {
      let d = 0;
      for (let n = 0; n < LOOKS && d < least; n++) {
        const q = pb[(n + k) % LOOKS];
        d += (pa[n][0] - q[0]) ** 2 + (pa[n][1] - q[1]) ** 2;
      }
      if (d < least - 1e-9) {
        least = d;
        best = k / LOOKS;
      }
    }
    // A corner close by takes the start: two corners meeting look better than a corner growing out of a side.
    const corner = [0, ...corners(B)].map((c) => [c, Math.min(Math.abs(c - best), 1 - Math.abs(c - best))]).sort((x, y) => x[1] - y[1])[0];
    if (corner[1] < 0.02) best = corner[0];
    B = begin(B, best + (turn ?? 0) / 100);
  } else if (near(A[0].p[0], B[B.length - 1].p[3]) + near(A[A.length - 1].p[3], B[0].p[0]) < near(A[0].p[0], B[0].p[0]) + near(A[A.length - 1].p[3], B[B.length - 1].p[3])) B = segsOf(reversePath(b));
  const [ca, cb] = [corners(A), corners(B)];
  const missing = (from: number[], have: number[]) => from.filter((x) => x > TOGETHER && x < 1 - TOGETHER && !have.some((y) => Math.abs(x - y) < TOGETHER));
  A = cutAt(A, missing(cb, ca));
  B = cutAt(B, missing(ca, cb));
  // Two of one's points by one of the other's leave the counts apart: the shortest pieces are halved until they agree.
  const longest = (s: Seg[]) => s.reduce((m, x, n) => (x.len > s[m].len ? n : m), 0);
  while (A.length < B.length) { const n = longest(A); A.splice(n, 1, ...cutSeg(A[n], 0.5)); }
  while (B.length < A.length) { const n = longest(B); B.splice(n, 1, ...cutSeg(B[n], 0.5)); }
  return [pathOf(A, closed), pathOf(B, closed)];
};

const matched = new WeakMap<PathData, WeakMap<PathData, Map<number | undefined, [PathData, PathData]>>>();
export const isPath = (v: unknown): v is PathData => typeof v === 'object' && v !== null && Array.isArray((v as PathData).v) && Array.isArray((v as PathData).i) && Array.isArray((v as PathData).o);
/**
 * Shape a on its way to b, `p` of it gone. Shapes with as many points as each
 * other go point to point, as a path drawn and then pulled about must; with a
 * turn, even one of 0, they are matched by their outlines like any others.
 */
export const morph = (a: PathData, b: PathData, p: number, turn?: number): PathData => {
  if (p <= 0 && turn === undefined) return a;
  if (!a.v.length || !b.v.length) return p < 1 ? a : b;
  let [from, to] = [a, b];
  if (a.v.length !== b.v.length || Boolean(a.c) !== Boolean(b.c) || turn !== undefined) {
    const by = matched.get(a) ?? new WeakMap();
    matched.set(a, by);
    const turns = by.get(b) ?? new Map();
    by.set(b, turns);
    if (!turns.has(turn)) turns.set(turn, matchPaths(a, b, turn));
    [from, to] = turns.get(turn)!;
  }
  const mix = (x: P[], y: P[]) => x.map((q, n) => [q[0] + ((y[n]?.[0] ?? 0) - q[0]) * p, q[1] + ((y[n]?.[1] ?? 0) - q[1]) * p] as P);
  return { v: mix(from.v, to.v), i: mix(from.i, to.i), o: mix(from.o, to.o), c: p < 1 ? from.c : to.c };
};
