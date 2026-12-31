/**
 * Plates that go with their words. A title made as words on coloured bands has
 * bands of a set size: with longer or bigger words, or another font, they
 * would stand out of them. The first time its words are changed, each line's
 * wording and look are kept as they were (Comp.grows); from then on what is
 * drawn is measured against that, and every plate is as much wider and higher
 * as its lines are, with the lines and plates over or under it making room.
 * Worked out as it is drawn (grown), so a font that comes late, a change made
 * by an AI app and one in the Inspector all count, and the layers keep their own
 * numbers. A comp whose words were never changed is drawn as it was made. To
 * change its layers by hand it is settled first: made as big as it is drawn.
 */
import type { Comp, GrowLine, GrowPlate, Grows, Layer, Prop, ShapeItem, TextDoc, Vec } from './model.ts';
import { makeCanvas, type Ctx2D } from './canvas.ts';
import { isFontComing } from './fontsComing.ts';
import { pathBounds } from './path.ts';
import { copiedFrom, each, isGround, LEAST, neat, pair, saysOf, settled } from './settled.ts';
import { shapePaths } from './shapes.ts';
import { layoutText } from './text.ts';
import { isExpr } from './value.ts';

/** Left, top, right, bottom. */
type Box = [number, number, number, number];
const wide = (b: Box) => b[2] - b[0];
const high = (b: Box) => b[3] - b[1];
const middle = (b: Box) => (b[1] + b[3]) / 2;
const shared = (a0: number, a1: number, b0: number, b1: number) => Math.min(a1, b1) - Math.max(a0, b0);
const around = (list: Box[]): Box => [Math.min(...list.map((b) => b[0])), Math.min(...list.map((b) => b[1])), Math.max(...list.map((b) => b[2])), Math.max(...list.map((b) => b[3]))];

let ruler: Ctx2D | null | undefined;
const rulerNow = () => (ruler === undefined ? (ruler = makeCanvas(4, 4)?.ctx ?? null) : ruler);
type Look = Omit<GrowLine['was'], 'scale'>;
/** The box of some words about where they stand, before their layer's size. */
const measure = (look: Look): Box => {
  const ruler = rulerNow();
  const rows = look.text.split('\n');
  if (!ruler) {
    // Nothing to measure on (as in tests): a guess.
    const w = Math.max(...rows.map((r) => Array.from(r).length)) * look.size * 0.62;
    const x = look.justify === 'left' ? 0 : look.justify === 'right' ? -w : -w / 2;
    return [x, -look.size * 0.8, x + w, look.size * 0.25 + (rows.length - 1) * (look.leading ?? look.size * 1.2)];
  }
  const { lines, box } = layoutText(ruler, look as TextDoc, { t: 0 });
  const left = Math.min(...lines.map((n) => n.x0));
  return [left, box.y, Math.max(...lines.map((n) => n.x0 + n.w)), box.y + box.h];
};

const still = (p: Prop<number> | undefined) => p === undefined || p === 0;
/** Stands upright and flat, by numbers of its own. */
const upright = (l: Layer) => {
  const t = l.transform;
  return !l.threeD && !l.orient && still(t?.rotation) && still(t?.skew) && !isExpr(t?.position) && !isExpr(t?.scale) && !isExpr(t?.anchor);
};
const scaleOf = (comp: Comp, l: Layer) => pair(settled<Vec>(comp, l, l.transform?.scale, [100, 100])!);
const placeOf = (comp: Comp, l: Layer) => pair(settled<Vec>(comp, l, l.transform?.position, [comp.w / 2, comp.h / 2])!);
const sound = (b: Box) => b.every(Number.isFinite);

/** How a line's words look now; undefined for one that cannot be measured so. */
const lookOf = (comp: Comp, l: Layer): GrowLine['was'] | undefined => {
  const d = l.text;
  if (!d || d.path || isExpr(d.size) || isExpr(d.tracking) || isExpr(d.leading) || !upright(l)) return undefined;
  const scale = scaleOf(comp, l);
  if (scale[0] < LEAST || scale[1] < LEAST) return undefined;
  const words = settled<string>(comp, l, d.text, '') ?? saysOf(l);
  const [tracking, leading] = [settled(comp, l, d.tracking, 0)!, d.leading === undefined ? undefined : settled(comp, l, d.leading, 0)];
  return {
    text: String(words),
    size: settled(comp, l, d.size, 100)!,
    scale: [scale[0], scale[1]],
    ...(d.font ? { font: d.font } : {}),
    ...(d.weight !== undefined ? { weight: d.weight } : {}),
    ...(d.italic ? { italic: true } : {}),
    ...(d.justify ? { justify: d.justify } : {}),
    ...(d.caps && d.caps !== 'none' ? { caps: d.caps } : {}),
    ...(d.box ? { box: { ...d.box } } : {}),
    ...(tracking ? { tracking } : {}),
    ...(leading !== undefined ? { leading } : {}),
  };
};
/** The box of a look about its layer's place, in the space the layer hangs in. */
const boxOf = (comp: Comp, l: Layer, { scale, ...look }: GrowLine['was']): Box => {
  const [ax, ay] = pair(settled<Vec>(comp, l, l.transform?.anchor, [0, 0])!);
  const b = measure(look);
  return [((b[0] - ax) * scale[0]) / 100, ((b[1] - ay) * scale[1]) / 100, ((b[2] - ax) * scale[0]) / 100, ((b[3] - ay) * scale[1]) / 100];
};
const at = (b: Box, [x, y]: Vec): Box => [b[0] + x, b[1] + y, b[2] + x, b[3] + y];

/** What a shape, a plain colour or a picture covers of its own space, and the point it is sized about. */
const contentOf = (comp: Comp, l: Layer): { box: Box; anchor: Vec } | undefined => {
  const size = l.solid ?? l.image;
  if (!size && !l.shapes) return undefined;
  const b = size ? { x: 0, y: 0, w: size.w, h: size.h } : pathBounds(shapePaths(l.shapes!, { t: (comp.duration / 2 - (l.start ?? 0)) / (l.stretch || 1) }));
  if (!(b.w > 0 && b.h > 0)) return undefined;
  return { box: [b.x, b.y, b.x + b.w, b.y + b.h], anchor: pair(settled<Vec>(comp, l, l.transform?.anchor, size ? [size.w / 2, size.h / 2] : [0, 0])!) };
};
/** A shape's box in the space its layer hangs in. */
const plateBox = (comp: Comp, l: Layer, hidden = false): Box | undefined => {
  if ((l.hidden && !hidden) || l.model || !(l.type === 'shape' || l.type === 'solid' || l.type === 'image') || !upright(l) || isGround(comp, l)) return undefined;
  const [scale, c] = [scaleOf(comp, l), contentOf(comp, l)];
  if (!c || scale[0] < LEAST || scale[1] < LEAST) return undefined;
  const k = [scale[0] / 100, scale[1] / 100];
  const box = at([(c.box[0] - c.anchor[0]) * k[0], (c.box[1] - c.anchor[1]) * k[1], (c.box[2] - c.anchor[0]) * k[0], (c.box[3] - c.anchor[1]) * k[1]], placeOf(comp, l));
  return sound(box) ? box : undefined;
};

/** Its plates already measure their words by themselves (the Clean lower thirds). */
const measuresItself = (o: unknown): boolean =>
  Boolean(o) &&
  typeof o === 'object' &&
  (isExpr(o as Prop<unknown>) && /sourceRectAtTime/.test((o as { x: string }).x)
    ? true
    : Array.isArray(o)
      ? typeof o[0] === 'object' && o.some(measuresItself)
      : Object.entries(o as object).some(([name, v]) => name !== 'image' && name !== 'made' && measuresItself(v)));

/** Where a point of a layer's space is on the comp, as it stands. */
const onComp = (comp: Comp, parent: string | undefined, [x, y]: Vec): Vec => {
  const seen = new Set<string>();
  for (let p = comp.layers.find((l) => l.id === parent); p && !seen.has(p.id) && upright(p); p = comp.layers.find((l) => l.id === p!.parent)) {
    seen.add(p.id);
    const [s, a, o] = [scaleOf(comp, p), contentOf(comp, p)?.anchor ?? pair(settled<Vec>(comp, p, p.transform?.anchor, [0, 0])!), placeOf(comp, p)];
    [x, y] = [o[0] + ((x - a[0]) * s[0]) / 100, o[1] + ((y - a[1]) * s[1]) / 100];
  }
  return [x, y];
};

/** Seen at the same time, for half as long as the shorter of the two at least. */
const together = (comp: Comp, a: Layer, b: Layer) => {
  const [a0, a1, b0, b1] = [a.in ?? 0, a.out ?? comp.duration, b.in ?? 0, b.out ?? comp.duration];
  return shared(a0, a1, b0, b1) >= 0.5 * Math.min(a1 - a0, b1 - b0);
};
/** A shape that can be made bigger without what hangs on it. */
const carries = (l: Layer) => !l.masks?.length && Boolean(l.solid || (l.shapes && withRect(l.shapes, (w, h) => [w, h], (x, y) => [x, y])));
/** Where a line stands, in the space its plate hangs in: words that hang on their own plate stand on it. */
const spotOf = (comp: Comp, l: Layer): { hang?: string; on?: string; k: Vec; place: Vec } => {
  const p = l.parent ? comp.layers.find((x) => x.id === l.parent) : undefined;
  const place = placeOf(comp, l);
  const c = p && upright(p) && carries(p) ? contentOf(comp, p) : undefined;
  if (!p || !c) return { hang: l.parent, k: [1, 1], place };
  const [k, o] = [scaleOf(comp, p).map((v) => v / 100), placeOf(comp, p)];
  return { hang: p.parent, on: p.id, k, place: [o[0] + (place[0] - c.anchor[0]) * k[0], o[1] + (place[1] - c.anchor[1]) * k[1]] };
};
const scaled = (b: Box, k: Vec): Box => [b[0] * k[0], b[1] * k[1], b[2] * k[0], b[3] * k[1]];

/** Neither a rectangle nor a band of another cut: a disc, a star, a drawn figure. */
const isRound = (l: Layer, box: Box): boolean => {
  if (l.solid || withRect(l.shapes ?? [], (w, h) => [w, h], (x, y) => [x, y])) return false;
  const has = (items: ShapeItem[]): boolean => items.some((x) => (x.ty === 'group' ? has(x.items ?? []) : x.ty === 'ellipse' || x.ty === 'star'));
  return has(l.shapes ?? []) || wide(box) < high(box) * 1.6;
};

const fontOf = (d: Pick<TextDoc, 'font' | 'weight' | 'italic'>) => `${d.italic ? 'italic ' : ''}${d.weight ?? 700} 40px "${(d.font ?? 'Montserrat').replace(/"/g, '')}"`;
/** Every font its lines are and were in has come. */
const fontsCame = (comp: Comp): boolean => {
  if (typeof document === 'undefined' || !document.fonts) return true;
  const all = [...comp.layers.flatMap((l) => (l.text ? [l.text] : [])), ...(comp.grows?.lines.map((l) => l.was) ?? [])];
  if (all.some((d) => isFontComing(d.font ?? 'Montserrat'))) return false;
  try {
    return all.every((d) => document.fonts.check(fontOf(d)));
  } catch {
    return false;
  }
};

interface Stood {
  l: Layer;
  n: number;
  was: GrowLine['was'];
  copies: string[];
  hang?: string;
  on?: string;
  /** Where its words are. */
  raw: Box;
  /** That, and the smallest plate it is on. */
  out: Box;
  plates: Found[];
}
interface Found {
  l: Layer;
  box: Box;
  lines: Stood[];
  roomy: { x?: boolean; y?: boolean };
  round: boolean;
  out: boolean;
  /** Another layer is only seen through it. */
  matte?: boolean;
}
const sameRow = (a: Box, b: Box) => shared(a[1], a[3], b[1], b[3]) > 0.4 * Math.min(high(a), high(b));

const found = new WeakMap<Comp, Grows | null>();
/** Its lines and the plates made for them, as they are now; null when it has none, or sees to them itself. */
export const growsIn = (comp: Comp): Grows | null => {
  if (comp.grows) return comp.grows;
  let g = found.get(comp);
  if (g === undefined) {
    g = lookForPlates(comp);
    if (fontsCame(comp)) found.set(comp, g);
  }
  return g;
};
const lookForPlates = (comp: Comp): Grows | null => {
  if (!comp.layers.some((l) => l.text) || measuresItself(comp.layers)) return null;
  const lines: Stood[] = [];
  comp.layers.forEach((l, n) => {
    const was = l.hidden || copiedFrom(l) ? undefined : lookOf(comp, l);
    if (!was || !was.text.trim()) return;
    const spot = spotOf(comp, l);
    const raw = at(scaled(boxOf(comp, l, was), spot.k), spot.place);
    if (!sound(raw) || wide(raw) <= 0) return;
    // The same words on the same spot are its outline or shadow.
    const of = lines.find((x) => x.l.parent === l.parent && x.was.text === was.text && Math.abs(x.raw[0] - raw[0]) < high(raw) * 0.3 && Math.abs(middle(x.raw) - middle(raw)) < high(raw) * 0.3);
    if (of) of.copies.push(l.id);
    else lines.push({ l, n, was, copies: [], hang: spot.hang, on: spot.on, raw, out: raw, plates: [] });
  });
  for (const l of comp.layers) {
    const from = copiedFrom(l);
    const of = from && !l.hidden ? lines.find((x) => (x.l.id === from || x.l.name === from) && x.l.parent === l.parent) : undefined;
    if (of && l.id !== of.l.id) of.copies.push(l.id);
  }

  const plates = comp.layers.flatMap((l, n): Found[] => {
    const seenThrough = lines.filter((x) => x.l.matte?.layer === l.id);
    const box = l.text ? undefined : plateBox(comp, l, seenThrough.length > 0);
    if (!box || l.type === 'image' || (settled(comp, l, l.transform?.opacity, 100) ?? 100) < LEAST) return [];
    // On the picture: one as big as that is its ground.
    const [from, to] = [onComp(comp, l.parent, [box[0], box[1]]), onComp(comp, l.parent, [box[2], box[3]])];
    const edge = [0.01 * comp.w, 0.01 * comp.h];
    const stuck = [from[0] <= edge[0] || to[0] >= comp.w - edge[0], from[1] <= edge[1] || to[1] >= comp.h - edge[1]];
    if (from[0] <= edge[0] && from[1] <= edge[1] && to[0] >= comp.w - edge[0] && to[1] >= comp.h - edge[1]) return [];
    let out = false;
    const on = lines.filter((x) => {
      if (!(x.on === l.id || x.hang === l.parent) || !(x.n < n || seenThrough.includes(x)) || !together(comp, x.l, l)) return false;
      if (middle(x.raw) <= box[1] || middle(x.raw) >= box[3] || high(box) < 0.6 * high(x.raw)) return false;
      // A mark behind some of its words is not made for the line; one it has outgrown at one side is.
      const [left, right] = [x.raw[0] - box[0], box[2] - x.raw[2]];
      if (Math.min(left, right) >= -1) return true;
      if (Math.max(left, right) < 0 || shared(x.raw[0], x.raw[2], box[0], box[2]) < 0.5 * wide(x.raw)) return false;
      return (out = true);
    });
    if (!on.length) return [];
    const words = around(on.map((x) => x.raw));
    const matte = on.every((x) => seenThrough.includes(x));
    return [{ l, box, lines: on, out, matte, round: !matte && isRound(l, box), roomy: matte ? {} : { ...(wide(words) < 0.55 * wide(box) || stuck[0] ? { x: true } : {}), ...(high(box) > 2.5 * high(words) || stuck[1] ? { y: true } : {}) } }];
  });
  if (!plates.length) return null;
  for (const x of lines) {
    x.plates = plates.filter((p) => p.lines.includes(x) && !p.matte).sort((a, b) => wide(a.box) * high(a.box) - wide(b.box) * high(b.box));
    if (x.plates[0]) x.out = around([x.raw, x.plates[0].box]);
  }
  /** On a card or a disc with room to spare, it has nothing to do with what is off it. */
  const apart = (x: Stood) => Boolean(x.plates[0] && (x.plates[0].round || x.plates[0].roomy.y));
  /** One makes room for the other: on one plate, or one right over the other. */
  const linked = (a: Stood, b: Stood) =>
    a.hang === b.hang &&
    together(comp, a.l, b.l) &&
    (a.plates.some((p) => b.plates.includes(p)) || (!apart(a) && !apart(b) && shared(a.out[0], a.out[2], b.out[0], b.out[2]) > 0 && -shared(a.out[1], a.out[3], b.out[1], b.out[3]) <= Math.max(high(a.raw), high(b.raw))));

  // The lines that stand together, and which edge of them stays: the one nearest the picture's, or the card's.
  const side = new Map<Stood, GrowLine['side']>();
  const seen = new Set<Stood>();
  for (const first of lines) {
    if (seen.has(first)) continue;
    const all = [first];
    seen.add(first);
    for (let i = 0; i < all.length; i++) for (const s of lines) if (!seen.has(s) && linked(all[i], s)) seen.add(s), all.push(s);
    if (!all.some((s) => plates.some((p) => p.lines.includes(s)))) continue;
    const box = around(all.map((s) => s.out));
    const card = apart(first) ? first.plates[0] : undefined;
    const mid = card ? (middle(around(all.map((s) => s.raw))) - card.box[1]) / high(card.box) : onComp(comp, first.hang, [box[0], middle(box)])[1] / comp.h;
    for (const s of all) side.set(s, card?.round ? 'middle' : mid < 0.42 ? 'top' : mid > 0.58 ? 'bottom' : 'middle');
  }
  const idsOf = (list: Stood[]) => list.map((x) => x.l.id);
  return {
    lines: lines.filter((x) => side.has(x)).map((x) => {
      const under = idsOf(lines.filter((y) => y !== x && middle(x.raw) < middle(y.raw) && !sameRow(x.raw, y.raw) && linked(x, y)));
      const beside = idsOf(lines.filter((y) => y !== x && sameRow(x.raw, y.raw) && x.plates.some((p) => y.plates.includes(p)) && linked(x, y)));
      return { layer: x.l.id, ...(x.copies.length ? { copies: x.copies } : {}), was: x.was, side: side.get(x)!, ...(under.length ? { under } : {}), ...(beside.length ? { beside } : {}) };
    }),
    plates: plates.map((p) => ({ layer: p.l.id, lines: idsOf(p.lines), ...(Object.keys(p.roomy).length ? { roomy: p.roomy } : {}), ...(p.round ? { round: true } : {}), ...(p.out ? { out: true } : {}), ...(p.l.stays ? { held: [0, 0, 0, 0] as Box } : {}) })),
  };
};

/** The comp with its lines kept as they are now, before one is changed. */
export const readyToGrow = (comp: Comp): Comp => {
  const g = comp.grows ? undefined : growsIn(comp);
  return g ? { ...comp, grows: g } : comp;
};

interface Shifts {
  /** How far down each line goes, in its layer's own space. */
  lines: Map<string, Vec>;
  plates: Map<string, { box: Box; by: Box }>;
}
const sameLook = (a: GrowLine['was'], b: GrowLine['was']) => a.text === b.text && Math.abs(a.size - b.size) < 0.01 && Math.abs((a.tracking ?? 0) - (b.tracking ?? 0)) < 0.01 && Math.abs((a.leading ?? a.size * 1.2) - (b.leading ?? b.size * 1.2)) < 0.01 && a.scale.every((v, n) => Math.abs(v - b.scale[n]) < 0.01) && (a.font ?? '') === (b.font ?? '') && (a.weight ?? 700) === (b.weight ?? 700) && Boolean(a.italic) === Boolean(b.italic) && (a.justify ?? '') === (b.justify ?? '') && (a.caps ?? '') === (b.caps ?? '') && (a.box?.w ?? 0) === (b.box?.w ?? 0);

const shiftsOf = (comp: Comp, free?: string): Shifts => {
  const g = comp.grows!;
  const byId = new Map(comp.layers.map((l) => [l.id, l]));
  const lines = g.lines.flatMap((x) => {
    const l = byId.get(x.layer);
    const now = l && !l.hidden && lookOf(comp, l);
    if (!l || !now) return [];
    const spot = spotOf(comp, l);
    const was = scaled(boxOf(comp, l, x.was), spot.k);
    // Its words taken away: its plate waits as it was for others.
    const same = !now.text.trim() || sameLook(x.was, now);
    const is = same ? was : scaled(boxOf(comp, l, now), spot.k);
    const [raw, lies] = [at(was, spot.place), at(is, spot.place)];
    if (!sound(raw) || !sound(lies)) return [];
    return [{ ...x, ...spot, raw, is: lies, same, up: was[1] - is[1], down: is[3] - was[3], top: 0, foot: 0 }];
  });
  const line = new Map(lines.map((x) => [x.layer, x]));
  const some = (list?: string[]) => (list ?? []).flatMap((id) => line.get(id) ?? []);
  // Lines beside each other on one plate stay on one baseline.
  const [up, down] = [lines.map((x) => Math.max(x.up, ...some(x.beside).map((y) => y.up))), lines.map((x) => Math.max(x.down, ...some(x.beside).map((y) => y.down)))];
  lines.forEach((x, n) => ([x.up, x.down] = [up[n], down[n]]));
  const over = new Map(lines.map((x) => [x.layer, lines.filter((y) => y.under?.includes(x.layer))]));
  // Each after those it makes room with, from the edge that stays.
  const done = new Set<string>();
  const settle = (x: (typeof lines)[number], going: Set<string>) => {
    if (done.has(x.layer) || going.has(x.layer)) return;
    going.add(x.layer);
    const next = (x.side === 'bottom' ? some(x.under) : over.get(x.layer)!).filter((y) => y.side === x.side);
    for (const y of next) settle(y, going);
    if (x.side === 'bottom') {
      x.foot = next.length ? Math.min(...next.map((y) => y.top)) : 0;
      x.top = x.foot - x.up - x.down;
    } else {
      x.top = next.length ? Math.max(...next.map((y) => y.foot)) : 0;
      x.foot = x.top + x.up + x.down;
    }
    done.add(x.layer);
  };
  for (const x of lines) settle(x, new Set());
  // In the middle, half goes up and half down: of all that stand together.
  const halved = new Set<string>();
  for (const first of lines) {
    if (first.side !== 'middle' || halved.has(first.layer)) continue;
    const all = [first];
    halved.add(first.layer);
    for (let i = 0; i < all.length; i++) for (const y of [...some(all[i].under), ...some(all[i].beside), ...over.get(all[i].layer)!]) if (y.side === 'middle' && !halved.has(y.layer)) halved.add(y.layer), all.push(y);
    const half = Math.max(...all.map((y) => y.foot)) / 2;
    for (const y of all) (y.top -= half), (y.foot -= half);
  }

  const out: Shifts = { lines: new Map(), plates: new Map() };
  for (const p of g.plates) {
    const l = byId.get(p.layer);
    const box = l && plateBox(comp, l, true);
    const on = some(p.lines).filter((x) => x.hang === l?.parent || x.on === p.layer);
    if (!l || !box || !on.length) continue;
    out.plates.set(p.layer, { box, by: outOf(p, box, on, free === p.layer ? undefined : p.held) });
  }
  for (const x of lines) {
    // What hangs on a plain colour goes with its corner; on a drawn shape it stays where it is.
    const own = x.on && byId.get(x.on)?.solid ? out.plates.get(x.on)?.by : undefined;
    out.lines.set(x.layer, [-(own?.[0] ?? 0) / x.k[0], (x.foot - x.down - (own?.[1] ?? 0)) / x.k[1]]);
  }
  return out;
};
/** How much further out each edge of a plate goes for the lines on it. */
const outOf = (p: GrowPlate, box: Box, on: { raw: Box; is: Box; same: boolean; top: number; foot: number; side: GrowLine['side'] }[], held?: Box): Box => {
  const [was, is] = [around(on.map((x) => x.raw)), around(on.map((x) => x.is))];
  const first = on.reduce((a, b) => (b.raw[1] < a.raw[1] ? b : a));
  const last = on.reduce((a, b) => (b.raw[3] > a.raw[3] ? b : a));
  const changed = on.some((x) => !x.same);
  if (p.round) {
    if (held) return held;
    const k = Math.max(1, wide(is) / Math.max(wide(was), 0.72 * wide(box)), high(is) / Math.max(high(was), 0.72 * high(box)));
    const [x, y] = [((k - 1) * wide(box)) / 2, ((k - 1) * high(box)) / 2];
    return [-x, -y, x, y];
  }
  const by: Box = [0, 0, 0, 0];
  const [left, right] = [was[0] - box[0], box[2] - was[2]];
  if (held) [by[0], by[2]] = [held[0], held[2]];
  else if (p.roomy?.x) {
    const pad = Math.max(0, Math.min(left, right));
    if (changed) [by[0], by[2]] = [Math.min(0, is[0] - pad - box[0]), Math.max(0, is[2] + pad - box[2])];
  } else {
    // Out of it at a side before: from now on it goes round its words there too, with the room they have at the other.
    const stood = p.out && changed && Math.min(left, right) < -1 && Math.max(left, right) >= 0;
    const from = stood && left < right ? box[0] + right : was[0];
    const to = stood && right < left ? box[2] - left : was[2];
    [by[0], by[2]] = [is[0] - from, is[2] - to];
  }
  if (p.roomy?.y) {
    if (held) [by[1], by[3]] = [held[1], held[3]];
    else {
      const pad = Math.max(0, Math.min(was[1] - box[1], box[3] - was[3]));
      if (changed) [by[1], by[3]] = [Math.min(0, first.raw[1] + first.top - pad - box[1]), Math.max(0, last.raw[3] + last.foot + pad - box[3])];
    }
  } else {
    const tall = held ? held[3] - held[1] : last.foot - first.top;
    [by[1], by[3]] = first.side === 'bottom' ? [last.foot - tall, last.foot] : first.side === 'top' ? [first.top, first.top + tall] : [(first.top + last.foot - tall) / 2, (first.top + last.foot + tall) / 2];
  }
  // Never turned inside out by words taken away.
  if (wide(box) + by[2] - by[0] < wide(box) * 0.1) by[2] = by[0] - wide(box) * 0.9;
  if (high(box) + by[3] - by[1] < high(box) * 0.1) by[1] = by[3] + high(box) * 0.9;
  return by;
};

const move = (comp: Comp, l: Layer, dx: number, dy: number): Layer => (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001 ? l : { ...l, transform: { ...l.transform, position: each<Vec>(l.transform?.position, [comp.w / 2, comp.h / 2], (was) => ((v) => [neat(v[0] + dx), neat(v[1] + dy), ...v.slice(2)])(pair(was))) } });

/** The one plain rectangle a shape is made of, with a fill, a line or a gradient on it: made bigger itself, its corners stay as round and its line as thick. */
const withRect = (items: ShapeItem[], size: (w: number, h: number) => Vec, point: (x: number, y: number) => Vec): ShapeItem[] | null => {
  const geos = items.filter((x) => !['fill', 'stroke', 'gfill', 'gstroke', 'round', 'trim'].includes(x.ty));
  if (geos.length !== 1) return null;
  const [one] = geos;
  if (one.ty === 'group') {
    if (one.transform && Object.keys(one.transform).length) return null;
    const inner = withRect(one.items ?? [], size, point);
    return inner && items.length === 1 ? [{ ...one, items: inner }] : null;
  }
  if (one.ty !== 'rect' || !Array.isArray(one.size) || (one.position !== undefined && !Array.isArray(one.position))) return null;
  if (items.some((x) => (x.ty === 'gfill' || x.ty === 'gstroke') && (isExpr(x.start) || isExpr(x.end)))) return null;
  const [cx, cy] = (one.position as Vec | undefined) ?? [0, 0];
  const [w, h] = one.size as Vec;
  return items.map((x) => {
    if (x === one) return { ...one, size: size(w, h), position: point(cx, cy) };
    if (x.ty === 'gfill' || x.ty === 'gstroke') return { ...x, ...(x.start === undefined ? {} : { start: each<Vec>(x.start, [0, 0], (v) => point(v[0], v[1])) }), ...(x.end === undefined ? {} : { end: each<Vec>(x.end, [0, 0], (v) => point(v[0], v[1])) }) } as ShapeItem;
    return x;
  });
};
/** A layer with its edges moved out by as much. */
const stretch = (comp: Comp, l: Layer, box: Box, by: Box): Layer => {
  if (by.every((v) => Math.abs(v) < 0.001)) return l;
  const [fx, fy] = [(wide(box) + by[2] - by[0]) / wide(box), (high(box) + by[3] - by[1]) / high(box)];
  const c = contentOf(comp, l)!;
  const scale = scaleOf(comp, l);
  if (l.solid && !l.masks?.length) {
    const sized: Layer = { ...l, solid: { ...l.solid, w: neat(l.solid.w * fx), h: neat(l.solid.h * fy) } };
    return l.transform?.anchor === undefined ? move(comp, sized, (by[0] + by[2]) / 2, (by[1] + by[3]) / 2) : move(comp, sized, by[0], by[1]);
  }
  if (l.shapes && !l.masks?.length) {
    const x0 = c.box[0] + (by[0] * 100) / scale[0];
    const y0 = c.box[1] + (by[1] * 100) / scale[1];
    const shapes = withRect(l.shapes, (w, h) => [neat(w * fx), neat(h * fy)], (x, y) => [neat(x0 + (x - c.box[0]) * fx), neat(y0 + (y - c.box[1]) * fy)]);
    if (shapes) return { ...l, shapes };
  }
  // Anything else is sized as a layer, about its anchor, which goes where that point of it comes to be.
  const sized: Layer = { ...l, transform: { ...l.transform, scale: each<Vec>(l.transform?.scale, [100, 100], (was) => ((v) => [neat(v[0] * fx), neat(v[1] * fy), ...v.slice(2)])(pair(was))) } };
  return move(comp, sized, by[0] + ((c.box[0] - c.anchor[0]) * scale[0] * (1 - fx)) / 100, by[1] + ((c.box[1] - c.anchor[1]) * scale[1] * (1 - fy)) / 100);
};

/** How far something on or at a plate goes with it, one way (0 across, 1 down). */
const besideBy = (l: Layer, box: Box, p: { box: Box; by: Box }, touching: { box: Box; by: Box }[], d: 0 | 1, slack: number): [number, number] => {
  const [a, b, from, to] = [box[d], box[d + 2], p.box[d], p.box[d + 2]];
  const long = to - from;
  // As long as the plate, or a frame inside it with as much room at both ends: it is stretched with it.
  if (l.type !== 'image' && b - a >= long * 0.6 && b - a <= long * 1.15 && Math.abs(a - from - (to - b)) <= slack * 1.5) return [p.by[d], p.by[d + 2]];
  if (b - a > long + slack) {
    // A bar along several plates, or a little past one, goes from the first to the last of them; anything longer is more than their trimming.
    const [first, last] = [touching.reduce((x, y) => (y.box[d] < x.box[d] ? y : x)), touching.reduce((x, y) => (y.box[d + 2] > x.box[d + 2] ? y : x))];
    const [start, end] = [first.box[d], last.box[d + 2]];
    return l.type !== 'image' && b - a <= (end - start) * 1.5 && Math.abs(a - start - (end - b)) <= slack * 1.5 ? [first.by[d], last.by[d + 2]] : [0, 0];
  }
  const mid = ((a + b) / 2 - from) / long;
  const by = mid < 0.35 ? p.by[d] : mid > 0.65 ? p.by[d + 2] : (p.by[d] + p.by[d + 2]) / 2;
  return [by, by];
};

const drawn = new WeakMap<Comp, { key: string; comp: Comp; sure: boolean }>();
/** The comp as it is drawn: its plates as big as their words need them, and everything that stands with them making room. */
export const grown = <C extends Omit<Comp, 'assets'>>(asked: C): C => {
  if (!asked.grows) return asked;
  const comp = asked as Comp;
  const had = drawn.get(comp);
  if (had?.sure) return had.comp as unknown as C;
  const { lines, plates } = shiftsOf(comp);
  const sure = fontsCame(comp);
  const keep = (key: string, made: Comp) => {
    drawn.set(comp, { key, comp: made, sure });
    return made as unknown as C;
  };
  const far = [...plates.values()].flatMap((p) => p.by).concat([...lines.values()].flat()).map(neat);
  if (far.every((v) => Math.abs(v) < 0.05)) return keep('', comp);
  // The same as last time, unless a font came in between.
  const key = far.join();
  if (had?.key === key) return keep(key, had.comp);
  const goes = new Map<string, Vec>();
  for (const x of comp.grows!.lines) for (const id of [x.layer, ...(x.copies ?? [])]) if (lines.has(x.layer)) goes.set(id, lines.get(x.layer)!);
  const slack = Math.max(4, comp.w * 0.003);
  const byId = new Map(comp.layers.map((l) => [l.id, l]));
  const layers = comp.layers.map((l) => {
    const by = goes.get(l.id);
    // An outline that hangs on its line goes with it.
    if (by) return isExpr(l.transform?.position) || (l.parent && goes.has(l.parent)) ? l : move(comp, l, by[0], by[1]);
    const own = plates.get(l.id);
    if (own) return stretch(comp, l, own.box, own.by);
    // A bar, a line, a frame or a logo on or at the edge of a plate goes with that edge.
    const box = l.text ? undefined : plateBox(comp, l);
    if (!box) return l;
    const beside = [...plates.entries()].filter(([id, p]) => {
      const of = byId.get(id)!;
      return of.parent === l.parent && together(comp, of, l) && shared(box[0], box[2], p.box[0], p.box[2]) >= -slack && shared(box[1], box[3], p.box[1], p.box[3]) >= -slack;
    });
    if (!beside.length) return l;
    const [, p] = beside.sort((a, b) => shared(box[1], box[3], b[1].box[1], b[1].box[3]) - shared(box[1], box[3], a[1].box[1], a[1].box[3]))[0];
    // Big and lined up with nothing, it is no part of it.
    const part = ([0, 1] as const).some((d) => box[d + 2] - box[d] <= (p.box[d + 2] - p.box[d]) * 0.5 || Math.abs(box[d] - p.box[d] - (p.box[d + 2] - box[d + 2])) <= slack * 1.5);
    if (!part) return l;
    const touching = beside.map(([, x]) => x);
    const [x, y] = [besideBy(l, box, p, touching, 0, slack), besideBy(l, box, p, touching, 1, slack)];
    return stretch(comp, l, box, [x[0], y[0], x[1], y[1]]);
  });
  const made: Comp = { ...comp, layers };
  delete made.grows;
  return keep(key, made);
};

/**
 * The comp with its plates and lines really as big and where they are drawn,
 * for Motion and AI apps, which change its layers by their own numbers. Left
 * as it is while there is nothing to measure on, or a font is still to come.
 */
export const grownForGood = (comp: Comp): Comp => {
  if (!comp.grows || !(rulerNow() || guessing.on) || !fontsCame(comp)) return comp;
  const had = forGood.get(comp);
  if (had) return had;
  const stays = new Set(comp.grows.plates.flatMap((p) => (p.held ? [p.layer] : [])));
  const { grows: _grows, ...made } = grown(comp);
  const out: Comp = { ...made, layers: made.layers.map((l) => (stays.has(l.id) ? { ...l, stays: true } : l)) };
  forGood.set(comp, out);
  return out;
};
const forGood = new WeakMap<Comp, Comp>();
/** For tests: lets the guess stand for the ruler. */
export const guessing = { on: false };

/** A plate given a size by hand is that size, whatever was added to it before. */
export const sizedByHand = (comp: Comp, id: string): Comp =>
  comp.grows?.plates.some((p) => p.layer === id) ? { ...comp, grows: { ...comp.grows, plates: comp.grows.plates.filter((p) => p.layer !== id) } } : comp;

/** Whether a shape goes with its words; undefined for one with none on it. */
export const goesWithWords = (comp: Comp, id: string): boolean | undefined => {
  const p = growsIn(comp)?.plates.find((x) => x.layer === id);
  return p && !p.held;
};
/** Turned off it stays as big as it is now; turned on it is as big as its words need it again. */
export const withWordsOn = (comp: Comp, id: string, on: boolean): Comp => {
  const from = readyToGrow(comp);
  if (!from.grows) return comp;
  const now = shiftsOf(from, id).plates.get(id)?.by ?? [0, 0, 0, 0];
  return {
    ...from,
    layers: on ? from.layers.map((l) => (l.id === id && l.stays ? (({ stays: _s, ...rest }) => rest)(l) : l)) : from.layers,
    grows: { ...from.grows, plates: from.grows.plates.map(({ held, ...p }) => (p.layer !== id ? { ...p, ...(held ? { held } : {}) } : on ? p : { ...p, held: now.map(neat) as Box })) },
  };
};
