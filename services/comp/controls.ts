/**
 * A comp's own few settings, shown in the Inspector so its words and colours
 * change without opening Motion: each names the layers and property paths it
 * sets. What a control shows is read back from the comp, so a change made in
 * Motion shows here too, and a layer taken away in Motion is passed over.
 */
import type { Comp, CompControl, ControlTarget, Layer, Prop } from './model.ts';
import { copyOf } from './model.ts';
import { readyToGrow } from './grow.ts';
import { isExpr, isKeyed } from './value.ts';

const read = (root: unknown, path: string) => path.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' && Object.hasOwn(o, k) ? (o as Record<string, unknown>)[k] : undefined), root);

/** A property's still value: its first key's when it moves, nothing when an expression makes it. */
const still = (v: unknown): unknown => (isKeyed(v as Prop<unknown>) ? (v as { k: { v: unknown }[] }).k[0]?.v : isExpr(v as Prop<unknown>) ? undefined : v);

export type ControlValue = string | number | boolean;
/** The layer a control sets, in the comp itself or in a comp nested in it. */
export const layerOf = (comp: Comp, t: Pick<ControlTarget, 'asset' | 'layer'>): Layer | undefined => (t.asset ? comp.assets?.[t.asset]?.layers : comp.layers)?.find((x) => x.id === t.layer);

/** What a control stands at now; undefined when nothing it sets is there any more. */
export const controlValue = (comp: Comp, c: CompControl): ControlValue | undefined => {
  for (const to of c.to) {
    const l = layerOf(comp, to);
    if (!l) continue;
    if (c.kind === 'show') return !l.hidden;
    const v = still(read(l, to.path));
    if (c.kind === 'size') {
      if (Array.isArray(v) && typeof v[0] === 'number') return v[0] / (c.unit ?? 1);
    } else if (c.kind === 'number') {
      if (typeof v === 'number') return v;
    } else if (typeof v === 'string') return v;
  }
  return undefined;
};

/** Words with Indian (or other non-Latin) letters: taller, with signs above and below. */
export const isTall = (words: string) => /[^\u0000-\u036f\u1e00-\u1eff\u2000-\u214f]/.test(words);

/** The comp with a control set. */
export const withControl = (comp: Comp, id: string, value: ControlValue): Comp => {
  const c = comp.controls?.find((x) => x.id === id);
  if (!c) return comp;
  // Its plates go with its words: how those were is kept before they change.
  const next: Comp = copyOf(c.kind === 'text' || c.kind === 'font' || c.to.some((t) => /^text\.(size|weight|tracking|leading)$/.test(t.path)) ? readyToGrow(comp) : comp);
  /** Where a property sits: the layer itself, or what is in it. */
  const place = (to: ControlTarget, keys: string[]) => {
    const l = layerOf(next, to);
    return (keys.length ? read(l, keys.join('.')) : l) as Record<string, unknown> | undefined;
  };
  for (const to of c.to) {
    const keys = to.path.split('.');
    const last = keys.pop()!;
    if (c.kind === 'show') {
      const l = layerOf(next, to);
      if (l && value) delete l.hidden;
      else if (l) l.hidden = true;
      continue;
    }
    const bag = place(to, keys);
    // A layer or a property taken away in Motion stays away; one an expression makes keeps it.
    if (!bag || typeof bag !== 'object' || !Object.hasOwn(bag, last) || isExpr(bag[last] as Prop<unknown>)) continue;
    const old = bag[last];
    /** A colour keeps how see-through it was made. */
    const made = (was: unknown): unknown => (c.kind === 'size' ? [Number(value) * (c.unit ?? 1), Number(value) * (c.unit ?? 1)] : c.kind === 'number' ? Number(value) : c.kind === 'color' && typeof was === 'string' && /^#[0-9a-f]{8}$/i.test(was) && /^#[0-9a-f]{6}$/i.test(String(value)) ? String(value) + was.slice(7) : value);
    if (c.kind === 'number' && !Number.isFinite(Number(value))) continue;
    bag[last] = isKeyed(old as Prop<unknown>) ? { ...(old as object), k: (old as { k: { v: unknown }[] }).k.map((k) => ({ ...k, v: made(k.v) })) } : made(old);
  }
  // A size or a place the words brought with them, not one set by hand in Motion.
  for (const { layer, path, plain, tall } of c.tall ?? []) {
    const keys = path.split('.');
    const last = keys.pop()!;
    const bag = place({ layer, path }, keys);
    if (bag && (bag[last] === plain || bag[last] === tall)) bag[last] = isTall(String(value)) ? tall : plain;
  }
  return next;
};

/** The comp's wordings, in their order: what its first and second lines say (a name and a role). */
export const wordControls = (comp: Pick<Comp, 'controls'>): CompControl[] => (comp.controls ?? []).filter((c) => c.kind === 'text');
/** The comp saying these words: its first line, its second… One left undefined stays. */
export const withWords = (comp: Comp, words: (string | undefined)[]): Comp => wordControls(comp).reduce((c, w, n) => (words[n] === undefined ? c : withControl(c, w.id, words[n]!)), comp);
/** A control by its id, or by its name as the user reads it. */
export const findControl = (comp: Pick<Comp, 'controls'>, asked: string): CompControl | undefined => {
  const same = (a: string) => a.normalize('NFC').trim().toLowerCase();
  return comp.controls?.find((c) => c.id === asked) ?? comp.controls?.find((c) => same(c.label) === same(asked));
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
