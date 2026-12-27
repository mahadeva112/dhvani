import { followFrames, followPoint, normalizeFollow, unfollowPoint, type Follow } from './follow.ts';
import type { ClipMask } from './clipMask.ts';
import type { Ease, Key, Mask, MaskMode, PathData, Prop } from './comp/model.ts';
import { ellipsePath, mapPath, pathBounds, rectPath } from './comp/path.ts';
import { easeOf, isKeyed, propAt, sortKeys } from './comp/value.ts';

/*
 * A clip's masks, as After Effects has them: any number of shapes on its
 * picture, each a path of points and curves with a soft edge, an expansion
 * and how much of it counts, added to, taken from or crossed with the ones
 * before it. Everything can change over time, and a mask can be stuck to a
 * thing in the clip (services/follow.ts).
 *
 * They are Motion's own masks drawn by Motion's own engine, on the clip's
 * picture before its effects (services/clipMaskDraw.ts): the preview and the
 * MP4 use that one drawing.
 *
 * A path is in shares of the clip's picture (0–1 across and down); a soft edge
 * and an expansion are in px of a picture 1080 on its short side. Times are on
 * the clip's keyframe clock (services/videoEdit.ts keyBase), which stays on
 * the same frames however the clip is moved, trimmed or cut.
 */

export interface PathMask extends Mask {
  id: string;
  follow?: Follow;
}
export const MASK_MODES: { id: MaskMode; label: string; hint: string }[] = [
  { id: 'add', label: 'Add', hint: 'What is inside shows' },
  { id: 'subtract', label: 'Subtract', hint: 'What is inside is taken away from the masks above it' },
  { id: 'intersect', label: 'Intersect', hint: 'Only what is inside this one and the masks above it' },
  { id: 'difference', label: 'Difference', hint: 'What is inside one of them, but not where they cross' },
  { id: 'none', label: 'None', hint: 'Off: it is kept, but does nothing' },
];
/** The colours their outlines have on the picture, in order. */
export const MASK_COLOURS = ['#fbbf24', '#38bdf8', '#f472b6', '#a3e635', '#c084fc', '#fb923c'];
export const MOST_MASKS = 12;
const MOST_POINTS = 200;
export type MaskNumber = 'feather' | 'expansion' | 'opacity';
/** Each number's least, most and what it is unset. */
export const MASK_NUMBERS: Record<MaskNumber, [number, number, number]> = { feather: [0, 600, 0], expansion: [-400, 400, 0], opacity: [0, 100, 100] };
/** Half a frame or so: a key this near is the one at the playhead. */
export const NEAR = 0.02;

const EMPTY: PathData = { v: [], i: [], o: [], c: true };
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const r5 = (v: number) => Math.round(v * 1e5) / 1e5;
const tidy = (p: PathData): PathData => ({ v: p.v.map(([x, y]) => [r5(x), r5(y)]), i: p.i.map(([x, y]) => [r5(x), r5(y)]), o: p.o.map(([x, y]) => [r5(x), r5(y)]), c: true });

const cleanPoints = (list: unknown, n: number, most: number): [number, number][] | null => {
  if (!Array.isArray(list) || list.length !== n) return null;
  const out = list.map((p) => (Array.isArray(p) && finite(p[0]) && finite(p[1]) ? ([Math.min(most, Math.max(-most, p[0])), Math.min(most, Math.max(-most, p[1]))] as [number, number]) : null));
  return out.every(Boolean) ? (out as [number, number][]) : null;
};
const cleanPath = (raw: unknown): PathData | null => {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<PathData>;
  if (!Array.isArray(r.v) || r.v.length < 2 || r.v.length > MOST_POINTS) return null;
  const none = r.v.map((): [number, number] => [0, 0]);
  const [v, i, o] = [cleanPoints(r.v, r.v.length, 20), r.i ? cleanPoints(r.i, r.v.length, 20) : none, r.o ? cleanPoints(r.o, r.v.length, 20) : none];
  return v && i && o ? { v, i, o, c: true } : null;
};
const cleanKeys = <T>(raw: unknown, value: (v: unknown) => T | null): Prop<T> | undefined => {
  if (raw && typeof raw === 'object' && Array.isArray((raw as { k?: unknown }).k)) {
    const k = (raw as { k: unknown[] }).k.slice(0, 1000).flatMap((key) => {
      const { t, v, e } = (key ?? {}) as { t?: unknown; v?: unknown; e?: unknown };
      const good = value(v);
      return finite(t) && good !== null ? [{ t: Math.round(t * 1000) / 1000, v: good, ...(easeOf(e) && { e: easeOf(e) as Ease }) }] : [];
    });
    return k.length ? { k: sortKeys(k) } : undefined;
  }
  return value(raw) ?? undefined;
};

let made = 0;
export const maskId = () => `m${Date.now().toString(36)}${(made++).toString(36)}`;

/** Said simply, as an AI app does: an ellipse or a rectangle by its middle and size, or corners. */
const fromSimple = (r: Record<string, unknown>): PathData | null => {
  if (Array.isArray(r.points)) return cleanPath({ v: r.points });
  const at = (k: string, d: number) => (finite(r[k]) ? (r[k] as number) : d);
  if (r.shape === 'ellipse') return tidy(ellipsePath(at('x', 0.5), at('y', 0.5), Math.max(0.005, at('w', 0.5)), Math.max(0.005, at('h', 0.5))));
  if (r.shape === 'rect') return tidy(rectPath(at('x', 0.5), at('y', 0.5), Math.max(0.005, at('w', 0.5)), Math.max(0.005, at('h', 0.5))));
  return null;
};

const cleaned = new WeakMap<object, PathMask[]>();
/** Saved masks made safe; undefined for none. The same list gives the same answer, so nothing is drawn again for it. */
export const cleanMasks = (raw: unknown): PathMask[] | undefined => {
  if (!Array.isArray(raw) || !raw.length) return undefined;
  let list = cleaned.get(raw);
  if (!list) {
    const ids = new Set<string>();
    list = raw.slice(0, MOST_MASKS).flatMap((m): PathMask[] => {
      if (!m || typeof m !== 'object') return [];
      const r = m as Record<string, unknown>;
      const path = cleanKeys(r.path, cleanPath) ?? fromSimple(r);
      if (!path) return [];
      let id = typeof r.id === 'string' && r.id && r.id.length <= 60 ? r.id : maskId();
      while (ids.has(id)) id = `${id}_`;
      ids.add(id);
      const number = (k: MaskNumber) => {
        const [lo, hi] = MASK_NUMBERS[k];
        return cleanKeys(r[k], (v) => (finite(v) ? Math.min(hi, Math.max(lo, v)) : null));
      };
      const [feather, expansion, opacity] = [number('feather'), number('expansion'), number('opacity')];
      const follow = normalizeFollow(r.follow);
      return [
        {
          id,
          ...(typeof r.name === 'string' && r.name.trim() && { name: r.name.trim().slice(0, 60) }),
          mode: MASK_MODES.some((k) => k.id === r.mode) ? (r.mode as MaskMode) : 'add',
          path,
          ...(feather !== undefined && { feather }),
          ...(expansion !== undefined && { expansion }),
          ...(opacity !== undefined && { opacity }),
          ...(r.inverted === true && { inverted: true }),
          ...(follow && { follow }),
        },
      ];
    });
    cleaned.set(raw, list);
    cleaned.set(list, list);
  }
  return list.length ? list : undefined;
};

/** Whether any of them does anything. */
export const masksOn = (masks: PathMask[] | undefined) => Boolean(masks?.some((m) => m.mode !== 'none'));
/** Whether they look another way at another time. */
export const masksMove = (masks: PathMask[] | undefined) => Boolean(masks?.some((m) => m.mode !== 'none' && (m.follow || [m.path, m.feather, m.expansion, m.opacity].some((p) => isKeyed(p as Prop<unknown>) && (p as { k: unknown[] }).k.length > 1))));

/** A mask's path as it was drawn, at `t`. */
export const ownPath = (m: PathMask, t: number): PathData => propAt(m.path, EMPTY, { t }) as PathData;
const carried = (p: PathData, move: (x: number, y: number) => { x: number; y: number }): PathData => {
  const at = p.v.map(([x, y]) => move(x, y));
  const arm = (list: [number, number][]) =>
    list.map(([dx, dy], k): [number, number] => {
      if (!dx && !dy) return [0, 0];
      const q = move(p.v[k][0] + dx, p.v[k][1] + dy);
      return [q.x - at[k].x, q.y - at[k].y];
    });
  return { v: at.map((q) => [q.x, q.y]), i: arm(p.i), o: arm(p.o), c: p.c };
};
/** The path as it is seen at `t`: gone along with the thing the mask is stuck to. */
export const seenPath = (m: PathMask, t: number): PathData => (m.follow ? carried(ownPath(m, t), (x, y) => followPoint(m.follow!, t, x, y)) : ownPath(m, t));
/** A path as it is seen at `t`, as the mask keeps it. */
export const keptPath = (m: PathMask, t: number, seen: PathData): PathData => tidy(m.follow ? carried(seen, (x, y) => unfollowPoint(m.follow!, t, x, y)) : seen);

/** A mask stuck to what `follow` found, or let go, seen at `t` just as it was; a path with keyframes is carried whole. */
export const stickMask = (m: PathMask, follow: Follow | undefined, t: number): PathMask => {
  const bare: PathMask = { ...m, follow };
  if (!follow) delete bare.follow;
  const over = (p: PathData, at: number) => keptPath(bare, at, m.follow ? carried(p, (x, y) => followPoint(m.follow!, at, x, y)) : p);
  // Its place at that moment holds for all of it: keyframes keep their own shapes from there.
  return { ...bare, path: isKeyed(m.path) ? { k: m.path.k.map((k) => ({ ...k, v: over(k.v, t) })) } : over(ownPath(m, t), t) };
};

/** The old kind (one ellipse or rectangle, its fade counted inwards from its edge) as one of these, looking as near the same as can be. */
export const fromOldMask = (old: ClipMask, aspect: number): PathMask => {
  const f = Math.max(0, old.feather);
  // Its fade ran from the edge inwards; here it lies half each side of the path.
  const [w, h] = [old.w * (1 - f / 2), old.h * (1 - f / 2)];
  const [pw, ph] = aspect >= 1 ? [1080 * aspect, 1080] : [1080, 1080 / aspect];
  const wide = (f * Math.min(old.w * pw, old.h * ph)) / 2;
  return {
    id: maskId(),
    name: old.shape === 'ellipse' ? 'Ellipse' : 'Rectangle',
    mode: 'add',
    path: tidy(old.shape === 'ellipse' ? ellipsePath(old.x, old.y, w, h) : rectPath(old.x, old.y, w, h)),
    ...(wide > 0.5 && { feather: Math.round(wide * 0.577 * 10) / 10 }),
    ...(old.invert && { inverted: true }),
  };
};

/** A new one in the middle of a picture of `aspect`: a round ellipse, a rectangle, or the points drawn with the pen. */
export const newMask = (shape: 'ellipse' | 'rect' | PathData, aspect: number, count: number): PathMask => {
  const size = 0.55;
  const w = Math.min(0.9, size / Math.max(0.1, aspect));
  const path = shape === 'ellipse' ? ellipsePath(0.5, 0.5, w, size) : shape === 'rect' ? rectPath(0.5, 0.5, 0.6, 0.6) : shape;
  return { id: maskId(), name: `Mask ${count + 1}`, mode: 'add', path: tidy(path) };
};

/* ---- Changing one ---- */

type Kept = 'path' | MaskNumber;
/** A setting as it is at `t`. */
export const maskValue = (m: PathMask, k: MaskNumber, t: number) => Number(propAt(m[k], MASK_NUMBERS[k][2], { t }));
export const maskKeys = (m: PathMask, k: Kept): Key<unknown>[] => (isKeyed(m[k] as Prop<unknown>) ? sortKeys((m[k] as { k: Key<unknown>[] }).k) : []);
export const maskKeyAt = (m: PathMask, k: Kept, t: number) => maskKeys(m, k).find((key) => Math.abs(key.t - t) < NEAR);

/** A setting changed at `t`: its keyframe there (a new one when it has none there) once it has keyframes, else for all of the clip. */
export const setMask = (m: PathMask, k: Kept, v: PathData | number, t: number): PathMask => {
  const was = maskKeys(m, k);
  if (!was.length) return { ...m, [k]: v };
  const here = maskKeyAt(m, k, t);
  return { ...m, [k]: { k: sortKeys(here ? was.map((key) => (key === here || key.t === here.t ? { ...key, v } : key)) : [...was, { t: Math.round(t * 1000) / 1000, v }]) } };
};
/** The diamond: a keyframe of it at `t`, or the one there taken away (the last one leaves it as it is there). */
export const toggleMaskKey = (m: PathMask, k: Kept, t: number): PathMask => {
  const was = maskKeys(m, k);
  const here = maskKeyAt(m, k, t);
  const now = k === 'path' ? ownPath(m, t) : maskValue(m, k, t);
  if (!here) return { ...m, [k]: { k: sortKeys([...was, { t: Math.round(t * 1000) / 1000, v: now }]) } };
  const left = was.filter((key) => key.t !== here.t);
  return { ...m, [k]: left.length ? { k: left } : now };
};
export const easeMaskKey = (m: PathMask, k: Kept, t: number, e: Ease | undefined): PathMask => {
  const here = maskKeyAt(m, k, t);
  return here ? { ...m, [k]: { k: maskKeys(m, k).map((key) => (key.t !== here.t ? key : e && e !== 'linear' ? { ...key, e } : { t: key.t, v: key.v })) } } : m;
};

/** The same change to the path in every keyframe: a point more or less has to be in all of them, or they could not go from one to the next. */
const everywhere = (m: PathMask, change: (p: PathData) => PathData): PathMask => ({ ...m, path: isKeyed(m.path) ? { k: m.path.k.map((k) => ({ ...k, v: tidy(change(k.v)) })) } : tidy(change(m.path as PathData)) });

/** A point put on the path after point `seg`, `u` of the way to the next, without changing its shape. */
export const addPoint = (m: PathMask, seg: number, u: number): PathMask =>
  everywhere(m, (p) => {
    const n = p.v.length;
    const a = seg % n;
    const b = (a + 1) % n;
    const lerp = (s: number[], e: number[]): [number, number] => [s[0] + (e[0] - s[0]) * u, s[1] + (e[1] - s[1]) * u];
    const [p0, p3] = [p.v[a], p.v[b]];
    const straight = !p.o[a][0] && !p.o[a][1] && !p.i[b][0] && !p.i[b][1];
    const p1 = [p0[0] + p.o[a][0], p0[1] + p.o[a][1]];
    const p2 = [p3[0] + p.i[b][0], p3[1] + p.i[b][1]];
    const [q0, q1, q2] = [lerp(p0, p1), lerp(p1, p2), lerp(p2, p3)];
    const [r0, r1] = [lerp(q0, q1), lerp(q1, q2)];
    const mid = straight ? lerp(p0, p3) : lerp(r0, r1);
    const [v, i, o] = [p.v.map((x) => [...x] as [number, number]), p.i.map((x) => [...x] as [number, number]), p.o.map((x) => [...x] as [number, number])];
    if (!straight) {
      o[a] = [q0[0] - p0[0], q0[1] - p0[1]];
      i[b] = [q2[0] - p3[0], q2[1] - p3[1]];
    }
    v.splice(a + 1, 0, mid);
    i.splice(a + 1, 0, straight ? [0, 0] : [r0[0] - mid[0], r0[1] - mid[1]]);
    o.splice(a + 1, 0, straight ? [0, 0] : [r1[0] - mid[0], r1[1] - mid[1]]);
    return { v, i, o, c: true };
  });

/** Points taken off; null when fewer than three would be left. */
export const removePoints = (m: PathMask, gone: ReadonlySet<number>, t: number): PathMask | null => {
  if (ownPath(m, t).v.length - gone.size < 3) return null;
  const keep = (_: unknown, k: number) => !gone.has(k);
  return everywhere(m, (p) => ({ v: p.v.filter(keep), i: p.i.filter(keep), o: p.o.filter(keep), c: true }));
};

/** A corner made a curve, its arms along the line between its neighbours; a curve made a corner. `ratio`: the picture's width ÷ height. */
export const roundPoint = (p: PathData, k: number): PathData => {
  const n = p.v.length;
  const bent = p.i[k][0] || p.i[k][1] || p.o[k][0] || p.o[k][1];
  const [a, b] = [p.v[(k + n - 1) % n], p.v[(k + 1) % n]];
  const arm: [number, number] = bent ? [0, 0] : [(b[0] - a[0]) / 6, (b[1] - a[1]) / 6];
  const put = (list: [number, number][], v: [number, number]) => list.map((x, j) => (j === k ? v : x));
  return { ...p, i: put(p.i, bent ? [0, 0] : [-arm[0], -arm[1]]), o: put(p.o, arm) };
};

/** The place on the path nearest to x, y (`ratio` makes both ways count the same): after which point, how far to the next, and how far off it is. */
export const nearestOn = (p: PathData, x: number, y: number, ratio: number): { seg: number; u: number; off: number } => {
  let best = { seg: 0, u: 0, off: Infinity };
  const n = p.v.length;
  for (let a = 0; a < n; a++) {
    const b = (a + 1) % n;
    const [p0, p3] = [p.v[a], p.v[b]];
    const [p1, p2] = [[p0[0] + p.o[a][0], p0[1] + p.o[a][1]], [p3[0] + p.i[b][0], p3[1] + p.i[b][1]]];
    const straight = !p.o[a][0] && !p.o[a][1] && !p.i[b][0] && !p.i[b][1];
    for (let k = 0; k <= 40; k++) {
      const u = k / 40;
      const w = 1 - u;
      const at = (j: 0 | 1) => (straight ? p0[j] * w + p3[j] * u : w * w * w * p0[j] + 3 * w * w * u * p1[j] + 3 * w * u * u * p2[j] + u * u * u * p3[j]);
      const off = Math.hypot((at(0) - x) * ratio, at(1) - y);
      if (off < best.off) best = { seg: a, u: Math.min(0.95, Math.max(0.05, u)), off };
    }
  }
  return best;
};

/** The box round a path. */
export const boxOf = (p: PathData) => {
  const b = pathBounds([p]);
  return { x: b.x + b.w / 2, y: b.y + b.h / 2, w: b.w, h: b.h };
};
/** The path moved and sized so that the box round it is `to`. */
export const boxTo = (p: PathData, to: Partial<{ x: number; y: number; w: number; h: number }>): PathData => {
  const b = boxOf(p);
  const [kx, ky] = [to.w !== undefined && b.w > 1e-6 ? to.w / b.w : 1, to.h !== undefined && b.h > 1e-6 ? to.h / b.h : 1];
  const [x0, y0] = [to.x ?? b.x, to.y ?? b.y];
  return carried(p, (x, y) => ({ x: x0 + (x - b.x) * kx, y: y0 + (y - b.y) * ky }));
};
/** The path turned about its middle, degrees clockwise on a picture of `ratio`. */
export const turnPath = (p: PathData, deg: number, ratio: number): PathData => {
  const b = boxOf(p);
  const a = (deg * Math.PI) / 180;
  return carried(p, (x, y) => {
    const [dx, dy] = [(x - b.x) * ratio, y - b.y];
    return { x: b.x + (dx * Math.cos(a) - dy * Math.sin(a)) / ratio, y: b.y + dx * Math.sin(a) + dy * Math.cos(a) };
  });
};

/** Their times moved by `by` seconds, for a clip whose keyframe clock starts elsewhere now. */
export const shiftMasks = (masks: PathMask[] | undefined, by: number): PathMask[] | undefined => {
  if (!masks || Math.abs(by) < 1e-6) return masks;
  const moved = <T>(p: Prop<T> | undefined) => (isKeyed(p) ? { k: p.k.map((k) => ({ ...k, t: Math.round((k.t + by) * 1000) / 1000 })) } : p);
  return masks.map((m) => ({
    ...m,
    path: moved(m.path)!,
    ...(m.feather !== undefined && { feather: moved(m.feather) }),
    ...(m.expansion !== undefined && { expansion: moved(m.expansion) }),
    ...(m.opacity !== undefined && { opacity: moved(m.opacity) }),
    ...(m.follow && { follow: { ...m.follow, from: Math.round((m.follow.from + by) * 1e5) / 1e5 } }),
  }));
};

/** One said in short, for an AI app: no long lists. */
export const maskSaid = (m: PathMask) => ({
  id: m.id,
  ...(m.name && { name: m.name }),
  mode: m.mode ?? 'add',
  points: maskKeys(m, 'path').length ? (maskKeys(m, 'path')[0].v as PathData).v.length : (m.path as PathData).v.length,
  box: boxOf(maskKeys(m, 'path').length ? (maskKeys(m, 'path')[0].v as PathData) : (m.path as PathData)),
  ...(['feather', 'expansion', 'opacity'] as const).reduce<Record<string, unknown>>((all, k) => (m[k] === undefined ? all : { ...all, [k]: m[k] }), {}),
  ...(maskKeys(m, 'path').length && { pathKeyframes: maskKeys(m, 'path').map((k) => k.t) }),
  ...(m.inverted && { inverted: true }),
  ...(m.follow && { follows: `a thing, ${followFrames(m.follow)} frames` }),
});

/** Masks as an AI app gives them, all in place of those there: one given by the id of one there (`had`) keeps what is not given. Says what is wrong with them. */
export const givenMasks = (raw: unknown, had: PathMask[] | undefined): PathMask[] | undefined => {
  if (raw !== null && !Array.isArray(raw)) throw new Error('masks is a list, such as [{shape: "ellipse", x: 0.5, y: 0.4, w: 0.3, h: 0.5, feather: 40}].');
  const all = ((raw ?? []) as Record<string, unknown>[]).map((m) => {
    const was = had?.find((x) => x.id === m?.id);
    // A new shape goes in place of the old path; anything else left out stays as it was.
    return was ? { ...was, ...m, ...(m.path || m.shape || m.points ? { path: m.path } : {}) } : m;
  });
  const read = cleanMasks(all);
  if ((read?.length ?? 0) !== all.length) throw new Error('Each mask needs a shape (ellipse or rect, with x, y, w, h), points [[x, y]…] (three or more) or a path {v, i, o}, in shares of the picture; 12 at most.');
  return read;
};
