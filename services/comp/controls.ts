/**
 * A comp's own few settings, shown in the Inspector so its words and colours
 * change without opening Motion: each names the layers and property paths it
 * sets. What a control shows is read back from the comp, so a change made in
 * Motion shows here too, and a layer taken away in Motion is passed over.
 */
import type { Comp, CompControl, Prop } from './model.ts';
import { isExpr, isKeyed } from './value.ts';

const read = (root: unknown, path: string) => path.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' && Object.hasOwn(o, k) ? (o as Record<string, unknown>)[k] : undefined), root);

/** A property's still value: its first key's when it moves, nothing when an expression makes it. */
const still = (v: unknown): unknown => (isKeyed(v as Prop<unknown>) ? (v as { k: { v: unknown }[] }).k[0]?.v : isExpr(v as Prop<unknown>) ? undefined : v);

/** What a control stands at now; undefined when nothing it sets is there any more. */
export const controlValue = (comp: Comp, c: CompControl): string | number | undefined => {
  for (const { layer, path } of c.to) {
    const l = comp.layers.find((x) => x.id === layer);
    const v = l && still(read(l, path));
    if (c.kind === 'size') {
      if (Array.isArray(v) && typeof v[0] === 'number') return v[0] / (c.unit ?? 1);
    } else if (typeof v === 'string') return v;
  }
  return undefined;
};

/** Words with Indian (or other non-Latin) letters: taller, with signs above and below. */
export const isTall = (words: string) => /[^\u0000-\u036f\u1e00-\u1eff\u2000-\u214f]/.test(words);

/** The comp with a control set. */
export const withControl = (comp: Comp, id: string, value: string | number): Comp => {
  const c = comp.controls?.find((x) => x.id === id);
  if (!c) return comp;
  const next: Comp = JSON.parse(JSON.stringify(comp));
  for (const { layer, path } of c.to) {
    const keys = path.split('.');
    const last = keys.pop()!;
    const bag = read(next.layers.find((x) => x.id === layer), keys.join('.')) as Record<string, unknown> | undefined;
    // A layer or a property taken away in Motion stays away; one an expression makes keeps it.
    if (!bag || typeof bag !== 'object' || !Object.hasOwn(bag, last) || isExpr(bag[last] as Prop<unknown>)) continue;
    const v = c.kind === 'size' ? [Number(value) * (c.unit ?? 1), Number(value) * (c.unit ?? 1)] : value;
    const old = bag[last];
    bag[last] = isKeyed(old as Prop<unknown>) ? { k: (old as { k: { v: unknown }[] }).k.map((k) => ({ ...k, v })) } : v;
  }
  // A size or a place the words brought with them, not one set by hand in Motion.
  for (const { layer, path, plain, tall } of c.tall ?? []) {
    const keys = path.split('.');
    const last = keys.pop()!;
    const bag = read(next.layers.find((x) => x.id === layer), keys.join('.')) as Record<string, unknown> | undefined;
    if (bag && (bag[last] === plain || bag[last] === tall)) bag[last] = isTall(String(value)) ? tall : plain;
  }
  return next;
};

/**
 * The moment of its own time a comp shows `ms` into a clip `length` ms long.
 * One with fixed ends plays its way in at the clip's start and its way out at
 * its end however long the clip is: only the still middle is stretched. A clip
 * too short for both plays both quicker.
 */
export const heldTime = (comp: Pick<Comp, 'duration' | 'fixedEnds'>, ms: number, length?: number): number => {
  const ends = comp.fixedEnds;
  if (!ends || !length || length <= 0) return ms;
  const whole = comp.duration * 1000;
  const [first, last] = [ends.in * 1000, ends.out * 1000];
  if (Math.abs(length - whole) < 1 || first + last > whole + 1) return ms;
  const quick = Math.min(1, length / Math.max(1, first + last));
  if (ms <= first * quick) return ms / quick;
  if (ms >= length - last * quick) return whole - (length - ms) / quick;
  return Math.min(first + (ms - first * quick), whole - last);
};
