/*
 * Where the camera was in every frame of a shot, and where things stood in
 * front of it (Studio step 5, 2026-12-31): what a matchmove program works out,
 * so a text can stand in the scene and stay there while the camera walks by.
 *
 * It starts with a few frames round the one the user looks at, everything
 * taken as equally far away and the camera as standing still, and lets all of
 * it, the lens too, settle until the corners land where they were seen (as
 * phones do it from a shaky hand; Yu & Gallup, 2014). Then it goes on frame by
 * frame both ways, finds new corners' places as they show enough of
 * themselves, and settles the whole again. A camera that only turns, on a
 * tripod, comes out too: it then stands still, and how far things are does not
 * matter. No browser parts, so it can be tested.
 */

/** A corner followed through some frames: from `first`, x and y a frame in shares of the picture's width from its middle; NaN where it was not seen. */
export interface Track {
  first: number;
  xy: number[];
}
/** The world as a camera sees it: turned by `R` (rows), then moved by `t`; x right, y down, z ahead. */
export interface Camera {
  R: number[];
  t: number[];
}
export interface Solved {
  /** The lens: its focal length in picture widths (0.72 is a phone's usual one). */
  f: number;
  /** One for each frame, null where it could not be told. */
  cameras: (Camera | null)[];
  /** Things found, in the ref frame's own space (its camera stands at nought), about 1 away. */
  points: { x: number; y: number; z: number; track: number }[];
  /** How far off the corners land, the middle one, in picture widths. */
  error: number;
  /** The camera hardly moved from its place: it only turned. */
  still: boolean;
}

type Obs = { c: number; p: number; u: number; v: number };

const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const turn = (R: number[], x: number, y: number, z: number): [number, number, number] => [R[0] * x + R[1] * y + R[2] * z, R[3] * x + R[4] * y + R[5] * z, R[6] * x + R[7] * y + R[8] * z];
const times = (A: number[], B: number[]) => {
  const out = new Array<number>(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) out[i * 3 + j] = A[i * 3] * B[j] + A[i * 3 + 1] * B[3 + j] + A[i * 3 + 2] * B[6 + j];
  return out;
};
/** A small turn about an axis, as a matrix. */
const turnBy = (x: number, y: number, z: number): number[] => {
  const a = Math.hypot(x, y, z);
  if (a < 1e-12) return [1, -z, y, z, 1, -x, -y, x, 1];
  const [ux, uy, uz] = [x / a, y / a, z / a];
  const c = Math.cos(a);
  const s = Math.sin(a);
  const k = 1 - c;
  return [c + ux * ux * k, ux * uy * k - uz * s, ux * uz * k + uy * s, uy * ux * k + uz * s, c + uy * uy * k, uy * uz * k - ux * s, uz * ux * k - uy * s, uz * uy * k + ux * s, c + uz * uz * k];
};

/** Solves A x = b for a symmetric positive A (n × n, row by row), in place; null when it is not. */
const solveSym = (A: Float64Array, b: Float64Array, n: number): Float64Array | null => {
  for (let j = 0; j < n; j++) {
    let d = A[j * n + j];
    for (let k = 0; k < j; k++) d -= A[j * n + k] ** 2;
    if (!(d > 1e-18)) return null;
    const r = Math.sqrt(d);
    A[j * n + j] = r;
    for (let i = j + 1; i < n; i++) {
      let s = A[i * n + j];
      for (let k = 0; k < j; k++) s -= A[i * n + k] * A[j * n + k];
      A[i * n + j] = s / r;
    }
  }
  for (let i = 0; i < n; i++) {
    let s = b[i];
    for (let k = 0; k < i; k++) s -= A[i * n + k] * b[k];
    b[i] = s / A[i * n + i];
  }
  for (let i = n - 1; i >= 0; i--) {
    let s = b[i];
    for (let k = i + 1; k < n; k++) s -= A[k * n + i] * b[k];
    b[i] = s / A[i * n + i];
  }
  return b;
};

/** What counts as a pixel of error, in picture widths: a corner this far off is half believed. */
const PIXEL = 1 / 900;
/** How little a corner far off has to say (Cauchy). */
const trust = (e2: number) => 1 / (1 + e2 / (1.5 * PIXEL) ** 2);
/** The usual lens, and how sure of it to start with: a shot with little in it to tell the lens by keeps to it. */
const USUAL_F = 0.85;

interface Scene {
  f: number;
  cams: Camera[];
  pts: Float64Array;
}

const costOf = ({ f, cams, pts }: Scene, obs: Obs[]) => {
  let cost = 0;
  const s2 = (1.5 * PIXEL) ** 2;
  for (const { c, p, u, v } of obs) {
    const { R, t } = cams[c];
    const [a, b, d] = turn(R, pts[p * 3], pts[p * 3 + 1], pts[p * 3 + 2]);
    const z = d + t[2];
    if (z < 0.02) {
      cost += 10;
      continue;
    }
    const e2 = ((f * (a + t[0])) / z - u) ** 2 + ((f * (b + t[1])) / z - v) ** 2;
    cost += Math.log1p(e2 / s2);
  }
  return cost + 0.5 * Math.log(f / USUAL_F) ** 2 * 6;
};

/**
 * Everything settled at once: the cameras (those not `held`), the points and
 * the lens moved a little at a time until the corners land best
 * (Levenberg-Marquardt, the points folded away first).
 */
const settle = (scene: Scene, obs: Obs[], { held, rounds, lens }: { held: boolean[]; rounds: number; lens: boolean }): number => {
  const free = held.map((h, i) => (h ? -1 : i));
  let at = 0;
  const slot = free.map((i) => (i < 0 ? -1 : at++));
  const n = at * 6 + (lens ? 1 : 0);
  const count = scene.pts.length / 3;
  const byPoint: Obs[][] = Array.from({ length: count }, () => []);
  for (const o of obs) byPoint[o.p].push(o);
  let cost = costOf(scene, obs);
  let damp = 1e-3;
  for (let round = 0; round < rounds; round++) {
    const S = new Float64Array(n * n);
    const g = new Float64Array(n);
    const Vi = new Float64Array(count * 9);
    const bp = new Float64Array(count * 3);
    const W: { k: number; w: Float64Array }[][] = [];
    const { f, cams, pts } = scene;
    for (let p = 0; p < count; p++) {
      const V = [0, 0, 0, 0, 0, 0, 0, 0, 0];
      const rows = new Map<number, Float64Array>();
      const row = (k: number) => {
        let w = rows.get(k);
        if (!w) rows.set(k, (w = new Float64Array(3)));
        return w;
      };
      for (const { c, u, v } of byPoint[p]) {
        const { R, t } = cams[c];
        const [a, b, d] = turn(R, pts[p * 3], pts[p * 3 + 1], pts[p * 3 + 2]);
        const x = a + t[0];
        const y = b + t[1];
        const z = d + t[2];
        if (z < 0.02) continue;
        const iz = 1 / z;
        const px = f * x * iz;
        const py = f * y * iz;
        const ru = u - px;
        const rv = v - py;
        const w = trust(ru * ru + rv * rv);
        // How the picture place moves with the point as the camera sees it.
        const ux = f * iz;
        const uz = -px * iz;
        const vz = -py * iz;
        const Jp = [ux * R[0] + uz * R[6], ux * R[1] + uz * R[7], ux * R[2] + uz * R[8], ux * R[3] + vz * R[6], ux * R[4] + vz * R[7], ux * R[5] + vz * R[8]];
        for (let i = 0; i < 3; i++) {
          bp[p * 3 + i] += w * (Jp[i] * ru + Jp[3 + i] * rv);
          for (let j = 0; j < 3; j++) V[i * 3 + j] += w * (Jp[i] * Jp[j] + Jp[3 + i] * Jp[3 + j]);
        }
        const J: [number, number, number][] = [];
        if (slot[c] >= 0) {
          const k = slot[c] * 6;
          J.push([k, uz * b, ux * -d + vz * b], [k + 1, ux * d - uz * a, -vz * a], [k + 2, -ux * b, ux * a], [k + 3, ux, 0], [k + 4, 0, ux], [k + 5, uz, vz]);
        }
        if (lens) J.push([n - 1, px, py]);
        for (const [i, a1, a2] of J) {
          g[i] += w * (a1 * ru + a2 * rv);
          for (const [j, b1, b2] of J) if (j <= i) S[i * n + j] += w * (a1 * b1 + a2 * b2);
          const m = row(i);
          for (let q = 0; q < 3; q++) m[q] += w * (a1 * Jp[q] + a2 * Jp[3 + q]);
        }
      }
      for (let i = 0; i < 3; i++) V[i * 3 + i] += damp * V[i * 3 + i] + 1e-9;
      const [a, b, c, , e, h, , , i] = V;
      const det = a * (e * i - h * h) - b * (b * i - h * c) + c * (b * h - e * c);
      const inv = det > 1e-24 ? [e * i - h * h, c * h - b * i, b * h - c * e, c * h - b * i, a * i - c * c, b * c - a * h, b * h - c * e, b * c - a * h, a * e - b * b].map((q) => q / det) : [0, 0, 0, 0, 0, 0, 0, 0, 0];
      Vi.set(inv, p * 9);
      const list = [...rows].map(([k, w]) => ({ k, w }));
      W.push(list);
      for (const { k, w } of list) {
        const y0 = w[0] * inv[0] + w[1] * inv[3] + w[2] * inv[6];
        const y1 = w[0] * inv[1] + w[1] * inv[4] + w[2] * inv[7];
        const y2 = w[0] * inv[2] + w[1] * inv[5] + w[2] * inv[8];
        g[k] -= y0 * bp[p * 3] + y1 * bp[p * 3 + 1] + y2 * bp[p * 3 + 2];
        for (const o of list) if (o.k <= k) S[k * n + o.k] -= y0 * o.w[0] + y1 * o.w[1] + y2 * o.w[2];
      }
    }
    if (lens) {
      const pull = (6 * PIXEL ** 2 * 2.25) / 2;
      S[n * n - 1] += pull;
      g[n - 1] -= pull * Math.log(f / USUAL_F);
    }
    for (let i = 0; i < n; i++) S[i * n + i] += damp * S[i * n + i] + 1e-9;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) S[i * n + j] = S[j * n + i];
    const step = n > 0 ? solveSym(S, g, n) : g;
    let better = false;
    if (step) {
      const next: Scene = {
        f: lens ? Math.min(4, Math.max(0.3, f * Math.exp(Math.max(-0.2, Math.min(0.2, step[n - 1]))))) : f,
        cams: cams.map((cam, c) => {
          const k = slot[c] * 6;
          return k < 0 ? cam : { R: times(turnBy(step[k], step[k + 1], step[k + 2]), cam.R), t: [cam.t[0] + step[k + 3], cam.t[1] + step[k + 4], cam.t[2] + step[k + 5]] };
        }),
        pts: new Float64Array(pts),
      };
      for (let p = 0; p < count; p++) {
        const r = [bp[p * 3], bp[p * 3 + 1], bp[p * 3 + 2]];
        for (const { k, w } of W[p]) for (let q = 0; q < 3; q++) r[q] -= w[q] * step[k];
        for (let q = 0; q < 3; q++) next.pts[p * 3 + q] += Vi[p * 9 + q * 3] * r[0] + Vi[p * 9 + q * 3 + 1] * r[1] + Vi[p * 9 + q * 3 + 2] * r[2];
      }
      const now = costOf(next, obs);
      if (now < cost) {
        better = true;
        const gain = (cost - now) / cost;
        Object.assign(scene, next);
        cost = now;
        damp = Math.max(1e-8, damp / 6);
        if (gain < 1e-6) break;
      }
    }
    if (!better) {
      damp *= 8;
      if (damp > 1e6) break;
    }
  }
  return cost;
};

/** A camera placed by points whose places are known, from a guess; null with too few of them agreeing. */
const place = (guess: Camera, f: number, seen: { x: number; y: number; z: number; u: number; v: number }[], onlyTurn = false): Camera | null => {
  if (seen.length < 6) return null;
  const size = onlyTurn ? 3 : 6;
  let cam = guess;
  const cost = (c: Camera) => {
    let sum = 0;
    for (const s of seen) {
      const [a, b, d] = turn(c.R, s.x, s.y, s.z);
      const z = d + c.t[2];
      sum += z < 0.02 ? 10 : Math.log1p((((f * (a + c.t[0])) / z - s.u) ** 2 + ((f * (b + c.t[1])) / z - s.v) ** 2) / (1.5 * PIXEL) ** 2);
    }
    return sum;
  };
  let was = cost(cam);
  let damp = 1e-4;
  for (let round = 0; round < 25; round++) {
    const A = new Float64Array(size * size);
    const g = new Float64Array(size);
    for (const s of seen) {
      const [a, b, d] = turn(cam.R, s.x, s.y, s.z);
      const z = d + cam.t[2];
      if (z < 0.02) continue;
      const iz = 1 / z;
      const px = f * (a + cam.t[0]) * iz;
      const py = f * (b + cam.t[1]) * iz;
      const ru = s.u - px;
      const rv = s.v - py;
      const w = trust(ru * ru + rv * rv);
      const ux = f * iz;
      const uz = -px * iz;
      const vz = -py * iz;
      const Ju = [uz * b, ux * d - uz * a, -ux * b, ux, 0, uz];
      const Jv = [ux * -d + vz * b, -vz * a, ux * a, 0, ux, vz];
      for (let i = 0; i < size; i++) {
        g[i] += w * (Ju[i] * ru + Jv[i] * rv);
        for (let j = 0; j < size; j++) A[i * size + j] += w * (Ju[i] * Ju[j] + Jv[i] * Jv[j]);
      }
    }
    for (let i = 0; i < size; i++) A[i * size + i] += damp * A[i * size + i] + 1e-9;
    const step = solveSym(A, g, size);
    if (!step) return null;
    const next: Camera = { R: times(turnBy(step[0], step[1], step[2]), cam.R), t: onlyTurn ? cam.t : [cam.t[0] + step[3], cam.t[1] + step[4], cam.t[2] + step[5]] };
    const now = cost(next);
    if (now < was) {
      const small = was - now < 1e-7 * was;
      cam = next;
      was = now;
      damp = Math.max(1e-9, damp / 5);
      if (small) break;
    } else if ((damp *= 10) > 1e5) break;
  }
  return cam;
};

const middleOf = (list: number[]) => (list.length ? [...list].sort((a, b) => a - b)[list.length >> 1] : 0);

/** Lets the window do what waits. */
type Rest = () => Promise<void>;

/**
 * The camera through `frames` frames, from corners followed through them.
 * Null when there is too little to go by (hardly any corners, or they do not
 * agree). `ref` is the frame the user looks at.
 */
export const solveCamera = async (tracks: Track[], frames: number, ref: number, { rest = async () => undefined, onShare }: { rest?: Rest; onShare?: (share: number) => void } = {}): Promise<Solved | null> => {
  const see = (k: number, n: number): [number, number] | null => {
    const { first, xy } = tracks[k];
    const i = (n - first) * 2;
    return i >= 0 && i < xy.length && Number.isFinite(xy[i]) ? [xy[i], xy[i + 1]] : null;
  };
  const start = tracks.flatMap((_, k) => (see(k, ref) ? [k] : []));
  if (start.length < 16) return null;

  /* The first few frames: as far each way as most of what is seen now stays in sight. */
  const kept = (n: number) => start.filter((k) => see(k, n)).length;
  const least = Math.max(14, start.length * 0.55);
  let [lo, hi] = [ref, ref];
  while (lo > 0 && kept(lo - 1) >= least && ref - lo < 90) lo--;
  while (hi < frames - 1 && kept(hi + 1) >= least && hi - ref < 90) hi++;
  if (hi - lo < 4) return null;
  const spread = Math.min(14, hi - lo + 1);
  const window = [...new Set([ref, ...Array.from({ length: spread }, (_, i) => Math.round(lo + ((hi - lo) * i) / (spread - 1)))])].sort((a, b) => a - b);
  const inWindow = start.filter((k) => window.filter((n) => see(k, n)).length >= Math.max(3, window.length * 0.6));
  if (inWindow.length < 14) return null;

  let best: { scene: Scene; cost: number } | null = null as { scene: Scene; cost: number } | null;
  const obs: Obs[] = window.flatMap((n, c) => inWindow.flatMap((k, p) => (([s]) => (s ? [{ c, p, u: s[0], v: s[1] }] : []))([see(k, n)])));
  const heldRef = window.map((n) => n === ref);
  /** From one lens to start with, by the corners `use` names (all of them when none are), what it settles to and what that costs over all of them. */
  const begin = async (f: number, use: Set<number> | null) => {
    const pts = new Float64Array(inWindow.length * 3);
    inWindow.forEach((k, p) => {
      const s = see(k, ref)!;
      pts.set([s[0] / f, s[1] / f, 1], p * 3);
    });
    const cams = window.map((n): Camera => {
      const seen = inWindow.flatMap((k, p) => (([s]) => (s && (!use || use.has(p)) ? [{ x: pts[p * 3], y: pts[p * 3 + 1], z: 1, u: s[0], v: s[1] }] : []))([see(k, n)]));
      return n === ref ? { R: IDENTITY, t: [0, 0, 0] } : (place({ R: IDENTITY, t: [0, 0, 0] }, f, seen, true) ?? { R: IDENTITY, t: [0, 0, 0] });
    });
    const scene: Scene = { f, cams, pts };
    const own = use ? obs.filter((o) => use.has(o.p)) : obs;
    let cost = settle(scene, own, { held: heldRef, rounds: 40, lens: true });
    await rest();
    // Near and far can come out the wrong way round from a small move: the other way is tried too.
    const depth = middleOf(Array.from({ length: inWindow.length }, (_, p) => scene.pts[p * 3 + 2])) || 1;
    const other: Scene = {
      f: scene.f,
      cams: scene.cams.map((c) => ({ R: c.R, t: c.t.map((v) => -v) })),
      pts: Float64Array.from(scene.pts, (_, i) => {
        const p = Math.floor(i / 3) * 3;
        const z = Math.max(0.1, scene.pts[p + 2]);
        const flipped = 1 / Math.max(0.15 / depth, 2 / depth - 1 / z);
        return (scene.pts[i] / z) * flipped;
      }),
    };
    const otherCost = settle(other, own, { held: heldRef, rounds: 40, lens: true });
    if (otherCost < cost) {
      Object.assign(scene, other);
      cost = otherCost;
    }
    // The corners it was not told of, placed by the cameras it came to; then all of it together.
    if (use) {
      settle(scene, obs, { held: window.map(() => true), rounds: 15, lens: false });
      cost = settle(scene, obs, { held: heldRef, rounds: 15, lens: true });
    }
    if (!best || cost < best.cost) best = { scene, cost };
    await rest();
  };
  /** How many of the corners the best so far explains. */
  const explained = () => {
    const errors: number[][] = inWindow.map(() => []);
    for (const { c, p, u, v } of obs) {
      const s = seenFrom(best!.scene.f, best!.scene.cams[c], best!.scene.pts.subarray(p * 3, p * 3 + 3));
      errors[p].push(s ? Math.hypot(s[0] - u, s[1] - v) : 1);
    }
    return errors.filter((e) => e.length && middleOf(e) < 2 * PIXEL).length / inWindow.length;
  };
  // A few lenses to start from: the settling moves each to the best near it.
  for (const f of [0.75, 1.1, 1.8]) await begin(f, null);
  // Things that walk about can pull all of it off: some of the corners at a time then, until some leave them out.
  let seed = 99;
  const roll = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let tries = 0; tries < 8 && explained() < 0.6; tries++) {
    const use = new Set<number>();
    while (use.size < Math.max(12, Math.min(28, inWindow.length * 0.4))) use.add(Math.floor(roll() * inWindow.length));
    await begin([0.75, 1.1][tries % 2], use);
  }
  const { scene } = best! as { scene: Scene };
  // Told in units of how far things are here.
  const unit = middleOf(Array.from({ length: inWindow.length }, (_, p) => scene.pts[p * 3 + 2]).filter((z) => z > 0)) || 1;
  const f0 = scene.f;
  const cameras: (Camera | null)[] = new Array(frames).fill(null);
  window.forEach((n, c) => (cameras[n] = { R: scene.cams[c].R, t: scene.cams[c].t.map((v) => v / unit) }));
  const known = new Map<number, [number, number, number]>();
  inWindow.forEach((k, p) => known.set(k, [scene.pts[p * 3] / unit, scene.pts[p * 3 + 1] / unit, scene.pts[p * 3 + 2] / unit]));
  let f = f0;

  const off = (k: number, X: [number, number, number], n: number, cam = cameras[n]): number | null => {
    const s = see(k, n);
    if (!s || !cam) return null;
    const [a, b, d] = turn(cam.R, ...X);
    const z = d + cam.t[2];
    return z < 0.02 ? 1 : Math.hypot((f * (a + cam.t[0])) / z - s[0], (f * (b + cam.t[1])) / z - s[1]);
  };
  const drop = (worst: number) => {
    for (const [k, X] of known) {
      const errors: number[] = [];
      for (let n = tracks[k].first; n < tracks[k].first + tracks[k].xy.length / 2; n++) {
        const e = off(k, X, n);
        if (e !== null) errors.push(e);
      }
      if (errors.length < 3 || middleOf(errors) > worst) known.delete(k);
    }
  };
  /** A corner's place from the frames it was seen in: along its line of sight where they agree best, as far as the others when they do not tell. */
  const find = (k: number): [number, number, number] | null => {
    const at: { cam: Camera; u: number; v: number }[] = [];
    const { first, xy } = tracks[k];
    const length = xy.length / 2;
    const by = Math.max(1, Math.floor(length / 24));
    for (let n = first; n < first + length; n += by) {
      const s = see(k, n);
      if (s && cameras[n]) at.push({ cam: cameras[n]!, u: s[0], v: s[1] });
    }
    if (at.length < 4) return null;
    const mid = at[at.length >> 1];
    const { R, t } = mid.cam;
    const ray = [mid.u / f, mid.v / f, 1];
    const from = (z: number): [number, number, number] => {
      const [x, y, w] = [ray[0] * z - t[0], ray[1] * z - t[1], z - t[2]];
      return [R[0] * x + R[3] * y + R[6] * w, R[1] * x + R[4] * y + R[7] * w, R[2] * x + R[5] * y + R[8] * w];
    };
    const cost = (inv: number) => {
      const X = from(1 / inv);
      let sum = 0;
      for (const { cam, u, v } of at) {
        const [a, b, d] = turn(cam.R, ...X);
        const z = d + cam.t[2];
        sum += z < 0.02 ? 10 : Math.log1p((((f * (a + cam.t[0])) / z - u) ** 2 + ((f * (b + cam.t[1])) / z - v) ** 2) / (1.5 * PIXEL) ** 2);
      }
      // As far as things are here, unless it shows otherwise.
      return sum + 0.02 * Math.log(inv) ** 2;
    };
    let inv = 1;
    let least = Infinity;
    for (let i = 0; i <= 36; i++) {
      const v = 0.04 * 250 ** (i / 36);
      const c = cost(v);
      if (c < least) {
        least = c;
        inv = v;
      }
    }
    for (let step = inv * 0.12; step > inv * 1e-4; step *= 0.5) for (const v of [inv - step, inv + step]) if (v > 0.01 && cost(v) < least) {
      least = cost(v);
      inv = v;
    }
    const X = from(1 / inv);
    const errors = at.map(({ cam, u, v }) => {
      const [a, b, d] = turn(cam.R, ...X);
      const z = d + cam.t[2];
      return z < 0.02 ? 1 : Math.hypot((f * (a + cam.t[0])) / z - u, (f * (b + cam.t[1])) / z - v);
    });
    return middleOf(errors) < 2 * PIXEL ? X : null;
  };
  const seenAt = (n: number) => [...known].flatMap(([k, [x, y, z]]) => (([s]) => (s ? [{ x, y, z, u: s[0], v: s[1] }] : []))([see(k, n)]));
  /** The whole told so far settled together, over frames spread through it. */
  const settleAll = (rounds: number, most: number) => {
    const there = cameras.flatMap((c, n) => (c ? [n] : []));
    const by = Math.max(1, Math.ceil(there.length / most));
    const keys = [...new Set([...there.filter((_, i) => i % by === 0), ref, there[there.length - 1]])].sort((a, b) => a - b);
    // The corners seen longest: enough to hold it, few enough to be quick.
    const ks = [...known.keys()].map((k) => ({ k, n: keys.filter((n) => see(k, n)).length })).filter((q) => q.n >= 3).sort((a, b) => b.n - a.n).slice(0, 420).map((q) => q.k);
    if (ks.length < 12) return;
    const whole: Scene = { f, cams: keys.map((n) => cameras[n]!), pts: Float64Array.from(ks.flatMap((k) => known.get(k)!)) };
    const list: Obs[] = keys.flatMap((n, c) => ks.flatMap((k, p) => (([s]) => (s ? [{ c, p, u: s[0], v: s[1] }] : []))([see(k, n)])));
    settle(whole, list, { held: keys.map((n) => n === ref), rounds, lens: true });
    f = whole.f;
    keys.forEach((n, c) => (cameras[n] = whole.cams[c]));
    ks.forEach((k, p) => known.set(k, [whole.pts[p * 3], whole.pts[p * 3 + 1], whole.pts[p * 3 + 2]]));
    // The other corners and the frames between go with what moved.
    const held = new Set(ks);
    for (const k of [...known.keys()]) if (!held.has(k)) {
      const X = find(k);
      if (X) known.set(k, X);
      else known.delete(k);
    }
    const own = new Set(keys);
    for (const n of there) if (!own.has(n)) cameras[n] = place(cameras[n]!, f, seenAt(n)) ?? cameras[n];
  };

  drop(3 * PIXEL);
  if (known.size < 10) return null;
  // The frames between those of the window.
  for (let n = lo; n <= hi; n++) {
    if (cameras[n]) continue;
    const near = window.reduce((a, b) => (Math.abs(b - n) < Math.abs(a - n) ? b : a));
    cameras[n] = place(cameras[near]!, f, seenAt(n));
  }
  await rest();
  const findNew = () => {
    for (let k = 0; k < tracks.length; k++) {
      if (known.has(k)) continue;
      const X = find(k);
      if (X) known.set(k, X);
    }
  };
  findNew();
  settleAll(15, 24);

  /* On from there, a frame at a time, both ways. */
  let done = hi - lo + 1;
  let since = 0;
  const go = async (from: number, by: 1 | -1) => {
    for (let n = from; n >= 0 && n < frames; n += by) {
      const last = cameras[n - by];
      if (!last) return;
      const cam = place(last, f, seenAt(n));
      if (!cam) return;
      const errors = seenAt(n).map((s) => {
        const [a, b, d] = turn(cam.R, s.x, s.y, s.z);
        const z = d + cam.t[2];
        return Math.hypot((f * (a + cam.t[0])) / z - s.u, (f * (b + cam.t[1])) / z - s.v);
      });
      // Most of what is known here no longer fits: a cut, or something that fills the picture.
      if (errors.filter((e) => e < 4 * PIXEL).length < Math.max(6, errors.length * 0.35)) return;
      cameras[n] = cam;
      onShare?.(Math.min(0.9, (0.9 * ++done) / frames));
      if (++since % 6 === 0) {
        findNew();
        await rest();
      }
      // Often at first, when a little more tells a lot; then less, as it grows long.
      if (since === 12 || since % Math.max(30, Math.round(done / 3)) === 0) {
        settleAll(6, 18);
        await rest();
      }
    }
  };
  await go(hi + 1, 1);
  await go(lo - 1, -1);
  findNew();
  settleAll(12, 36);
  await rest();
  drop(3 * PIXEL);
  settleAll(20, 36);
  await rest();
  drop(2 * PIXEL);
  if (known.size < 10) return null;
  // Every frame once more, by all that is known now.
  const all: number[] = [];
  for (let n = 0; n < frames; n++) {
    if (!cameras[n]) continue;
    if (n !== ref) cameras[n] = place(cameras[n]!, f, seenAt(n)) ?? cameras[n];
    for (const [k, X] of known) {
      const e = off(k, X, n);
      if (e !== null) all.push(e);
    }
    if (n % 40 === 39) await rest();
  }
  onShare?.(1);
  const error = middleOf(all);
  if (error > 2.5 * PIXEL) return null;
  // How far it went, against how far things are.
  const went = Math.max(...cameras.map((c) => (c ? Math.hypot(...turn([c.R[0], c.R[3], c.R[6], c.R[1], c.R[4], c.R[7], c.R[2], c.R[5], c.R[8]], c.t[0], c.t[1], c.t[2])) : 0)));
  return { f, cameras, points: [...known].map(([track, [x, y, z]]) => ({ x, y, z, track })), error, still: went < 0.01 };
};

/** Where a place of the scene is seen in a frame, as shares of the width from the middle; null behind the camera. */
export const seenFrom = (f: number, cam: Camera, [x, y, z]: ArrayLike<number> & Iterable<number>): [number, number] | null => {
  const [a, b, d] = turn(cam.R, x, y, z);
  const w = d + cam.t[2];
  return w < 0.03 ? null : [(f * (a + cam.t[0])) / w, (f * (b + cam.t[1])) / w];
};
