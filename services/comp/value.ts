/**
 * A property's value at a time: still, keyframed (eased from each key to the
 * next) or worked out by its expression.
 */
import type { Ease, Expr, Key, Keyed, Prop, Springy, Vec } from './model.ts';
import { baseLibrary, evaluate, isArray, noise1, seeded, toNumber, type EFunc, type EObject, type EValue, type Env } from './expression.ts';
import { bentAt, evenAt, heading, isPlace } from './motionPath.ts';
import { isPath, morph } from './morph.ts';

export const isKeyed = <T>(p: Prop<T> | undefined): p is Keyed<T> =>
  typeof p === 'object' && p !== null && !Array.isArray(p) && Array.isArray((p as Keyed<T>).k);
export const isExpr = <T>(p: Prop<T> | undefined): p is Expr<T> & Partial<Keyed<T>> =>
  typeof p === 'object' && p !== null && !Array.isArray(p) && typeof (p as Expr<T>).x === 'string';

// ---- Colours ---------------------------------------------------------------

/** '#rgb', '#rrggbb' or '#rrggbbaa' as [r, g, b, a], each 0-1. */
export const parseColor = (c: unknown): [number, number, number, number] => {
  if (Array.isArray(c)) return [toNumber(c[0] as EValue), toNumber(c[1] as EValue), toNumber(c[2] as EValue), c[3] === undefined ? 1 : toNumber(c[3] as EValue)];
  const s = String(c ?? '').trim();
  let m = /^#?([0-9a-f]{3})$/i.exec(s);
  if (m) return [...m[1]].map((h) => parseInt(h + h, 16) / 255).concat(1) as [number, number, number, number];
  m = /^#?([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(s);
  if (m) return [parseInt(m[1].slice(0, 2), 16) / 255, parseInt(m[1].slice(2, 4), 16) / 255, parseInt(m[1].slice(4, 6), 16) / 255, m[2] ? parseInt(m[2], 16) / 255 : 1];
  if (s === 'transparent') return [0, 0, 0, 0];
  return [1, 1, 1, 1];
};
const hex2 = (v: number) =>
  Math.round(Math.min(1, Math.max(0, v)) * 255)
    .toString(16)
    .padStart(2, '0');
export const toHex = ([r, g, b, a]: number[]) => `#${hex2(r)}${hex2(g)}${hex2(b)}${a === undefined || a >= 1 ? '' : hex2(a)}`;
export const cssColor = (c: unknown, opacity = 1) => {
  const [r, g, b, a] = parseColor(c);
  return `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${Math.max(0, Math.min(1, a * opacity))})`;
};
const isColor = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{3,8}$/i.test(v);

// ---- Easing and mixing -----------------------------------------------------

/** y of a cubic bezier (0,0)-(x1,y1)-(x2,y2)-(1,1) at x; y may overshoot 0-1. */
export const bezierEase = (e: readonly [number, number, number, number], x: number): number => {
  const [x1, y1, x2, y2] = e;
  const coord = (t: number, a: number, b: number) => 3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 28; i++) {
    const mid = (lo + hi) / 2;
    if (coord(mid, Math.min(1, Math.max(0, x1)), Math.min(1, Math.max(0, x2))) < x) lo = mid;
    else hi = mid;
  }
  return coord((lo + hi) / 2, y1, y2);
};

export const isSpringy = (e: unknown): e is Springy => typeof e === 'object' && e !== null && !Array.isArray(e) && (typeof (e as { spring?: unknown }).spring === 'number' || typeof (e as { bounce?: unknown }).bounce === 'number');
/**
 * A spring goes past the next key and swings about it, `spring` times by the
 * end; a bounce falls onto it and comes back up, `bounce` times. The stronger,
 * the further, and the longer it takes to die away. Both end on the key.
 */
const springAt = (e: Springy, x: number): number => {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const s = e.strength / 100;
  if ('spring' in e) return 1 - (1 - x ** 4) * Math.exp(-(9 - 6.2 * s) * x) * Math.cos(2 * Math.PI * e.spring * x);
  return 1 - (1 - x ** 3) * Math.exp(-(6.5 - 4.5 * s) * x) * Math.abs(Math.cos(Math.PI * (e.bounce + 0.5) * x ** 1.15));
};
export const easeAt = (e: Ease | undefined, p: number) => {
  if (e === 'hold') return 0;
  if (!e || e === 'linear') return p;
  return isSpringy(e) ? springAt(e, p) : bezierEase(e, p);
};

/** Ready-made eases, by name (also what the MCP tools and the editor offer). */
export const EASES: Record<string, Ease> = {
  linear: 'linear',
  hold: 'hold',
  easeIn: [0.42, 0, 1, 1],
  easeOut: [0, 0, 0.58, 1],
  easeInOut: [0.42, 0, 0.58, 1],
  easyEase: [0.333, 0, 0.667, 1],
  inQuad: [0.55, 0.085, 0.68, 0.53],
  outQuad: [0.25, 0.46, 0.45, 0.94],
  inCubic: [0.55, 0.055, 0.675, 0.19],
  outCubic: [0.215, 0.61, 0.355, 1],
  inOutCubic: [0.645, 0.045, 0.355, 1],
  inQuart: [0.895, 0.03, 0.685, 0.22],
  outQuart: [0.165, 0.84, 0.44, 1],
  inOutQuart: [0.77, 0, 0.175, 1],
  inExpo: [0.95, 0.05, 0.795, 0.035],
  outExpo: [0.19, 1, 0.22, 1],
  inOutExpo: [1, 0, 0, 1],
  inBack: [0.6, -0.28, 0.735, 0.045],
  outBack: [0.175, 0.885, 0.32, 1.275],
  inOutBack: [0.68, -0.55, 0.265, 1.55],
  snap: [0.9, 0, 0.1, 1],
  spring: { spring: 3, strength: 55 },
  bounce: { bounce: 3, strength: 50 },
};
export const easeOf = (e: unknown): Ease | undefined => {
  if (e === 'linear' || e === 'hold') return e;
  if (typeof e === 'string') {
    // "easeOutCubic", as other tools write it, is outCubic here.
    const short = e.replace(/^ease(In|Out)/, (_, way: string) => way.toLowerCase());
    const name = [e, short].find((n) => Object.hasOwn(EASES, n));
    return name ? EASES[name] : undefined;
  }
  if (Array.isArray(e) && e.length === 4 && e.every((x) => typeof x === 'number' && Number.isFinite(x))) return e as [number, number, number, number];
  if (isSpringy(e)) {
    const within = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
    const strength = within(e.strength, 0, 100, 50);
    return 'spring' in e ? { spring: Math.round(within(e.spring, 1, 12, 3)), strength } : { bounce: Math.round(within(e.bounce, 1, 12, 3)), strength };
  }
  return undefined;
};

/** a to b by p: numbers, colours, arrays and objects (paths) part by part; anything else holds a. */
export const mix = (a: unknown, b: unknown, p: number): unknown => {
  if (typeof a === 'number' && typeof b === 'number') return a + (b - a) * p;
  if (isColor(a) && isColor(b)) {
    const ca = parseColor(a);
    const cb = parseColor(b);
    return toHex(ca.map((x, i) => x + (cb[i] - x) * p));
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return p < 1 ? a : b;
    return a.map((x, i) => mix(x, b[i], p));
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(a)) out[k] = mix((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], p);
    return out;
  }
  return p < 1 ? a : b;
};

/** A keyframed value at local time t: the first key's before it, the last's after. */
export const keyedAt = <T>(keys: Key<T>[], t: number): T => {
  if (keys.length === 0) return undefined as T;
  if (t <= keys[0].t) return keys[0].v;
  const last = keys[keys.length - 1];
  if (t >= last.t) return last.v;
  let i = 0;
  while (i < keys.length - 2 && keys[i + 1].t <= t) i++;
  const a = keys[i];
  const b = keys[i + 1];
  const span = b.t - a.t;
  if (span <= 0) return b.v;
  if (a.e === 'hold') return a.v;
  const p = easeAt(a.e, (t - a.t) / span);
  if (isPath(a.v) && isPath(b.v)) return morph(a.v, b.v, p, a.turn) as T;
  return (bentAt(a, b, p) ?? mix(a.v, b.v, p)) as T;
};
/** A keyed property at local time t: as its keys say, or all along its way at one speed curve. */
export const valueOf = <T>(p: Keyed<T>, t: number): T => {
  const keys = sortKeys(p.k);
  if (!p.even || keys.length < 3 || !keys.every((k) => isPlace(k.v))) return keyedAt(keys, t);
  const [first, last] = [keys[0], keys[keys.length - 1]];
  if (t <= first.t || last.t <= first.t) return first.v;
  if (t >= last.t) return last.v;
  return evenAt(keys as unknown as Key<Vec>[], easeAt(first.e === 'hold' ? 'linear' : first.e, (t - first.t) / (last.t - first.t))) as T;
};
/** The degrees a keyed place heads in at local time t; null when it never moves. */
export const headingAt = (p: Keyed<Vec>, t: number): number | null => {
  const keys = sortKeys(p.k);
  if (keys.length < 2 || !keys.every((k) => isPlace(k.v))) return null;
  const share = (a: Key<Vec>, b: Key<Vec>) => (t <= a.t ? 0 : t >= b.t ? 1 : a.e === 'hold' ? 0 : easeAt(a.e, (t - a.t) / (b.t - a.t)));
  if (p.even && keys.length > 2) return heading({ k: keys, even: true }, 0, share(keys[0], keys[keys.length - 1]));
  let n = 0;
  while (n < keys.length - 2 && keys[n + 1].t <= t) n++;
  return heading({ k: keys }, n, share(keys[n], keys[n + 1]));
};

/** Keys sorted by time (kept as given when already sorted). */
export const sortKeys = <T>(keys: Key<T>[]) => (keys.every((k, i) => i === 0 || keys[i - 1].t <= k.t) ? keys : [...keys].sort((x, y) => x.t - y.t));

// ---- Properties with expressions -------------------------------------------

/** What a property's expression can see besides its own value and keys. */
export interface PropCtx {
  /** The layer's own time (keys are in it). */
  t: number;
  /** Comp time from the layer's own, and back. */
  toComp?: (local: number) => number;
  toLocal?: (comp: number) => number;
  /** Seeds wiggle and random for this property. */
  seed?: number;
  /** thisLayer, thisComp, index, textIndex...: added to the library. */
  env?: Env;
  /** Expression errors, by message (the editor shows them). */
  errors?: Set<string>;
  fps?: number;
}

const coerce = <T>(v: EValue, like: T): T => {
  if (typeof like === 'number') return (isArray(v) ? toNumber(v[0]) : toNumber(v)) as T;
  if (typeof like === 'string') {
    if (isColor(like) && isArray(v)) return toHex(v.map(toNumber)) as T;
    return (isArray(v) ? v.join(',') : String(v ?? '')) as T;
  }
  if (Array.isArray(like)) {
    if (isArray(v)) return v.map((x) => (isArray(x) ? x : toNumber(x))) as T;
    return like.map(() => toNumber(v)) as T;
  }
  return (v ?? like) as T;
};

const toE = (v: unknown): EValue => (v === undefined || v === null ? (v as null | undefined) : typeof v === 'object' && !Array.isArray(v) ? (v as EObject) : (v as EValue));

const exprEnv = <T>(p: Expr<T> & Partial<Keyed<T>>, base: (t: number) => T, ctx: PropCtx): Env => {
  const t = ctx.t;
  const toComp = ctx.toComp ?? ((x: number) => x);
  const toLocal = ctx.toLocal ?? ((x: number) => x);
  const keys = p.k ? sortKeys(p.k) : [];
  const fd = 1 / (ctx.fps ?? 30);
  const valueAtComp = (ct: EValue) => toE(base(toLocal(toNumber(ct))));
  const velocityAt = (lt: number) => {
    const a = base(lt - fd / 2) as unknown as EValue;
    const b = base(lt + fd / 2) as unknown as EValue;
    return isArray(a) && isArray(b) ? a.map((x, i) => (toNumber(b[i]) - toNumber(x)) / fd) : (toNumber(b) - toNumber(a)) / fd;
  };
  const seed = ctx.seed ?? 1;
  const wiggle: EFunc = (freq, amp, octaves = 1, ampMult = 0.5, at) => {
    const lt = at === undefined ? t : toLocal(toNumber(at));
    const v = toE(base(lt));
    const f = toNumber(freq);
    const a = toNumber(amp);
    const oct = Math.max(1, Math.min(10, Math.round(toNumber(octaves))));
    const w = (dim: number) => {
      let s = 0;
      let amp1 = 1;
      let fr = f;
      for (let o = 0; o < oct; o++) {
        s += noise1(lt * fr + o * 13.37, seed * 31 + dim * 7 + o) * amp1;
        amp1 *= toNumber(ampMult);
        fr *= 2;
      }
      return s * a;
    };
    return isArray(v) ? v.map((x, i) => toNumber(x) + w(i)) : toNumber(v) + w(0);
  };
  const loop = (outward: boolean): EFunc => (type = 'cycle', n = 0) => {
    if (keys.length < 2) return toE(base(t));
    const count = toNumber(n) > 0 ? Math.min(keys.length, Math.round(toNumber(n)) + 1) : keys.length;
    const first = outward ? keys[keys.length - count] : keys[0];
    const last = outward ? keys[keys.length - 1] : keys[count - 1];
    const span = last.t - first.t;
    if (span <= 0) return toE(base(t));
    if (outward ? t <= last.t : t >= first.t) return toE(base(t));
    const kind = String(type);
    const d = outward ? t - last.t : first.t - t;
    if (kind === 'continue') {
      const vel = velocityAt(outward ? last.t - fd / 2 : first.t + fd / 2);
      const edge = toE(outward ? last.v : first.v);
      return isArray(edge) && isArray(vel) ? edge.map((x, i) => toNumber(x) + toNumber(vel[i]) * d * (outward ? 1 : -1)) : toNumber(edge) + toNumber(vel) * d * (outward ? 1 : -1);
    }
    const cycles = Math.floor(d / span);
    const phase = d - cycles * span;
    let lt: number;
    if (kind === 'pingpong') lt = (cycles % 2 === 0) === outward ? last.t - phase : first.t + phase;
    else lt = outward ? first.t + phase : last.t - phase;
    const v = toE(base(lt));
    if (kind === 'offset') return addScaled(v, binDelta(toE(last.v), toE(first.v)), (cycles + 1) * (outward ? 1 : -1));
    return v;
  };
  let rnd = seeded(seed * 9973 + Math.floor(t / fd));
  return {
    ...baseLibrary(),
    ...(ctx.env ?? {}),
    time: toComp(t),
    value: toE(base(t)),
    valueAtTime: valueAtComp,
    velocity: velocityAt(t),
    velocityAtTime: (ct) => velocityAt(toLocal(toNumber(ct))),
    speed: (() => {
      const v = velocityAt(t);
      return isArray(v) ? Math.sqrt(v.reduce<number>((s, x) => s + toNumber(x) ** 2, 0)) : Math.abs(toNumber(v));
    })(),
    numKeys: keys.length,
    key: (i) => {
      const k = keys[Math.round(toNumber(i)) - 1];
      return k ? (Object.assign(Object.create(null), { time: toComp(k.t), value: toE(k.v), index: Math.round(toNumber(i)) }) as EObject) : undefined;
    },
    nearestKey: (ct) => {
      if (!keys.length) return undefined;
      const lt = toLocal(toNumber(ct));
      let best = 0;
      keys.forEach((k, i) => {
        if (Math.abs(k.t - lt) < Math.abs(keys[best].t - lt)) best = i;
      });
      return Object.assign(Object.create(null), { time: toComp(keys[best].t), value: toE(keys[best].v), index: best + 1 }) as EObject;
    },
    wiggle,
    loopOut: loop(true),
    loopIn: loop(false),
    loopOutDuration: (type = 'cycle') => loop(true)(type, 0),
    random: (a, b) => {
      const r = rnd();
      if (a === undefined) return r;
      if (b === undefined) return isArray(a) ? a.map((x) => toNumber(x) * rnd()) : toNumber(a) * r;
      return isArray(a) && isArray(b) ? a.map((x, i) => toNumber(x) + (toNumber(b[i]) - toNumber(x)) * rnd()) : toNumber(a) + (toNumber(b) - toNumber(a)) * r;
    },
    gaussRandom: (a, b) => {
      const g = Math.sqrt(-2 * Math.log(rnd() || 1e-9)) * Math.cos(2 * Math.PI * rnd()) / 6 + 0.5;
      if (a === undefined) return g;
      if (b === undefined) return toNumber(a) * g;
      return toNumber(a) + (toNumber(b) - toNumber(a)) * g;
    },
    seedRandom: (s, timeless = false) => {
      rnd = seeded(toNumber(s) * 7919 + 1 + (timeless ? 0 : Math.floor(t / fd)));
      return undefined;
    },
    framesToTime: (f) => toNumber(f) * fd,
    timeToFrames: (s = toComp(t)) => Math.round(toNumber(s) / fd),
    thisProperty: Object.assign(Object.create(null), { value: toE(base(t)), numKeys: keys.length }) as EObject,
  };
};
const binDelta = (a: EValue, b: EValue): EValue => (isArray(a) && isArray(b) ? a.map((x, i) => toNumber(x) - toNumber(b[i])) : toNumber(a) - toNumber(b));
const addScaled = (v: EValue, d: EValue, k: number): EValue => (isArray(v) && isArray(d) ? v.map((x, i) => toNumber(x) + toNumber(d[i]) * k) : toNumber(v) + toNumber(d) * k);

/**
 * The value of property `p` at the layer's own time ctx.t; `fallback` when it
 * has none (and shapes the result of an expression: a number stays a number).
 */
export const propAt = <T>(p: Prop<T> | undefined, fallback: T, ctx?: PropCtx | number): T => {
  const c: PropCtx = typeof ctx === 'number' ? { t: ctx } : ctx ?? { t: 0 };
  if (p === undefined || p === null) return fallback;
  if (isExpr(p)) {
    const base = (t: number): T => (p.k?.length ? (valueOf(p as Keyed<T>, t) ?? fallback) : (p.v ?? fallback));
    try {
      return coerce(evaluate(p.x, exprEnv(p, base, c)), base(c.t) ?? fallback);
    } catch (e) {
      c.errors?.add(e instanceof Error ? e.message : String(e));
      return base(c.t);
    }
  }
  if (isKeyed(p)) return p.k.length ? (valueOf(p, c.t) ?? fallback) : fallback;
  return p as T;
};

export const numAt = (p: Prop<number> | undefined, fallback: number, ctx?: PropCtx | number) => {
  const v = propAt(p, fallback, ctx);
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
};
export const vecAt = (p: Prop<number[]> | undefined, fallback: number[], ctx?: PropCtx | number): number[] => {
  const v = propAt(p, fallback, ctx);
  if (!Array.isArray(v)) return typeof v === 'number' ? fallback.map(() => v) : fallback;
  return fallback.map((d, i) => (typeof v[i] === 'number' && Number.isFinite(v[i]) ? v[i] : d));
};

/** Every key time a property has (for the timeline and for still frames). */
export const keyTimes = (p: Prop<unknown> | undefined): number[] => (isKeyed(p) ? p.k.map((k) => k.t) : isExpr(p) && p.k ? p.k.map((k) => k.t) : []);
/** Whether a property changes over time at all. */
export const animated = (p: Prop<unknown> | undefined) => isExpr(p) || (isKeyed(p) && p.k.length > 1);
