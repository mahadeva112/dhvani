/**
 * Lottie (Bodymovin, After Effects' own export) to a motion comp and back, so
 * an animation made in After Effects opens here layer by layer, editable, and
 * a comp made here can go to LottieFiles or an app.
 */
import type { Comp, Ease, Key, Keyed, Layer, Mask, MaskMode, PathData, Prop, ShapeItem, TextAnimator, TextDoc, TextSelector, TextUnit, Transform } from './model.ts';
import { normalizeComp } from './model.ts';
import { checkExpression } from './expression.ts';
import { isExpr, isKeyed, isSpringy, keyedAt, sortKeys, toHex, parseColor, valueOf } from './value.ts';
import { isPlace } from './motionPath.ts';

type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const isObj = (v: unknown): v is J => typeof v === 'object' && v !== null && !Array.isArray(v);

// ---- Lottie → comp ---------------------------------------------------------

interface Ctx {
  fr: number;
  /** The layer's start (seconds) and stretch: keys come in comp frames. */
  start: number;
  stretch: number;
}

const handle = (h: unknown): number => (Array.isArray(h) ? Number(h[0]) : Number(h));
const easeOfKey = (k: J): Ease | undefined => {
  if (k.h === 1) return 'hold';
  if (!k.o || !k.i) return 'linear';
  const e: [number, number, number, number] = [handle(k.o.x), handle(k.o.y), handle(k.i.x), handle(k.i.y)];
  return e.every(Number.isFinite) ? e : 'linear';
};

/** A Lottie property as ours; `conv` turns its raw value (always an array or a path) into ours. */
const prop = <T>(p: unknown, c: Ctx, conv: (v: any) => T, fallback?: T): Prop<T> | undefined => { // eslint-disable-line @typescript-eslint/no-explicit-any
  if (!isObj(p)) return fallback;
  let out: Prop<T> | undefined;
  const keyed = p.a === 1 || (Array.isArray(p.k) && isObj(p.k[0]) && 't' in p.k[0]);
  if (keyed && Array.isArray(p.k)) {
    const keys: Key<T>[] = [];
    p.k.forEach((k: J, n: number) => {
      // Old files keep the end value on the key (e); new ones on the next key (s).
      const s = k.s ?? p.k[n - 1]?.e;
      if (s === undefined) return;
      // The handles of a place's curved way sit on the key it leaves: "to" its own, "ti" the next one's.
      const back = p.k[n - 1]?.ti;
      const bend = (h: unknown) => (Array.isArray(h) && h.some((x) => Number(x)) ? h.map(Number) : undefined);
      const [i, o] = [bend(back), bend(k.to)];
      keys.push({ t: (Number(k.t) / c.fr - c.start) / c.stretch, v: conv(s), e: easeOfKey(k), ...(i ? { i } : {}), ...(o ? { o } : {}) });
    });
    out = keys.length ? { k: keys } : fallback;
  } else out = p.k === undefined ? fallback : conv(p.k);
  if (typeof p.x === 'string' && !checkExpression(p.x)) {
    if (isKeyed(out)) return { x: p.x, k: out.k } as Prop<T>;
    return { x: p.x, ...(out !== undefined ? { v: out as T } : {}) } as Prop<T>;
  }
  return out;
};

const num1 = (v: unknown) => (Array.isArray(v) ? Number(v[0]) : Number(v)) || 0;
const vec = (v: unknown) => (Array.isArray(v) ? v.map(Number) : [Number(v) || 0, Number(v) || 0]);
const col = (v: unknown) => {
  const a = Array.isArray(v) ? v.map(Number) : [1, 1, 1];
  // Very old files give 0-255.
  const big = a.slice(0, 3).some((x) => x > 1);
  return toHex([a[0] / (big ? 255 : 1), a[1] / (big ? 255 : 1), a[2] / (big ? 255 : 1), a[3] === undefined ? 1 : a[3]]);
};
const pathOf = (v: unknown): PathData => {
  const p = (Array.isArray(v) ? v[0] : v) as J;
  if (!isObj(p)) return { v: [], i: [], o: [], c: false };
  return { v: (p.v ?? []).map((x: number[]) => [Number(x[0]), Number(x[1])]), i: (p.i ?? []).map((x: number[]) => [Number(x[0]), Number(x[1])]), o: (p.o ?? []).map((x: number[]) => [Number(x[0]), Number(x[1])]), c: Boolean(p.c) };
};

/** A position split into x and y (After Effects' Separate Dimensions): sampled every frame into one. */
const splitPos = (p: J, c: Ctx): Prop<number[]> | undefined => {
  const x = prop(p.x, c, num1, 0);
  const y = prop(p.y, c, num1, 0);
  const z = p.z ? prop(p.z, c, num1, 0) : undefined;
  const times = [x, y, z].flatMap((q) => (isKeyed(q) ? q.k.map((k) => k.t) : []));
  const at = (q: Prop<number> | undefined, t: number) => (isKeyed(q) ? keyedAt(sortKeys(q.k), t) : typeof q === 'number' ? q : 0);
  if (!times.length) return z !== undefined ? [at(x, 0), at(y, 0), at(z, 0)] : [at(x, 0), at(y, 0)];
  const t0 = Math.min(...times);
  const t1 = Math.max(...times);
  const keys: Key<number[]>[] = [];
  const step = 1 / c.fr;
  for (let t = t0; t <= t1 + 1e-9; t += step) keys.push({ t, v: z !== undefined ? [at(x, t), at(y, t), at(z, t)] : [at(x, t), at(y, t)] });
  return { k: keys };
};

const transformOf = (ks: J | undefined, c: Ctx, threeD: boolean): Transform => {
  if (!isObj(ks)) return {};
  const tr: Transform = {};
  tr.anchor = prop(ks.a, c, vec, [0, 0, 0]);
  tr.position = isObj(ks.p) && ks.p.s ? splitPos(ks.p, c) : prop(ks.p, c, vec, [0, 0, 0]);
  tr.scale = prop(ks.s, c, vec, [100, 100, 100]);
  tr.rotation = prop(threeD ? ks.rz ?? ks.r : ks.r, c, num1, 0);
  if (threeD) {
    tr.rotationX = prop(ks.rx, c, num1, 0);
    tr.rotationY = prop(ks.ry, c, num1, 0);
  }
  tr.opacity = prop(ks.o, c, num1, 100);
  if (ks.sk) tr.skew = prop(ks.sk, c, num1, 0);
  if (ks.sa) tr.skewAxis = prop(ks.sa, c, num1, 0);
  return tr;
};

const MASK_MODES: Record<string, MaskMode> = { a: 'add', s: 'subtract', i: 'intersect', l: 'lighten', d: 'darken', f: 'difference', n: 'none' };

const gradStops = (g: J, c: Ctx): Prop<[number, string][]> | undefined => {
  const count = Number(g?.p) || 0;
  const conv = (flat: number[]) => {
    const out: [number, string][] = [];
    for (let k = 0; k < count; k++) {
      const o = flat[k * 4];
      const a = flat.length >= count * 4 + count * 2 ? flat[count * 4 + k * 2 + 1] : 1;
      out.push([o, toHex([flat[k * 4 + 1], flat[k * 4 + 2], flat[k * 4 + 3], a ?? 1])]);
    }
    return out;
  };
  return prop(g?.k, c, (v) => conv(v as number[]));
};

const CAPS = ['butt', 'butt', 'round', 'square'] as const;
const JOINS = ['miter', 'miter', 'round', 'bevel'] as const;

const shapeItems = (list: J[], c: Ctx): ShapeItem[] => {
  const out: ShapeItem[] = [];
  for (const it of list ?? []) {
    if (!isObj(it) || it.hd) continue;
    switch (it.ty) {
      case 'gr': {
        const items = (it.it ?? []) as J[];
        const tr = items.find((x) => x?.ty === 'tr');
        out.push({
          ty: 'group',
          name: it.nm,
          items: shapeItems(items.filter((x) => x?.ty !== 'tr'), c),
          ...(tr
            ? {
                transform: {
                  anchor: prop(tr.a, c, vec, [0, 0]),
                  position: prop(tr.p, c, vec, [0, 0]),
                  scale: prop(tr.s, c, vec, [100, 100]),
                  rotation: prop(tr.r, c, num1, 0),
                  opacity: prop(tr.o, c, num1, 100),
                  ...(tr.sk ? { skew: prop(tr.sk, c, num1, 0), skewAxis: prop(tr.sa, c, num1, 0) } : {}),
                },
              }
            : {}),
        });
        break;
      }
      case 'rc':
        out.push({ ty: 'rect', size: prop(it.s, c, vec, [100, 100])!, position: prop(it.p, c, vec, [0, 0]), roundness: prop(it.r, c, num1, 0), reverse: it.d === 3 });
        break;
      case 'el':
        out.push({ ty: 'ellipse', size: prop(it.s, c, vec, [100, 100])!, position: prop(it.p, c, vec, [0, 0]), reverse: it.d === 3 });
        break;
      case 'sr':
        out.push({
          ty: 'star',
          kind: it.sy === 2 ? 'polygon' : 'star',
          points: prop(it.pt, c, num1, 5)!,
          position: prop(it.p, c, vec, [0, 0]),
          rotation: prop(it.r, c, num1, 0),
          innerRadius: prop(it.ir, c, num1, 25),
          outerRadius: prop(it.or, c, num1, 50)!,
          innerRoundness: prop(it.is, c, num1, 0),
          outerRoundness: prop(it.os, c, num1, 0),
        });
        break;
      case 'sh':
        out.push({ ty: 'path', path: prop(it.ks, c, pathOf)! });
        break;
      case 'fl':
        out.push({ ty: 'fill', color: prop(it.c, c, col, '#ffffff')!, opacity: prop(it.o, c, num1, 100), rule: it.r === 2 ? 'evenodd' : 'nonzero' });
        break;
      case 'st':
        out.push({
          ty: 'stroke',
          color: prop(it.c, c, col, '#ffffff')!,
          opacity: prop(it.o, c, num1, 100),
          width: prop(it.w, c, num1, 2)!,
          cap: CAPS[it.lc] ?? 'round',
          join: JOINS[it.lj] ?? 'round',
          miter: Number(it.ml) || 4,
          ...(Array.isArray(it.d) && it.d.length
            ? { dashes: it.d.filter((d: J) => d.n !== 'o').map((d: J) => prop(d.v, c, num1, 0)!), dashOffset: prop(it.d.find((d: J) => d.n === 'o')?.v, c, num1, 0) }
            : {}),
        });
        break;
      case 'gf':
      case 'gs':
        out.push({
          ty: it.ty === 'gf' ? 'gfill' : 'gstroke',
          kind: it.t === 2 ? 'radial' : 'linear',
          start: prop(it.s, c, vec, [0, 0])!,
          end: prop(it.e, c, vec, [100, 0])!,
          stops: gradStops(it.g, c) ?? [[0, '#ffffff'], [1, '#000000']],
          opacity: prop(it.o, c, num1, 100),
          ...(it.ty === 'gs' ? { width: prop(it.w, c, num1, 2), cap: CAPS[it.lc] ?? 'round', join: JOINS[it.lj] ?? 'round' } : {}),
        });
        break;
      case 'tm':
        out.push({ ty: 'trim', start: prop(it.s, c, num1, 0), end: prop(it.e, c, num1, 100), offset: prop(it.o, c, num1, 0), mode: it.m === 2 ? 'together' : 'individual' });
        break;
      case 'rp':
        out.push({
          ty: 'repeater',
          copies: prop(it.c, c, num1, 3)!,
          offset: prop(it.o, c, num1, 0),
          composite: it.m === 2 ? 'below' : 'above',
          transform: {
            anchor: prop(it.tr?.a, c, vec, [0, 0]),
            position: prop(it.tr?.p, c, vec, [100, 0]),
            scale: prop(it.tr?.s, c, vec, [100, 100]),
            rotation: prop(it.tr?.r, c, num1, 0),
            startOpacity: prop(it.tr?.so, c, num1, 100),
            endOpacity: prop(it.tr?.eo, c, num1, 100),
          },
        });
        break;
      case 'rd':
        out.push({ ty: 'round', radius: prop(it.r, c, num1, 0)! });
        break;
      case 'mm':
        out.push({ ty: 'merge', mode: (['add', 'add', 'add', 'subtract', 'intersect', 'exclude'] as const)[it.mm] ?? 'add' });
        break;
      case 'op':
        out.push({ ty: 'offset', amount: prop(it.a, c, num1, 0)!, join: JOINS[it.lj] ?? 'round' });
        break;
      case 'zz':
        out.push({ ty: 'zigzag', size: prop(it.s, c, num1, 10)!, ridges: prop(it.r, c, num1, 5)!, smooth: num1(it.pt?.k) === 2 });
        break;
      case 'pb':
        out.push({ ty: 'pucker', amount: prop(it.a, c, num1, 0)! });
        break;
      case 'tw':
        out.push({ ty: 'twist', angle: prop(it.a, c, num1, 0)!, center: prop(it.c, c, vec, [0, 0]) });
        break;
    }
  }
  return out;
};

const UNITS: TextUnit[] = ['chars', 'chars', 'charsNoSpaces', 'words', 'lines'];
const SHAPES = ['square', 'square', 'rampUp', 'rampDown', 'triangle', 'round', 'smooth'] as const;

const textOf = (t: J, c: Ctx, fonts: Map<string, J>): TextDoc | undefined => {
  const keys = (t?.d?.k ?? []) as J[];
  if (!keys.length) return undefined;
  const first = keys[0].s ?? {};
  const font = fonts.get(first.f) ?? {};
  const just = ['left', 'right', 'center'][Number(first.j) || 0] as TextDoc['justify'];
  const text: Prop<string> =
    keys.length > 1 ? { k: keys.map((k) => ({ t: (Number(k.t) / c.fr - c.start) / c.stretch, v: String(k.s?.t ?? '').replace(/\r/g, '\n'), e: 'hold' as const })) } : String(first.t ?? '').replace(/\r/g, '\n');
  const animators: TextAnimator[] = ((t.a ?? []) as J[]).map((an) => {
    const a = an.a ?? {};
    const s = an.s ?? {};
    const selectors: TextSelector[] = [];
    selectors.push({
      type: 'range',
      basedOn: UNITS[Number(s.b) || 1],
      units: s.r === 2 ? 'index' : 'percent',
      start: prop(s.s, c, num1, 0),
      end: prop(s.e, c, num1, 100),
      offset: prop(s.o, c, num1, 0),
      amount: prop(s.a, c, num1, 100),
      shape: SHAPES[Number(s.sh) || 1],
      smoothness: prop(s.sm, c, num1, 100),
      easeHigh: prop(s.xe, c, num1, 0),
      easeLow: prop(s.ne, c, num1, 0),
      randomize: s.rn === 1,
      mode: (['add', 'add', 'subtract', 'intersect', 'min', 'max', 'difference'] as const)[Number(s.m) || 1],
    });
    return {
      name: an.nm,
      selectors,
      props: {
        ...(a.p ? { position: prop(a.p, c, vec) } : {}),
        ...(a.a ? { anchor: prop(a.a, c, vec) } : {}),
        ...(a.s ? { scale: prop(a.s, c, vec) } : {}),
        ...(a.r ? { rotation: prop(a.r, c, num1) } : {}),
        ...(a.rx ? { rotationX: prop(a.rx, c, num1) } : {}),
        ...(a.ry ? { rotationY: prop(a.ry, c, num1) } : {}),
        ...(a.o ? { opacity: prop(a.o, c, num1) } : {}),
        ...(a.fc ? { fill: prop(a.fc, c, col) } : {}),
        ...(a.sc ? { stroke: prop(a.sc, c, col) } : {}),
        ...(a.sw ? { strokeWidth: prop(a.sw, c, num1) } : {}),
        ...(a.t ? { tracking: prop(a.t, c, (v) => num1(v) * 1000 / Math.max(1, Number(first.s) || 100)) } : {}),
        ...(a.sk ? { skew: prop(a.sk, c, num1) } : {}),
        ...(a.sa ? { skewAxis: prop(a.sa, c, num1) } : {}),
      },
    };
  });
  return {
    text,
    font: font.fFamily ?? first.f ?? 'Montserrat',
    weight: Number(font.fWeight) || (/bold|black|heavy/i.test(font.fStyle ?? '') ? 800 : 400),
    italic: /italic/i.test(font.fStyle ?? ''),
    size: Number(first.s) || 100,
    fill: first.fc ? col(first.fc) : '#ffffff',
    ...(first.sc ? { stroke: col(first.sc), strokeWidth: Number(first.sw) || 0, strokeOver: first.of !== false } : {}),
    tracking: Number(first.tr) || 0,
    leading: Number(first.lh) || undefined,
    justify: just,
    ...(Array.isArray(first.sz) ? { box: { w: Number(first.sz[0]), h: Number(first.sz[1]) } } : {}),
    anchorGrouping: (['chars', 'chars', 'words', 'lines', 'all'] as const)[Number(t.m?.g) || 1],
    ...(t.m?.a ? { groupAlign: prop(t.m.a, c, (v) => vec(v).map((x) => (x / Math.max(1, Number(first.s) || 100)) * 100)) } : {}),
    ...(animators.length ? { animators } : {}),
    ...(t.p && Number.isInteger(t.p.m) ? { path: { mask: t.p.m, first: prop(t.p.f, c, num1, 0), last: prop(t.p.l, c, num1, 0), perpendicular: num1(t.p.p?.k) !== 0, reverse: num1(t.p.r?.k) === 1 } } : {}),
  };
};

const layersOf = (list: J[], fr: number, assets: Map<string, J>, fonts: Map<string, J>, compW: number, compH: number): Layer[] => {
  const id = (ind: unknown) => `L${ind}`;
  const out: Layer[] = [];
  list.forEach((l, n) => {
    if (!isObj(l)) return;
    const start = (Number(l.st) || 0) / fr;
    const stretch = Number(l.sr) || 1;
    const c: Ctx = { fr, start, stretch };
    const threeD = l.ddd === 1;
    const base: Partial<Layer> = {
      id: id(l.ind ?? n + 1),
      name: l.nm,
      in: (Number(l.ip) || 0) / fr,
      out: (Number(l.op) || 0) / fr,
      start,
      ...(stretch !== 1 ? { stretch } : {}),
      ...(l.parent !== undefined ? { parent: id(l.parent) } : {}),
      ...(l.hd ? { hidden: true } : {}),
      ...(threeD ? { threeD: true } : {}),
      ...(l.mb ? { motionBlur: true } : {}),
      ...(l.ao === 1 ? { orient: true } : {}),
      transform: transformOf(l.ks, c, threeD),
    };
    const bm = ['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'colorDodge', 'colorBurn', 'hardLight', 'softLight', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity', 'add'][Number(l.bm) || 0] as Layer['blend'];
    if (bm && bm !== 'normal') base.blend = bm;
    if (Array.isArray(l.ef)) for (const fx of l.ef) {
      if (!isObj(fx) || !Array.isArray(fx.ef)) continue;
      const param = (i: number) => fx.ef[i]?.v;
      const shared = { name: fx.nm, enabled: fx.en !== 0 };
      const effects = base.effects ??= [];
      if (/^ADBE Gaussian Blur/.test(fx.mn)) effects.push({ ...shared, type:'gaussianBlur', p:{ blurriness:prop(param(0), c, num1, 10) } });
      if (fx.mn === 'ADBE Tint' || fx.ty === 20) effects.push({ ...shared, type:'tint', p:{
        black:prop(param(0),c,col,'#000000'), white:prop(param(1),c,col,'#ffffff'), amount:prop(param(2),c,num1,100) } });
      if (fx.mn === 'ADBE Fill' || fx.ty === 21) effects.push({ ...shared, type:'fill', p:{color:prop(param(2),c,col,'#ff0000')} });
    }
    if (Array.isArray(l.masksProperties) && l.hasMask !== false) {
      base.masks = l.masksProperties.map(
        (m: J): Mask => ({ name: m.nm, mode: MASK_MODES[m.mode] ?? 'add', path: prop(m.pt, c, pathOf)!, opacity: prop(m.o, c, num1, 100), expansion: prop(m.x, c, num1, 0), inverted: Boolean(m.inv) })
      );
    }
    const mt = Number(l.tt);
    if (mt >= 1 && mt <= 4) {
      const src = l.tp !== undefined ? id(l.tp) : list[n - 1] ? id(list[n - 1].ind ?? n) : undefined;
      if (src) base.matte = { layer: src, mode: (['alpha', 'alpha', 'alphaInv', 'luma', 'lumaInv'] as const)[mt] };
    }
    let layer: Layer | null = null;
    switch (l.ty) {
      case 0: {
        const a = assets.get(l.refId);
        if (!a) break;
        layer = {
          ...base,
          type: 'precomp',
          precomp: { comp: String(l.refId), ...(l.tm ? { timeRemap: prop(l.tm, c, num1) } : {}) },
          transform: { anchor: [0, 0], ...base.transform },
        } as Layer;
        break;
      }
      case 1:
        layer = { ...base, type: 'solid', solid: { color: l.sc ?? '#808080', w: Number(l.sw) || compW, h: Number(l.sh) || compH } } as Layer;
        break;
      case 2: {
        const a = assets.get(l.refId);
        if (!a) break;
        const src = a.e === 1 || String(a.p ?? '').startsWith('data:') ? String(a.p) : `${a.u ?? ''}${a.p ?? ''}`;
        layer = { ...base, type: 'image', image: { src, w: Number(a.w) || 100, h: Number(a.h) || 100 } } as Layer;
        break;
      }
      case 3:
        layer = { ...base, type: 'null' } as Layer;
        break;
      case 4:
        layer = { ...base, type: 'shape', shapes: shapeItems(l.shapes, c) } as Layer;
        break;
      case 5: {
        const text = textOf(l.t, c, fonts);
        if (text) layer = { ...base, type: 'text', text } as Layer;
        break;
      }
      case 13:
        layer = { ...base, type: 'camera', camera: { zoom: prop(l.pe, c, num1, compW * 1.38889) } } as Layer;
        if (l.ks?.p) layer.transform = { ...layer.transform, position: prop(l.ks.p, c, vec) };
        if (l.ks?.a) layer.camera = { ...layer.camera, poi: prop(l.ks.a, c, vec) };
        else layer.camera = { ...layer.camera, oneNode: true };
        break;
    }
    if (layer) out.push(layer);
  });
  return out;
};

/** A Lottie file as a comp (null when it is not one). */
export const lottieToComp = (raw: unknown): Comp | null => {
  if (!isObj(raw) || !Array.isArray(raw.layers)) return null;
  const fr = Number(raw.fr) || 30;
  const w = Number(raw.w) || 1920;
  const h = Number(raw.h) || 1080;
  const assets = new Map<string, J>(((raw.assets ?? []) as J[]).filter(isObj).map((a) => [String(a.id), a]));
  const fonts = new Map<string, J>(((raw.fonts?.list ?? []) as J[]).filter(isObj).map((f) => [String(f.fName), f]));
  const ip = (Number(raw.ip) || 0) / fr;
  const op = (Number(raw.op) || fr * 5) / fr;
  const comps: Record<string, Omit<Comp, 'assets'>> = {};
  for (const [id, a] of assets)
    if (Array.isArray(a.layers)) comps[id] = { w: Number(a.w) || w, h: Number(a.h) || h, fps: fr, duration: op, layers: layersOf(a.layers, fr, assets, fonts, Number(a.w) || w, Number(a.h) || h) };
  const comp: Comp = {
    name: typeof raw.nm === 'string' ? raw.nm : undefined,
    w,
    h,
    fps: fr,
    duration: Math.max(0.04, op - ip),
    layers: layersOf(raw.layers, fr, assets, fonts, w, h),
    ...(Object.keys(comps).length ? { assets: comps } : {}),
  };
  if (ip) comp.layers.forEach((l) => (l.start = (l.start ?? 0) - ip));
  return normalizeComp(comp) ?? null;
};

// ---- comp → Lottie ---------------------------------------------------------

const ease = (e: Ease | undefined) => {
  if (e === 'hold') return { h: 1 };
  const [x1, y1, x2, y2] = !e || e === 'linear' || isSpringy(e) ? [0.333, 0.333, 0.667, 0.667] : e;
  return { o: { x: [x1], y: [y1] }, i: { x: [x2], y: [y2] } };
};

const lprop = <T>(p: Prop<T> | undefined, fallback: T, fr: number, start: number, stretch: number, toL: (v: T) => unknown) => {
  if (p === undefined) return { a: 0, k: toL(fallback) };
  const keyed = isKeyed(p) ? p.k : isExpr(p) ? p.k : undefined;
  const expr = isExpr(p) ? { x: p.x } : {};
  if (keyed?.length) {
    const keys = sortKeys(keyed as Key<T>[]);
    // Lottie has no springs, and no one speed over several keys: those go frame by frame.
    const every = isKeyed(p) && Boolean(p.even) && keys.length > 2;
    const frame = 1 / (fr * Math.abs(stretch));
    const baked = keys.flatMap((k, n): Key<T>[] => {
      const next = keys[n + 1];
      if (!next || !(every || isSpringy(k.e))) return [k];
      const steps = Math.max(1, Math.min(600, Math.round((next.t - k.t) / frame)));
      return Array.from({ length: steps }, (_, j) => { const t = k.t + ((next.t - k.t) * j) / steps; return { t, v: j ? valueOf(isKeyed(p) ? p : { k: keys }, t) : every ? valueOf(p as Keyed<T>, t) : k.v }; });
    });
    return {
      a: 1,
      k: baked.map((k, n) => {
        const next = baked[n + 1];
        const bent = isPlace(k.v) && next && (k.o || next.i);
        return { t: (k.t * stretch + start) * fr, s: toL(k.v), ...ease(k.e), ...(bent ? { to: k.o ?? [0, 0], ti: next.i ?? [0, 0] } : {}) };
      }),
      ...expr,
    };
  }
  const v = isExpr(p) ? (p.v ?? fallback) : (p as T);
  return { a: 0, k: toL(v), ...expr };
};
const lcol = (v: unknown) => parseColor(v);

const lShapes = (items: ShapeItem[], P: <T>(p: Prop<T> | undefined, d: T, conv?: (v: T) => unknown) => unknown): J[] =>
  items.map((it): J => {
    switch (it.ty) {
      case 'group':
        return {
          ty: 'gr',
          nm: it.name ?? 'Group',
          it: [
            ...lShapes(it.items, P),
            {
              ty: 'tr',
              a: P(it.transform?.anchor, [0, 0]),
              p: P(it.transform?.position, [0, 0]),
              s: P(it.transform?.scale, [100, 100]),
              r: P(it.transform?.rotation, 0),
              o: P(it.transform?.opacity, 100),
              sk: P(it.transform?.skew, 0),
              sa: P(it.transform?.skewAxis, 0),
            },
          ],
        };
      case 'rect':
        return { ty: 'rc', s: P(it.size, [100, 100]), p: P(it.position, [0, 0]), r: P(it.roundness, 0), d: it.reverse ? 3 : 1 };
      case 'ellipse':
        return { ty: 'el', s: P(it.size, [100, 100]), p: P(it.position, [0, 0]), d: it.reverse ? 3 : 1 };
      case 'star':
        return { ty: 'sr', sy: it.kind === 'polygon' ? 2 : 1, pt: P(it.points, 5), p: P(it.position, [0, 0]), r: P(it.rotation, 0), ir: P(it.innerRadius, 25), or: P(it.outerRadius, 50), is: P(it.innerRoundness, 0), os: P(it.outerRoundness, 0) };
      case 'path':
        return { ty: 'sh', ks: P(it.path, { v: [], i: [], o: [], c: false }) };
      case 'fill':
        return { ty: 'fl', c: P(it.color, '#ffffff', lcol as never), o: P(it.opacity, 100), r: it.rule === 'evenodd' ? 2 : 1 };
      case 'stroke':
        return { ty: 'st', c: P(it.color, '#ffffff', lcol as never), o: P(it.opacity, 100), w: P(it.width, 2), lc: it.cap === 'butt' ? 1 : it.cap === 'square' ? 3 : 2, lj: it.join === 'miter' ? 1 : it.join === 'bevel' ? 3 : 2, ml: it.miter ?? 4 };
      case 'trim':
        return { ty: 'tm', s: P(it.start, 0), e: P(it.end, 100), o: P(it.offset, 0), m: it.mode === 'together' ? 2 : 1 };
      case 'repeater':
        return { ty: 'rp', c: P(it.copies, 3), o: P(it.offset, 0), m: it.composite === 'below' ? 2 : 1, tr: { a: P(it.transform?.anchor, [0, 0]), p: P(it.transform?.position, [100, 0]), s: P(it.transform?.scale, [100, 100]), r: P(it.transform?.rotation, 0), so: P(it.transform?.startOpacity, 100), eo: P(it.transform?.endOpacity, 100) } };
      case 'round':
        return { ty: 'rd', r: P(it.radius, 0) };
      case 'merge':
        return { ty: 'mm', mm: { add: 2, subtract: 3, intersect: 4, exclude: 5 }[it.mode ?? 'add'] };
      case 'zigzag':
        return { ty: 'zz', s: P(it.size, 10), r: P(it.ridges, 5), pt: { a: 0, k: it.smooth ? 2 : 1 } };
      case 'pucker':
        return { ty: 'pb', a: P(it.amount, 0) };
      case 'twist':
        return { ty: 'tw', a: P(it.angle, 0), c: P(it.center, [0, 0]) };
      case 'offset':
        return { ty: 'op', a: P(it.amount, 0), lj: 2 };
      default:
        return { ty: 'gr', it: [], nm: `(${it.ty} is not in Lottie)` };
    }
  });

/** A comp as a Lottie file. Effects and text animators beyond what Lottie players draw are left out. */
export const compToLottie = (comp: Comp): J => {
  const fr = comp.fps;
  const ids = new Map(comp.layers.map((l, k) => [l.id, k + 1]));
  const assets: J[] = [];
  const layerJ = (l: Layer, k: number, list: Layer[], idmap: Map<string, number>): J | null => {
    const start = l.start ?? 0;
    const stretch = l.stretch || 1;
    const P = <T>(p: Prop<T> | undefined, d: T, conv: (v: T) => unknown = (v) => (typeof v === 'number' ? [v] : v)) => lprop(p, d, fr, start, stretch, conv);
    const tr = l.transform ?? {};
    const size = l.solid ?? l.image ?? (l.precomp ? comp.assets?.[l.precomp.comp] : undefined);
    const defAnchor = size ? [size.w / 2, size.h / 2, 0] : [0, 0, 0];
    const ks: J = {
      a: P(tr.anchor, defAnchor),
      p: P(tr.position, [comp.w / 2, comp.h / 2, 0]),
      s: P(tr.scale, [100, 100, 100]),
      r: P(tr.rotation, 0),
      o: P(tr.opacity, 100),
      ...(l.threeD ? { rx: P(tr.rotationX, 0), ry: P(tr.rotationY, 0), rz: P(tr.rotation, 0) } : {}),
      ...(tr.skew !== undefined ? { sk: P(tr.skew, 0), sa: P(tr.skewAxis, 0) } : {}),
    };
    const base: J = {
      ddd: l.threeD ? 1 : 0,
      ind: idmap.get(l.id) ?? k + 1,
      nm: l.name ?? l.id,
      ip: (l.in ?? 0) * fr,
      op: (l.out ?? comp.duration) * fr,
      st: start * fr,
      sr: stretch,
      ks,
      ao: l.orient ? 1 : 0,
      bm: ['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'colorDodge', 'colorBurn', 'hardLight', 'softLight', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity', 'add'].indexOf(l.blend ?? 'normal'),
      ...(l.parent && idmap.has(l.parent) ? { parent: idmap.get(l.parent) } : {}),
      ...(l.hidden ? { hd: true } : {}),
    };
    if (l.masks?.length) {
      base.hasMask = true;
      base.masksProperties = l.masks.map((m) => ({ inv: Boolean(m.inverted), mode: Object.entries(MASK_MODES).find(([, v]) => v === (m.mode ?? 'add'))?.[0] ?? 'a', pt: P(m.path, { v: [], i: [], o: [], c: true }, (v) => v), o: P(m.opacity, 100), x: P(m.expansion, 0), nm: m.name ?? 'Mask' }));
    }
    if (l.matte) {
      base.tt = { alpha: 1, alphaInv: 2, luma: 3, lumaInv: 4 }[l.matte.mode];
      base.tp = idmap.get(l.matte.layer);
    }
    if (list.some((x) => x.matte?.layer === l.id)) base.td = 1;
    switch (l.type) {
      case 'shape':
        return { ...base, ty: 4, shapes: lShapes(l.shapes ?? [], P as never) };
      case 'solid':
        return { ...base, ty: 1, sc: typeof l.solid?.color === 'string' ? l.solid.color : '#808080', sw: l.solid?.w ?? comp.w, sh: l.solid?.h ?? comp.h };
      case 'null':
        return { ...base, ty: 3 };
      case 'image': {
        const id = `img_${assets.length}`;
        assets.push({ id, w: l.image?.w, h: l.image?.h, u: '', p: l.image?.src, e: l.image?.src.startsWith('data:') ? 1 : 0 });
        return { ...base, ty: 2, refId: id };
      }
      case 'precomp': {
        const a = comp.assets?.[l.precomp!.comp];
        if (!a) return null;
        if (!assets.some((x) => x.id === l.precomp!.comp)) {
          const inner = new Map(a.layers.map((x, j) => [x.id, j + 1]));
          assets.push({ id: l.precomp!.comp, layers: a.layers.map((x, j) => layerJ(x, j, a.layers, inner)).filter(Boolean) });
        }
        return { ...base, ty: 0, refId: l.precomp!.comp, w: a.w, h: a.h, ...(l.precomp?.timeRemap !== undefined ? { tm: P(l.precomp.timeRemap, 0) } : {}) };
      }
      case 'text': {
        const d = l.text!;
        const txt = typeof d.text === 'string' ? d.text : isKeyed(d.text) ? d.text.k[0]?.v ?? '' : '';
        return {
          ...base,
          ty: 5,
          t: {
            d: { k: [{ s: { s: typeof d.size === 'number' ? d.size : 100, f: d.font ?? 'Montserrat', t: String(txt).replace(/\n/g, '\r'), j: d.justify === 'left' ? 0 : d.justify === 'right' ? 1 : 2, tr: typeof d.tracking === 'number' ? d.tracking : 0, lh: typeof d.leading === 'number' ? d.leading : (typeof d.size === 'number' ? d.size : 100) * 1.2, ls: 0, fc: parseColor(typeof d.fill === 'string' ? d.fill : '#ffffff').slice(0, 3) }, t: 0 }] },
            p: {},
            m: { g: 1, a: { a: 0, k: [0, 0] } },
            a: [],
          },
        };
      }
      case 'camera':
        return { ...base, ty: 13, pe: P(l.camera?.zoom, comp.w * 1.38889) };
      default:
        return null;
    }
  };
  const layers = comp.layers.map((l, k) => layerJ(l, k, comp.layers, ids)).filter(Boolean);
  const fonts = [...new Set(comp.layers.filter((l) => l.text).map((l) => l.text!.font ?? 'Montserrat'))].map((f) => ({ fName: f, fFamily: f, fStyle: 'Bold', ascent: 75 }));
  return { v: '5.7.4', fr, ip: 0, op: comp.duration * fr, w: comp.w, h: comp.h, nm: comp.name ?? 'Dhvani comp', ddd: comp.layers.some((l) => l.threeD) ? 1 : 0, assets, layers, ...(fonts.length ? { fonts: { list: fonts } } : {}), markers: [] };
};

