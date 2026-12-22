/*
 * Own animations: a way in, a way out and a movement while it shows, each made
 * of layers anyone can set by hand. A layer moves one thing (how see-through,
 * where, how big, how turned, slanted, soft, lit or coloured) from one value to
 * another, in its own time and on its own curve; the layers run together on
 * every letter, word or line in turn, or on the whole text at once.
 *
 * Everything is worked out from the moment asked for, never from the frame
 * before, so scrubbing, the Viewer and the MP4 all show the same picture.
 * Distances are in letter heights (1 = as tall as the text), so an animation
 * looks the same at any size; angles are degrees, times are milliseconds.
 *
 * The timing rules (how layers on one thing follow each other, how the turns
 * are spread) are those of @vysmo/text (MIT), whose 243 animations are kept as
 * such layers in vysmoPresets.ts.
 */

import { EASE, type Bezier } from './anim.ts';

/* ---------- the model ---------- */

/** What a layer moves. */
export type BuildProp = 'opacity' | 'x' | 'y' | 'z' | 'scale' | 'scaleX' | 'scaleY' | 'turn' | 'tiltX' | 'tiltY' | 'skewX' | 'skewY' | 'blur' | 'glow' | 'tint' | 'draw';
/** One number for every letter, or a different one for each, picked between the two. */
export type BuildValue = number | [number, number];
/** What moves in turn. */
export type BuildBy = 'letters' | 'words' | 'lines' | 'whole';
/** Who goes first. */
export type BuildOrder = 'start' | 'end' | 'center' | 'edges' | 'random';
export type BuildEase = string | Bezier;
/** The point it grows and turns about: across and down it (0–1), and how far behind it (letter heights). */
export type BuildPivot = [number, number, number?];

export interface BuildLayer {
  prop: BuildProp;
  from: BuildValue;
  to: BuildValue;
  ms: number;
  /** ms after its letter's turn before it starts. */
  delay?: number;
  ease?: BuildEase;
  /** Its own gap between turns and its own order, over the animation's. */
  gap?: number;
  order?: BuildOrder;
  /** Each letter starts up to this many ms late, by chance. */
  jitter?: number;
  pivot?: BuildPivot;
  lens?: number;
  /** Tint: the colour. */
  color?: string;
  /** Left out for now (the eye). */
  off?: boolean;
}
export interface BuildAnim {
  layers: BuildLayer[];
  by: BuildBy;
  /** ms between one letter (word, line) starting and the next. */
  gap: number;
  order?: BuildOrder;
  pivot?: BuildPivot;
  /** How near the camera is, in letter heights: near makes 3D strong. Absent: 3D turns look flat. */
  lens?: number;
  /** 2 plays twice as fast. */
  speed?: number;
  /** Another draw of everything picked by chance. */
  seed?: number;
  /** The ready animation it started as. */
  preset?: string;
  /** While it shows: how many times (absent: over and over), and the rest between, ms. */
  times?: number;
  rest?: number;
}
export type BuildPart = 'in' | 'loop' | 'out';
export type TextBuild = Partial<Record<BuildPart, BuildAnim>>;
export const BUILD_PARTS: BuildPart[] = ['in', 'loop', 'out'];

export interface BuildPropDef {
  id: BuildProp;
  label: string;
  hint: string;
  /** Where it sits when nothing moves it. */
  rest: number;
  /** What its slider offers; a value typed or saved may go to `most`. */
  min: number;
  max: number;
  step: number;
  unit: '%' | '°';
  /** What a new layer of it starts from. */
  start: number;
}
export const BUILD_PROPS: BuildPropDef[] = [
  { id: 'opacity', label: 'Opacity', hint: 'Fades it', rest: 1, min: 0, max: 1, step: 0.01, unit: '%', start: 0 },
  { id: 'x', label: 'Move across', hint: 'Slides it sideways; 100 % is one letter height, minus is left', rest: 0, min: -5, max: 5, step: 0.05, unit: '%', start: -1 },
  { id: 'y', label: 'Move up/down', hint: 'Slides it up or down; 100 % is one letter height, minus is up', rest: 0, min: -5, max: 5, step: 0.05, unit: '%', start: 0.8 },
  { id: 'z', label: 'Near/far', hint: 'Brings it from far away (minus) or from right in front', rest: 0, min: -15, max: 8, step: 0.1, unit: '%', start: -5 },
  { id: 'scale', label: 'Size', hint: 'Grows or shrinks it', rest: 1, min: 0, max: 4, step: 0.01, unit: '%', start: 0.3 },
  { id: 'scaleX', label: 'Width', hint: 'Squeezes or stretches it sideways', rest: 1, min: 0, max: 4, step: 0.01, unit: '%', start: 0 },
  { id: 'scaleY', label: 'Height', hint: 'Squeezes or stretches it upwards', rest: 1, min: 0, max: 4, step: 0.01, unit: '%', start: 0 },
  { id: 'turn', label: 'Turn', hint: 'Turns it flat, clockwise', rest: 0, min: -360, max: 360, step: 1, unit: '°', start: -45 },
  { id: 'tiltX', label: '3D turn, over', hint: 'Tips it over towards or away from you', rest: 0, min: -360, max: 360, step: 1, unit: '°', start: -90 },
  { id: 'tiltY', label: '3D turn, round', hint: 'Turns it round like a door', rest: 0, min: -360, max: 360, step: 1, unit: '°', start: 90 },
  { id: 'skewX', label: 'Slant', hint: 'Leans it sideways', rest: 0, min: -80, max: 80, step: 1, unit: '°', start: 30 },
  { id: 'skewY', label: 'Slant up', hint: 'Leans it up or down', rest: 0, min: -80, max: 80, step: 1, unit: '°', start: 20 },
  { id: 'blur', label: 'Blur', hint: 'Softens it', rest: 0, min: 0, max: 1, step: 0.01, unit: '%', start: 0.15 },
  { id: 'glow', label: 'Glow', hint: 'Lights it up', rest: 0, min: 0, max: 3, step: 0.05, unit: '%', start: 1 },
  { id: 'draw', label: 'Draw on', hint: 'Draws its outline like a pen, then fills it in', rest: 1, min: 0, max: 1, step: 0.01, unit: '%', start: 0 },
  { id: 'tint', label: 'Colour', hint: 'Colours it, then lets its own colour back', rest: 0, min: 0, max: 1, step: 0.01, unit: '%', start: 1 },
];
/** How far a value may go when it is typed, saved or comes ready-made (a letter can spin 25 times on its way in). */
export const buildLimits = (id: BuildProp): [number, number] =>
  id === 'opacity' || id === 'tint' || id === 'draw' ? [0, 1] : id === 'blur' || id === 'glow' ? [0, 5] : id === 'x' || id === 'y' || id === 'z' ? [-80, 80] : id.startsWith('scale') ? [-10, 20] : [-14400, 14400];
const PROP = new Map(BUILD_PROPS.map((p) => [p.id, p]));
export const buildProp = (id: BuildProp): BuildPropDef => PROP.get(id)!;
export const TINT_COLOUR = '#fbbf24';

/* ---------- curves ---------- */

const S = 1.70158;
const bounce = (t: number) => {
  const n = 7.5625;
  const d = 2.75;
  if (t < 1 / d) return n * t * t;
  if (t < 2 / d) return n * (t - 1.5 / d) ** 2 + 0.75;
  if (t < 2.5 / d) return n * (t - 2.25 / d) ** 2 + 0.9375;
  return n * (t - 2.625 / d) ** 2 + 0.984375;
};
/** Each curve going in (slow start); its way out is the same backwards. */
const EASE_IN: Record<string, (t: number) => number> = {
  sine: (t) => 1 - Math.cos((t * Math.PI) / 2),
  quad: (t) => t ** 2,
  cubic: (t) => t ** 3,
  quart: (t) => t ** 4,
  quint: (t) => t ** 5,
  circ: (t) => 1 - Math.sqrt(Math.max(0, 1 - t * t)),
  expo: (t) => (t <= 0 ? 0 : 2 ** (10 * t - 10)),
  back: (t) => t * t * ((S + 1) * t - S),
  elastic: (t) => (t <= 0 ? 0 : t >= 1 ? 1 : -(2 ** (10 * (t - 1))) * Math.sin(((t - 1.075) * 2 * Math.PI) / 0.3)),
  bounce: (t) => 1 - bounce(1 - t),
};
const windUp = (p: number) => p * p * (2.525 * p - 1.525);
const EASE_BOTH: Record<string, (t: number) => number> = {
  sine: (t) => (1 - Math.cos(Math.PI * t)) / 2,
  back: (t) => {
    const s = S * 1.525;
    const u = t * 2;
    return u < 1 ? 0.5 * u * u * ((s + 1) * u - s) : 0.5 * ((u - 2) ** 2 * ((s + 1) * (u - 2) + s) + 2);
  },
  elastic: (t) => {
    const p = 0.45;
    const u = t * 2;
    if (u < 1) return -0.5 * 2 ** (10 * (u - 1)) * Math.sin(((u - 1 - p / 4) * 2 * Math.PI) / p);
    return 0.5 * 2 ** (-10 * (u - 1)) * Math.sin(((u - 1 - p / 4) * 2 * Math.PI) / p) + 1;
  },
  anticipate: (t) => (t < 0.5 ? 0.5 * windUp(2 * t) : 1 - 0.5 * windUp(2 - 2 * t)),
};
const ANTICIPATE: Record<'in' | 'out', (t: number) => number> = {
  in: (t) => (t < 0.5 ? 0.5 * windUp(2 * t) : 0.5 + 0.5 * (1 - (2 - 2 * t) ** 4.525)),
  out: (t) => (t < 0.5 ? 0.5 * (2 * t) ** 4.525 : 1 - 0.5 * windUp(2 - 2 * t)),
};
/** GSAP's own names for the same curves. */
const ALIAS: Record<string, string> = { power1: 'quad', power2: 'cubic', power3: 'quart', power4: 'quint' };
/** The kinds of curve on offer, gentlest first. */
export const EASE_KINDS: { id: string; label: string }[] = [
  { id: 'linear', label: 'Even' },
  { id: 'sine', label: 'Gentle' },
  { id: 'quad', label: 'Soft' },
  { id: 'cubic', label: 'Smooth' },
  { id: 'quart', label: 'Strong' },
  { id: 'quint', label: 'Sharp' },
  { id: 'expo', label: 'Very sharp' },
  { id: 'circ', label: 'Round' },
  { id: 'back', label: 'Overshoot' },
  { id: 'elastic', label: 'Spring' },
  { id: 'bounce', label: 'Bounce' },
  { id: 'anticipate', label: 'Wind-up' },
];
/** Which end of its time a curve is slow at (an overshoot, spring or bounce happens there). */
export const EASE_WAYS: { id: 'in' | 'out' | 'inOut'; label: string; hint: string }[] = [
  { id: 'in', label: 'Start', hint: 'Gathers speed; an overshoot, spring or bounce comes first' },
  { id: 'out', label: 'End', hint: 'Settles into place; an overshoot, spring or bounce comes last' },
  { id: 'inOut', label: 'Both', hint: 'Slow at both ends' },
];
/** A named curve in its two parts, spelt the app's way; null when there is no such curve. */
export const easeParts = (ease: string): { kind: string; way: 'in' | 'out' | 'inOut' } | null => {
  if (ease === 'linear' || ease === 'none') return { kind: 'linear', way: 'out' };
  const m = /^([a-z]+\d?)\.(in|out|inOut)$/.exec(ease);
  if (!m) return null;
  const kind = ALIAS[m[1]] ?? m[1];
  return EASE_IN[kind] || kind === 'anticipate' ? { kind, way: m[2] as 'in' | 'out' | 'inOut' } : null;
};

/** y of a CSS cubic-bezier at x. */
const bezier = ([x1, y1, x2, y2]: Bezier, x: number) => {
  const c = (t: number, a: number, b: number) => 3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (c(mid, x1, x2) < x) lo = mid;
    else hi = mid;
  }
  return c((lo + hi) / 2, y1, y2);
};
/** How far along a layer is at `t` (0–1) of its time; past 1 or under 0 where its curve overshoots. */
export const easeAt = (ease: BuildEase | undefined, t: number): number => {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  if (Array.isArray(ease)) return bezier(ease as Bezier, t);
  const p = typeof ease === 'string' ? easeParts(ease) : null;
  if (!p || p.kind === 'linear') return t;
  if (p.kind === 'anticipate') return p.way === 'inOut' ? EASE_BOTH.anticipate(t) : ANTICIPATE[p.way](t);
  const f = EASE_IN[p.kind];
  if (p.way === 'in') return f(t);
  if (p.way === 'out') return 1 - f(1 - t);
  return EASE_BOTH[p.kind]?.(t) ?? (t < 0.5 ? f(2 * t) / 2 : 1 - f(2 - 2 * t) / 2);
};

/* ---------- chance, the same every time ---------- */

const chance = (seed: number, a: number, b: number, c: number) => {
  let h = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(a + 1, 0xc2b2ae35) ^ Math.imul(b + 1, 0x27d4eb2f) ^ Math.imul(c + 1, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
};
const pick = (v: BuildValue, r: number) => (typeof v === 'number' ? v : v[0] + (v[1] - v[0]) * r);

/** Whose turn it is: how many go before each of `n`. */
export const buildTurns = (order: BuildOrder, n: number, seed = 1): number[] => {
  const mid = (n - 1) / 2;
  if (order === 'random') {
    const perm = Array.from({ length: n }, (_, i) => i);
    for (let i = n - 1; i > 0; i--) {
      const j = Math.floor(chance(seed, 977, i, n) * (i + 1));
      [perm[i], perm[j]] = [perm[j], perm[i]];
    }
    const turns = new Array<number>(n);
    perm.forEach((unit, turn) => (turns[unit] = turn));
    return turns;
  }
  return Array.from({ length: n }, (_, i) =>
    order === 'end' ? n - 1 - i : order === 'center' ? Math.round(Math.abs(i - mid)) : order === 'edges' ? Math.round(mid - Math.abs(i - mid)) : i
  );
};

/* ---------- timing ---------- */

/** One layer worked out for every letter: when it starts, and its two values. */
interface LayerPlan {
  layer: BuildLayer;
  /** ms from the animation's start to this layer's, by unit. */
  at: number[];
  from: number[];
  to: number[];
}
interface AnimPlan {
  layers: LayerPlan[];
  /** ms until every letter is done, at its speed. */
  ms: number;
}
const plans = new WeakMap<BuildAnim, Map<number, AnimPlan>>();
const planOf = (a: BuildAnim, n: number): AnimPlan => {
  let byCount = plans.get(a);
  if (!byCount) plans.set(a, (byCount = new Map()));
  const known = byCount.get(n);
  if (known) return known;
  const seed = a.seed ?? 1;
  const speed = a.speed && a.speed > 0 ? a.speed : 1;
  let last = 0;
  const layers = a.layers
    .filter((l) => !l.off)
    .map((layer, li): LayerPlan => {
      const turns = buildTurns(layer.order ?? a.order ?? 'start', n, seed);
      const gap = layer.gap ?? a.gap;
      const at = turns.map((turn, u) => turn * gap + (layer.jitter ? chance(seed, li, u, 0) * layer.jitter : 0) + (layer.delay ?? 0));
      for (const t of at) last = Math.max(last, t + layer.ms);
      return { layer, at, from: turns.map((_, u) => pick(layer.from, chance(seed, li, u, 1))), to: turns.map((_, u) => pick(layer.to, chance(seed, li, u, 2))) };
    });
  const plan = { layers, ms: last / speed };
  if (byCount.size > 64) byCount.clear();
  byCount.set(n, plan);
  return plan;
};

/** How many letters, words and lines a text has. */
export interface UnitCounts {
  letters: number;
  words: number;
  lines: number;
}
const countFor = (a: BuildAnim, c: UnitCounts) => Math.max(1, a.by === 'letters' ? c.letters : a.by === 'words' ? c.words : a.by === 'lines' ? c.lines : 1);

/** How long one letter's own move takes (no turns counted), ms. */
export const buildUnitMs = (a: BuildAnim | undefined): number =>
  a ? Math.max(0, ...a.layers.filter((l) => !l.off).map((l) => (l.delay ?? 0) + l.ms)) / (a.speed && a.speed > 0 ? a.speed : 1) : 0;
/** How long the whole of it takes on a text of so many letters, ms. */
export const buildMs = (a: BuildAnim | undefined, c: UnitCounts): number => (a ? planOf(a, countFor(a, c)).ms : 0);

/** Coming in and going together take at most this share of the time a text shows. */
const MOST = 0.9;
/** When each part runs on a text shown for `durMs`: both ways squeezed alike when they do not fit. */
export const buildTimes = (b: TextBuild, durMs: number, c: UnitCounts) => {
  const inMs = buildMs(b.in, c);
  const outMs = buildMs(b.out, c);
  const room = durMs * MOST;
  const f = inMs + outMs > room ? room / (inMs + outMs) : 1;
  return { squeeze: f, inEnd: inMs * f, outStart: durMs - outMs * f, loopMs: buildMs(b.loop, c) };
};

/** Does every thing it moves end where it sits by itself? (A way in that ends turned stays turned.) */
const settles = (a: BuildAnim) => {
  const ends = new Map<BuildProp, BuildValue>();
  for (const l of a.layers) if (!l.off) ends.set(l.prop, l.to);
  // A letter turned full circle is back where it was.
  return [...ends].every(([p, v]) => v === buildProp(p).rest || (typeof v === 'number' && TURNS.has(p) && v % 360 === 0));
};
const TURNS = new Set<BuildProp>(['turn', 'tiltX', 'tiltY']);
/** Where in a turn of its movement a text is, ms into it; null while it rests or once it has done its times. */
const loopAt = (a: BuildAnim, len: number, ms: number): number | null => {
  if (ms < 0 || len <= 0) return null;
  const turn = len + Math.max(0, a.rest ?? 0);
  const n = Math.floor(ms / turn);
  if (a.times && n >= a.times) return settles(a) ? null : len;
  const at = ms - n * turn;
  return at <= len ? at : settles(a) ? null : len;
};
/** Is anything moving, or held away from its place, at `ms`? Then the letters are drawn one by one. */
export const buildMoves = (b: TextBuild, ms: number | undefined, durMs: number, c: UnitCounts): boolean => {
  if (ms === undefined) return Boolean(b.in && !settles(b.in));
  const t = buildTimes(b, durMs, c);
  if (b.in && (ms < t.inEnd || !settles(b.in))) return true;
  if (b.out && ms >= t.outStart) return true;
  return Boolean(b.loop && loopAt(b.loop, t.loopMs, ms - t.inEnd) !== null);
};
/** The stretches in which it moves (ms), for drawing an MP4 a frame at a time there only. */
export const buildSpans = (b: TextBuild, durMs: number, c: UnitCounts): [number, number][] => {
  const t = buildTimes(b, durMs, c);
  const spans: [number, number][] = [];
  if (b.in && t.inEnd > 0) spans.push([0, t.inEnd]);
  if (b.loop && t.loopMs > 0) {
    const turn = t.loopMs + Math.max(0, b.loop.rest ?? 0);
    for (let n = 0, at = t.inEnd; at < durMs && (!b.loop.times || n < b.loop.times) && n < 2000; n++, at += turn) spans.push([at, Math.min(durMs, at + t.loopMs)]);
  }
  if (b.out && t.outStart < durMs) spans.push([Math.max(0, t.outStart), durMs]);
  spans.sort((p, q) => p[0] - q[0]);
  const out: [number, number][] = [];
  for (const s of spans) {
    const last = out[out.length - 1];
    if (last && s[0] <= last[1] + 0.5) last[1] = Math.max(last[1], s[1]);
    else out.push([...s]);
  }
  return out;
};

/* ---------- one letter at a moment ---------- */

type Values = Partial<Record<BuildProp, number>>;
/** What every layer makes of unit `u` at `ms`: a later layer on the same thing takes over once it starts; before the first starts, its first value holds. */
const valuesAt = (a: BuildAnim, u: number, n: number, ms: number) => {
  const plan = planOf(a, n);
  const t = ms * (a.speed && a.speed > 0 ? a.speed : 1);
  const v: Values = {};
  let pivot = a.pivot;
  let lens = a.lens;
  let color: string | undefined;
  for (const p of plan.layers) {
    const at = t - p.at[u];
    if (at < 0) continue;
    v[p.layer.prop] = p.from[u] + (p.to[u] - p.from[u]) * easeAt(p.layer.ease, p.layer.ms > 0 ? at / p.layer.ms : 1);
    if (p.layer.pivot) pivot = p.layer.pivot;
    if (p.layer.lens) lens = p.layer.lens;
    if (p.layer.prop === 'tint') color = p.layer.color;
  }
  for (const p of plan.layers)
    if (v[p.layer.prop] === undefined) {
      v[p.layer.prop] = p.from[u];
      if (p.layer.prop === 'tint') color = p.layer.color;
    }
  return { v, pivot, lens, color: color ?? TINT_COLOUR };
};

/** Where a piece of text sits, for turning it about the right point: all in letter heights from the block's middle. */
export interface PieceAt {
  /** Which letter, word and line it is (or belongs to). */
  letter: number;
  word: number;
  line: number;
  /** The drawn piece (a letter, or a whole word): its middle and width. */
  x: number;
  y: number;
  w: number;
  wordX: number;
  wordW: number;
  lineX: number;
  lineW: number;
  /** The whole block. */
  blockW: number;
  blockH: number;
}
/** How a piece is drawn: moved by dx, dy (letter heights), its shape changed by `m` (a canvas transform's a, b, c, d) about its own middle. */
export interface BuiltPose {
  alpha: number;
  dx: number;
  dy: number;
  m?: [number, number, number, number];
  blur: number;
  glow: number;
  tint?: { color: string; share: number };
  /** How much of its outline is drawn (then filled in); absent: all of it. */
  draw?: number;
}
const LINE = 1.2;
const RAD = Math.PI / 180;
const GEOMETRY: BuildProp[] = ['x', 'y', 'z', 'scale', 'scaleX', 'scaleY', 'turn', 'tiltX', 'tiltY', 'skewX', 'skewY'];

/** Where each point of a unit lands: grown, slanted and turned about its pivot, moved, then seen by the camera. */
const projector = (v: Values, pivot: BuildPivot | undefined, lens: number | undefined, cx: number, cy: number, w: number, h: number) => {
  const [px, py, pz = 0] = pivot ?? [0.5, 0.5];
  const ox = cx + (px - 0.5) * w;
  const oy = cy + (py - 0.5) * h;
  const kx = (v.scale ?? 1) * (v.scaleX ?? 1);
  const ky = (v.scale ?? 1) * (v.scaleY ?? 1);
  // A slant of a right angle would be endlessly long.
  const lean = (deg: number) => Math.min(8, Math.max(-8, Math.tan(deg * RAD)));
  const sx = lean(v.skewX ?? 0);
  const sy = lean(v.skewY ?? 0);
  const [ca, sa] = [Math.cos((v.turn ?? 0) * RAD), Math.sin((v.turn ?? 0) * RAD)];
  const [cb, sb] = [Math.cos((v.tiltX ?? 0) * RAD), Math.sin((v.tiltX ?? 0) * RAD)];
  const [cc, sc] = [Math.cos((v.tiltY ?? 0) * RAD), Math.sin((v.tiltY ?? 0) * RAD)];
  return (x: number, y: number): [number, number] => {
    const x0 = x - ox;
    const y0 = y - oy + sy * x0;
    const x1 = (x0 + sx * y0) * kx;
    const y1 = y0 * ky;
    const z1 = -pz;
    // Round (Y), over (X), then flat (Z).
    const x2 = x1 * cc + z1 * sc;
    const z2 = -x1 * sc + z1 * cc;
    const y3 = y1 * cb - z2 * sb;
    const z3 = y1 * sb + z2 * cb;
    const X = ox + (v.x ?? 0) + x2 * ca - y3 * sa;
    const Y = oy + (v.y ?? 0) + x2 * sa + y3 * ca;
    if (!lens) return [X, Y];
    // Right at the camera it would be endlessly big: it stops at 12 times.
    const k = lens / Math.max(lens / 12, lens - (pz + (v.z ?? 0) + z3));
    return [X * k, Y * k];
  };
};

const unitPose = (a: BuildAnim, ms: number, c: UnitCounts, at: PieceAt, geometry: boolean): BuiltPose => {
  const n = countFor(a, c);
  const u = Math.min(n - 1, Math.max(0, a.by === 'letters' ? at.letter : a.by === 'words' ? at.word : a.by === 'lines' ? at.line : 0));
  const { v, pivot, lens, color } = valuesAt(a, u, n, ms);
  const out: BuiltPose = { alpha: Math.min(1, Math.max(0, v.opacity ?? 1)), dx: 0, dy: 0, blur: Math.max(0, v.blur ?? 0), glow: Math.max(0, v.glow ?? 0) };
  if (v.tint) out.tint = { color, share: Math.min(1, Math.max(0, v.tint)) };
  if (v.draw !== undefined && v.draw < 1) out.draw = Math.max(0, v.draw);
  if (!geometry || !GEOMETRY.some((p) => v[p] !== undefined && Math.abs(v[p]! - buildProp(p).rest) > 1e-5)) return out;
  const [cx, cy, w, h] =
    a.by === 'letters' ? [at.x, at.y, at.w, LINE] : a.by === 'words' ? [at.wordX, at.y, at.wordW, LINE] : a.by === 'lines' ? [at.lineX, at.y, at.lineW, LINE] : [0, 0, at.blockW, at.blockH];
  const P = projector(v, pivot, lens, cx, cy, w, h);
  // The piece's own part of that: where its middle lands and how its sides lie (exact but for a hair's trapezium).
  const hw = Math.max(0.05, at.w / 2);
  const hh = a.by === 'whole' && at.w >= at.blockW - 1e-6 ? Math.max(0.05, at.blockH / 2) : 0.5;
  const [mx, my] = P(at.x, at.y);
  const [lx, ly] = P(at.x - hw, at.y);
  const [rx, ry] = P(at.x + hw, at.y);
  const [tx, ty] = P(at.x, at.y - hh);
  const [bx, by] = P(at.x, at.y + hh);
  out.dx = mx - at.x;
  out.dy = my - at.y;
  out.m = [(rx - lx) / (2 * hw), (ry - ly) / (2 * hw), (bx - tx) / (2 * hh), (by - ty) / (2 * hh)];
  return out;
};

const over = (a: BuiltPose, b: BuiltPose): BuiltPose => ({
  alpha: a.alpha * b.alpha,
  dx: a.dx + b.dx,
  dy: a.dy + b.dy,
  ...(a.m || b.m ? { m: matMul(b.m, a.m) } : {}),
  blur: a.blur + b.blur,
  glow: a.glow + b.glow,
  ...(b.tint || a.tint ? { tint: b.tint ?? a.tint } : {}),
  ...(a.draw !== undefined || b.draw !== undefined ? { draw: Math.min(a.draw ?? 1, b.draw ?? 1) } : {}),
});
type Mat = [number, number, number, number];
/** One shape change after another (`p` on top of `q`), as canvas transforms. */
export const matMul = (p: Mat | undefined, q: Mat | undefined): Mat | undefined =>
  !p ? q : !q ? p : [p[0] * q[0] + p[2] * q[1], p[1] * q[0] + p[3] * q[1], p[0] * q[2] + p[2] * q[3], p[1] * q[2] + p[3] * q[3]];
const STILL: BuiltPose = { alpha: 1, dx: 0, dy: 0, blur: 0, glow: 0 };

/** The parts running at `ms`, each with how far into it, ms as it is made (`ms` absent: shown still, once it is in). */
const running = (b: TextBuild, ms: number | undefined, durMs: number, c: UnitCounts): [BuildAnim, number][] => {
  const t = buildTimes(b, durMs, c);
  const now = ms ?? t.inEnd;
  const out: [BuildAnim, number][] = [];
  if (b.loop && ms !== undefined) {
    const at = loopAt(b.loop, t.loopMs, now - t.inEnd);
    if (at !== null) out.push([b.loop, at]);
  }
  if (b.in && (now < t.inEnd || !settles(b.in))) out.push([b.in, Math.min(now, t.inEnd) / t.squeeze]);
  if (b.out && ms !== undefined && now >= t.outStart) out.push([b.out, (now - t.outStart) / t.squeeze]);
  return out;
};

/** How a piece of the text is drawn at `ms`, from the parts that move letters, words or lines (`whole` false) or the whole block (`whole` true). */
export const buildPose = (b: TextBuild, ms: number | undefined, durMs: number, c: UnitCounts, at: PieceAt, whole: boolean, geometry = true): BuiltPose => {
  let pose = STILL;
  for (const [a, t] of running(b, ms, durMs, c)) if ((a.by === 'whole') === whole) pose = over(pose, unitPose(a, t, c, at, geometry));
  return pose;
};

/** Does the whole block turn in depth now? Then it is drawn flat and laid down in perspective by this; else null. Letter heights from the block's middle. */
export const buildWholeView = (b: TextBuild, ms: number | undefined, durMs: number, c: UnitCounts, blockW: number, blockH: number): ((x: number, y: number) => [number, number]) | null => {
  const views: ((x: number, y: number) => [number, number])[] = [];
  let deep = false;
  for (const [a, t] of running(b, ms, durMs, c)) {
    if (a.by !== 'whole') continue;
    const { v, pivot, lens } = valuesAt(a, 0, 1, t);
    if (lens && (Math.abs(v.tiltX ?? 0) > 0.01 || Math.abs(v.tiltY ?? 0) > 0.01)) deep = true;
    views.push(projector(v, pivot, lens, 0, 0, blockW, blockH));
  }
  return deep ? (x, y) => views.reduce<[number, number]>((p, f) => f(p[0], p[1]), [x, y]) : null;
};

/** Every part as one block: for a ready-made title, which is drawn whole. */
export const wholeBuild = (() => {
  const known = new WeakMap<TextBuild, TextBuild>();
  return (b: TextBuild): TextBuild => {
    let w = known.get(b);
    if (!w) {
      w = {};
      for (const p of BUILD_PARTS) if (b[p]) w[p] = { ...b[p]!, by: 'whole' };
      known.set(b, w);
    }
    return w;
  };
})();

/* ---------- made safe ---------- */

const num = (v: unknown, lo: number, hi: number): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : undefined);
const ORDERS: BuildOrder[] = ['start', 'end', 'center', 'edges', 'random'];
const BYS: BuildBy[] = ['letters', 'words', 'lines', 'whole'];
const cleanValue = (raw: unknown, def: BuildPropDef): BuildValue | undefined => {
  const [lo, hi] = buildLimits(def.id);
  if (Array.isArray(raw)) {
    const a = num(raw[0], lo, hi);
    const b = num(raw[1], lo, hi);
    return a === undefined || b === undefined ? undefined : a === b ? a : [a, b];
  }
  return num(raw, lo, hi);
};
const cleanPivot = (raw: unknown): BuildPivot | undefined => {
  if (!Array.isArray(raw)) return undefined;
  const x = num(raw[0], -1, 2);
  const y = num(raw[1], -1, 2);
  const z = num(raw[2], -10, 10);
  return x === undefined || y === undefined ? undefined : z ? [x, y, z] : [x, y];
};
const cleanEase = (raw: unknown): BuildEase | undefined => {
  if (Array.isArray(raw)) {
    const n = [num(raw[0], 0, 1), num(raw[1], -3, 4), num(raw[2], 0, 1), num(raw[3], -3, 4)];
    return raw.length === 4 && n.every((v) => v !== undefined) ? (n as unknown as Bezier) : undefined;
  }
  const p = typeof raw === 'string' ? easeParts(raw) : null;
  return p ? (p.kind === 'linear' ? 'linear' : `${p.kind}.${p.way}`) : undefined;
};
/** Leaves out what is not set, so a saved project holds only what was chosen. */
const kept = <T extends object>(o: T): T => {
  for (const k of Object.keys(o) as (keyof T)[]) if (o[k] === undefined) delete o[k];
  return o;
};
/** One animation from a file, an AI app or an old project: every number in range, layers it cannot draw left out; undefined when nothing is left. */
export const normalizeAnim = (raw: unknown, part: BuildPart): BuildAnim | undefined => {
  if (!raw || typeof raw !== 'object' || !Array.isArray((raw as BuildAnim).layers)) return undefined;
  const r = raw as Record<string, unknown>;
  const layers = (r.layers as unknown[]).slice(0, 40).flatMap((l): BuildLayer[] => {
    if (!l || typeof l !== 'object') return [];
    const o = l as Record<string, unknown>;
    const def = PROP.get(o.prop as BuildProp);
    if (!def) return [];
    const from = cleanValue(o.from, def);
    const to = cleanValue(o.to, def);
    if (from === undefined || to === undefined) return [];
    return [
      kept<BuildLayer>({
        prop: def.id,
        from,
        to,
        ms: num(o.ms, 10, 10000) ?? 500,
        delay: num(o.delay, 0, 10000) || undefined,
        ease: cleanEase(o.ease),
        gap: num(o.gap, 0, 2000),
        order: ORDERS.includes(o.order as BuildOrder) ? (o.order as BuildOrder) : undefined,
        jitter: num(o.jitter, 0, 3000) || undefined,
        pivot: cleanPivot(o.pivot),
        lens: num(o.lens, 0.5, 60),
        color: def.id === 'tint' && typeof o.color === 'string' && /^#[0-9a-f]{6}$/i.test(o.color) ? o.color : undefined,
        off: o.off === true ? true : undefined,
      }),
    ];
  });
  if (!layers.length) return undefined;
  const order = ORDERS.includes(r.order as BuildOrder) && r.order !== 'start' ? (r.order as BuildOrder) : undefined;
  const speed = num(r.speed, 0.1, 10);
  return kept<BuildAnim>({
    layers,
    by: BYS.includes(r.by as BuildBy) ? (r.by as BuildBy) : 'letters',
    gap: num(r.gap, 0, 2000) ?? 30,
    order,
    pivot: cleanPivot(r.pivot),
    lens: num(r.lens, 0.5, 60),
    speed: speed === 1 ? undefined : speed,
    seed: Number.isInteger(r.seed) && r.seed !== 1 ? (r.seed as number) : undefined,
    preset: typeof r.preset === 'string' && r.preset.length <= 80 ? r.preset : undefined,
    ...(part === 'loop' ? { times: num(r.times, 1, 99) ? Math.round(num(r.times, 1, 99)!) : undefined, rest: num(r.rest, 0, 20000) || undefined } : {}),
  });
};
export const normalizeBuild = (raw: unknown): TextBuild | undefined => {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: TextBuild = {};
  for (const p of BUILD_PARTS) {
    const a = normalizeAnim((raw as Record<string, unknown>)[p], p);
    if (a) out[p] = a;
  }
  return Object.keys(out).length ? out : undefined;
};

/* ---------- starting one, and setting it all at once ---------- */

/** A new layer of `prop` for a part: from (or, going, to) somewhere else, to (or from) where it sits. */
export const newLayer = (prop: BuildProp, part: BuildPart, ms = 500): BuildLayer => {
  const def = buildProp(prop);
  return kept<BuildLayer>({
    prop,
    from: part === 'in' ? def.start : def.rest,
    to: part === 'in' ? def.rest : def.start,
    ms,
    ease: part === 'out' ? 'cubic.in' : part === 'in' ? 'cubic.out' : 'sine.inOut',
    color: prop === 'tint' ? TINT_COLOUR : undefined,
  });
};
/** What Build your own starts with: letters fading and rising in, falling away, or a small swell. */
export const starterAnim = (part: BuildPart): BuildAnim =>
  part === 'loop'
    ? {
        by: 'letters',
        gap: 40,
        rest: 600,
        layers: [
          { prop: 'scale', from: 1, to: 1.2, ms: 250, ease: 'sine.inOut' },
          { prop: 'scale', from: 1.2, to: 1, ms: 300, delay: 250, ease: 'sine.inOut' },
        ],
      }
    : { by: 'letters', gap: 30, layers: [newLayer('opacity', part), newLayer('y', part)] };

/** The quick settings every ready animation takes (speed, letter gap, order, curves, another way out), put on a whole build. */
export const tuneBuild = (
  b: TextBuild,
  s: { speed: number; out: 'preset' | 'none' | 'fade' | 'slide' | 'zoom'; outMs: number; stepMs?: number; order?: 'ltr' | 'rtl' | 'center' | 'random'; easeIn?: Bezier; easeOut?: Bezier }
): TextBuild => {
  const order = s.order && ({ ltr: 'start', rtl: 'end', center: 'center', random: 'random' } as const)[s.order];
  const set = (a: BuildAnim, ease?: Bezier): BuildAnim => ({
    ...a,
    speed: (a.speed ?? 1) * (s.speed > 0 ? s.speed : 1),
    // The gap is set in real time, whatever the speed.
    ...(s.stepMs !== undefined ? { gap: s.stepMs * (a.speed ?? 1) * (s.speed > 0 ? s.speed : 1) } : {}),
    ...(order ? { order } : {}),
    layers: a.layers.map((l) => ({ ...l, ...(ease ? { ease } : {}), ...(s.stepMs !== undefined ? { gap: undefined } : {}), ...(order ? { order: undefined } : {}) })),
  });
  const out: TextBuild = {};
  if (b.in) out.in = set(b.in, s.easeIn);
  if (b.loop) out.loop = set(b.loop, s.easeIn);
  if (s.out === 'preset') {
    if (b.out) out.out = set(b.out, s.easeOut);
  } else if (s.out !== 'none') {
    const ease = s.easeOut ?? EASE.in;
    out.out = {
      by: 'whole',
      gap: 0,
      layers: [
        { prop: 'opacity', from: 1, to: 0, ms: s.outMs, ease },
        ...(s.out === 'slide' ? [{ prop: 'y', from: 0, to: 0.8, ms: s.outMs, ease } as BuildLayer] : []),
        ...(s.out === 'zoom' ? [{ prop: 'scale', from: 1, to: 1.3, ms: s.outMs, ease } as BuildLayer] : []),
      ],
    };
  }
  return out;
};

/** One colour (#rrggbb) on the way to another: 0 the first, 1 the second. */
export const mixColor = (from: string, to: string, share: number): string => {
  const hex = /^#[0-9a-f]{6}$/i;
  if (!hex.test(from) || !hex.test(to)) return from;
  return `#${[1, 3, 5].map((i) => Math.round(parseInt(from.slice(i, i + 2), 16) * (1 - share) + parseInt(to.slice(i, i + 2), 16) * share).toString(16).padStart(2, '0')).join('')}`;
};

/** What it does, in a few words: "Letters · opacity, blur, size". */
export const buildSays = (a: BuildAnim): string => {
  const by = { letters: 'Letters', words: 'Words', lines: 'Lines', whole: 'Whole text' }[a.by];
  return `${by} · ${[...new Set(a.layers.filter((l) => !l.off).map((l) => buildProp(l.prop).label.toLowerCase()))].join(', ')}`;
};
