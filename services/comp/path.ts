/** Bezier paths: the shapes' own outlines, how they are walked, trimmed, rounded and bent. */
import type { PathData } from './model.ts';
import { noise1 } from './expression.ts';

type P = [number, number];
const K = 0.5522847498;

export const emptyPath = (): PathData => ({ v: [], i: [], o: [], c: false });
export const polyPath = (pts: P[], closed: boolean): PathData => ({ v: pts.map((p) => [p[0], p[1]]), i: pts.map(() => [0, 0]), o: pts.map(() => [0, 0]), c: closed });

export const rectPath = (cx: number, cy: number, w: number, h: number, round = 0, reverse = false): PathData => {
  const x0 = cx - w / 2;
  const y0 = cy - h / 2;
  const x1 = cx + w / 2;
  const y1 = cy + h / 2;
  const r = Math.max(0, Math.min(round, Math.abs(w) / 2, Math.abs(h) / 2));
  let path: PathData;
  if (r <= 0) path = polyPath([[x1, y0], [x1, y1], [x0, y1], [x0, y0]], true);
  else {
    const c = r * K;
    path = {
      v: [[x1, y0 + r], [x1, y1 - r], [x1 - r, y1], [x0 + r, y1], [x0, y1 - r], [x0, y0 + r], [x0 + r, y0], [x1 - r, y0]],
      i: [[0, -c], [0, 0], [c, 0], [0, 0], [0, c], [0, 0], [-c, 0], [0, 0]],
      o: [[0, 0], [0, c], [0, 0], [-c, 0], [0, 0], [0, -c], [0, 0], [c, 0]],
      c: true,
    };
  }
  return reverse ? reversePath(path) : path;
};

export const ellipsePath = (cx: number, cy: number, w: number, h: number, reverse = false): PathData => {
  const rx = w / 2;
  const ry = h / 2;
  const path: PathData = {
    v: [[cx, cy - ry], [cx + rx, cy], [cx, cy + ry], [cx - rx, cy]],
    i: [[-rx * K, 0], [0, -ry * K], [rx * K, 0], [0, ry * K]],
    o: [[rx * K, 0], [0, ry * K], [-rx * K, 0], [0, -ry * K]],
    c: true,
  };
  return reverse ? reversePath(path) : path;
};

/** A star (inner and outer points) or a polygon, its first point straight up. */
export const starPath = (o: { kind: 'star' | 'polygon'; points: number; cx: number; cy: number; rotation: number; inner: number; outer: number; innerRound: number; outerRound: number }): PathData => {
  const n = Math.max(3, Math.round(o.points));
  const star = o.kind === 'star';
  const count = star ? n * 2 : n;
  const v: P[] = [];
  const i: P[] = [];
  const out: P[] = [];
  const step = (Math.PI * 2) / count;
  for (let k = 0; k < count; k++) {
    const outer = !star || k % 2 === 0;
    const r = outer ? o.outer : o.inner;
    const round = (outer ? o.outerRound : o.innerRound) / 100;
    const a = -Math.PI / 2 + k * step + (o.rotation * Math.PI) / 180;
    const x = o.cx + r * Math.cos(a);
    const y = o.cy + r * Math.sin(a);
    // Roundness: tangents along the circle through the point.
    const len = ((r * Math.PI * 2) / count / 4) * round * 1.33;
    const tx = -Math.sin(a) * len;
    const ty = Math.cos(a) * len;
    v.push([x, y]);
    i.push([-tx, -ty]);
    out.push([tx, ty]);
  }
  return { v, i, o: out, c: true };
};

export const reversePath = (p: PathData): PathData => ({ v: [...p.v].reverse(), i: [...p.o].reverse(), o: [...p.i].reverse(), c: p.c });

export const mapPath = (p: PathData, f: (x: number, y: number) => P): PathData => ({
  v: p.v.map(([x, y]) => f(x, y)),
  i: p.v.map(([x, y], k) => {
    const q = f(x + p.i[k][0], y + p.i[k][1]);
    const b = f(x, y);
    return [q[0] - b[0], q[1] - b[1]];
  }),
  o: p.v.map(([x, y], k) => {
    const q = f(x + p.o[k][0], y + p.o[k][1]);
    const b = f(x, y);
    return [q[0] - b[0], q[1] - b[1]];
  }),
  c: p.c,
});

/** Draws `p` on the canvas's current path. */
export const tracePath = (ctx: Pick<CanvasRenderingContext2D, 'moveTo' | 'bezierCurveTo' | 'closePath' | 'lineTo'>, p: PathData) => {
  const n = p.v.length;
  if (!n) return;
  ctx.moveTo(p.v[0][0], p.v[0][1]);
  const seg = (a: number, b: number) => {
    const [ax, ay] = p.v[a];
    const [bx, by] = p.v[b];
    const [ox, oy] = p.o[a] ?? [0, 0];
    const [ix, iy] = p.i[b] ?? [0, 0];
    if (!ox && !oy && !ix && !iy) ctx.lineTo(bx, by);
    else ctx.bezierCurveTo(ax + ox, ay + oy, bx + ix, by + iy, bx, by);
  };
  for (let k = 1; k < n; k++) seg(k - 1, k);
  if (p.c && n > 1) {
    seg(n - 1, 0);
    ctx.closePath();
  }
};

const cubic = (a: number, b: number, c: number, d: number, t: number) => {
  const u = 1 - t;
  return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d;
};

/** The path as points along it (each bezier cut into `steps` pieces). */
export const flatten = (p: PathData, steps = 16): { pts: P[]; closed: boolean } => {
  const n = p.v.length;
  const pts: P[] = [];
  if (!n) return { pts, closed: p.c };
  pts.push([p.v[0][0], p.v[0][1]]);
  const seg = (a: number, b: number) => {
    const [ax, ay] = p.v[a];
    const [bx, by] = p.v[b];
    const [ox, oy] = p.o[a] ?? [0, 0];
    const [ix, iy] = p.i[b] ?? [0, 0];
    if (!ox && !oy && !ix && !iy) pts.push([bx, by]);
    else for (let s = 1; s <= steps; s++) pts.push([cubic(ax, ax + ox, bx + ix, bx, s / steps), cubic(ay, ay + oy, by + iy, by, s / steps)]);
  };
  for (let k = 1; k < n; k++) seg(k - 1, k);
  if (p.c && n > 1) seg(n - 1, 0);
  return { pts, closed: p.c };
};

export const polyLength = (pts: P[]) => {
  let s = 0;
  for (let k = 1; k < pts.length; k++) s += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
  return s;
};

/** The point and direction (radians) at distance d along points. */
export const pointAt = (pts: P[], d: number): { x: number; y: number; a: number } => {
  if (pts.length < 2) return { x: pts[0]?.[0] ?? 0, y: pts[0]?.[1] ?? 0, a: 0 };
  let left = Math.max(0, d);
  for (let k = 1; k < pts.length; k++) {
    const [x0, y0] = pts[k - 1];
    const [x1, y1] = pts[k];
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (left <= len || k === pts.length - 1) {
      const f = len ? Math.min(1, left / len) : 0;
      return { x: x0 + (x1 - x0) * f, y: y0 + (y1 - y0) * f, a: Math.atan2(y1 - y0, x1 - x0) };
    }
    left -= len;
  }
  const last = pts[pts.length - 1];
  return { x: last[0], y: last[1], a: 0 };
};

/** The piece of points between distances a and b. */
const piece = (pts: P[], a: number, b: number): P[] => {
  const out: P[] = [];
  let at = 0;
  const s = pointAt(pts, a);
  out.push([s.x, s.y]);
  for (let k = 1; k < pts.length; k++) {
    const len = Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
    at += len;
    if (at > a && at < b) out.push(pts[k]);
    if (at >= b) break;
  }
  const e = pointAt(pts, b);
  out.push([e.x, e.y]);
  return out;
};

/**
 * Trim paths: keeps start%..end% of each path (or of all of them as one,
 * `together`), moved round by offset degrees. Open polylines come out.
 */
export const trimPaths = (paths: PathData[], start: number, end: number, offsetDeg: number, mode: 'together' | 'individual' = 'individual'): PathData[] => {
  let s = Math.min(start, end) / 100;
  let e = Math.max(start, end) / 100;
  if (e - s >= 1 - 1e-9) return paths;
  if (e - s <= 1e-9) return [];
  const shift = (((offsetDeg / 360) % 1) + 1) % 1;
  s += shift;
  e += shift;
  const flat = paths.map((p) => {
    const f = flatten(p);
    const pts = f.closed && f.pts.length ? [...f.pts, f.pts[0]] : f.pts;
    return { pts, len: polyLength(pts) };
  });
  const cut = (pts: P[], len: number, a: number, b: number): PathData[] => {
    // a..b as shares, possibly past 1: wrap round.
    const out: PathData[] = [];
    const range = (x: number, y: number) => {
      if (y - x > 1e-9) out.push(polyPath(piece(pts, x * len, y * len), false));
    };
    if (b <= 1) range(a, b);
    else if (a >= 1) range(a - 1, b - 1);
    else {
      range(a, 1);
      range(0, b - 1);
    }
    return out;
  };
  if (mode === 'individual') return flat.flatMap((f) => cut(f.pts, f.len, s, e));
  const total = flat.reduce((x, f) => x + f.len, 0);
  if (!total) return [];
  const out: PathData[] = [];
  const parts: [number, number][] = e <= 1 ? [[s, e]] : s >= 1 ? [[s - 1, e - 1]] : [[s, 1], [0, e - 1]];
  let at = 0;
  for (const f of flat) {
    const a0 = at / total;
    const a1 = (at + f.len) / total;
    for (const [x, y] of parts) {
      const lo = Math.max(x, a0);
      const hi = Math.min(y, a1);
      if (hi - lo > 1e-9 && f.len) out.push(polyPath(piece(f.pts, (lo - a0) * total, (hi - a0) * total), false));
    }
    at += f.len;
  }
  return out;
};

/** Rounds the sharp corners of a path (vertices with no tangents of their own). */
export const roundCorners = (p: PathData, r: number): PathData => {
  if (r <= 0 || p.v.length < 3) return p;
  const n = p.v.length;
  const out: PathData = { v: [], i: [], o: [], c: p.c };
  for (let k = 0; k < n; k++) {
    const sharp = !p.i[k][0] && !p.i[k][1] && !p.o[k][0] && !p.o[k][1];
    const prev = p.v[(k - 1 + n) % n];
    const next = p.v[(k + 1) % n];
    const cur = p.v[k];
    if (!sharp || (!p.c && (k === 0 || k === n - 1))) {
      out.v.push(cur);
      out.i.push(p.i[k]);
      out.o.push(p.o[k]);
      continue;
    }
    const d1 = Math.hypot(prev[0] - cur[0], prev[1] - cur[1]);
    const d2 = Math.hypot(next[0] - cur[0], next[1] - cur[1]);
    const rr = Math.min(r, d1 / 2, d2 / 2);
    const u1: P = [(prev[0] - cur[0]) / (d1 || 1), (prev[1] - cur[1]) / (d1 || 1)];
    const u2: P = [(next[0] - cur[0]) / (d2 || 1), (next[1] - cur[1]) / (d2 || 1)];
    const a: P = [cur[0] + u1[0] * rr, cur[1] + u1[1] * rr];
    const b: P = [cur[0] + u2[0] * rr, cur[1] + u2[1] * rr];
    out.v.push(a, b);
    out.i.push([0, 0], [(cur[0] - b[0]) * K, (cur[1] - b[1]) * K]);
    out.o.push([(cur[0] - a[0]) * K, (cur[1] - a[1]) * K], [0, 0]);
  }
  return out;
};

/** Zig zag: points pushed out and in along the path, `ridges` per piece. */
export const zigzag = (p: PathData, size: number, ridges: number, smooth: boolean): PathData => {
  const f = flatten(p);
  const pts = f.closed && f.pts.length ? [...f.pts, f.pts[0]] : f.pts;
  const len = polyLength(pts);
  const count = Math.max(1, Math.round(ridges + 1) * Math.max(1, p.v.length - (p.c ? 0 : 1)));
  const out: P[] = [];
  for (let k = 0; k <= count; k++) {
    if (f.closed && k === count) break;
    const at = pointAt(pts, (len * k) / count);
    const side = k % 2 === 0 ? 0 : k % 4 === 1 ? 1 : -1;
    const nx = -Math.sin(at.a);
    const ny = Math.cos(at.a);
    out.push([at.x + nx * size * side, at.y + ny * size * side]);
  }
  const zz = polyPath(out, f.closed);
  if (!smooth) return zz;
  return { ...zz, i: zz.v.map((_, k) => {
    const a = zz.v[(k - 1 + zz.v.length) % zz.v.length];
    const b = zz.v[(k + 1) % zz.v.length];
    return [(a[0] - b[0]) / 6, (a[1] - b[1]) / 6];
  }), o: zz.v.map((_, k) => {
    const a = zz.v[(k - 1 + zz.v.length) % zz.v.length];
    const b = zz.v[(k + 1) % zz.v.length];
    return [(b[0] - a[0]) / 6, (b[1] - a[1]) / 6];
  }) };
};

const centre = (p: PathData): P => {
  if (!p.v.length) return [0, 0];
  const xs = p.v.map((v) => v[0]);
  const ys = p.v.map((v) => v[1]);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
};

/** Pucker (negative) and bloat (positive): vertices pulled to the middle, tangents pushed out (or the other way). */
export const pucker = (p: PathData, amount: number): PathData => {
  const [cx, cy] = centre(p);
  const a = amount / 100;
  return {
    v: p.v.map(([x, y]) => [x + (cx - x) * a, y + (cy - y) * a] as P),
    i: p.v.map(([x, y], k) => [p.i[k][0] - (cx - x) * a * 0.9, p.i[k][1] - (cy - y) * a * 0.9] as P),
    o: p.v.map(([x, y], k) => [p.o[k][0] - (cx - x) * a * 0.9, p.o[k][1] - (cy - y) * a * 0.9] as P),
    c: p.c,
  };
};

/** Wiggle paths: each vertex moved by a smooth noise over time. */
export const wigglePath = (p: PathData, size: number, detail: number, t: number, speed: number, seed: number): PathData => {
  const f = flatten(p, 4);
  const pts = f.pts;
  const step = Math.max(1, Math.round(pts.length / Math.max(1, detail * Math.max(1, p.v.length))));
  const out: P[] = [];
  for (let k = 0; k < pts.length; k += step) {
    if (f.closed && k > 0 && k >= pts.length - 1) break;
    out.push([pts[k][0] + noise1(t * speed + k * 0.37, seed + 1) * size, pts[k][1] + noise1(t * speed + k * 0.37, seed + 2) * size]);
  }
  return polyPath(out, f.closed);
};

/** Twist: turns more the further from the middle. */
export const twistPath = (p: PathData, angleDeg: number, cx: number, cy: number): PathData => {
  const f = flatten(p, 8);
  let maxR = 0;
  for (const [x, y] of f.pts) maxR = Math.max(maxR, Math.hypot(x - cx, y - cy));
  const out = f.pts.map(([x, y]): P => {
    const r = Math.hypot(x - cx, y - cy);
    const a = ((angleDeg * Math.PI) / 180) * (maxR ? r / maxR : 0);
    const c = Math.cos(a);
    const s = Math.sin(a);
    return [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c];
  });
  if (f.closed && out.length > 1) out.pop();
  return polyPath(out, f.closed);
};

/** The box round the path's points. */
export const pathBounds = (paths: PathData[]) => {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of paths)
    for (const [x, y] of flatten(p, 6).pts) {
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  return Number.isFinite(x0) ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : { x: 0, y: 0, w: 0, h: 0 };
};

/** An SVG arc from (x0, y0) as cubic beziers: [c1x, c1y, c2x, c2y, x, y] each. */
const arcCurves = (x0: number, y0: number, rxIn: number, ryIn: number, turn: number, large: boolean, sweep: boolean, x: number, y: number): number[][] => {
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  if (x0 === x && y0 === y) return [];
  if (!rx || !ry) return [[x0, y0, x, y, x, y]];
  const a = (turn * Math.PI) / 180;
  const [cos, sin] = [Math.cos(a), Math.sin(a)];
  const [hx, hy] = [(x0 - x) / 2, (y0 - y) / 2];
  const [px, py] = [cos * hx + sin * hy, -sin * hx + cos * hy];
  const grow = (px * px) / (rx * rx) + (py * py) / (ry * ry);
  if (grow > 1) {
    rx *= Math.sqrt(grow);
    ry *= Math.sqrt(grow);
  }
  const q = Math.max(0, (rx * rx * ry * ry - rx * rx * py * py - ry * ry * px * px) / (rx * rx * py * py + ry * ry * px * px));
  const k = (large === sweep ? -1 : 1) * Math.sqrt(q);
  const [ux, uy] = [(k * rx * py) / ry, (-k * ry * px) / rx];
  const [cx, cy] = [cos * ux - sin * uy + (x0 + x) / 2, sin * ux + cos * uy + (y0 + y) / 2];
  const from = Math.atan2((py - uy) / ry, (px - ux) / rx);
  let by = Math.atan2((-py - uy) / ry, (-px - ux) / rx) - from;
  if (sweep && by < 0) by += 2 * Math.PI;
  if (!sweep && by > 0) by -= 2 * Math.PI;
  const n = Math.max(1, Math.ceil(Math.abs(by) / (Math.PI / 2) - 1e-9));
  const step = by / n;
  const h = (4 / 3) * Math.tan(step / 4);
  const at = (u: number, v: number) => [cos * rx * u - sin * ry * v + cx, sin * rx * u + cos * ry * v + cy];
  return Array.from({ length: n }, (_, j) => {
    const [s, e] = [from + j * step, from + (j + 1) * step];
    const end = j === n - 1 ? [x, y] : at(Math.cos(e), Math.sin(e));
    return [...at(Math.cos(s) - h * Math.sin(s), Math.sin(s) + h * Math.cos(s)), ...at(Math.cos(e) + h * Math.sin(e), Math.sin(e) - h * Math.cos(e)), ...end];
  });
};
/** A `d` cut into its letters and numbers; an arc's two flags may be written with nothing between them. */
const pathTokens = (d: string): string[] => {
  const out: string[] = [];
  const next = /\s*,?\s*(?:([a-zA-Z])|([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?))/y;
  let arc = -1;
  let at = 0;
  while (at < d.length) {
    if (arc >= 0 && (arc % 7 === 3 || arc % 7 === 4)) {
      const flag = /\s*,?\s*([01])/y;
      flag.lastIndex = at;
      const m = flag.exec(d);
      if (m) {
        out.push(m[1]);
        at = flag.lastIndex;
        arc++;
        continue;
      }
    }
    next.lastIndex = at;
    const m = next.exec(d);
    if (!m) {
      at++;
      continue;
    }
    at = next.lastIndex;
    if (m[1]) {
      arc = m[1] === 'a' || m[1] === 'A' ? 0 : -1;
      out.push(m[1]);
    } else {
      out.push(m[2]);
      if (arc >= 0) arc++;
    }
  }
  return out;
};

/** A path from an SVG path's `d` (every command; absolute and relative), as one or more PathData. */
export const svgPath = (d: string): PathData[] => {
  const out: PathData[] = [];
  const toks = pathTokens(d);
  let k = 0;
  let cur: PathData | null = null;
  let x = 0;
  let y = 0;
  let cmd = '';
  let lastC: P | null = null;
  let lastQ: P | null = null;
  const num = () => Number(toks[k++]);
  const start = (px: number, py: number) => {
    cur = { v: [[px, py]], i: [[0, 0]], o: [[0, 0]], c: false };
    out.push(cur);
  };
  const line = (px: number, py: number) => {
    if (!cur) start(x, y);
    cur!.v.push([px, py]);
    cur!.i.push([0, 0]);
    cur!.o.push([0, 0]);
  };
  const curve = (c1x: number, c1y: number, c2x: number, c2y: number, px: number, py: number) => {
    if (!cur) start(x, y);
    const last = cur!.v.length - 1;
    cur!.o[last] = [c1x - x, c1y - y];
    cur!.v.push([px, py]);
    cur!.i.push([c2x - px, c2y - py]);
    cur!.o.push([0, 0]);
    lastC = [c2x, c2y];
  };
  while (k < toks.length) {
    if (/[a-zA-Z]/.test(toks[k])) cmd = toks[k++];
    const rel = cmd === cmd.toLowerCase();
    const quad = lastQ;
    lastQ = null;
    const ox = rel ? x : 0;
    const oy = rel ? y : 0;
    switch (cmd.toUpperCase()) {
      case 'M': {
        x = ox + num();
        y = oy + num();
        start(x, y);
        cmd = rel ? 'l' : 'L';
        lastC = null;
        break;
      }
      case 'L':
        x = ox + num();
        y = oy + num();
        line(x, y);
        lastC = null;
        break;
      case 'H':
        x = ox + num();
        line(x, y);
        lastC = null;
        break;
      case 'V':
        y = oy + num();
        line(x, y);
        lastC = null;
        break;
      case 'C': {
        const a = [ox + num(), oy + num(), ox + num(), oy + num(), ox + num(), oy + num()];
        curve(a[0], a[1], a[2], a[3], a[4], a[5]);
        x = a[4];
        y = a[5];
        break;
      }
      case 'S': {
        const c1: P = lastC ? [2 * x - lastC[0], 2 * y - lastC[1]] : [x, y];
        const a = [ox + num(), oy + num(), ox + num(), oy + num()];
        curve(c1[0], c1[1], a[0], a[1], a[2], a[3]);
        x = a[2];
        y = a[3];
        break;
      }
      case 'Q': {
        const [qx, qy, px, py] = [ox + num(), oy + num(), ox + num(), oy + num()];
        curve(x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y), px + (2 / 3) * (qx - px), py + (2 / 3) * (qy - py), px, py);
        x = px;
        y = py;
        lastC = null;
        lastQ = [qx, qy];
        break;
      }
      case 'T': {
        const [qx, qy]: P = quad ? [2 * x - quad[0], 2 * y - quad[1]] : [x, y];
        const [px, py] = [ox + num(), oy + num()];
        curve(x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y), px + (2 / 3) * (qx - px), py + (2 / 3) * (qy - py), px, py);
        x = px;
        y = py;
        lastC = null;
        lastQ = [qx, qy];
        break;
      }
      case 'A': {
        const [rx, ry, turn, large, sweep, px, py] = [num(), num(), num(), num() === 1, num() === 1, ox + num(), oy + num()];
        for (const c of arcCurves(x, y, rx, ry, turn, large, sweep, px, py)) {
          curve(c[0], c[1], c[2], c[3], c[4], c[5]);
          x = c[4];
          y = c[5];
        }
        x = px;
        y = py;
        lastC = null;
        break;
      }
      case 'Z': {
        if (cur) {
          const c: PathData = cur;
          c.c = true;
          const first = c.v[0];
          const last = c.v[c.v.length - 1];
          if (c.v.length > 1 && Math.abs(first[0] - last[0]) < 1e-6 && Math.abs(first[1] - last[1]) < 1e-6) {
            c.i[0] = c.i[c.v.length - 1];
            c.v.pop();
            c.i.pop();
            c.o.pop();
          }
          x = first[0];
          y = first[1];
        }
        cur = null;
        cmd = '';
        lastC = null;
        break;
      }
      default:
        k++;
    }
  }
  // A drawing broken off in the middle of a command keeps what came before it.
  for (const p of out) {
    const bad = p.v.findIndex((q, n) => ![...q, ...p.i[n], ...p.o[n]].every(Number.isFinite));
    if (bad < 0) continue;
    p.v.length = p.i.length = p.o.length = bad;
    if (bad) p.o[bad - 1] = [0, 0];
  }
  return out.filter((p) => p.v.length > 0);
};
