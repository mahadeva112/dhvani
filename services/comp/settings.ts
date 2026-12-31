/**
 * Which of a comp's settings the Inspector shows (comp.controls), picked by
 * itself: its wordings, its fonts and its colours, each once however many
 * layers share it. By hand and by AI apps the list is then changed as any
 * other part of the comp (the ops `settings` and `setting`).
 */
import type { Comp, CompControl, ControlTarget, Key, Layer, Prop, ShapeItem } from './model.ts';
import { layerOf } from './controls.ts';
import { isExpr, isKeyed } from './value.ts';

type Bag = Record<string, unknown>;
const HEX = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i;
/** A property that stands at one value all along; undefined when it changes or an expression makes it. */
const steady = (v: unknown): unknown => {
  if (isExpr(v as Prop<unknown>)) return undefined;
  if (!isKeyed(v as Prop<unknown>)) return v;
  const keys = (v as { k: Key<unknown>[] }).k;
  return keys.length && keys.every((k) => k.v === keys[0].v) ? keys[0].v : undefined;
};
/** A layer's name when somebody gave it one: not "Text 2", nor the words it says. */
const ownName = (l: Layer): string => {
  const name = l.name?.trim() ?? '';
  const says = typeof l.text?.text === 'string' ? l.text.text.trim() : '';
  return !name || name === l.id || name === says || /^(text|words?|title|layer|shape|solid|rectangle|ellipse|star|line|null|box)?[\s_-]*\d*( copy)*$/i.test(name) ? '' : name[0].toUpperCase() + name.slice(1);
};
const LINES = ['Words', 'Second line', 'Third line'];
/** More than these are not few any more. */
const MOST = { text: 8, font: 3, color: 8 };

/** The layers a comp draws: its own, then those of the comps nested in it. */
const drawn = (comp: Comp): { asset?: string; l: Layer }[] => {
  const out: { asset?: string; l: Layer }[] = [];
  const seen = new Set<string>();
  const walk = (layers: Layer[], asset?: string) => {
    for (const l of layers) {
      // A hidden one is not seen, but for one that another is seen through.
      if (l.hidden && !layers.some((x) => x.matte?.layer === l.id)) continue;
      out.push({ ...(asset ? { asset } : {}), l });
      const inner = l.precomp?.comp;
      if (inner && !seen.has(inner) && comp.assets?.[inner]) {
        seen.add(inner);
        walk(comp.assets[inner].layers, inner);
      }
    }
  };
  walk(comp.layers);
  return out;
};

/** Every colour of a layer that stands still: where it is, and what it is of. */
const coloursOf = (l: Layer): { path: string; value: string; of: string }[] => {
  const out: { path: string; value: string; of: string }[] = [];
  const add = (path: string, v: unknown, of: string) => {
    const value = steady(v);
    // One that is quite see-through colours nothing.
    if (typeof value === 'string' && HEX.test(value) && !/^#[0-9a-f]{6}0[0-9a-f]$/i.test(value)) out.push({ path, value: value.toLowerCase(), of });
  };
  if (l.text) {
    add('text.fill', l.text.fill, '');
    if (l.text.stroke !== undefined && (typeof l.text.strokeWidth !== 'number' || l.text.strokeWidth > 0)) add('text.stroke', l.text.stroke, 'outline');
  }
  if (l.solid) add('solid.color', l.solid.color, '');
  const walk = (items: ShapeItem[], base: string) =>
    items.forEach((item, n) => {
      const at = `${base}.${n}`;
      if (item.ty === 'group') walk(item.items ?? [], `${at}.items`);
      else if (item.ty === 'fill') add(`${at}.color`, item.color, '');
      else if (item.ty === 'stroke') add(`${at}.color`, item.color, 'line');
      else if ((item.ty === 'gfill' || item.ty === 'gstroke') && Array.isArray(item.stops)) {
        // Told apart by where in the run of colours each is.
        const last = item.stops.length - 1;
        item.stops.forEach((s, k) => add(`${at}.stops.${k}.1`, s[1], !last ? '' : k === 0 ? 'start' : k === last ? 'end' : last === 2 ? 'middle' : `middle ${k}`));
      }
    });
  walk(l.shapes ?? [], 'shapes');
  if (l.threeD && l.sideColor) add('sideColor', l.sideColor, 'side');
  // A glow's colour is part of the look; a black shadow's is not.
  (l.effects ?? []).forEach((e, n) => {
    for (const [name, v] of Object.entries((e.p ?? {}) as Bag)) if (typeof steady(v) === 'string' && !/^#0{6}/.test(String(steady(v)))) add(`effects.${n}.p.${name}`, v, /shadow/i.test(e.type) ? 'shadow' : e.type === 'glow' ? 'glow' : 'effect');
  });
  return out;
};

/** The wordings, fonts and colours of a comp as settings for the Inspector. */
export const autoControls = (comp: Comp): CompControl[] => {
  const layers = drawn(comp);
  const names = new Set<string>();
  const ids = new Set<string>();
  const made = (kind: CompControl['kind'], label: string, to: ControlTarget[]): CompControl => {
    let [name, n] = [label, 2];
    while (names.has(name.toLowerCase())) name = `${label} ${n++}`;
    names.add(name.toLowerCase());
    let id = `${kind}1`;
    for (let k = 2; ids.has(id); k++) id = `${kind}${k}`;
    ids.add(id);
    return { id, label: name, kind, to };
  };
  const at = (x: { asset?: string; l: Layer }, path: string): ControlTarget => ({ ...(x.asset ? { asset: x.asset } : {}), layer: x.l.id, path });

  // The same words on several layers (an outline, a shadow, a matte) are one wording.
  const lines = new Map<string, { to: ControlTarget[]; name: string; size: number; x: number; y: number }>();
  const fonts = new Map<string, ControlTarget[]>();
  for (const x of layers) {
    const words = steady(x.l.text?.text);
    if (typeof words !== 'string' || !words.trim()) continue;
    const place = steady(x.l.transform?.position);
    const [px, py] = Array.isArray(place) ? place.map(Number) : [0, 0];
    const line = lines.get(words);
    if (line) line.to.push(at(x, 'text.text'));
    else lines.set(words, { to: [at(x, 'text.text')], name: ownName(x.l), size: Number(steady(x.l.text!.size)) || 0, x: px || 0, y: py || 0 });
    const font = steady(x.l.text?.font);
    if (typeof font === 'string') fonts.set(font, [...(fonts.get(font) ?? []), at(x, 'text.font')]);
  }
  // The biggest first, then as they are read.
  const order = [...lines.values()].sort((a, b) => (Math.abs(a.size - b.size) > 1 ? b.size - a.size : Math.abs(a.y - b.y) > 4 ? a.y - b.y : a.x - b.x)).slice(0, MOST.text);
  const wordings = order.map((line, n) => made('text', line.name || LINES[n] || `Line ${n + 1}`, line.to));
  const lineOf = (x: { asset?: string; l: Layer }) => wordings.find((c) => c.to.some((t) => t.layer === x.l.id && t.asset === x.asset))?.label;
  const typefaces = [...fonts.values()].slice(0, MOST.font).map((to) => made('font', 'Font', to));

  const colours = new Map<string, { to: ControlTarget[]; names: Set<string>; text: boolean }>();
  for (const x of layers)
    for (const { path, value, of } of coloursOf(x.l)) {
      const line = lineOf(x);
      const name = line ?? (ownName(x.l) || (x.l.solid ? 'Background' : 'Shape'));
      const had = colours.get(value);
      const text = Boolean(x.l.text) && !of;
      // Not the wording's own name: an AI app sets each by its name.
      const full = of ? `${name} ${of}` : line ? `${line} colour` : name;
      if (!had) colours.set(value, { to: [at(x, path)], names: new Set([full]), text });
      else {
        had.to.push(at(x, path));
        // Named after the words when they have it too.
        if (text && !had.text) Object.assign(had, { names: new Set([full]), text });
        else if (text === had.text) had.names.add(full);
      }
    }
  const inks = [...colours.values()].sort((a, b) => Number(b.text) - Number(a.text)).slice(0, MOST.color).map((c) => made('color', c.names.size > 1 ? (c.text ? 'Text colour' : [...c.names].slice(0, 2).join(' and ')) : [...c.names][0], c.to));
  return [...wordings, ...typefaces, ...inks];
};

/** The keys of everything in a layer, in comp seconds, each with where the next one is and whether the value changes till then. */
const movesOf = (o: unknown, toComp: (t: number) => number): { t: number; till: number; moves: boolean }[] => {
  if (!o || typeof o !== 'object') return [];
  if (isKeyed(o as Prop<unknown>)) {
    const k = [...(o as { k: Key<unknown>[] }).k].sort((a, b) => a.t - b.t);
    return k.map((x, n) => ({ t: toComp(x.t), till: toComp(k[n + 1]?.t ?? x.t), moves: n + 1 < k.length && JSON.stringify(x.v) !== JSON.stringify(k[n + 1].v) }));
  }
  return Object.entries(o as Bag).flatMap(([name, v]) => (name === 'made' || name === 'image' ? [] : movesOf(v, toComp)));
};
const living = (o: unknown): boolean => Boolean(o) && typeof o === 'object' && (isExpr(o as Prop<unknown>) || Object.entries(o as Bag).some(([name, v]) => (name === 'amount' && typeof v === 'string') || (name !== 'made' && name !== 'image' && living(v))));

/**
 * How long a comp's way in and way out are, for a clip of any length to keep
 * both at their pace. Undefined when it never stands still between them, or
 * an expression, a sound or particles move it: there is no still middle.
 */
export const autoEnds = (comp: Comp): { in: number; out: number } | undefined => {
  const middle = comp.duration / 2;
  let [first, last] = [0, comp.duration];
  let any = false;
  for (const { asset, l } of drawn(comp)) {
    if (l.particles || l.model || l.moves || l.cue || l.image?.clip || l.image?.frames?.length || living(l)) return undefined;
    // Nested, it has a clock of its own.
    if (asset || l.precomp) return undefined;
    for (const m of movesOf(l, (t) => t * (l.stretch || 1) + (l.start ?? 0))) {
      if (m.moves && m.t < middle && m.till > middle) return undefined;
      any = true;
      if (m.t <= middle) first = Math.max(first, m.t);
      else last = Math.min(last, m.t);
    }
    if (l.in && l.in > 0 && l.in <= middle) first = Math.max(first, l.in);
    if (l.out !== undefined && l.out < comp.duration && l.out > middle) last = Math.min(last, l.out);
  }
  if (!any) return undefined;
  const round = (n: number) => Math.round(n * 1000) / 1000;
  return { in: round(first), out: round(comp.duration - last) };
};

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
/** Where a property went when its layer's lists changed (a part added over it, an effect moved); null when what held it is gone. */
const pathAfter = (was: unknown, now: unknown, path: string): string | null => {
  let [o, n]: unknown[] = [was, now];
  const out: string[] = [];
  for (const key of path.split('.')) {
    let k = key;
    if (Array.isArray(o) && Array.isArray(n) && /^\d+$/.test(key) && o[Number(key)] && typeof o[Number(key)] === 'object' && !Array.isArray(o[Number(key)])) {
      const item = o[Number(key)];
      if (!same(n[Number(key)], item)) {
        const moved = n.findIndex((x) => same(x, item));
        if (moved >= 0) k = String(moved);
        else if (n.length < o.length) return null;
      }
    }
    out.push(k);
    o = (o as Bag | undefined)?.[key];
    n = (n as Bag | undefined)?.[k];
  }
  return out.join('.');
};
/** The settings after a layer (of the comp, or of one nested in it) changed from `was` to `now`: each still on what it was on. */
export const controlsAfter = (controls: CompControl[], was: Layer, now: Layer, asset?: string): CompControl[] =>
  controls.flatMap((c) => {
    if (!c.to.some((t) => t.asset === asset && t.layer === was.id)) return [c];
    const follow = <T extends ControlTarget>(list: T[]): T[] =>
      list.flatMap((t) => {
        if (t.asset !== asset || t.layer !== was.id || c.kind === 'show') return [t];
        const path = pathAfter(was, now, t.path);
        return path === null ? [] : [{ ...t, path }];
      });
    const to = follow(c.to);
    return to.length ? [{ ...c, to, ...(c.tall ? { tall: follow(c.tall) } : {}) }] : [];
  });

/** What kind of setting a property makes, by its name and value; undefined for one the Inspector has no row for. */
export const kindOf = (comp: Comp, t: ControlTarget): CompControl['kind'] | undefined => {
  if (t.path === 'hidden') return 'show';
  if (t.path === 'text.text') return 'text';
  if (t.path === 'text.font') return 'font';
  const v = t.path.split('.').reduce<unknown>((o, k) => (o as Bag | undefined)?.[k], layerOf(comp, t));
  const one = isKeyed(v as Prop<unknown>) ? (v as { k: Key<unknown>[] }).k[0]?.v : v;
  if (typeof one === 'string' && HEX.test(one)) return 'color';
  return typeof one === 'number' ? 'number' : undefined;
};
