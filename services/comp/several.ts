/**
 * Changes to several layers at once: one after another, all quicker or
 * slower, and one layer's motion given to the rest with each staying in its
 * own place.
 */
import type { Comp, Expr, Key, Keyed, Layer, Prop, Vec } from './model.ts';
import { comesInAt } from './heard.ts';
import { isExpr, isKeyed, sortKeys } from './value.ts';

export type Order = 'first' | 'last' | 'middle' | 'mixed';
export const ORDERS: Order[] = ['first', 'last', 'middle', 'mixed'];

/** How many gaps after the first each of `n` layers comes in, by the order asked for. */
export const ranks = (n: number, order: Order): number[] => {
  const list = Array.from({ length: n }, (_, i) => i);
  if (order === 'last') return list.map((i) => n - 1 - i);
  if (order === 'middle') {
    // From the middle outwards; with an even number, the two in the middle together.
    const mid = (n - 1) / 2;
    return list.map((i) => Math.floor(Math.abs(i - mid)));
  }
  if (order === 'mixed') {
    // The same mix every time, so the look does not change under the hand.
    const key = (i: number) => (Math.imul(i + 1, 2654435761) >>> 0) % 9973;
    const by = [...list].sort((a, b) => key(a) - key(b));
    return list.map((i) => by.indexOf(i));
  }
  return list;
};

/** The layers by their ids, in the order they are named: the one they come in by. */
const picked = (comp: Comp, ids: string[]) => [...new Set(ids)].map((id) => comp.layers.find((l) => l.id === id)).filter((l): l is Layer => Boolean(l));
/** The gap and the order the layers stand in now, for the panel to show; no order when they stand in none. */
export const gapOf = (comp: Comp, ids: string[]): { gap: number; order: Order | null } => {
  const list = picked(comp, ids);
  const ins = list.map((l) => l.in ?? 0);
  const from = Math.min(...ins);
  if (list.length < 2 || ins.every((x) => Math.abs(x - from) < 1e-3)) return { gap: 0, order: 'first' };
  for (const order of ORDERS) {
    const r = ranks(list.length, order);
    const top = Math.max(...r);
    const gap = (ins[r.indexOf(top)] - from) / top;
    if (gap > 0 && ins.every((x, i) => Math.abs(x - from - r[i] * gap) < 0.02)) return { gap: Math.round(gap * 1000) / 1000, order };
  }
  return { gap: 0, order: null };
};

/** The layers (in the order named) coming in `gap` seconds after each other, the first where the earliest is now. */
export const staggered = (comp: Comp, ids: string[], gap: number, order: Order = 'first', from?: number): Layer[] => {
  const list = picked(comp, ids);
  const start = from ?? Math.min(...list.map((l) => l.in ?? 0));
  const r = ranks(list.length, order);
  const last = comp.duration - 1 / comp.fps;
  return comp.layers.map((l) => {
    const n = list.indexOf(l);
    if (n < 0) return l;
    const at = Math.min(last, Math.round((start + r[n] * gap) * 10000) / 10000);
    const { cue: _cue, ...free } = comesInAt(l, at, comp.duration);
    return free;
  });
};

/** The layers' own motion at `speed` per cent of the pace it was made at, from where each comes in. */
export const paced = (comp: Comp, ids: string[], speed: number): Layer[] => {
  const list = picked(comp, ids);
  const stretch = Math.round((100 / Math.max(5, Math.min(2000, speed))) * 10000) / 10000;
  return comp.layers.map((l) => {
    if (!list.includes(l)) return l;
    const from = l.in ?? 0;
    const own = (from - (l.start ?? 0)) / (l.stretch || 1);
    const { stretch: _s, ...rest } = l;
    return { ...rest, start: Math.round((from - own * stretch) * 10000) / 10000, ...(stretch === 1 ? {} : { stretch }) };
  });
};
export const paceOf = (l: Layer) => Math.round(100 / (l.stretch || 1));

// ---- One layer's motion for the others ------------------------------------------

/**
 * Where a moving setting rests: the value it stands at longest, which is the
 * look of the layer once it has come in and before it goes.
 */
const restOf = (keys: Key<unknown>[], from: number, to: number): unknown => {
  const k = sortKeys(keys);
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const stands: [number, unknown][] = [[k[0].t - from, k[0].v], [to - k[k.length - 1].t, k[k.length - 1].v]];
  k.slice(1).forEach((b, n) => { if (same(k[n].v, b.v) || k[n].e === 'hold') stands.push([b.t - k[n].t, k[n].v]); });
  return stands.sort((a, b) => b[0] - a[0])[0][1];
};
const MOVED = ['position', 'scale', 'rotation', 'rotationX', 'rotationY', 'opacity', 'skew'] as const;
const mapBoth = (v: unknown, a: unknown, b: unknown, f: (v: number, a: number, b: number) => number): unknown =>
  Array.isArray(v) ? v.map((x, d) => f(Number(x), Number((a as Vec)?.[d] ?? 0), Number((b as Vec)?.[d] ?? (a as Vec)?.[d] ?? 0))) : typeof v === 'number' ? f(v, Number(a) || 0, Number(b) || 0) : v;

/** `from`'s motion on each of the others: the same keys and moves about each one's own place, size and turn. */
export const withMotionOf = (comp: Comp, fromId: string, ids: string[]): Layer[] => {
  const src = comp.layers.find((l) => l.id === fromId);
  if (!src) throw new Error(`No layer "${fromId}".`);
  const span = (l: Layer): [number, number] => [0, (l.out ?? comp.duration) - (l.start ?? 0)].map((x) => x / (l.stretch || 1)) as [number, number];
  const start = { position: [comp.w / 2, comp.h / 2], scale: [100, 100], opacity: 100 } as Record<string, unknown>;
  return comp.layers.map((l) => {
    if (l.id === src.id || !ids.includes(l.id) || l.locked) return l;
    const next: Layer = structuredClone(l);
    for (const name of MOVED) {
      const p = src.transform?.[name] as Prop<unknown> | undefined;
      const own = l.transform?.[name] as Prop<unknown> | undefined;
      const mine = isKeyed(own) ? restOf(own.k, ...span(l)) : isExpr(own) ? own.v ?? start[name] ?? 0 : own ?? start[name] ?? 0;
      if (isKeyed(p)) {
        const theirs = restOf(p.k, ...span(src));
        // A size is multiplied, a place and a turn moved, and seen is seen: opacity goes as it is.
        const keys = p.k.map((k) => ({ ...k, v: name === 'opacity' ? k.v : name === 'scale' ? mapBoth(k.v, theirs, mine, (v, a, b) => (a ? (v * b) / a : v)) : mapBoth(k.v, theirs, mine, (v, a, b) => v - a + b) }));
        (next.transform ??= {})[name] = { ...structuredClone(p as Keyed<unknown>), k: keys } as never;
      } else if (isExpr(p)) (next.transform ??= {})[name] = { ...structuredClone(p as Expr<unknown>), v: name === 'opacity' ? p.v ?? mine : mine } as never;
      // What moved before and does not in the one copied stands still where it rested.
      else if (isKeyed(own) || isExpr(own)) (next.transform ??= {})[name] = mine as never;
    }
    if (src.text?.animators && next.text) next.text.animators = structuredClone(src.text.animators);
    else if (next.text && src.text) delete next.text.animators;
    const moving = (src.effects ?? []).filter((e) => Object.values(e.p ?? {}).some((v) => isKeyed(v as Prop<unknown>) || isExpr(v as Prop<unknown>)));
    if (moving.length) next.effects = [...(next.effects ?? []).filter((e) => !moving.some((m) => m.type === e.type && m.name === e.name)), ...structuredClone(moving)];
    for (const name of ['orient', 'orientAngle', 'moves', 'motionBlur', 'stretch'] as const) {
      if (src[name] === undefined) delete next[name];
      else (next as unknown as Record<string, unknown>)[name] = structuredClone(src[name]);
    }
    if ((next.stretch || 1) !== (l.stretch || 1)) {
      // The new pace counts from where it comes in, as the one copied does from its own.
      const own = ((src.in ?? 0) - (src.start ?? 0)) / (src.stretch || 1);
      next.start = Math.round(((l.in ?? 0) - own * (next.stretch || 1)) * 10000) / 10000;
    } else if ((l.start ?? 0) - (l.in ?? 0) !== (src.start ?? 0) - (src.in ?? 0)) next.start = Math.round(((l.in ?? 0) + (src.start ?? 0) - (src.in ?? 0)) * 10000) / 10000;
    return next;
  });
};
/** Whether a layer has motion of its own to give. */
export const hasMotion = (l: Layer): boolean =>
  MOVED.some((n) => { const p = l.transform?.[n] as Prop<unknown> | undefined; return isExpr(p) || (isKeyed(p) && p.k.length > 1); }) || Boolean(l.text?.animators?.length) || Boolean(l.moves);
