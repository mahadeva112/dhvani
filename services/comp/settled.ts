/** What sizing a motion title needs to know of a layer: how it stands once its moves are over (parts.ts, grow.ts). */
import type { Comp, Key, Layer, Prop, ShapeItem, Vec } from './model.ts';
import { isExpr, isKeyed, valueOf } from './value.ts';

/** The least per cent a shape is made: from nothing there is no way back. */
export const LEAST = 5;

/** A property when nothing of it moves any more: at the comp's middle. Undefined when an expression makes it. */
export const settled = <T>(comp: Pick<Comp, 'duration'>, l: Layer, p: Prop<T> | undefined, none: T): T | undefined => {
  if (p === undefined) return none;
  if (isExpr(p)) return undefined;
  return isKeyed(p) ? valueOf(p, (comp.duration / 2 - (l.start ?? 0)) / (l.stretch || 1)) : (p as T);
};
/** A scale given as one number is that both ways. */
export const pair = (v: Vec | number): Vec => (typeof v === 'number' ? [v, v] : v);
/** Without the dust multiplying leaves. */
export const neat = (n: number) => Math.round(n * 1000) / 1000;
/** A property with every value it has changed the same way. */
export const each = <T>(p: Prop<T> | undefined, none: T, change: (v: T) => T): Prop<T> => (isKeyed(p) ? { ...p, k: p.k.map((k: Key<T>) => ({ ...k, v: change(k.v) })) } : change(p === undefined ? none : (p as T)));

/** What a text layer says as it stands, also when an expression copies it from another line. */
export const saysOf = (l: Layer): string => {
  const p = l.text?.text as unknown;
  if (typeof p === 'string') return p;
  if (isKeyed(p as Prop<string>)) return String((p as { k: Key<string>[] }).k[0]?.v ?? '');
  return '';
};
/** The line a text layer's words are copied from by an expression. */
export const copiedFrom = (l: Layer): string | undefined => (isExpr(l.text?.text) ? /layer\(\s*["']([^"']+)["']\s*\)\.text\.sourceText/.exec((l.text!.text as { x: string }).x)?.[1] : undefined);

/** A plain ground as big as the picture is not of the title: sized with it, the video would show round it. */
export const isGround = (comp: Comp, l: Layer): boolean => {
  const covers = (w: unknown, h: unknown) => Number(w) >= comp.w * 0.98 && Number(h) >= comp.h * 0.98;
  if (l.solid) return covers(l.solid.w, l.solid.h);
  const inside = (items: ShapeItem[]): boolean => items.some((x) => (x.ty === 'group' ? inside(x.items ?? []) : x.ty === 'rect' && Array.isArray(x.size) && covers(x.size[0], x.size[1])));
  return l.type === 'shape' && inside(l.shapes ?? []);
};
