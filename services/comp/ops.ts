/**
 * Changes to a comp, one at a time, as the editor and the MCP tools make
 * them: set any property by its path, add or take away a key, give it an
 * expression, add, remove, move or copy layers, change the comp itself.
 */
import type { Comp, Ease, Key, Layer } from './model.ts';
import { layerId, normalizeComp } from './model.ts';
import { easeOf, isExpr, isKeyed, keyedAt, sortKeys } from './value.ts';
import { checkExpression } from './expression.ts';
import { unreadIn } from './unread.ts';

export type CompOp =
  | { op: 'set'; layer: string; path: string; value: unknown }
  | { op: 'key'; layer: string; path: string; t: number; v: unknown; e?: unknown }
  | { op: 'unkey'; layer: string; path: string; t: number }
  | { op: 'expr'; layer: string; path: string; x: string | null }
  | { op: 'addLayer'; layer: Partial<Layer> & { type: Layer['type'] }; index?: number }
  | { op: 'removeLayer'; layer: string }
  | { op: 'moveLayer'; layer: string; index: number }
  | { op: 'duplicate'; layer: string; name?: string }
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

/**
 * Applies `ops` to a copy of `comp`; returns the new comp (or throws, naming what was wrong).
 * `unread` gets what of it the engine does not know and leaves out, in words.
 */
export const applyOps = (comp: Comp, ops: CompOp[], unread?: string[]): Comp => {
  const c: Comp = JSON.parse(JSON.stringify(comp));
  for (const o of ops) {
    switch (o.op) {
      case 'set': {
        const l = findLayer(c, o.layer);
        const p = parts(o.path);
        if (p[0] === 'id') throw new Error('A layer keeps its id.');
        setAt(l as unknown as Bag, p, o.value);
        break;
      }
      case 'key': {
        const l = findLayer(c, o.layer);
        const p = parts(o.path);
        const cur = getAt(l, p);
        const e: Ease | undefined = o.e === undefined ? undefined : easeOf(o.e);
        if (o.e !== undefined && !e) throw new Error(`Ease "${JSON.stringify(o.e)}" is not one: linear, hold, a name (easeInOut, outBack…) or [x1, y1, x2, y2].`);
        const key: Key<unknown> = { t: Number(o.t), v: o.v, ...(e ? { e } : {}) };
        if (!Number.isFinite(key.t)) throw new Error('A key needs a time t (seconds).');
        let keys: Key<unknown>[] = isKeyed(cur as never) ? [...(cur as { k: Key<unknown>[] }).k] : isExpr(cur as never) && (cur as { k?: Key<unknown>[] }).k ? [...(cur as { k: Key<unknown>[] }).k] : [];
        keys = keys.filter((k) => Math.abs(k.t - key.t) > 1e-6);
        keys.push(key);
        keys = sortKeys(keys);
        setAt(l as unknown as Bag, p, isExpr(cur as never) ? { ...(cur as object), k: keys } : { k: keys });
        break;
      }
      case 'unkey': {
        const l = findLayer(c, o.layer);
        const p = parts(o.path);
        const cur = getAt(l, p) as { k?: Key<unknown>[]; x?: string } | undefined;
        if (!cur?.k) break;
        const keys = cur.k.filter((k) => Math.abs(k.t - Number(o.t)) > 1e-6);
        if (cur.x) setAt(l as unknown as Bag, p, { ...cur, k: keys });
        else setAt(l as unknown as Bag, p, keys.length === 0 ? keyedAt(cur.k, Number(o.t)) : keys.length === 1 ? keys[0].v : { k: keys });
        break;
      }
      case 'expr': {
        const l = findLayer(c, o.layer);
        const p = parts(o.path);
        const cur = getAt(l, p);
        if (o.x === null) {
          if (isExpr(cur as never)) {
            const e = cur as { k?: Key<unknown>[]; v?: unknown };
            setAt(l as unknown as Bag, p, e.k?.length ? { k: e.k } : e.v);
          }
          break;
        }
        const err = checkExpression(o.x);
        if (err) throw new Error(`The expression does not read: ${err}`);
        const base = isExpr(cur as never) ? { k: (cur as { k?: unknown }).k, v: (cur as { v?: unknown }).v } : isKeyed(cur as never) ? { k: (cur as { k: unknown }).k } : cur === undefined ? {} : { v: cur };
        setAt(l as unknown as Bag, p, { x: o.x, ...base });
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
        const copy: Layer = { ...JSON.parse(JSON.stringify(l)), id: layerId(), name: o.name ?? `${l.name ?? l.id} copy` };
        c.layers.splice(c.layers.indexOf(l), 0, copy);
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
        throw new Error(`Unknown op "${(o as { op: string }).op}". Ops: set, key, unkey, expr, addLayer, removeLayer, moveLayer, duplicate, comp, asset.`);
    }
  }
  unread?.push(...unreadIn(c));
  const out = normalizeComp(c);
  if (!out) throw new Error('The comp came out empty.');
  return out;
};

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
    layers: comp.layers.map((l, i) => ({
      index: i + 1,
      id: l.id,
      name: l.name,
      type: l.type,
      ...(l.text ? { text: typeof l.text.text === 'string' ? l.text.text : '(keyed)' } : {}),
      ...(l.parent ? { parent: l.parent } : {}),
      ...(l.matte ? { matte: l.matte } : {}),
      ...(l.masks?.length ? { masks: l.masks.length } : {}),
      ...(l.effects?.length ? { effects: l.effects.map((e) => e.type) } : {}),
      animated: animatedPaths(l).slice(0, 40),
    })),
  };
};
