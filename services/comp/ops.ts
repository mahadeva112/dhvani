/**
 * Changes to a comp, one at a time, as the editor and the MCP tools make
 * them: set any property by its path, add or take away a key, give it an
 * expression, add, remove, move or copy layers, change the comp itself.
 */
import type { Comp, CompControl, ControlTarget, Ease, Key, Layer, Vec } from './model.ts';
import { CONTROL_KINDS, copyOf, layerId, normalizeComp } from './model.ts';
import { controlValue, findControl, layerOf, withControl, type ControlValue } from './controls.ts';
import { sizedByHand } from './grow.ts';
import { autoControls, autoEnds, controlsAfter, kindOf } from './settings.ts';
import { easeAt, easeOf, isExpr, isKeyed, keyedAt, sortKeys } from './value.ts';
import { isPlace, smoothWay, splitWay, straightWay } from './motionPath.ts';
import { pathFrom, pathTrouble } from './shapeLibrary.ts';
import { ORDERS, paced, staggered, withMotionOf, type Order } from './several.ts';
import { checkExpression } from './expression.ts';
import { unreadIn } from './unread.ts';

export type CompOp =
  | { op: 'set'; layer: string; path: string; value: unknown }
  | { op: 'key'; layer: string; path: string; t: number; v?: unknown; e?: unknown; i?: Vec | null; o?: Vec | null; turn?: number | null }
  | { op: 'moveKey'; layer: string; path: string; t: number; to: number }
  | { op: 'way'; layer: string; path?: string; way?: 'curved' | 'straight'; even?: boolean }
  | { op: 'unkey'; layer: string; path: string; t: number }
  | { op: 'expr'; layer: string; path: string; x: string | null }
  | { op: 'addLayer'; layer: Partial<Layer> & { type: Layer['type'] }; index?: number }
  | { op: 'removeLayer'; layer: string }
  | { op: 'moveLayer'; layer: string; index: number }
  | { op: 'duplicate'; layer: string; name?: string }
  | { op: 'stagger'; layers?: string[]; gap: number; order?: Order; from?: number }
  | { op: 'speed'; layers?: string[]; by: number }
  | { op: 'sameMotion'; as: string; layers?: string[] }
  /** The settings the Inspector shows, all of them: picked by themselves, given, or none. */
  | { op: 'settings'; list: 'auto' | CompControl[] | null }
  /** One of them, by its id or name: made or joined to a property, given a value, a name, a place in the list, or taken off. */
  | { op: 'setting'; name: string; layer?: string; path?: string; asset?: string; value?: ControlValue; label?: string; range?: [number, number, number]; index?: number; off?: boolean }
  | { op: 'comp'; set: Partial<Omit<Comp, 'layers' | 'assets'>> }
  | { op: 'asset'; id: string; comp: unknown | null };

const BAD = new Set(['__proto__', 'constructor', 'prototype']);
const parts = (path: string) => {
  const p = String(path).split('.').filter(Boolean);
  if (!p.length || p.some((k) => BAD.has(k))) throw new Error(`"${path}" is not a property path.`);
  return p;
};

type Bag = Record<string, unknown> | unknown[];
const getAt = (root: unknown, p: string[]) => p.reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), root);
const setAt = (root: Bag, p: string[], value: unknown) => {
  let o: Bag = root;
  for (let k = 0; k < p.length - 1; k++) {
    const key = p[k];
    const next = (o as Record<string, unknown>)[key];
    if (!next || typeof next !== 'object') (o as Record<string, unknown>)[key] = /^\d+$/.test(p[k + 1]) ? [] : {};
    o = (o as Record<string, unknown>)[key] as Bag;
  }
  const last = p[p.length - 1];
  if (value === null || value === undefined) {
    if (Array.isArray(o) && /^\d+$/.test(last)) o.splice(Number(last), 1);
    else delete (o as Record<string, unknown>)[last];
  } else (o as Record<string, unknown>)[last] = value;
};

const findLayer = (c: Comp, id: string) => {
  const l = c.layers.find((x) => x.id === id || x.name === id);
  if (!l) throw new Error(`No layer "${id}". Layers: ${c.layers.map((x) => x.name ?? x.id).join(', ')}.`);
  return l;
};
/** The layers a change to several is for, by id: all that can come in when none are named. */
const several = (c: Comp, names: unknown, least: number): string[] => {
  const ids = Array.isArray(names) ? names.map((n) => findLayer(c, String(n)).id) : c.layers.filter((l) => l.type !== 'camera' && l.type !== 'null' && l.type !== 'adjustment').map((l) => l.id);
  if (ids.length < least) throw new Error(`This is for ${least} or more layers: name them in layers.`);
  return ids;
};
const handle = (v: unknown): Vec | undefined => (isPlace(v) && v.every(Number.isFinite) ? v : undefined);

/**
 * Applies `ops` to a copy of `comp`; returns the new comp (or throws, naming what was wrong).
 * `unread` gets what of it the engine does not know and leaves out, in words.
 */
export const applyOps = (comp: Comp, ops: CompOp[], unread?: string[]): Comp => {
  let c: Comp = copyOf(comp);
  for (const o of ops) {
    if (c.grows && (o.op === 'set' || o.op === 'key' || o.op === 'expr') && /^(solid(\.[wh])?|transform(\.scale)?|shapes(\.\d+(\.items(\.\d+)?)*)?(\.(size|position|path|transform)\b.*)?)$/.test(String(o.path))) c = sizedByHand(c, findLayer(c, o.layer).id);
    switch (o.op) {
      case 'set': {
        const l = findLayer(c, o.layer);
        const p = parts(o.path);
        if (p[0] === 'id') throw new Error('A layer keeps its id.');
        // Moved by hand, a layer on a word stays on it, that much earlier or later.
        if (p[0] === 'in' && p.length === 1 && l.cue && typeof o.value === 'number') l.cue.lead = (l.cue.lead ?? 0) + (l.in ?? 0) - o.value;
        const was: Layer | null = c.controls?.length ? copyOf(l) : null;
        setAt(l as unknown as Bag, p, o.value);
        if (was) c.controls = controlsAfter(c.controls!, was, l);
        break;
      }
      case 'key': {
        const l = findLayer(c, o.layer);
        const p = parts(o.path);
        const cur = getAt(l, p);
        const e: Ease | undefined = o.e === undefined ? undefined : easeOf(o.e);
        if (o.e !== undefined && !e) throw new Error(`Ease "${JSON.stringify(o.e)}" is not one: linear, hold, a name (easeInOut, outBack…) or [x1, y1, x2, y2].`);
        const at = Number(o.t);
        if (!Number.isFinite(at)) throw new Error('A key needs a time t (seconds).');
        let keys: Key<unknown>[] = isKeyed(cur as never) ? [...(cur as { k: Key<unknown>[] }).k] : isExpr(cur as never) && (cur as { k?: Key<unknown>[] }).k ? [...(cur as { k: Key<unknown>[] }).k] : [];
        const old = keys.find((k) => Math.abs(k.t - at) <= 1e-6);
        if (o.v === undefined && !old) throw new Error(`There is no key at ${at} s on ${o.path}: a new one needs its value v.`);
        if (p[p.length - 1] === 'path') {
          const bad = pathTrouble(o.v);
          if (bad) throw new Error(`A key on ${o.path}: ${bad}.`);
        }
        // What a key says besides its value stays when only that is changed; null takes a handle or a turn off.
        const key: Key<unknown> = { ...old, t: at, v: o.v === undefined ? old!.v : p[p.length - 1] === 'path' ? pathFrom(o.v) ?? o.v : o.v, ...(e ? { e } : {}) };
        for (const side of ['i', 'o'] as const) {
          if (o[side] === null) delete key[side];
          else if (o[side] !== undefined) {
            if (!handle(o[side])) throw new Error(`${side} is a handle of the way: [x, y] in px from the key's own place.`);
            key[side] = handle(o[side]);
          }
        }
        if (o.turn === null) delete key.turn;
        else if (typeof o.turn === 'number' && Number.isFinite(o.turn)) key.turn = o.turn;
        else if (p[p.length - 1] === 'path' && key.turn === undefined && pathFrom(o.v)) key.turn = 0;
        keys = sortKeys(keys);
        const n = keys.findIndex((k) => k.t > at);
        const [a, b] = [keys[n - 1], keys[n]];
        if (!old && a && b && !key.i && !key.o && isPlace(a.v) && isPlace(b.v) && isPlace(key.v)) {
          // A key put on a curved way leaves the way as it was.
          const cut = splitWay(a as Key<Vec>, b as Key<Vec>, easeAt(a.e, (at - a.t) / (b.t - a.t)));
          if (cut) {
            keys = keys.map((k) => (k === a ? cut.a : k === b ? cut.b : k));
            Object.assign(key, { i: cut.i, o: cut.o });
          }
        }
        keys = sortKeys([...keys.filter((k) => Math.abs(k.t - at) > 1e-6), key]);
        setAt(l as unknown as Bag, p, isExpr(cur as never) || isKeyed(cur as never) ? { ...(cur as object), k: keys } : { k: keys });
        break;
      }
      case 'moveKey': {
        const l = findLayer(c, o.layer);
        const p = parts(o.path);
        const cur = getAt(l, p) as { k?: Key<unknown>[] } | undefined;
        const key = cur?.k?.find((k) => Math.abs(k.t - Number(o.t)) <= 1e-6);
        if (!cur?.k || !key) throw new Error(`There is no key at ${o.t} s on ${o.path}.`);
        if (!Number.isFinite(Number(o.to))) throw new Error('moveKey needs to: the second it goes to.');
        setAt(l as unknown as Bag, p, { ...cur, k: sortKeys([...cur.k.filter((k) => k !== key && Math.abs(k.t - Number(o.to)) > 1e-6), { ...key, t: Number(o.to) }]) });
        break;
      }
      case 'way': {
        const l = findLayer(c, o.layer);
        const p = parts(o.path ?? 'transform.position');
        const cur = getAt(l, p) as { k?: Key<Vec>[]; even?: boolean } | undefined;
        if (!cur?.k || cur.k.length < 2 || !cur.k.every((k) => isPlace(k.v))) throw new Error(`${p.join('.')} has no way to bend: give it two keys or more, each a place.`);
        if (o.way !== undefined && o.way !== 'curved' && o.way !== 'straight') throw new Error('way is curved or straight.');
        const { even, ...rest } = cur;
        const keep = o.even === undefined ? even : o.even;
        setAt(l as unknown as Bag, p, { ...rest, k: o.way === 'curved' ? smoothWay(sortKeys(cur.k)) : o.way === 'straight' ? straightWay(cur.k) : cur.k, ...(keep ? { even: true } : {}) });
        break;
      }
      case 'stagger': {
        if (!Number.isFinite(Number(o.gap)) || Number(o.gap) < 0) throw new Error('stagger needs a gap: the seconds between one layer and the next.');
        if (o.order !== undefined && !ORDERS.includes(o.order)) throw new Error(`order is one of ${ORDERS.join(', ')}.`);
        c.layers = staggered(c, several(c, o.layers, 2), Number(o.gap), o.order, o.from === undefined ? undefined : Number(o.from));
        break;
      }
      case 'speed': {
        if (!(Number(o.by) > 0)) throw new Error('speed needs by: per cent of the pace now made at (200 is twice as fast).');
        c.layers = paced(c, several(c, o.layers, 1), Number(o.by));
        break;
      }
      case 'sameMotion': {
        const from = findLayer(c, o.as);
        c.layers = withMotionOf(c, from.id, several(c, o.layers, 1));
        break;
      }
      case 'unkey': {
        const l = findLayer(c, o.layer);
        const p = parts(o.path);
        const cur = getAt(l, p) as { k?: Key<unknown>[]; x?: string } | undefined;
        if (!cur?.k) break;
        const keys = cur.k.filter((k) => Math.abs(k.t - Number(o.t)) > 1e-6);
        if (cur.x) setAt(l as unknown as Bag, p, { ...cur, k: keys });
        else setAt(l as unknown as Bag, p, keys.length === 0 ? keyedAt(cur.k, Number(o.t)) : keys.length === 1 ? keys[0].v : { ...cur, k: keys });
        break;
      }
      case 'expr': {
        const l = findLayer(c, o.layer);
        const p = parts(o.path);
        const cur = getAt(l, p);
        if (o.x === null) {
          if (isExpr(cur as never)) {
            const e = cur as { k?: Key<unknown>[]; v?: unknown; even?: boolean };
            setAt(l as unknown as Bag, p, e.k?.length ? { k: e.k, ...(e.even ? { even: true } : {}) } : e.v);
          }
          break;
        }
        const err = checkExpression(o.x);
        if (err) throw new Error(`The expression does not read: ${err}`);
        const base = isExpr(cur as never) ? { ...(cur as object) } : isKeyed(cur as never) ? { ...(cur as object) } : cur === undefined ? {} : { v: cur };
        setAt(l as unknown as Bag, p, { ...base, x: o.x });
        break;
      }
      case 'addLayer': {
        const l = { ...(o.layer as Layer), id: (o.layer as Layer).id && !c.layers.some((x) => x.id === (o.layer as Layer).id) ? (o.layer as Layer).id : layerId() };
        const i = o.index === undefined ? 0 : Math.max(0, Math.min(c.layers.length, Math.round(o.index)));
        c.layers.splice(i, 0, l);
        break;
      }
      case 'removeLayer': {
        const l = findLayer(c, o.layer);
        c.layers = c.layers.filter((x) => x !== l);
        for (const x of c.layers) {
          if (x.parent === l.id) delete x.parent;
          if (x.matte?.layer === l.id) delete x.matte;
        }
        break;
      }
      case 'moveLayer': {
        const l = findLayer(c, o.layer);
        c.layers = c.layers.filter((x) => x !== l);
        c.layers.splice(Math.max(0, Math.min(c.layers.length, Math.round(o.index))), 0, l);
        break;
      }
      case 'duplicate': {
        const l = findLayer(c, o.layer);
        const copy: Layer = { ...copyOf(l), id: layerId(), name: o.name ?? `${l.name ?? l.id} copy` };
        c.layers.splice(c.layers.indexOf(l), 0, copy);
        break;
      }
      case 'settings': {
        if (o.list === null) {
          delete c.controls;
          break;
        }
        if (o.list !== 'auto' && !Array.isArray(o.list)) throw new Error('settings needs list: "auto", a list of settings, or null for none.');
        c.controls = o.list === 'auto' ? autoControls(c) : o.list;
        if (o.list === 'auto') {
          const ends = c.fixedEnds ?? autoEnds(c);
          if (ends) c.fixedEnds = ends;
        }
        break;
      }
      case 'setting': {
        c = withSetting(c, o);
        break;
      }
      case 'comp':
        for (const [k, v] of Object.entries(o.set ?? {})) if (!BAD.has(k) && k !== 'layers' && k !== 'assets') (c as unknown as Record<string, unknown>)[k] = v;
        break;
      case 'asset': {
        c.assets = { ...(c.assets ?? {}) };
        if (o.comp === null) delete c.assets[o.id];
        else {
          unread?.push(...unreadIn(o.comp));
          const a = normalizeComp(o.comp);
          if (!a) throw new Error(`Asset "${o.id}" is not a comp (it needs layers).`);
          const { assets: _a, ...rest } = a;
          c.assets[o.id] = rest;
        }
        break;
      }
      default:
        throw new Error(`Unknown op "${(o as { op: string }).op}". Ops: set, key, moveKey, unkey, way, expr, addLayer, removeLayer, moveLayer, duplicate, stagger, speed, sameMotion, settings, setting, comp, asset.`);
    }
  }
  unread?.push(...unreadIn(c));
  const out = normalizeComp(c);
  if (!out) throw new Error('The comp came out empty.');
  return out;
};

/** The comp with one of its settings made, changed or taken off. */
const withSetting = (comp: Comp, o: Extract<CompOp, { op: 'setting' }>): Comp => {
  const c = { ...comp, controls: [...(comp.controls ?? [])] };
  const asked = String(o.name ?? '').trim();
  if (!asked) throw new Error('setting needs name: the setting\'s own, as the Inspector shows it.');
  const hex = typeof o.value === 'string' && /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(o.value);
  // A wording and a colour may share a name (a Clean lower third's Name): the value says which is meant.
  const there = (hex ? findControl({ controls: c.controls.filter((x) => x.kind === 'color') }, asked) : undefined) ?? findControl(c, asked);
  const none = () => new Error(`There is no setting "${asked}". There are: ${c.controls.map((x) => x.label).join(', ') || 'none yet'}. A new one needs layer and path: what it sets.`);
  if (o.off) {
    if (!there) throw none();
    c.controls = c.controls.filter((x) => x !== there);
    return c;
  }
  let one = there;
  if (o.path !== undefined || o.layer !== undefined) {
    const layers = o.asset ? c.assets?.[o.asset]?.layers : c.layers;
    if (!layers) throw new Error(`There is no nested comp "${o.asset}".`);
    const l = findLayer({ ...c, layers }, String(o.layer));
    const target: ControlTarget = { ...(o.asset ? { asset: o.asset } : {}), layer: l.id, path: parts(String(o.path ?? '')).join('.') };
    const kind = kindOf(c, target);
    if (!kind) throw new Error(`${target.path} of ${l.name ?? l.id} cannot be a setting: it takes words, a font, a colour (#rrggbb), a number, or hidden (the layer shown or not). Set the property first when it has no value yet.`);
    if (there && there.kind !== kind) throw new Error(`"${there.label}" is a ${there.kind}, and ${target.path} is a ${kind}: they cannot be one setting.`);
    const is = (t: ControlTarget) => t.layer === target.layer && t.path === target.path && t.asset === target.asset;
    // A property is under one setting, or two would fight over it.
    c.controls = c.controls.flatMap((x) => (x.id === there?.id || !x.to.some(is) ? [x] : x.to.length > 1 ? [{ ...x, to: x.to.filter((t) => !is(t)) }] : []));
    if (there) {
      one = { ...there, to: [...there.to.filter((t) => !is(t)), target] };
      c.controls = c.controls.map((x) => (x.id === one!.id ? one! : x));
    } else {
      let id: string = kind;
      for (let n = 1; c.controls.some((x) => x.id === id); n++) id = `${kind}${n}`;
      const now = kind === 'number' ? controlValue(c, { id, label: asked, kind, to: [target] }) : undefined;
      one = { id, label: asked.slice(0, 60), kind, to: [target], ...(typeof now === 'number' ? { def: now } : {}) };
      // Beside its own kind, words first.
      const rank = (x: CompControl) => CONTROL_KINDS.indexOf(x.kind);
      const after = c.controls.reduce((n, x, k) => (rank(x) <= rank(one!) ? k + 1 : n), 0);
      c.controls.splice(after, 0, one);
    }
  }
  if (!one) throw none();
  const patch: Partial<CompControl> = {};
  if (o.label !== undefined) {
    const label = String(o.label).trim().slice(0, 60);
    if (!label) throw new Error('A setting needs a name.');
    const taken = findControl({ controls: c.controls.filter((x) => x.kind === one!.kind) }, label);
    if (taken && taken.id !== one.id) throw new Error(`There is a setting called "${taken.label}" already.`);
    patch.label = label;
  }
  if (o.range !== undefined) patch.range = o.range;
  c.controls = c.controls.map((x) => (x.id === one!.id ? { ...x, ...patch } : x));
  if (o.index !== undefined) {
    const mine = c.controls.find((x) => x.id === one!.id)!;
    const rest = c.controls.filter((x) => x !== mine);
    rest.splice(Math.max(0, Math.min(rest.length, Math.round(Number(o.index)))), 0, mine);
    c.controls = rest;
  }
  if (o.value === undefined) return c;
  const wrong = one.kind === 'show' ? typeof o.value !== 'boolean' && 'true or false' : one.kind === 'number' || one.kind === 'size' ? !Number.isFinite(Number(o.value)) && 'a number' : one.kind === 'color' ? !/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(String(o.value)) && 'a colour, #rrggbb' : typeof o.value !== 'string' && 'text';
  if (wrong) throw new Error(`"${one.label}" takes ${wrong}.`);
  return withControl(c, one.id, o.value);
};
/** The settings as an AI app reads them: each by its name, what it stands at, and what it sets. */
export const settingsShown = (comp: Comp) =>
  (comp.controls ?? []).map((c) => ({ name: c.label, kind: c.kind, value: controlValue(comp, c), ...(c.range ? { range: c.range } : {}), sets: c.to.map((t) => `${layerOf(comp, t)?.name ?? t.layer}: ${t.path}`) }));

/** A short outline of a comp for an AI or a person to read: each layer and what is animated on it. */
export const describeComp = (comp: Comp) => {
  const animatedPaths = (o: unknown, base = ''): string[] => {
    if (!o || typeof o !== 'object') return [];
    if (isKeyed(o as never)) return [`${base} (${(o as { k: unknown[] }).k.length} keys)`];
    if (isExpr(o as never)) return [`${base} (expression)`];
    return Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => animatedPaths(v, base ? `${base}.${k}` : k));
  };
  return {
    size: `${comp.w}×${comp.h}`,
    fps: comp.fps,
    duration: comp.duration,
    ...(comp.controls?.length ? { settings: settingsShown(comp) } : {}),
    ...(comp.fixedEnds ? { fixedEnds: comp.fixedEnds } : {}),
    layers: comp.layers.map((l, i) => ({
      index: i + 1,
      id: l.id,
      name: l.name,
      type: l.type,
      ...(l.text ? { text: typeof l.text.text === 'string' ? l.text.text : '(keyed)' } : {}),
      ...(l.model ? { model: { name: l.model.name, animations: l.model.animations, animation: l.model.animation, surroundings: l.model.surroundings ?? 'studio' } } : {}),
      ...(l.parent ? { parent: l.parent } : {}),
      ...(l.matte ? { matte: l.matte } : {}),
      ...(l.masks?.length ? { masks: l.masks.length } : {}),
      ...(l.effects?.length ? { effects: l.effects.map((e) => e.type) } : {}),
      ...(l.in ? { in: l.in } : {}),
      ...(l.orient ? { orient: true } : {}),
      ...(l.moves ? { moves: l.moves } : {}),
      ...(l.cue ? { cue: l.cue } : {}),
      animated: animatedPaths(l).slice(0, 40),
    })),
  };
};
