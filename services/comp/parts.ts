/**
 * What of a motion title the Inspector sizes and places without opening
 * Motion, on any comp and with nothing prepared in it: each of its lines
 * (size, font, bold, letter spacing, place, colour), each of its shapes
 * (width, height, place, how much shows, shown or not) and the size of all of
 * it. A property that moves keeps its moves: every key goes along by as much.
 * One an expression makes is left to it, and has no row.
 */
import type { Comp, Key, Layer, Prop, Vec } from './model.ts';
import { copyOf } from './model.ts';
import { makeCanvas } from './canvas.ts';
import { EFFECT_PARAMS } from './effects.ts';
import { controlValue, withControl } from './controls.ts';
import { autoControls } from './settings.ts';
import { renderComp } from './render.ts';
import { isExpr, isKeyed, valueOf } from './value.ts';

/** A layer of the comp, or of the comp `asset` nested in it. */
export interface PartAt {
  asset?: string;
  layer: string;
}
export interface TitleLine {
  /** Its first layer's. */
  id: string;
  label: string;
  /** The layers that say it: the line, and its outline or shadow when they are layers of their own. */
  at: PartAt[];
  size?: number;
  font?: string;
  bold: boolean;
  italic: boolean;
  tracking?: number;
  fill?: string;
  x?: number;
  y?: number;
}
export interface TitleShape {
  id: string;
  label: string;
  at: PartAt;
  /** Per cent of how it was drawn. */
  wide?: number;
  high?: number;
  x?: number;
  y?: number;
  opacity?: number;
  /** Undefined when another layer is seen through it: hiding it would change that one. */
  shown?: boolean;
}

/** The least per cent a shape is made: from nothing there is no way back. */
export const LEAST = 5;

/** The layer every other hangs on once all of it was sized. */
export const WHOLE = 'size-of-all';

/** A property when nothing of it moves any more: at the comp's middle. Undefined when an expression makes it. */
const settled = <T>(comp: Pick<Comp, 'duration'>, l: Layer, p: Prop<T> | undefined, none: T): T | undefined => {
  if (p === undefined) return none;
  if (isExpr(p)) return undefined;
  return isKeyed(p) ? valueOf(p, (comp.duration / 2 - (l.start ?? 0)) / (l.stretch || 1)) : (p as T);
};
/** Without the dust multiplying leaves. */
const neat = (n: number) => Math.round(n * 1000) / 1000;
/** A property with every value it has changed the same way. */
const each = <T>(p: Prop<T> | undefined, none: T, change: (v: T) => T): Prop<T> => (isKeyed(p) ? { ...p, k: p.k.map((k: Key<T>) => ({ ...k, v: change(k.v) })) } : change(p === undefined ? none : (p as T)));

const layersIn = (comp: Comp, asset?: string): Layer[] => (asset ? comp.assets?.[asset]?.layers : comp.layers) ?? [];
const boardOf = (comp: Comp, asset?: string): Pick<Comp, 'w' | 'h' | 'duration'> => (asset && comp.assets?.[asset]) || comp;
const find = (comp: Comp, at: PartAt) => layersIn(comp, at.asset).find((l) => l.id === at.layer);
const middleOf = (comp: Comp, asset?: string): Vec => {
  const b = boardOf(comp, asset);
  return [b.w / 2, b.h / 2];
};
const placeOf = (comp: Comp, l: Layer, asset?: string): Vec | undefined => settled<Vec>(boardOf(comp, asset), l, l.transform?.position, middleOf(comp, asset));

/** What a text layer says as it stands, also when an expression copies it from another line. */
const saysOf = (l: Layer): string => {
  const p = l.text?.text as unknown;
  if (typeof p === 'string') return p;
  if (isKeyed(p as Prop<string>)) return String((p as { k: Key<string>[] }).k[0]?.v ?? '');
  return '';
};
/** The line a text layer's words are copied from by an expression. */
const copiedFrom = (l: Layer): string | undefined => (isExpr(l.text?.text) ? /layer\(\s*["']([^"']+)["']\s*\)\.text\.sourceText/.exec((l.text!.text as { x: string }).x)?.[1] : undefined);

/** Its lines, as its settings name them; then the words no setting has. */
export const linesOf = (comp: Comp): TitleLine[] => {
  const controls = comp.controls?.length ? comp.controls : autoControls(comp);
  const taken = new Set<string>();
  const key = (a: PartAt) => `${a.asset ?? ''}/${a.layer}`;
  const groups: { label: string; at: PartAt[] }[] = [];
  const add = (label: string, at: PartAt[]) => {
    const fresh = at.filter((a) => find(comp, a)?.text && !taken.has(key(a)));
    // Its copies made by an expression go with it.
    for (const a of [...fresh]) {
      const from = find(comp, a)!;
      for (const l of layersIn(comp, a.asset)) {
        const of = copiedFrom(l);
        if (of !== undefined && l.id !== from.id && (of === from.id || of === from.name) && !taken.has(key({ ...a, layer: l.id }))) fresh.push({ ...a, layer: l.id });
      }
    }
    for (const a of fresh) taken.add(key(a));
    if (fresh.length) groups.push({ label, at: fresh });
  };
  for (const c of controls) if (c.kind === 'text') add(c.label, c.to.filter((t) => t.path === 'text.text').map(({ asset, layer }) => ({ ...(asset ? { asset } : {}), layer })));
  for (const [asset, layers] of [[undefined, comp.layers] as const, ...Object.entries(comp.assets ?? {}).map(([id, a]) => [id, a.layers] as const)])
    for (const l of layers) if (l.text && !l.hidden && !copiedFrom(l) && saysOf(l).trim()) add(l.name?.trim() || saysOf(l), [{ ...(asset ? { asset } : {}), layer: l.id }]);
  return groups.map(({ label, at }) => {
    const l = find(comp, at[0])!;
    const board = boardOf(comp, at[0].asset);
    const doc = l.text!;
    const place = placeOf(comp, l, at[0].asset);
    // One that changes colour as it goes keeps that.
    const fill = doc.fill ?? '#ffffff';
    return {
      id: key(at[0]),
      label,
      at,
      size: settled(board, l, doc.size, 100),
      font: doc.font ?? 'Montserrat',
      bold: (doc.weight ?? 700) >= 600,
      italic: Boolean(doc.italic),
      tracking: settled(board, l, doc.tracking, 0),
      ...(typeof fill === 'string' ? { fill } : {}),
      ...(place ? { x: place[0], y: place[1] } : {}),
    };
  });
};

/** Its shapes, plates and pictures, the front one first. Those nested in it are Motion's. */
export const shapesOf = (comp: Comp): TitleShape[] =>
  comp.layers.flatMap((l): TitleShape[] => {
    if (!(l.type === 'shape' || l.type === 'solid' || l.type === 'image') || l.threeD) return [];
    const scale = settled<Vec>(comp, l, l.transform?.scale, [100, 100]);
    const place = placeOf(comp, l);
    return [
      {
        id: l.id,
        label: l.name?.trim() || (l.type === 'image' ? 'Picture' : 'Shape'),
        at: { layer: l.id },
        // One turned round (a scale under nothing) stays so; one that is hardly there has no size to go by.
        ...(scale && Math.abs(scale[0]) >= LEAST ? { wide: Math.abs(scale[0]) } : {}),
        ...(scale && Math.abs(scale[1]) >= LEAST ? { high: Math.abs(scale[1]) } : {}),
        ...(place ? { x: place[0], y: place[1] } : {}),
        ...((shows) => (shows !== undefined && shows >= LEAST ? { opacity: shows } : {}))(settled(comp, l, l.transform?.opacity, 100)),
        ...(comp.layers.some((x) => x.matte?.layer === l.id) ? {} : { shown: !l.hidden }),
      },
    ];
  });

/** The comp with a layer's place moved by as much on every key, so its moves stay as they were. */
const moved = (comp: Comp, l: Layer, asset: string | undefined, dx: number, dy: number) => {
  if ((!dx && !dy) || isExpr(l.transform?.position)) return;
  l.transform = { ...l.transform, position: each<Vec>(l.transform?.position, middleOf(comp, asset), (v) => [neat(v[0] + dx), neat(v[1] + dy), ...v.slice(2)]) };
};

export type LinePatch = Partial<Pick<TitleLine, 'size' | 'font' | 'bold' | 'italic' | 'tracking' | 'fill' | 'x' | 'y'>>;
export const withLine = (comp: Comp, line: TitleLine, patch: LinePatch): Comp => {
  const next = copyOf(comp);
  /** On another layer of the same line, which takes it along. */
  const taken = (l: Layer, asset?: string) => {
    const [layers, seen] = [layersIn(next, asset), new Set<string>()];
    for (let up = l.parent; up && !seen.has(up); up = layers.find((x) => x.id === up)?.parent) {
      if (line.at.some((a) => a.layer === up && a.asset === asset)) return true;
      seen.add(up);
    }
    return false;
  };
  for (const at of line.at) {
    const l = find(next, at);
    if (!l?.text) continue;
    const doc = l.text;
    if (patch.size !== undefined && line.size && !isExpr(doc.size)) {
      const by = Math.max(1, patch.size) / line.size;
      doc.size = each(doc.size, 100, (v) => neat(v * by));
      // The room between its lines, when it was set by hand.
      if (doc.leading !== undefined && !isExpr(doc.leading)) doc.leading = each(doc.leading, 0, (v) => neat(v * by));
    }
    if (patch.font) doc.font = patch.font;
    if (patch.bold !== undefined) doc.weight = patch.bold ? 700 : 400;
    if (patch.italic !== undefined) doc.italic = patch.italic;
    if (patch.tracking !== undefined && line.tracking !== undefined && !isExpr(doc.tracking)) {
      const by = patch.tracking - line.tracking;
      doc.tracking = each(doc.tracking, 0, (v) => neat(v + by));
    }
    // A copy of the line in another colour (its outline, its shadow) keeps that.
    const ink = doc.fill ?? '#ffffff';
    if (patch.fill && typeof ink === 'string' && ink.slice(0, 7).toLowerCase() === line.fill?.slice(0, 7).toLowerCase()) doc.fill = patch.fill.slice(0, 7) + ink.slice(7);
    if (!taken(l, at.asset)) moved(next, l, at.asset, patch.x !== undefined && line.x !== undefined ? patch.x - line.x : 0, patch.y !== undefined && line.y !== undefined ? patch.y - line.y : 0);
  }
  return next;
};

export type ShapePatch = Partial<Pick<TitleShape, 'wide' | 'high' | 'x' | 'y' | 'opacity' | 'shown'>>;
export const withShape = (comp: Comp, shape: TitleShape, patch: ShapePatch): Comp => {
  const next = copyOf(comp);
  const l = find(next, shape.at);
  if (!l) return comp;
  const kx = patch.wide !== undefined && shape.wide ? Math.max(LEAST, patch.wide) / shape.wide : 1;
  const ky = patch.high !== undefined && shape.high ? Math.max(LEAST, patch.high) / shape.high : 1;
  if ((kx !== 1 || ky !== 1) && !isExpr(l.transform?.scale)) l.transform = { ...l.transform, scale: each<Vec>(l.transform?.scale, [100, 100], (v) => [neat(v[0] * kx), neat(v[1] * ky), ...v.slice(2)]) };
  if (patch.opacity !== undefined && shape.opacity && !isExpr(l.transform?.opacity)) {
    const by = Math.max(LEAST, patch.opacity) / shape.opacity;
    l.transform = { ...l.transform, opacity: each(l.transform?.opacity, 100, (v) => Math.min(100, neat(v * by))) };
  }
  if (patch.shown !== undefined) {
    if (patch.shown) delete l.hidden;
    else l.hidden = true;
  }
  moved(next, l, undefined, patch.x !== undefined && shape.x !== undefined ? patch.x - shape.x : 0, patch.y !== undefined && shape.y !== undefined ? patch.y - shape.y : 0);
  return next;
};

/** A plain ground as big as the picture is not of the title: sized with it, the video would show round it. */
const isGround = (comp: Comp, l: Layer): boolean => {
  const covers = (w: unknown, h: unknown) => Number(w) >= comp.w * 0.98 && Number(h) >= comp.h * 0.98;
  if (l.solid) return covers(l.solid.w, l.solid.h);
  return l.type === 'shape' && Boolean(l.shapes?.some((x) => x.ty === 'rect' && Array.isArray(x.size) && covers(x.size[0], x.size[1])));
};
const feet = new WeakMap<Comp, Vec>();
/** Where all of it is sized about: the side or corner of the picture it stands at, so a name low on the left stays there. */
export const footOf = (comp: Comp): Vec => {
  const had = feet.get(comp);
  if (had) return had;
  const found = lookForFoot(comp);
  feet.set(comp, found);
  return found;
};
const lookForFoot = (comp: Comp): Vec => {
  const [w, h] = [320, Math.max(1, Math.round((320 * comp.h) / comp.w))];
  const pic = makeCanvas(w, h);
  if (!pic) return [comp.w / 2, comp.h / 2];
  renderComp(pic.ctx, { ...comp, bg: undefined, layers: comp.layers.map((l) => (isGround(comp, l) ? { ...l, hidden: true } : l)) }, comp.duration / 2, w, h);
  const { data } = pic.ctx.getImageData(0, 0, w, h);
  let [x0, y0, x1, y1] = [w, h, -1, -1];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (data[(y * w + x) * 4 + 3] > 24) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x + 1);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y + 1);
      }
  return x1 < 0 ? [comp.w / 2, comp.h / 2] : footIn([x0 / w, y0 / h, x1 / w, y1 / h]).map((v, n) => v * (n ? comp.h : comp.w));
};
/** The point of a box (shares of the picture) that stays: its own edge nearest the picture's, or its middle when it stands in the middle. */
export const footIn = ([x0, y0, x1, y1]: [number, number, number, number]): Vec => {
  const one = (a: number, b: number) => {
    const mid = (a + b) / 2;
    return mid < 0.42 ? a : mid > 0.58 ? b : mid;
  };
  return [one(x0, x1), one(y0, y1)];
};

/** An expression in it reads places on the picture: moved and sized by a parent too, it would go twice as far. */
const readsPicture = (o: unknown): boolean =>
  Boolean(o) &&
  typeof o === 'object' &&
  (isExpr(o as Prop<unknown>) && /\b(toComp|fromComp|toWorld|fromWorld)\w*\s*\(/.test((o as { x: string }).x)
    ? true
    : Array.isArray(o)
      ? typeof o[0] === 'object' && o.some(readsPicture)
      : Object.entries(o as object).some(([name, v]) => name !== 'image' && name !== 'made' && readsPicture(v)));
/** What an effect measures in pixels of the picture, and the places it takes on it: they are drawn after the layer is sized. */
const FX_LENGTHS: Record<string, string[]> = { gaussianBlur: ['blurriness'], directionalBlur: ['length'], glow: ['radius'], cinemaGlow: ['size'], dropShadow: ['distance', 'softness'], stroke: ['size'], chromaticAberration: ['amount'], turbulentDisplace: ['amount', 'size'], venetianBlinds: ['width'] };
const FX_PLACES: Record<string, string[]> = { gradientRamp: ['start', 'end'], radialBlur: ['center'], radialWipe: ['center'] };

const sizable = new WeakMap<Comp, boolean>();
/** Whether all of it can hang on one layer: not in 3D, with a camera, pinned to the picture, or placed by it. */
const canHang = (comp: Comp): boolean => {
  const had = sizable.get(comp);
  if (had !== undefined) return had;
  const can = !comp.layers.some((l) => l.threeD || l.type === 'camera' || l.type === 'model' || l.pin) && (comp.layers.length < 500 || comp.layers.some((l) => l.id === WHOLE)) && !readsPicture(comp.layers);
  sizable.set(comp, can);
  return can;
};

/** How big all of it is, 1 as made; undefined when it is not to be sized so, or has a size setting of its own. */
export const wholeSize = (comp: Comp): number | undefined => {
  if (comp.controls?.some((c) => c.kind === 'size') || !canHang(comp)) return undefined;
  const whole = comp.layers.find((l) => l.id === WHOLE);
  if (!whole) return 1;
  const s = settled<Vec>(comp, whole, whole.transform?.scale, [100, 100]);
  return s && s[0] > 0 ? s[0] / 100 : undefined;
};
export const withWholeSize = (comp: Comp, size: number, foot?: Vec): Comp => {
  const was = wholeSize(comp);
  if (was === undefined || !Number.isFinite(size)) return comp;
  const next = copyOf(comp);
  let whole = next.layers.find((l) => l.id === WHOLE);
  if (!whole) {
    const at = foot ?? footOf(comp);
    whole = { id: WHOLE, name: 'Size of all', type: 'null', transform: { anchor: at, position: at, scale: [100, 100] } };
    next.layers.push(whole);
  }
  const at = settled<Vec>(next, whole, whole.transform?.position, middleOf(next)) ?? middleOf(next);
  const ids = new Set(next.layers.map((l) => l.id));
  for (const l of next.layers) {
    // What hangs on another layer goes with that one; a grade over the whole picture, or its ground, is not the title's.
    if (l.id === WHOLE || (l.parent && ids.has(l.parent)) || (l.type === 'adjustment' && !l.masks?.length) || isGround(next, l)) continue;
    // Put in after it was sized: it stays as it looks now, and goes along from here.
    if (was !== 1) {
      if (isExpr(l.transform?.position) || isExpr(l.transform?.scale)) continue;
      l.transform = {
        ...l.transform,
        position: each<Vec>(l.transform?.position, middleOf(next), (v) => [neat(at[0] + (v[0] - at[0]) / was), neat(at[1] + (v[1] - at[1]) / was), ...v.slice(2)]),
        scale: each<Vec>(l.transform?.scale, [100, 100], (v) => [neat(v[0] / was), neat(v[1] / was), ...v.slice(2)]),
      };
    }
    l.parent = WHOLE;
  }
  const pct = neat(Math.max(1, size * 100));
  const by = pct / 100 / was;
  whole.transform = { ...whole.transform, scale: [pct, pct] };
  if (by !== 1) {
    const hangs = (l: Layer, deep = 0): boolean => l.parent === WHOLE || Boolean(l.parent && deep < 50 && next.layers.some((x) => x.id === l.parent && hangs(x, deep + 1)));
    for (const l of next.layers)
      if (l.effects?.length && hangs(l))
        for (const e of l.effects) {
          const p = (e.p ?? {}) as Record<string, unknown>;
          const def = EFFECT_PARAMS[e.type] ?? {};
          for (const k of FX_LENGTHS[e.type] ?? []) if (!isExpr(p[k] as Prop<number>)) p[k] = each<number>(p[k] as Prop<number>, Number(def[k]), (v) => neat(v * by));
          for (const k of FX_PLACES[e.type] ?? []) if (!isExpr(p[k] as Prop<Vec>)) p[k] = each<Vec>(p[k] as Prop<Vec>, def[k] as Vec, (v) => [neat(at[0] + (v[0] - at[0]) * by), neat(at[1] + (v[1] - at[1]) * by), ...v.slice(2)]);
          e.p = p as typeof e.p;
        }
  }
  return next;
};

/** The size a corner of it on the picture drags: its own size setting's, or that of all of it; undefined when it has neither. */
export const dragSize = (comp: Comp): number | undefined => {
  const own = comp.controls?.find((c) => c.kind === 'size');
  const v = own && controlValue(comp, own);
  return typeof v === 'number' ? v : wholeSize(comp);
};
export const withDragSize = (comp: Comp, size: number, foot?: Vec): Comp => {
  const own = comp.controls?.find((c) => c.kind === 'size');
  const to = Math.round(Math.min(4, Math.max(0.1, size)) * 1000) / 1000;
  return own ? withControl(comp, own.id, to) : withWholeSize(comp, to, foot);
};
