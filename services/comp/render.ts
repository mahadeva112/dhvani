/**
 * Draws a comp at a time: layers from the bottom up, each on a canvas of its
 * own — content in its space (parents' transforms chained), then its masks,
 * effects, motion blur and echo, then its track matte, then blended onto the
 * comp. 3D layers are seen through the comp's camera (or a default one) and
 * sorted by depth. Adjustment layers apply their effects to all below them.
 */
import { grown } from './grow.ts';
import type { Comp, Effect, Heard, Layer, Mask, MatteMode, PathData } from './model.ts';
import { SURFACES } from './model.ts';
import { headingAt, numAt, propAt, vecAt, cssColor, isExpr, isKeyed, type PropCtx } from './value.ts';
import { heardAt, heardOf } from './heard.ts';
import { tracePath, pathBounds } from './path.ts';
import { apply as applyM, affine, identity, mul, translate, rotateX, rotateY, transformMatrix, type M4 } from './mat.ts';
import { drawShapes, shapePaths } from './shapes.ts';
import { drawText, layoutText } from './text.ts';
import { drawParticles, warp } from './dynamics.ts';
import { usesSandbox, loadSandbox } from './sandbox.ts';
import { previewClip, prepareClips, hasClip } from './stream.ts';
import { frameAt } from './media.ts';
import { drawMesh, clearGeometry } from './mesh.ts';
import { aroundOf, inSurroundings } from './light.ts';
import { drawModel, loadModel, modelBox, modelLoaded, modelTrouble, type ModelLook } from './glbDraw.ts';
import { runGpu, gpuComposite, gpuAvailable, openShutter } from './gpu.ts';
import { applyEffect, fxNum, fxStr } from './effects.ts';
import { madeMoves, type MadeEffect } from './made.ts';
import { CanvasPool, borrowCanvas, canvasBlend, makeCanvas, returnCanvas, sharedPool, type AnyCanvas, type Ctx2D } from './canvas.ts';
import type { EObject, EValue, Env } from './expression.ts';

type Pic = { canvas: AnyCanvas; ctx: Ctx2D };
type Asset = Omit<Comp, 'assets'>;

export interface RenderOpts {
  /** Expression errors land here (the editor shows them). */
  errors?: Set<string>;
  /** Precomps reachable by id (the top comp's assets). */
  assets?: Comp['assets'];
  /** How deep in precomps this is (stops loops). */
  depth?: number;
  /** Draw nothing but this layer (and what it needs). */
  only?: string;
  /** What is heard over the top comp, and the second of it this is: a precomp's layers move with it too. */
  heard?: Heard;
  heardTime?: number;
}

const hashStr = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) % 100000;
};

// ---- Images (loaded once, drawn when ready) ---------------------------------

type Decoded = HTMLImageElement | ImageBitmap;
const plates = new WeakMap<NonNullable<Layer['image']>, Map<string, Decoded>>();
const images = new Map<string, HTMLImageElement | ImageBitmap | 'loading' | 'failed'>();
export const COMP_LOADED = 'dhvani:plate-loaded';
const pendingImages = new Map<string, Promise<void>>();
const loadImage = (src: string): Promise<void> => {
  const have = images.get(src);
  if (have) return pendingImages.get(src) ?? Promise.resolve();
  if (typeof Image === 'undefined') return Promise.resolve();
  images.set(src, 'loading');
  const loading = new Promise<void>((done) => {
    const img = new Image();
    img.onload = () => {
      images.set(src, img);
      if (images.size > 1200) {
        for (const [key, value] of images) {
          if (value !== 'loading' && key !== src) images.delete(key);
          if (images.size <= 900) break;
        }
      }
      if (typeof window !== 'undefined') window.dispatchEvent(new Event(COMP_LOADED));
      done();
    };
    img.onerror = () => {
      images.set(src, 'failed');
      done();
    };
    img.src = src;
  }).finally(() => pendingImages.delete(src));
  pendingImages.set(src, loading);
  return loading;
};

const fontsOf = (c: Asset, out: Set<string>) => {
  // What a plate is measured against, in the font it had then.
  for (const { was } of c.grows?.lines ?? []) out.add(`${was.italic ? 'italic ' : ''}${was.weight ?? 700} 40px "${(was.font ?? 'Montserrat').replace(/"/g, '')}"`);
  for (const l of c.layers) if (l.text) out.add(`${l.text.italic ? 'italic ' : ''}${l.text.weight ?? 700} 40px "${(l.text.font ?? 'Montserrat').replace(/"/g, '')}"`);
};

/** Loads every image and font a comp needs, before frames are drawn for an MP4. */
export const compReady = async (comp: Comp): Promise<void> => {
  const all: Asset[] = [comp, ...Object.values(comp.assets ?? {})];
  const sources = all.flatMap(c => c.layers.flatMap(l => l.image?.src ? [l.image] : []));
  const fonts = new Set<string>();
  all.forEach((c) => fontsOf(c, fonts));
  await Promise.all([
    ...(hasClip(comp) ? [prepareClips(comp,0)] : []),
    ...(usesSandbox(comp) ? [loadSandbox()] : []),
    ...all.flatMap((c) => c.layers.flatMap((l) => (l.model?.src ? [loadModel(l.model.src)] : []))),
    ...sources.map(async source => {
      const decoded = plates.get(source) ?? new Map<string, Decoded>();
      plates.set(source, decoded);
      await Promise.all([source.src,...(source.frames ?? [])].map(async src => {
        if (decoded.has(src)) return;
        await loadImage(src);
        const img = images.get(src);
        if (img && typeof img !== 'string') decoded.set(src, img);
      }));
    }),
    ...(typeof document !== 'undefined' && document.fonts ? [...fonts].map((f) => document.fonts.load(f).catch(() => undefined)) : []),
  ]);
};

// ---- Time ------------------------------------------------------------------

const layerIn = (l: Layer) => l.in ?? 0;
const layerOut = (l: Layer, c: Asset) => l.out ?? c.duration;
const localTime = (l: Layer, t: number) => (t - (l.start ?? 0)) / (l.stretch || 1);
const compTime = (l: Layer, lt: number) => lt * (l.stretch || 1) + (l.start ?? 0);

// ---- Expressions: what a layer looks like to them ---------------------------

let exprDepth = 0;

interface Scene {
  comp: Asset;
  t: number;
  opts: RenderOpts;
  byId: Map<string, Layer>;
  /** One of many pictures that are laid over each other: each may be plainer. */
  quick?: boolean;
  batch?: {first:boolean;finish:boolean;failed:boolean;caster?:Parameters<typeof drawMesh>[6]['caster']};
}

const propCtx = (sc: Scene, l: Layer, lt: number, extra?: Env): PropCtx => ({
  t: lt,
  toComp: (x) => compTime(l, x),
  toLocal: (x) => localTime(l, x),
  seed: hashStr(l.id),
  errors: sc.opts.errors,
  fps: sc.comp.fps,
  env: { ...layerEnv(sc, l), ...(extra ?? {}) },
});

const obj = (o: Record<string, EValue>): EObject => Object.assign(Object.create(null), o);
/** Adds fields worked out only when an expression reads them, once: a layer's look must not work out every layer it hangs from. */
const lazily = (o: EObject, fields: Record<string, () => EValue>): EObject => {
  for (const [k, make] of Object.entries(fields)) {
    let done = false;
    let v: EValue;
    Object.defineProperty(o, k, { enumerable: true, configurable: true, get: () => (done ? v : ((done = true), (v = make()))) });
  }
  return o;
};

/** How much of its move a layer makes now, 0-1, from what is heard. */
const soundOn = (sc: Scene, l: Layer): number =>
  l.moves ? (heardAt(sc.opts.heard, l.moves.to, sc.opts.heardTime ?? sc.t, l.moves.settle) * l.moves.amount) / 100 : 0;

const transformAt = (sc: Scene, l: Layer, lt: number, pc?: PropCtx) => {
  const p = pc ?? { t: lt, toComp: (x: number) => compTime(l, x), toLocal: (x: number) => localTime(l, x), seed: hashStr(l.id), fps: sc.comp.fps, errors: sc.opts.errors, env: layerEnv(sc, l) };
  const tr = l.skipTransform ? {} : l.transform ?? {};
  const size = contentSize(l, sc);
  const defAnchor = size ? [size.w / 2, size.h / 2, 0] : [0, 0, 0];
  const middle = [sc.comp.w / 2, sc.comp.h / 2, 0];
  let position = vecAt(tr.position, middle, p);
  let scale = vecAt(tr.scale, [100, 100, 100], p);
  let facing = 0;
  if (l.orient && !l.skipTransform) {
    let way = isKeyed(tr.position) ? headingAt(tr.position, lt) : null;
    if (way === null && isExpr(tr.position)) {
      const [a, b] = [-0.01, 0.01].map((d) => vecAt(tr.position, middle, { ...p, t: lt + d }));
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) > 1e-4) way = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
    }
    facing = (way ?? 0) + (l.orientAngle ?? 0);
  }
  if (l.moves && l.moves.what !== 'glow' && !l.skipTransform) {
    const by = soundOn(sc, l);
    if (l.moves.what === 'size') scale = scale.map((v) => v * (1 + by));
    else position = position.map((v, d) => (d === 1 ? v - by * sc.comp.h * 0.25 : v));
  }
  return {
    anchor: vecAt(tr.anchor, defAnchor, p),
    position,
    scale,
    rotation: numAt(tr.rotation, 0, p) + facing,
    rotationX: numAt(tr.rotationX, 0, p),
    rotationY: numAt(tr.rotationY, 0, p),
    opacity: numAt(tr.opacity, 100, p),
    skew: numAt(tr.skew, 0, p),
    skewAxis: numAt(tr.skewAxis, 0, p),
  };
};

const contentSize = (l: Layer, sc: Scene): { w: number; h: number } | null => {
  if (l.solid) return { w: l.solid.w, h: l.solid.h };
  if (l.image) return { w: l.image.w, h: l.image.h };
  if (l.precomp) {
    const a = (sc.opts.assets ?? {})[l.precomp.comp];
    return a ? { w: a.w, h: a.h } : null;
  }
  if (l.type === 'adjustment') return { w: sc.comp.w, h: sc.comp.h };
  return null;
};

/** The layer's matrix to comp space at comp time t (its parents' chained). */
const worldMatrix = (sc: Scene, l: Layer, t: number, seen = new Set<string>()): M4 => {
  const lt = localTime(l, t);
  const tr = exprDepth > 6 ? null : (() => {
    exprDepth++;
    try {
      return transformAt(sc, l, lt);
    } finally {
      exprDepth--;
    }
  })();
  const own = tr
    ? transformMatrix({ ...tr, position: l.threeD ? tr.position : [tr.position[0], tr.position[1], 0], rotationX: l.threeD ? tr.rotationX : 0, rotationY: l.threeD ? tr.rotationY : 0 })
    : identity();
  const parent = l.parent ? sc.byId.get(l.parent) : undefined;
  if (!parent || seen.has(parent.id) || parent.id === l.id) return own;
  seen.add(l.id);
  return mul(worldMatrix(sc, parent, t, seen), own);
};

let ruler: Ctx2D | null | undefined;
/** The box round a layer's content before its transform: for an expression that fits a plate to its words. */
const sourceRect = (sc: Scene, l: Layer, lt: number): EObject => {
  const of = (x: number, y: number, w: number, h: number) => obj({ left: x, top: y, width: w, height: h });
  if (exprDepth > 6) return of(0, 0, 0, 0);
  exprDepth++;
  try {
    const pc = propCtx(sc, l, lt);
    if (l.text) {
      if (ruler === undefined) ruler = makeCanvas(4, 4)?.ctx ?? null;
      // With nothing to measure on (as in tests), a guess a little wider than most letters.
      if (!ruler) {
        const size = numAt(l.text.size, 100, pc);
        const rows = String(propAt(l.text.text, '', pc) ?? '').split('\n');
        return of(0, -size * 0.8, Math.max(...rows.map((r) => Array.from(r).length)) * size * 0.62, size * 1.2 * rows.length);
      }
      const lay = layoutText(ruler, l.text, pc);
      const left = Math.min(...lay.lines.map((n) => n.x0));
      return of(left, lay.box.y, Math.max(...lay.lines.map((n) => n.x0 + n.w)) - left, lay.box.h);
    }
    if (l.shapes) {
      const b = pathBounds(shapePaths(l.shapes, pc));
      return of(b.x, b.y, b.w, b.h);
    }
    const size = contentSize(l, sc);
    return of(0, 0, size?.w ?? sc.comp.w, size?.h ?? sc.comp.h);
  } finally {
    exprDepth--;
  }
};

const layerEnv = (sc: Scene, l: Layer): Env => {
  const index = sc.comp.layers.indexOf(l) + 1;
  const layerObj = (x: Layer): EObject => {
    const lt = localTime(x, sc.t);
    const get = () => {
      if (exprDepth > 6) return null;
      exprDepth++;
      try {
        return transformAt(sc, x, lt);
      } finally {
        exprDepth--;
      }
    };
    let transform: EObject | undefined;
    const placed = () => {
      if (transform) return transform;
      const tr = get();
      return (transform = obj({
        position: tr?.position ?? [0, 0],
        anchorPoint: tr?.anchor ?? [0, 0],
        scale: tr?.scale ?? [100, 100],
        rotation: tr?.rotation ?? 0,
        xRotation: tr?.rotationX ?? 0,
        yRotation: tr?.rotationY ?? 0,
        opacity: tr?.opacity ?? 100,
      }));
    };
    const size = contentSize(x, sc);
    return lazily(obj({
      name: x.name ?? x.id,
      index: sc.comp.layers.indexOf(x) + 1,
      inPoint: layerIn(x),
      outPoint: layerOut(x, sc.comp),
      startTime: x.start ?? 0,
      width: size?.w ?? sc.comp.w,
      height: size?.h ?? sc.comp.h,
      text: obj({ sourceText: x.text ? String(propAt(x.text.text, '', lt) ?? '') : '' }),
      // As in After Effects: the box round what the layer draws, in its own space (a text's: as wide as its words are set).
      sourceRectAtTime: () => sourceRect(sc, x, lt),
      toComp: (p: EValue) => {
        const m = worldMatrix(sc, x, sc.t);
        const v = Array.isArray(p) ? p.map(Number) : [0, 0];
        const r = applyM(m, v[0] ?? 0, v[1] ?? 0, v[2] ?? 0);
        return Array.isArray(p) && p.length > 2 ? r : [r[0], r[1]];
      },
      effect: (name: EValue) => (param: EValue) => {
        const e = (x.effects ?? []).find((f) => f.name === name || f.type === name);
        if (!e) return undefined;
        const k = String(param);
        const v = e.p?.[k];
        return v === undefined ? undefined : (propAt(v as never, 0 as never, lt) as EValue);
      },
    }), {
      transform: placed,
      position: () => placed().position,
      scale: () => placed().scale,
      rotation: () => placed().rotation,
      opacity: () => placed().opacity,
      anchorPoint: () => placed().anchorPoint,
    });
  };
  const thisComp = obj({
    name: sc.comp.name ?? 'Comp',
    width: sc.comp.w,
    height: sc.comp.h,
    duration: sc.comp.duration,
    frameDuration: 1 / sc.comp.fps,
    numLayers: sc.comp.layers.length,
    layer: (key: EValue) => {
      const x = typeof key === 'number' ? sc.comp.layers[key - 1] : sc.comp.layers.find((y) => (y.name ?? y.id) === key || y.id === key);
      return x ? layerObj(x) : undefined;
    },
  });
  // thisLayer without its own transform (an expression on it would read itself).
  const self = obj({
    name: l.name ?? l.id,
    index,
    inPoint: layerIn(l),
    outPoint: layerOut(l, sc.comp),
    startTime: l.start ?? 0,
    width: contentSize(l, sc)?.w ?? sc.comp.w,
    height: contentSize(l, sc)?.h ?? sc.comp.h,
  });
  return {
    thisComp,
    thisLayer: self,
    beat: l.beat ? numAt(l.beat, 0, { t: localTime(l, sc.t) }) : 100 * heardAt(sc.opts.heard, 'beat', sc.opts.heardTime ?? sc.t),
    audioLevel: l.audioLevel ? numAt(l.audioLevel, 0, { t: localTime(l, sc.t) }) : 100 * heardAt(sc.opts.heard, 'music', sc.opts.heardTime ?? sc.t),
    music: 100 * heardAt(sc.opts.heard, 'music', sc.opts.heardTime ?? sc.t),
    voice: 100 * heardAt(sc.opts.heard, 'voice', sc.opts.heardTime ?? sc.t),
    index,
    inPoint: layerIn(l),
    outPoint: layerOut(l, sc.comp),
    comp: (name: EValue) => {
      const a = sc.opts.assets?.[String(name)];
      return a ? obj({ name: String(name), width: a.w, height: a.h, duration: a.duration }) : undefined;
    },
    parent: l.parent && sc.byId.get(l.parent) ? layerObj(sc.byId.get(l.parent)!) : undefined,
  };
};

// ---- Camera ----------------------------------------------------------------

interface Cam {
  pos: number[];
  r: number[];
  d: number[];
  f: number[];
  zoom: number;
  focus?: number;
  aperture?: number;
}
const norm = (v: number[]) => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const rotAbout = (v: number[], axis: number[], deg: number) => {
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const k = norm(axis);
  const kv = cross(k, v);
  const kd = dot(k, v);
  return [0, 1, 2].map((i) => v[i] * c + kv[i] * s + k[i] * kd * (1 - c));
};

const cameraAt = (sc: Scene): Cam => {
  const comp = sc.comp;
  const zoomDef = comp.w * 1.38889;
  const cam = sc.comp.layers.find((l) => l.type === 'camera' && !l.hidden && sc.t >= layerIn(l) && sc.t < layerOut(l, comp));
  if (!cam) return { pos: [comp.w / 2, comp.h / 2, -zoomDef], r: [1, 0, 0], d: [0, 1, 0], f: [0, 0, 1], zoom: zoomDef };
  const lt = localTime(cam, sc.t);
  const pc = propCtx(sc, cam, lt);
  const zoom = numAt(cam.camera?.zoom, zoomDef, pc);
  const tr = cam.transform ?? {};
  let pos = vecAt(tr.position, [comp.w / 2, comp.h / 2, -zoom], pc);
  if (cam.parent && sc.byId.get(cam.parent)) pos = applyM(worldMatrix(sc, sc.byId.get(cam.parent)!, sc.t), pos[0], pos[1], pos[2] ?? 0);
  let f: number[];
  if (cam.camera?.oneNode) f = [0, 0, 1];
  else {
    const poi = vecAt(cam.camera?.poi, [comp.w / 2, comp.h / 2, 0], pc);
    const orbit = numAt(cam.camera?.orbit,0,pc);
    const elevation = numAt(cam.camera?.elevation,0,pc);
    const dolly = numAt(cam.camera?.dolly,0,pc);
    if (orbit || elevation || dolly) {
      const delta = pos.map((v,i) => v-poi[i]);
      const radius = Math.max(1,Math.hypot(...delta)-dolly);
      const axis = norm(cross([0,1,0],delta));
      const pitched = rotAbout(norm(delta),axis,elevation);
      pos = rotAbout(pitched,[0,1,0],orbit).map((v,i) => poi[i]+radius*v);
    }
    f = norm([poi[0] - pos[0], poi[1] - pos[1], (poi[2] ?? 0) - (pos[2] ?? 0)]);
  }
  let r = norm(cross([0, 1, 0], f));
  if (!Number.isFinite(r[0]) || Math.hypot(r[0], r[1], r[2]) < 1e-6) r = [1, 0, 0];
  let d = cross(f, r);
  const rx = numAt(tr.rotationX, 0, pc);
  const ry = numAt(tr.rotationY, 0, pc);
  const rz = numAt(tr.rotation, 0, pc);
  if (rx) {
    f = rotAbout(f, r, -rx);
    d = rotAbout(d, r, -rx);
  }
  if (ry) {
    f = rotAbout(f, d, ry);
    r = rotAbout(r, d, ry);
  }
  if (rz) {
    r = rotAbout(r, f, rz);
    d = rotAbout(d, f, rz);
  }
  return { pos: [pos[0], pos[1], pos[2] ?? 0], r, d, f, zoom,
    focus: numAt(cam.camera?.focus, zoom, pc),
    aperture: cam.camera?.dof ? numAt(cam.camera.aperture, 30, pc) : 0 };
};

const project = (cam: Cam, comp: Asset, p: number[]): [number, number, number] => {
  const v = [p[0] - cam.pos[0], p[1] - cam.pos[1], (p[2] ?? 0) - cam.pos[2]];
  const Z = dot(v, cam.f);
  const X = dot(v, cam.r);
  const Y = dot(v, cam.d);
  const z = Math.max(1e-3, Z);
  return [comp.w / 2 + (cam.zoom * X) / z, comp.h / 2 + (cam.zoom * Y) / z, Z];
};

// ---- A layer's picture -----------------------------------------------------

/** The box of a layer's content in its own space (3D layers are drawn flat into it first). */
/** "#rrggbb" as shares of one; undefined when it is no such colour. */
const rgbOf = (v: unknown): number[] | undefined => {
  const hex = typeof v === 'string' && /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(v) ? v.slice(1) : null;
  if (!hex) return undefined;
  const full = hex.length === 3 ? [...hex].map((x) => x + x).join('') : hex;
  return [0, 2, 4].map((k) => parseInt(full.slice(k, k + 2), 16) / 255);
};

/** A light's colour with its strength (0 to 1) as the fourth; undefined when it is off. */
const lightOf = (strength: Layer['fillLight'], color: Layer['fillColor'], pc: PropCtx): number[] | undefined => {
  const on = Math.max(0, Math.min(2, numAt(strength, 0, pc) / 100));
  return on > 0 ? [...(rgbOf(color === undefined ? undefined : propAt(color, '#ffffff', pc)) ?? [1, 1, 1]), on] : undefined;
};

/** How far a text's animators may carry its letters off their places, in layer pixels: a 3D text is drawn on a flat sheet first, and what is past the sheet's edge would be cut off. */
const animatorReach = (l: Layer, letters: number, size: number, pc: PropCtx) => {
  let x = 0;
  let y = 0;
  let grow = 1;
  for (const an of l.text?.animators ?? []) {
    const p = an.props ?? {};
    for (const v of [p.position, p.lineSpacing]) {
      if (v === undefined) continue;
      const at = vecAt(v, [0, 0], pc);
      x += Math.abs(at[0] ?? 0);
      y += Math.abs(at[1] ?? 0);
    }
    if (p.tracking !== undefined) x += (Math.abs(numAt(p.tracking, 0, pc)) / 1000) * size * letters;
    if (p.scale !== undefined) grow = Math.max(grow, ...vecAt(p.scale, [100, 100], pc).slice(0, 2).map((v) => Math.abs(v) / 100));
    if (p.blur !== undefined) { const b = 2 * Math.max(...vecAt(p.blur, [0, 0], pc).slice(0, 2)); x += b; y += b; }
  }
  return { x: x + (grow - 1) * size, y: y + (grow - 1) * size };
};

/** A new model's size: near half of the picture's shorter side. */
export const modelSize = (comp: Pick<Comp, 'w' | 'h'>) => Math.round(Math.min(comp.w, comp.h) * 0.55);

/** The layer's own box. `tight`: round what is seen (the editor's handles), not the sheet it is drawn on. */
const contentBox = (sc: Scene, l: Layer, pc: PropCtx, measure: Ctx2D, tight = false): { x: number; y: number; w: number; h: number } => {
  if (l.model) {
    // Its middle is the layer's own place.
    const side = numAt(l.model.size, modelSize(sc.comp), pc);
    const [w, h] = modelBox(l.model.src, side) ?? (l.model.dims ?? [1, 1]).map((d) => d * side);
    return { x: -w / 2, y: -h / 2, w, h };
  }
  const size = contentSize(l, sc);
  if (size) return { x: 0, y: 0, ...size };
  if (l.text) {
    const lay = layoutText(measure, l.text, pc);
    if (tight) {
      const x = Math.min(...lay.lines.map((ln) => ln.x0));
      const right = Math.max(...lay.lines.map((ln) => ln.x0 + ln.w));
      const m = lay.size * 0.08;
      return { x: x - m, y: lay.box.y - m, w: Math.max(lay.size * 0.3, right - x) + 2 * m, h: lay.box.h + 2 * m };
    }
    const m = lay.size * 1.5;
    const reach = animatorReach(l, Math.max(...lay.lines.map((_, li) => lay.glyphs.filter((g) => g.line === li).length)), lay.size, pc);
    return { x: lay.box.x - m - reach.x, y: lay.box.y - m - reach.y, w: lay.box.w + 2 * (m + reach.x), h: lay.box.h + 2 * (m + reach.y) };
  }
  if (l.shapes) {
    const b = pathBounds(shapePaths(l.shapes, pc));
    const m = tight ? 0 : Math.max(40, Math.max(b.w, b.h) * 0.25);
    return { x: b.x - m, y: b.y - m, w: b.w + 2 * m, h: b.h + 2 * m };
  }
  return { x: 0, y: 0, w: sc.comp.w, h: sc.comp.h };
};

const maskPath = (l: Layer, i: number, pc: PropCtx): PathData | null => {
  const m = l.masks?.[i];
  return m ? propAt(m.path, { v: [], i: [], o: [], c: true }, pc) : null;
};

/** The layer's masks as an alpha picture, drawn with the transform `setT` puts on a canvas (a clip's too, services/clipMaskDraw.ts). */
export const maskPicture = (masks: Mask[], pc: PropCtx, w: number, h: number, setT: (c: Ctx2D) => void, blurScale: number): Pic | null => {
  const used = masks.filter((m) => m.mode !== 'none');
  if (!used.length) return null;
  const acc = borrowCanvas(w, h);
  if (!acc) return null;
  const first = used[0].mode ?? 'add';
  if (first === 'subtract' || first === 'intersect' || first === 'darken') {
    acc.ctx.fillStyle = '#000';
    acc.ctx.fillRect(0, 0, w, h);
  }
  for (const m of used) {
    const one = borrowCanvas(w, h);
    if (!one) continue;
    const c = one.ctx;
    const feather = Math.max(0, numAt(m.feather, 0, pc)) * blurScale;
    const expansion = numAt(m.expansion, 0, pc);
    const opacity = Math.max(0, Math.min(1, numAt(m.opacity, 100, pc) / 100));
    const path = propAt(m.path, { v: [], i: [], o: [], c: true }, pc);
    if (feather > 0.05) c.filter = `blur(${(feather / 2).toFixed(2)}px)`;
    setT(c);
    c.beginPath();
    tracePath(c, path);
    c.fillStyle = '#000';
    c.fill();
    if (expansion > 0) {
      c.lineWidth = expansion * 2;
      c.lineJoin = 'round';
      c.strokeStyle = '#000';
      c.stroke();
    } else if (expansion < 0) {
      c.globalCompositeOperation = 'destination-out';
      c.lineWidth = -expansion * 2;
      c.lineJoin = 'round';
      c.stroke();
    }
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.filter = 'none';
    if (m.inverted) {
      c.globalCompositeOperation = 'xor';
      c.fillStyle = '#000';
      c.fillRect(0, 0, w, h);
    }
    const mode = m.mode ?? 'add';
    acc.ctx.globalAlpha = opacity;
    acc.ctx.globalCompositeOperation =
      mode === 'subtract' ? 'destination-out' : mode === 'intersect' || mode === 'darken' ? 'destination-in' : mode === 'difference' ? 'xor' : 'source-over';
    acc.ctx.drawImage(one.canvas as CanvasImageSource, 0, 0);
    acc.ctx.globalAlpha = 1;
    acc.ctx.globalCompositeOperation = 'source-over';
    returnCanvas(one);
  }
  return acc;
};

export const applyMask = (pic: { canvas: AnyCanvas; ctx: Ctx2D }, mask: Pic | null, gpu=false) => {
  if (!mask) return;
  pic.ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (gpu && gpuComposite(pic,mask.canvas,'mask',1)) {returnCanvas(mask); return;}
  pic.ctx.globalCompositeOperation = 'destination-in';
  pic.ctx.drawImage(mask.canvas as CanvasImageSource, 0, 0);
  pic.ctx.globalCompositeOperation = 'source-over';
  returnCanvas(mask);
};

/** Draws a layer's own content in its own space on ctx (transform already set). */
const drawContent = (sc: Scene, l: Layer, pc: PropCtx, ctx: Ctx2D, pxScale: number, w: number, h: number, glyph?: Parameters<typeof drawText>[6]) => {
  if (l.solid) {
    ctx.fillStyle = cssColor(propAt(l.solid.color, '#808080', pc));
    ctx.fillRect(0, 0, l.solid.w, l.solid.h);
  } else if (l.image) {
    if(l.image.clip){
      const video=previewClip(l,pc.t);
      if(video)ctx.drawImage(video,0,0,l.image.w,l.image.h);
      return;
    }
    const src = frameAt(l.image, pc.t);
    const img = plates.get(l.image)?.get(src) ?? images.get(src);
    if (img && img !== 'loading' && img !== 'failed') ctx.drawImage(img as CanvasImageSource, 0, 0, l.image.w, l.image.h);
    else if (!img) void loadImage(src);
  } else if (l.text) {
    drawText(ctx, l.text, pc, pxScale, () => {
      const p = l.text?.path;
      if (!p) return null;
      if (p.path) return propAt(p.path, { v: [], i: [], o: [], c: false }, pc);
      return maskPath(l, p.mask ?? 0, pc);
    }, hashStr(l.id), glyph);
  } else if (l.particles) drawParticles(ctx, l.particles, pc, hashStr(l.id));
  else if (l.shapes) drawShapes(ctx, l.shapes, pc, w, h, hashStr(l.id));
  else if (l.precomp) {
    const a = sc.opts.assets?.[l.precomp.comp];
    if (!a || (sc.opts.depth ?? 0) > 6) return;
    const nt = l.precomp.timeRemap !== undefined ? numAt(l.precomp.timeRemap, pc.t, pc) : pc.t;
    const res = Math.max(0.05, pxScale);
    const sub = borrowCanvas(a.w * res, a.h * res);
    if (!sub) return;
    renderComp(sub.ctx, { ...a, assets: sc.opts.assets }, nt, a.w * res, a.h * res, { ...sc.opts, depth: (sc.opts.depth ?? 0) + 1, only: undefined, heardTime: sc.opts.heardTime ?? sc.t });
    ctx.drawImage(sub.canvas as CanvasImageSource, 0, 0, a.w, a.h);
    returnCanvas(sub);
  }
};

const fxCtx = (sc: Scene, pc: PropCtx, w: number, h: number, s: number) => ({ w, h, s, pc });

/** A 3D model with its own lights, and its shadow and mirror picture on an unseen floor under it. */
const modelSample = (sc: Scene, l: Layer, pc: PropCtx, ctx: Ctx2D, M: M4, w: number, h: number, s: number, cam: Cam) => {
  const m = l.model!;
  if (!modelLoaded(m.src)) {
    const trouble = modelTrouble(m.src);
    if (trouble) sc.opts.errors?.add(`${m.name ?? 'The 3D model'}: ${trouble}`);
    else void loadModel(m.src);
    return;
  }
  const size = Math.max(1, numAt(m.size, modelSize(sc.comp), pc));
  const spin = numAt(m.spin, 0, pc) * pc.t;
  const at = spin ? mul(M, rotateY(spin)) : M;
  const named = m.animation === undefined ? 0 : (m.animations ?? []).findIndex((a) => a.name === m.animation);
  const middle = applyM(M, 0, 0, 0);
  const source = vecAt(l.lightPosition, [middle[0] - sc.comp.w * 0.45, middle[1] - sc.comp.w * 0.5, middle[2] - sc.comp.w * 0.7], pc);
  const strength = (v: number[] | undefined, by: number) => v && [...v.slice(0, 3), v[3] * by];
  const look: ModelLook = {
    animation: named,
    time: (pc.t * numAt(m.speed, 100, pc)) / 100,
    surroundings: m.surroundings ?? 'studio',
    exposure: Math.max(0, numAt(m.brightness, 100, pc) / 100),
    light: {
      at: [source[0], source[1], source[2] ?? -sc.comp.w],
      to: middle,
      kind: l.lightType === 'spot' ? 2 : l.lightType === 'point' ? 1 : 0,
      cone: Math.cos((Math.max(1, Math.min(179, numAt(l.spotAngle, 45, pc))) * Math.PI) / 360),
      color: rgbOf(l.lightColor === undefined ? undefined : propAt(l.lightColor, '#ffffff', pc)) ?? [1, 1, 1],
      strength: Math.max(0, numAt(l.lighting, 60, pc) / 100) * 1.5,
    },
    fill: strength(lightOf(l.fillLight, l.fillColor, pc), 1.4),
    fillAt: vecAt(l.fillPosition, [sc.comp.w * 1.1, sc.comp.h * 0.8, -sc.comp.w * 0.5], pc).slice(0, 3),
    rim: lightOf(l.rimLight, l.rimColor, pc),
  };
  const [shade, mirror] = [l.floorShadow, l.floorReflection].map((p) => Math.max(0, Math.min(1, numAt(p, 0, pc) / 100)));
  if (shade > 0 || mirror > 0) {
    const [bw, bh, bd] = modelBox(m.src, size)!;
    const corners = [-0.5, 0.5].flatMap((x) => [-0.5, 0.5].flatMap((y) => [-0.5, 0.5].map((z) => applyM(at, x * bw, y * bh, z * bd))));
    const floor = Math.max(...corners.map((p) => p[1]));
    const under = borrowCanvas(w, h);
    if (under) {
      if (shade > 0) {
        // Laid flat along the light, which always comes from over the floor.
        const from = look.light.at.map((v, k) => v - middle[k]);
        const down = -Math.max(0.35 * Math.hypot(from[0], from[2]), Math.abs(from[1]), 1e-6);
        const [sx, sz] = [from[0] / down, from[2] / down];
        const lay: M4 = [1, 0, 0, 0, -sx, 0.0001, -sz, 0, 0, 0, 1, 0, sx * floor, floor * 0.9999, sz * floor, 1];
        if (drawModel(under.ctx, m.src, mul(lay, at), size, cam, s, { ...look, shadow: true })) {
          ctx.save();
          ctx.globalAlpha = shade * 0.8;
          ctx.filter = `blur(${Math.max(1, size * 0.02 * s)}px)`;
          ctx.drawImage(under.canvas as CanvasImageSource, 0, 0);
          ctx.restore();
        }
      }
      if (mirror > 0) {
        under.ctx.setTransform(1, 0, 0, 1, 0, 0);
        under.ctx.clearRect(0, 0, w, h);
        const flip: M4 = [1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0, 0, 2 * floor, 0, 1];
        if (drawModel(under.ctx, m.src, mul(flip, at), size, cam, s, look)) {
          const y = project(cam, sc.comp, [middle[0], floor, middle[2]])[1] * s;
          const high = Math.max(20, ...corners.map((p) => y - project(cam, sc.comp, p)[1] * s));
          const fade = under.ctx.createLinearGradient(0, y, 0, y + high * 0.85);
          fade.addColorStop(0, 'rgba(0,0,0,1)');
          fade.addColorStop(1, 'rgba(0,0,0,0)');
          under.ctx.globalCompositeOperation = 'destination-in';
          under.ctx.fillStyle = fade;
          under.ctx.fillRect(0, 0, w, h);
          under.ctx.globalCompositeOperation = 'source-over';
          ctx.save();
          ctx.globalAlpha = mirror;
          ctx.filter = `blur(${Math.max(0.3, 1.2 * s)}px)`;
          ctx.drawImage(under.canvas as CanvasImageSource, 0, 0);
          ctx.restore();
        }
      }
      returnCanvas(under);
    }
  }
  if (!drawModel(ctx, m.src, at, size, cam, s, look)) sc.opts.errors?.add(`${m.name ?? 'The 3D model'}: 3D models need a graphics card with WebGL 2, which is not there`);
};

/**
 * One sample of a layer at comp time t, on a comp-sized canvas (`s` device
 * pixels per comp pixel), with its masks and effects; opacity not yet applied.
 */
const layerSample = (sc: Scene, l: Layer, t: number, w: number, h: number, s: number, pool: CanvasPool, cam: Cam | null, pose?: M4): Pic | null => {
  const pic = pool.take();
  if (!pic) return null;
  const lt = localTime(l, t);
  const scene = { ...sc, t };
  const pc = propCtx(scene, l, lt);
  const M = pose ?? worldMatrix(scene, l, t);
  const ctx = pic.ctx;
  if (l.type === 'model') {
    if (l.model?.src) modelSample(scene, l, pc, ctx, M, w, h, s, cam ?? cameraAt(scene));
    return pic;
  }
  if (l.threeD && cam) {
    // Rasterize once in local space, including masks, before projecting the material.
    const box = contentBox(scene, l, pc, ctx);
    const sx = Math.max(Math.hypot(...M.slice(0, 3)), Math.hypot(...M.slice(4, 7)));
    if (!(box.w > 0 && box.h > 0)) {
      if(sc.batch) sc.batch.failed=true;
      return pic;
    }
    const most = Math.min(4, 8192 / Math.max(box.w, box.h), Math.sqrt(15900000 / (box.w * box.h)));
    const asked = Math.max(0.1, s * Math.max(0.2, sx));
    // Letters that grow or shrink keep one sheet for a stretch of sizes: their outline and depths are measured once, not at every frame.
    const res = Math.min(most, inSurroundings(l) ? 2 ** (Math.ceil(Math.log2(asked) * 2 - 0.01) / 2) : asked);
    const flat = borrowCanvas(box.w * res, box.h * res);
    if (!flat) { if(sc.batch) sc.batch.failed=true; return pic; }
    const setLocal = (c: Ctx2D) => c.setTransform(res, 0, 0, res, -box.x * res, -box.y * res);
    setLocal(flat.ctx);
    const mask = () => {
      if (l.masks?.length) applyMask(flat, maskPicture(l.masks, pc, flat.canvas.width, flat.canvas.height, setLocal, res));
    };
    const depth = Math.max(0, Math.min(4096, numAt(l.extrusion, 0, pc)));
    const light = Math.max(0, Math.min(1, numAt(l.lighting, 0, pc) / 100));
    const shadow = Math.max(0, Math.min(1, numAt(l.castShadow, 0, pc) / 100));
    const target = applyM(M, box.x + box.w / 2, box.y + box.h / 2, 0);
    const distance = Math.max(1, project(cam, sc.comp, target)[2]);
    const material = {
      depth, light, shadow: sc.batch ? 0 : shadow, target,
      caster: sc.batch?.caster,
      finish:[Math.min(64,Math.max(0,numAt(l.bevel,0,pc))),
        ...[l.metallic,l.roughness,l.reflection].map((p,i)=>Math.max(0,Math.min(1,numAt(p,i===1?35:0,pc)/100)))],
      cacheKey: depth && !l.precomp && !l.image?.clip && !l.image?.frames?.length && ready(l) &&
        !timeBound([l.text,l.shapes,l.masks,l.solid]) && !l.particles ? l : undefined,
      source: vecAt(l.lightPosition, [0, 0, -sc.comp.w], pc).slice(0, 3),
      kind: l.lightType === 'spot' ? 2 : l.lightType === 'point' ? 1 : 0,
      cone: Math.cos(Math.max(1, Math.min(179, numAt(l.spotAngle, 45, pc))) * Math.PI / 360),
      // A directional light comes from its own place too, once it is given one.
      aimed: l.lightPosition !== undefined && (!l.lightType || l.lightType === 'directional'),
      lightColor: rgbOf(l.lightColor === undefined ? undefined : propAt(l.lightColor, '#ffffff', pc)) ?? [1, 1, 1],
      side: rgbOf(l.sideColor === undefined ? undefined : propAt(l.sideColor, '#ffffff', pc)),
      gloss: Math.max(0, Math.min(1, numAt(l.gloss, 0, pc) / 100)),
      cut: l.bevelStyle === 'round' ? 1 : l.bevelStyle === 'chamfer' ? 2 : 0,
      surface: Math.max(0, SURFACES.indexOf(l.surface ?? 'plain')),
      surfaceScale: Math.max(0.05, numAt(l.surfaceScale, 100, pc) / 100),
      fill: lightOf(l.fillLight, l.fillColor, pc),
      fillAt: vecAt(l.fillPosition, [sc.comp.w * 1.1, sc.comp.h * 0.8, -sc.comp.w * 0.5], pc).slice(0, 3),
      rim: lightOf(l.rimLight, l.rimColor, pc),
      ...(inSurroundings(l) ? { around: aroundOf(l.surroundings, true), fine: sc.quick || sc.batch ? 1 : 2 } : {}),
      blur: Math.min(80, Math.abs(distance - (cam.focus ?? distance)) / distance * (cam.aperture ?? 0) * s),
    };
    if (material.source.length < 3) material.source[2] = -sc.comp.w;
    /** The layer's mesh, at `place` in the world, onto `onto`: the layer itself, or its shadow or mirror picture on the floor. */
    const paint = (onto: Ctx2D, place: M4, look: Parameters<typeof drawMesh>[6], shared: Scene['batch']): boolean => {
      let rendered = false;
      if (l.text?.animators?.some(a => a.props.rotationX != null || a.props.rotationY != null || a.props.position != null)) {
        // Keep one depth buffer across glyphs. Flush the final transparent
        // canvas to present even when trailing whitespace was skipped.
        const batch = { first: true, finish: false };
        let ok = true;
        // Each letter on its own small sheet, not the whole line's: a long line stays quick. Letters that turn
        // about their word, sit on a path or off their own middle may be anywhere on the line: those take it all.
        const near = (l.text.anchorGrouping ?? 'chars') === 'chars' && !l.text.path && l.text.groupAlign === undefined && !l.text.animators.some((a) => a.props.anchor !== undefined);
        const size = Math.max(1, numAt(l.text.size, 100, pc));
        const half = (size * 1.6 + 2 * Math.max(0, numAt(l.text.strokeWidth, 0, pc)) + animatorReach({ ...l, text: { ...l.text, animators: l.text.animators.map((a) => ({ ...a, props: { scale: a.props.scale, blur: a.props.blur } })) } }, 1, size, pc).x) * res;
        drawContent(scene, l, pc, flat.ctx, res, flat.canvas.width, flat.canvas.height, (x, y, z, rx, ry) => {
          mask();
          const turn = mul(translate(x, y, z), mul(rotateX(rx), mul(rotateY(ry), translate(-x, -y))));
          const left = Math.max(0, Math.floor((x - box.x) * res - half));
          const top = Math.max(0, Math.floor((y - box.y) * res - half));
          const wide = Math.min(flat.canvas.width, Math.ceil((x - box.x) * res + half)) - left;
          const tall = Math.min(flat.canvas.height, Math.ceil((y - box.y) * res + half)) - top;
          const own = near && wide > 0 && tall > 0 ? borrowCanvas(wide, tall) : null;
          if (own) {
            own.ctx.drawImage(flat.canvas as CanvasImageSource, left, top, wide, tall, 0, 0, wide, tall);
            const { width, height } = own.canvas;
            ok = ok && drawMesh(onto, own, { x: box.x + left / res, y: box.y + top / res, w: width / res, h: height / res }, mul(place, turn), cam, s, look, batch);
            returnCanvas(own);
          } else ok = ok && drawMesh(onto, flat, box, mul(place, turn), cam, s, look, batch);
          batch.first = false;
          flat.ctx.setTransform(1, 0, 0, 1, 0, 0);
          if (own) flat.ctx.clearRect(left, top, wide, tall);
          else flat.ctx.clearRect(0, 0, flat.canvas.width, flat.canvas.height);
          setLocal(flat.ctx);
        });
        batch.finish = true;
        rendered = ok && drawMesh(onto, flat, box, place, cam, s, { ...look, depth: 0, cut: 0, around: undefined }, batch);
      }
      if (!rendered) {
        drawContent(scene, l, pc, flat.ctx, res, flat.canvas.width, flat.canvas.height);
        mask();
        rendered = drawMesh(onto, flat, box, place, cam, s, look, shared);
        if (shared && !rendered) shared.failed = true;
      }
      return rendered;
    };
    const onFloor = sc.batch ? [0, 0] : [l.floorShadow, l.floorReflection].map((p) => Math.max(0, Math.min(1, numAt(p, 0, pc) / 100)));
    if (onFloor[0] > 0 || onFloor[1] > 0) {
      const wipe = () => {
        flat.ctx.setTransform(1, 0, 0, 1, 0, 0);
        flat.ctx.clearRect(0, 0, flat.canvas.width, flat.canvas.height);
        setLocal(flat.ctx);
      };
      // The floor lies level under the lowest corner of what is seen.
      const seen = contentBox(scene, l, pc, flat.ctx, true);
      let foot = seen.y + seen.h;
      if (l.text) {
        // The ink's own lowest point: a g's tail or a matra under the line stands on the floor too.
        const lay = layoutText(flat.ctx, l.text, pc);
        flat.ctx.font = lay.font;
        const last = lay.lines.length - 1;
        foot = lay.lines[last].y + Math.max(0, flat.ctx.measureText(lay.glyphs.filter((g) => g.line === last).map((g) => g.ch).join('')).actualBoundingBoxDescent);
      }
      const corners = [seen.x, seen.x + seen.w].flatMap((x) => [seen.y, foot].flatMap((y) => [0, depth].map((z) => applyM(M, x, y, z))));
      const floor = Math.max(...corners.map((p) => p[1]));
      if (onFloor[0] > 0) {
        const under = borrowCanvas(w, h);
        if (under) {
          const from = material.kind || material.aimed ? material.source.map((v, k) => v - target[k]) : [-0.45, -0.65, -1];
          // Laid flat along the light, which always comes from over the floor.
          const down = -Math.max(0.35 * Math.hypot(from[0], from[2]), Math.abs(from[1]), 1e-6);
          const sx2 = from[0] / down;
          const sz2 = from[2] / down;
          const lay: M4 = [1, 0, 0, 0, -sx2, 0.0001, -sz2, 0, 0, 0, 1, 0, sx2 * floor, floor * 0.9999, sz2 * floor, 1];
          if (paint(under.ctx, mul(lay, M), { ...material, shadow: 0, blur: 0, flat: [0, 0, 0, 1], fine: 1 }, undefined)) {
            ctx.save();
            if (inSurroundings(l)) {
              // A lamp with a size: dark and sharp where the letters touch, wide and faint further off.
              for (const [soft, strong] of [[44, 0.55], [16, 0.5], [3.5, 0.45]]) {
                ctx.globalAlpha = onFloor[0] * strong;
                ctx.filter = `blur(${Math.max(0.5, soft * s)}px)`;
                ctx.drawImage(under.canvas as CanvasImageSource, 0, 0);
              }
            } else {
              ctx.globalAlpha = onFloor[0];
              ctx.filter = `blur(${Math.max(1, 9 * s)}px)`;
              ctx.drawImage(under.canvas as CanvasImageSource, 0, 0);
            }
            ctx.restore();
          }
          returnCanvas(under);
          wipe();
        }
      }
      if (onFloor[1] > 0) {
        const under = borrowCanvas(w, h);
        if (under) {
          const flip: M4 = [1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0, 0, 2 * floor, 0, 1];
          if (paint(under.ctx, mul(flip, M), { ...material, shadow: 0, blur: 0, mirrorAt: floor, fine: 1 }, undefined)) {
            // It fades away from the floor.
            const at = project(cam, sc.comp, [target[0], floor, target[2]])[1] * s;
            const high = Math.max(20, ...corners.map((p) => at - project(cam, sc.comp, p)[1] * s));
            const fade = under.ctx.createLinearGradient(0, at, 0, at + high * 0.85);
            fade.addColorStop(0, 'rgba(0,0,0,1)');
            if (inSurroundings(l)) fade.addColorStop(0.35, 'rgba(0,0,0,0.42)');
            fade.addColorStop(1, 'rgba(0,0,0,0)');
            under.ctx.setTransform(1, 0, 0, 1, 0, 0);
            under.ctx.globalCompositeOperation = 'destination-in';
            under.ctx.fillStyle = fade;
            under.ctx.fillRect(0, 0, w, h);
            under.ctx.globalCompositeOperation = 'source-over';
            ctx.save();
            ctx.globalAlpha = onFloor[1];
            if (inSurroundings(l)) {
              // A polished floor is never a mirror: sharp at the foot, softer the higher the thing it shows.
              const steps = [1.2, 4, 10];
              const turns = [0.08, 0.32, 0.62].map((k) => at + high * 0.85 * k);
              const band = borrowCanvas(w, h);
              const whole = borrowCanvas(w, h);
              if (band && whole) {
                whole.ctx.globalCompositeOperation = 'lighter';
                steps.forEach((soft, k) => {
                  // Each softness has its own strip; two strips next to each other always add up to one.
                  const [from, to] = [turns[Math.max(0, k - 1)], turns[Math.min(2, k + 1)]];
                  const part = band.ctx.createLinearGradient(0, from, 0, to);
                  part.addColorStop(0, `rgba(0,0,0,${k ? 0 : 1})`);
                  if (k === 1) part.addColorStop((turns[1] - from) / (to - from), 'rgba(0,0,0,1)');
                  part.addColorStop(1, `rgba(0,0,0,${k === 2 ? 1 : 0})`);
                  band.ctx.setTransform(1, 0, 0, 1, 0, 0);
                  band.ctx.globalCompositeOperation = 'copy';
                  band.ctx.filter = `blur(${Math.max(0.3, soft * s)}px)`;
                  band.ctx.drawImage(under.canvas as CanvasImageSource, 0, 0);
                  band.ctx.filter = 'none';
                  band.ctx.globalCompositeOperation = 'destination-in';
                  band.ctx.fillStyle = part;
                  band.ctx.fillRect(0, 0, w, h);
                  band.ctx.globalCompositeOperation = 'source-over';
                  whole.ctx.drawImage(band.canvas as CanvasImageSource, 0, 0);
                });
                whole.ctx.globalCompositeOperation = 'source-over';
                ctx.drawImage(whole.canvas as CanvasImageSource, 0, 0);
              }
              if (band) returnCanvas(band);
              if (whole) returnCanvas(whole);
            } else {
              ctx.filter = `blur(${Math.max(0.3, 1.2 * s)}px)`;
              ctx.drawImage(under.canvas as CanvasImageSource, 0, 0);
            }
            ctx.restore();
          }
          returnCanvas(under);
          wipe();
        }
      }
    }
    const rendered = paint(ctx, M, material, sc.batch);
    if (!rendered) {
      // Canvas fallback for devices without WebGL2.
      const P = (x: number, y: number) => {
        const wp = applyM(M, x, y, 0);
        const p = project(cam, sc.comp, wp);
        return { x: p[0] * s, y: p[1] * s, z: p[2] };
      };
      const n = 48;
      const corners = [P(box.x, box.y), P(box.x + box.w, box.y), P(box.x, box.y + box.h), P(box.x + box.w, box.y + box.h)];
      const across = Math.abs(corners[1].x - corners[0].x) + Math.abs(corners[3].x - corners[2].x) >= Math.abs(corners[2].y - corners[0].y) + Math.abs(corners[3].y - corners[1].y);
      for (let k = 0; k < n; k++) {
        const a = k / n;
        const b = (k + 1) / n;
        const x0 = across ? box.x + box.w * a : box.x;
        const y0 = across ? box.y : box.y + box.h * a;
        const sw = across ? box.w * (b - a) : box.w;
        const sh = across ? box.h : box.h * (b - a);
        const p0 = P(x0, y0);
        const p1 = P(x0 + sw, y0);
        const p2 = P(x0, y0 + sh);
        if (p0.z <= 1 || p1.z <= 1 || p2.z <= 1) continue;
        const m = [(p1.x - p0.x) / (sw * res), (p1.y - p0.y) / (sw * res), (p2.x - p0.x) / (sh * res), (p2.y - p0.y) / (sh * res)];
        ctx.setTransform(m[0], m[1], m[2], m[3], p0.x - m[0] * (x0 - box.x) * res - m[2] * (y0 - box.y) * res, p0.y - m[1] * (x0 - box.x) * res - m[3] * (y0 - box.y) * res);
        const fx = (x0 - box.x) * res;
        const fy = (y0 - box.y) * res;
        const ow = across ? Math.min(0.75, flat.canvas.width - fx - sw * res) : 0;
        const oh = across ? 0 : Math.min(0.75, flat.canvas.height - fy - sh * res);
        ctx.drawImage(flat.canvas as CanvasImageSource, fx, fy, sw * res + Math.max(0, ow), sh * res + Math.max(0, oh), fx, fy, sw * res + Math.max(0, ow), sh * res + Math.max(0, oh));
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    }
    returnCanvas(flat);
  } else {
    const [a, b, c, d, e, f] = affine(M);
    const setT = (x: Ctx2D) => x.setTransform(a * s, b * s, c * s, d * s, e * s, f * s);
    setT(ctx);
    const pxScale = s * Math.sqrt(Math.abs(a * d - b * c));
    drawContent(scene, l, pc, ctx, pxScale, w, h);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (l.masks?.length) applyMask(pic, maskPicture(l.masks, pc, w, h, setT, pxScale),sc.comp.gpuComposite);
  }
  if (l.pin) warp(pic, l.pin, pc, w, h, s);
  for (const e of l.effects ?? []) {
    if (e.type === 'echo' || e.type === 'posterizeTime') continue;
    applyEffect(pic, e, fxCtx(scene, pc, w, h, s));
  }
  if (l.moves?.what === 'glow') {
    const by = soundOn(sc, l);
    if (by > 0.01) glowOver(pic, by, w, h);
  }
  return pic;
};
/** Light round what is drawn, `by` of the brightest (0-1): its own picture softened and laid over it. */
const glowOver = (pic: Pic, by: number, w: number, h: number) => {
  // Softened small: a soft picture loses nothing by it, and it takes no time without a graphics card.
  const small = Math.min(1, 480 / Math.max(w, h));
  const [sw, sh] = [Math.max(1, Math.round(w * small)), Math.max(1, Math.round(h * small))];
  const soft = borrowCanvas(sw, sh);
  if (!soft) return;
  soft.ctx.filter = `blur(${Math.max(1, sw * 0.018).toFixed(1)}px)`;
  soft.ctx.drawImage(pic.canvas as CanvasImageSource, 0, 0, w, h, 0, 0, sw, sh);
  soft.ctx.filter = 'none';
  pic.ctx.save();
  pic.ctx.setTransform(1, 0, 0, 1, 0, 0);
  pic.ctx.globalCompositeOperation = 'lighter';
  for (let left = by * 1.6; left > 0.01; left -= 1) {
    pic.ctx.globalAlpha = Math.min(1, left);
    pic.ctx.drawImage(soft.canvas as CanvasImageSource, 0, 0, sw, sh, 0, 0, w, h);
  }
  pic.ctx.restore();
  returnCanvas(soft);
};

/** A layer's picture with motion blur and echo: samples over time, averaged or stacked. */
// ---- Still layers, drawn once ------------------------------------------------

/** Whether anything in `o` changes with time: keys, expressions, wiggles, time effects. */
const timeBound = (o: unknown): boolean => {
  if (!o || typeof o !== 'object') return false;
  if (isExpr(o as never)) return true;
  if (isKeyed(o as never)) return (o as { k: unknown[] }).k.length > 1;
  const r = o as { ty?: unknown; type?: unknown; made?: MadeEffect };
  if (r.type === 'custom' && madeMoves(r.made)) return true;
  if (r.ty === 'wiggle' || r.type === 'wiggly' || r.type === 'expression' || r.type === 'echo' || r.type === 'posterizeTime') return true;
  for (const v of Object.values(o)) if (timeBound(v)) return true;
  return false;
};
const stillMemo = new WeakMap<Layer, boolean>();
/** A layer whose picture is the same at every time: it and all its parents hold still. */
const isStill = (sc: Scene, l: Layer, depth = 0): boolean => {
  const memo = stillMemo.get(l);
  if (memo !== undefined) return memo;
  let still = depth < 20 && !l.moves && l.type !== 'precomp' && l.type !== 'adjustment' && !l.threeD && !l.particles && !l.image?.clip && !l.image?.frames?.length && !timeBound(l);
  if (still && l.parent) {
    const p = sc.byId.get(l.parent);
    still = !p || isStill(sc, p, depth + 1);
  }
  stillMemo.set(l, still);
  return still;
};
/** Whatever it needs to look right is here: its image loaded, its font ready (else it is drawn again next frame). */
const ready = (l: Layer) => {
  if (l.image) {
    const img = plates.get(l.image)?.get(l.image.src) ?? images.get(l.image.src);
    if (!img || img === 'loading' || img === 'failed') return false;
  }
  if (l.model && !modelLoaded(l.model.src)) return false;
  if (l.text && typeof document !== 'undefined' && document.fonts) {
    try {
      if (!document.fonts.check(`${l.text.italic ? 'italic ' : ''}${l.text.weight ?? 700} 40px "${(l.text.font ?? 'Montserrat').replace(/"/g, '')}"`)) return false;
    } catch {
      return false;
    }
  }
  return true;
};

const compIds = new WeakMap<object, number>();
let nextCompId = 1;
/** A still layer's picture: only the part that shows, and where it goes. */
interface Still {
  pic: Pic | null;
  x: number;
  y: number;
  bytes: number;
}
const stillCache = new Map<string, Still>();
let stillBytes = 0;
const STILL_BUDGET = 192 * 1024 * 1024;

/** Keeps the part of `pic` that is not clear (read once, when it is made). */
const cacheStill = (key: string, pic: Pic, w: number, h: number) => {
  let x0 = w;
  let y0 = h;
  let x1 = -1;
  let y1 = -1;
  try {
    const d = pic.ctx.getImageData(0, 0, w, h).data;
    for (let y = 0; y < h; y++) {
      const row = y * w * 4;
      for (let x = 0; x < w; x++)
        if (d[row + x * 4 + 3]) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          y1 = y;
        }
    }
  } catch {
    return;
  }
  let still: Still;
  if (x1 < 0) still = { pic: null, x: 0, y: 0, bytes: 0 };
  else {
    const cw = x1 - x0 + 1;
    const ch = y1 - y0 + 1;
    if (cw * ch * 4 > STILL_BUDGET) return;
    const crop = makeCanvas(cw, ch);
    if (!crop) return;
    crop.ctx.drawImage(pic.canvas as CanvasImageSource, x0, y0, cw, ch, 0, 0, cw, ch);
    still = { pic: crop, x: x0, y: y0, bytes: cw * ch * 4 };
  }
  stillCache.set(key, still);
  stillBytes += still.bytes;
  while (stillBytes > STILL_BUDGET || stillCache.size > 512) {
    const [k, old] = stillCache.entries().next().value as [string, Still];
    stillCache.delete(k);
    stillBytes -= old.bytes;
  }
};
/** Whether a layer of `comp` is drawn once and kept (for tests and the editor's badge). */
export const layerIsStill = (comp: Comp, id: string) => {
  const l = comp.layers.find((x) => x.id === id);
  return l ? isStill({ comp, t: 0, opts: {}, byId: new Map(comp.layers.map((x) => [x.id, x])) }, l) : false;
};
/** Forgets every still layer (the editor calls it if a font or image changes under a comp). */
export const clearStillCache = () => {
  clearGeometry();
  stillCache.clear();
  stillBytes = 0;
};

const stillKey = (sc: Scene, l: Layer, w: number, h: number) => {
  if (!isStill(sc, l)) return null;
  let id = compIds.get(sc.comp);
  if (!id) {
    id = nextCompId++;
    compIds.set(sc.comp, id);
  }
  return `${id}|${l.id}|${w}x${h}`;
};
/** A still layer already drawn: drawn straight from the cache, no canvas of its own needed. */
const cachedStill = (sc: Scene, l: Layer, w: number, h: number): Still | null => {
  const key = stillKey(sc, l, w, h);
  const hit = key ? stillCache.get(key) : undefined;
  if (!hit || !key) return null;
  stillCache.delete(key);
  stillCache.set(key, hit);
  return hit;
};

const layerPicture = (sc: Scene, l: Layer, w: number, h: number, s: number, pool: CanvasPool, cam: Cam | null): Pic | null => {
  const key = stillKey(sc, l, w, h);
  if (!key) return layerPictureAt(sc, l, w, h, s, pool, cam);
  const hit = cachedStill(sc, l, w, h);
  if (hit) {
    const pic = pool.take();
    if (pic && hit.pic) pic.ctx.drawImage(hit.pic.canvas as CanvasImageSource, hit.x, hit.y);
    return pic;
  }
  const pic = layerPictureAt(sc, l, w, h, s, pool, cam);
  if (pic && ready(l)) cacheStill(key, pic, w, h);
  return pic;
};

/**
 * How many moments of the open shutter a layer needs: near enough together that
 * two of them lie on each other. What stands still or drifts takes the 8 it
 * always had; what flies past gets as many as its way across the picture asks for.
 */
const momentsOf = (sc: Scene, l: Layer, at: number, open: number, w: number, h: number, s: number, cam: Cam | null, ctx: Ctx2D): number => {
  const moving = Boolean(l.text?.animators?.length) && timeBound(l.text?.animators);
  // Letters that move by themselves inside the layer are not seen from its box.
  let far = moving ? 34 : 0;
  const spot = (t: number) => {
    const scene = { ...sc, t };
    const box = contentBox(scene, l, propCtx(scene, l, localTime(l, t)), ctx);
    const M = worldMatrix(scene, l, t);
    const eye = l.threeD && cam ? cameraAt(scene) : null;
    const spots: number[][] = [];
    for (let a = 0; a <= 8; a++)
      for (let b = 0; b <= 8; b++) {
        const p = applyM(M, box.x + (box.w * a) / 8, box.y + (box.h * b) / 8, 0);
        const q = eye ? project(eye, sc.comp, p) : p;
        spots.push([q[0] * s, q[1] * s]);
      }
    return spots;
  };
  const [a, b, c] = [spot(at - open / 2), spot(at), spot(at + open / 2)];
  b.forEach((p, k) => {
    // Only what is on the picture counts: a letter hundreds of times too big moves far, but off it.
    if (p[0] < -w * 0.1 || p[1] < -h * 0.1 || p[0] > w * 1.1 || p[1] > h * 1.1) return;
    far = Math.max(far, Math.hypot(p[0] - a[k][0], p[1] - a[k][1]) + Math.hypot(c[k][0] - p[0], c[k][1] - p[1]));
  });
  if (!Number.isFinite(far)) return 8;
  return Math.max(8, Math.min(36, Math.ceil(far / 3)));
};

/**
 * A layer without the cinema glow it ends in, and that glow: in a lens the light
 * of the whole open shutter spreads at once, so it goes on the sum, not on each moment.
 */
const unglown = new WeakMap<Layer, { bare: Layer; last: Effect[] }>();
const withoutGlow = (l: Layer) => {
  let known = unglown.get(l);
  if (!known) {
    const all = l.effects ?? [];
    let k = all.length;
    while (k > 0 && (all[k - 1].type === 'cinemaGlow' || all[k - 1].enabled === false)) k--;
    known = k < all.length ? { bare: { ...l, effects: all.slice(0, k) }, last: all.slice(k) } : { bare: l, last: [] };
    unglown.set(l, known);
  }
  return known;
};

const layerPictureAt = (sc: Scene, l: Layer, w: number, h: number, s: number, pool: CanvasPool, cam: Cam | null): Pic | null => {
  let t = sc.t;
  const post = (l.effects ?? []).find((e) => e.type === 'posterizeTime' && e.enabled !== false);
  if (post) {
    const fps = Math.max(0.1, fxNum(post, 'fps', propCtx(sc, l, localTime(l, t))));
    t = Math.floor(t * fps + 1e-6) / fps;
  }
  const one = (at: number): Pic | null => {
    const blur = l.motionBlur && sc.comp.motionBlur !== false;
    if (!blur) return layerSample(sc, l, at, w, h, s, pool, cam);
    const angle = (sc.comp.shutterAngle ?? 180) / 360;
    const phase = (sc.comp.shutterPhase ?? -90) / 360;
    const fd = 1 / sc.comp.fps;
    const acc = pool.take();
    if (!acc) return null;
    const fine = gpuAvailable();
    let n = Math.max(1, Math.min(64, Math.round(sc.comp.blurSamples ?? (fine ? momentsOf(sc, l, at + (phase + angle / 2) * fd, angle * fd, w, h, s, cam, acc.ctx) : 8))));
    // Eight and fewer add up as they always did; more need finer numbers than a canvas has.
    const sum = n > 8 ? openShutter(n, w, h) : null;
    if (n > 8 && !sum && sc.comp.blurSamples === undefined) n = 8;
    acc.ctx.globalCompositeOperation = 'lighter';
    acc.ctx.globalAlpha = 1 / n;
    // Reuse identical poses during holds without changing per-sample alpha rounding.
    const content = { ...l, transform: undefined };
    const reusable = !l.threeD && !l.particles && !l.precomp && !l.image?.clip && !l.image?.frames?.length && !timeBound(content);
    const { bare, last } = withoutGlow(l);
    let previous: M4 | undefined;
    let sample: Pic | null = null;
    for (let k = 0; k < n; k++) {
      const st = at + (phase + (angle * (k + 0.5)) / n) * fd;
      const pose = reusable ? worldMatrix({ ...sc, t: st }, l, st) : undefined;
      if (!sample || !pose || !previous || !pose.every((v, i) => v === previous![i])) {
        pool.give(sample);
        sample = layerSample({ ...sc, quick: n > 4 }, bare, st, w, h, s, pool, cam ? cameraAt({ ...sc, t: st }) : null, pose);
        previous = pose;
      }
      if (sum) {
        if (sample) sum.add(sample.canvas);
        continue;
      }
      if (sample && sc.comp.gpuComposite && gpuComposite(acc,sample.canvas,'add',1/n)) continue;
      if (sample) acc.ctx.drawImage(sample.canvas as CanvasImageSource, 0, 0);
    }
    if (sum && !sum.end(acc) && sample) acc.ctx.drawImage(sample.canvas as CanvasImageSource, 0, 0);
    pool.give(sample);
    acc.ctx.globalCompositeOperation = 'source-over';
    acc.ctx.globalAlpha = 1;
    for (const e of last) applyEffect(acc, e, fxCtx({ ...sc, t: at }, propCtx({ ...sc, t: at }, l, localTime(l, at)), w, h, s));
    return acc;
  };
  const echo = (l.effects ?? []).find((e) => e.type === 'echo' && e.enabled !== false);
  if (!echo) return one(t);
  const pc = propCtx(sc, l, localTime(l, t));
  const dt = fxNum(echo, 'time', pc);
  const count = Math.max(0, Math.min(30, Math.round(fxNum(echo, 'count', pc))));
  const start = fxNum(echo, 'startIntensity', pc);
  const decay = fxNum(echo, 'decay', pc);
  const op = fxStr(echo, 'operator', pc);
  const acc = pool.take();
  if (!acc) return null;
  // Furthest echo first, the layer itself on top.
  for (let k = count; k >= 0; k--) {
    const p = one(t + dt * k);
    if (!p) continue;
    acc.ctx.globalAlpha = Math.max(0, Math.min(1, k === 0 ? start : start * Math.pow(decay, k)));
    acc.ctx.globalCompositeOperation = op === 'add' ? 'lighter' : op === 'behind' ? 'destination-over' : 'source-over';
    acc.ctx.drawImage(p.canvas as CanvasImageSource, 0, 0);
    pool.give(p);
  }
  acc.ctx.globalAlpha = 1;
  acc.ctx.globalCompositeOperation = 'source-over';
  return acc;
};

const lumaToAlpha = (pic: Pic, w: number, h: number) => {
  const img = pic.ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let k = 0; k < d.length; k += 4) {
    const a = d[k + 3] / 255;
    const l = (0.2126 * d[k] + 0.7152 * d[k + 1] + 0.0722 * d[k + 2]) / (a || 1);
    d[k] = d[k + 1] = d[k + 2] = 0;
    d[k + 3] = Math.min(255, l * a);
  }
  pic.ctx.putImageData(img, 0, 0);
};

const applyMatte = (pic: Pic, matte: Pic, mode: MatteMode, w: number, h: number, gpu=false) => {
  // Brightness to alpha on the GPU; reading the pixels on the CPU only where it cannot.
  if ((mode === 'luma' || mode === 'lumaInv') && !runGpu(matte, { passes: [{ shader: 'luma' }] }, w, h)) lumaToAlpha(matte, w, h);
  pic.ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (gpu && gpuComposite(pic,matte.canvas,mode==='alphaInv'||mode==='lumaInv' ? 'inverse':'mask',1)) return;
  pic.ctx.globalCompositeOperation = mode === 'alphaInv' || mode === 'lumaInv' ? 'destination-out' : 'destination-in';
  pic.ctx.drawImage(matte.canvas as CanvasImageSource, 0, 0);
  pic.ctx.globalCompositeOperation = 'source-over';
};

const visible = (l: Layer, c: Asset, t: number) => !l.hidden && t >= layerIn(l) && t < layerOut(l, c);

// ---- The comp ---------------------------------------------------------------

/**
 * Draws `comp` at comp time `t` on ctx, filling 0,0..w,h (the comp's shape;
 * the caller fits it to the picture).
 */
import { flowOrder } from './model.ts'
export const renderComp = (ctx: Ctx2D, asked: Comp | Asset, tIn: number, w: number, h: number, opts: RenderOpts = {}) => {
  // Its plates as big as their words need them.
  const comp = grown(asked);
  const W = Math.max(1, Math.round(w));
  const H = Math.max(1, Math.round(h));
  const assets = opts.assets ?? (comp as Comp).assets;
  const t = comp.loop && comp.duration > 0 ? ((tIn % comp.duration) + comp.duration) % comp.duration : tIn;
  const o: RenderOpts = opts.depth ? { ...opts, assets } : { ...opts, assets, heard: heardOf(comp), heardTime: undefined };
  const s = W / comp.w;
  const pool = sharedPool(W, H);
  const graph = !o.only && comp.flow ? flowOrder(comp.flow) : undefined
  if(graph && comp.flow){
    const images=new Map<string,NonNullable<ReturnType<typeof pool.take>>>()
    const uses=new Map<string,number>()
    for(const n of graph) for(const id of [n.a,n.b]) if(id)uses.set(id,(uses.get(id)??0)+1)
    try{
      for(const n of graph){
        const pic=pool.take()
        if(!pic)return
        images.set(n.id,pic)
        if(n.kind==='scene'||n.kind==='layer'){
          renderComp(pic.ctx,{...comp,flow:undefined,bg:n.kind==='scene'?comp.bg:undefined},t,W,H,{...o,only:n.kind==='layer'?n.layer:undefined})
        }else{
          pic.ctx.drawImage(images.get(n.a!)!.canvas,0,0)
          if(!n.disabled && n.kind==='effect')applyEffect(pic,n.effect!,{w:W,h:H,s,pc:{t}})
          if (!n.disabled && n.kind === 'matte') {
            // Luma conversion writes to its input. Preserve the shared branch.
            const mask = pool.take();
            if (!mask) throw new Error('Not enough canvas memory for the matte.');
            try {
              mask.ctx.drawImage(images.get(n.b!)!.canvas, 0, 0);
              applyMatte(pic, mask, n.matteMode ?? 'alpha', W, H, comp.gpuComposite);
            } finally { pool.give(mask); }
          }
          if(!n.disabled && n.kind==='merge'){
            const above=images.get(n.b!)!.canvas, opacity=n.opacity??1
            if(!comp.gpuComposite||!gpuComposite(pic,above,n.blend??'normal',opacity)){
              pic.ctx.globalAlpha=opacity
              pic.ctx.globalCompositeOperation=canvasBlend(n.blend)
              pic.ctx.drawImage(above,0,0)
            }
          }
        }
        for(const id of [n.a,n.b]) if(id){
          uses.set(id,uses.get(id)!-1)
          if(!uses.get(id)&&images.has(id)){pool.give(images.get(id)!);images.delete(id)}
        }
      }
      ctx.drawImage(images.get(comp.flow.out)!.canvas,0,0)
    }finally{for(const pic of images.values())pool.give(pic)}
    return
  }
  const main = pool.take();
  if (!main) return;
  const byId = new Map(comp.layers.map((l) => [l.id, l]));
  const sc: Scene = { comp, t, opts: o, byId };
  if (comp.bg) {
    main.ctx.fillStyle = cssColor(comp.bg);
    main.ctx.fillRect(0, 0, W, H);
  }
  const matteSources = new Set(comp.layers.filter((l) => l.matte).map((l) => l.matte!.layer));
  const soloed = comp.layers.some((l) => l.solo);
  const any3D = comp.layers.some((l) => l.threeD);
  const cam = any3D ? cameraAt(sc) : null;
  // Bottom up; runs of 3D layers sorted far to near.
  const order: Layer[] = [];
  const list = [...comp.layers].reverse();
  for (let i = 0; i < list.length; ) {
    if (list[i].threeD && cam) {
      const run: Layer[] = [];
      while (i < list.length && list[i].threeD) run.push(list[i++]);
      const depth = (l: Layer) => {
        const m = worldMatrix(sc, l, t);
        const c = applyM(m, 0, 0, 0);
        return dot([c[0] - cam.pos[0], c[1] - cam.pos[1], c[2] - cam.pos[2]], cam.f);
      };
      run.sort((a, b) => depth(b) - depth(a));
      order.push(...run);
    } else order.push(list[i++]);
  }
  // Consecutive opaque meshes share a depth buffer. Draw the nearest
  // caster first so its alpha can be projected onto the remaining surfaces.
  const batchable = (l:Layer) => l.threeD && visible(l,comp,t) && !o.only && !soloed &&
    !l.precomp && !l.text?.animators?.length && !l.motionBlur && !l.pin && !l.matte &&
    !matteSources.has(l.id) && !l.floorShadow && !l.floorReflection && l.surface!=='glass' && !l.effects?.length && (!l.blend || l.blend==='normal') &&
    (l.type==='text'||l.type==='shape'||l.type==='solid') &&
    (l.transform?.opacity===undefined || l.transform.opacity===100);
  for (let index=0;index<order.length;index++) {
    const l=order[index];
    if (cam && batchable(l) && !cam.aperture && gpuAvailable()) {
      let end=index+1;
      while (end<order.length && batchable(order[end])) end++;
      if (end-index>1) {
        const batch: NonNullable<Scene['batch']> = {first:true,finish:false,failed:false};
        let casterPic: Pic | null = null;
        for (let j=end-1;j>=index;j--) {
          const item=order[j];
          batch.finish = j===index;
          const pic=layerSample({...sc,batch},item,t,W,H,s,pool,cam);
          if (!pic || batch.failed) { pool.give(pic); batch.failed=true; break; }
          if (batch.finish) main.ctx.drawImage(pic.canvas,0,0);
          else if (!casterPic) {
            const pc=propCtx(sc,item,localTime(item,t));
            const strength=Math.min(1,numAt(item.castShadow,0,pc)/100);
            if (strength>0 && typeof DOMMatrix!=='undefined') {
              const inverse=Array.from(new DOMMatrix(worldMatrix(sc,item,t)).inverse().toFloat64Array());
              const box=contentBox(sc,item,pc,pic.ctx);
              const res=Math.min(s,2048/Math.max(box.w,box.h));
              if (inverse.every(Number.isFinite) && box.w>0 && box.h>0) {
                casterPic=borrowCanvas(box.w*res,box.h*res);
                if (casterPic) {
                  const set=(c:Ctx2D)=>c.setTransform(res,0,0,res,-box.x*res,-box.y*res);
                  set(casterPic.ctx);
                  const {width,height}=casterPic.canvas;
                  drawContent(sc,item,pc,casterPic.ctx,res,width,height);
                  if (item.masks?.length) applyMask(casterPic,maskPicture(item.masks,pc,width,height,set,res));
                  batch.caster={canvas:casterPic.canvas,inverse,box,strength};
                }
              }
            }
          }
          pool.give(pic);
          batch.first=false;
        }
        returnCanvas(casterPic);
        if (!batch.failed) {index=end-1;continue;}
      }
    }
    if (l.type === 'camera' || l.type === 'null') continue;
    if (!visible(l, comp, t)) continue;
    if (soloed && !l.solo) continue;
    if (o.only && l.id !== o.only) continue;
    if (matteSources.has(l.id) && !l.showMatte && !o.only) continue;
    const lt = localTime(l, t);
    const pc = propCtx(sc, l, lt);
    const opacity = Math.max(0, Math.min(1, numAt(l.transform?.opacity, 100, pc) / 100));
    if (l.type === 'adjustment') {
      // Its effects on everything below it, inside its masks, at its opacity.
      const under = pool.take();
      if (!under) continue;
      under.ctx.drawImage(main.canvas as CanvasImageSource, 0, 0);
      for (const e of l.effects ?? []) applyEffect(under, e, { ...fxCtx(sc, pc, W, H, s), whole: true });
      const M = worldMatrix(sc, l, t);
      const [a, b, c, d, e, f] = affine(M);
      const area = pool.take();
      if (!area) continue;
      area.ctx.setTransform(a * s, b * s, c * s, d * s, e * s, f * s);
      area.ctx.fillStyle = '#000';
      area.ctx.fillRect(0, 0, comp.w, comp.h);
      area.ctx.setTransform(1, 0, 0, 1, 0, 0);
      if (l.masks?.length) applyMask(area, maskPicture(l.masks, pc, W, H, (x) => x.setTransform(a * s, b * s, c * s, d * s, e * s, f * s), s));
      under.ctx.globalCompositeOperation = 'destination-in';
      under.ctx.drawImage(area.canvas as CanvasImageSource, 0, 0);
      main.ctx.globalAlpha = opacity;
      main.ctx.globalCompositeOperation = 'destination-out';
      main.ctx.drawImage(area.canvas as CanvasImageSource, 0, 0);
      main.ctx.globalCompositeOperation = 'source-over';
      main.ctx.drawImage(under.canvas as CanvasImageSource, 0, 0);
      main.ctx.globalAlpha = 1;
      pool.give(under);
      pool.give(area);
      continue;
    }
    if (opacity <= 0) continue;
    // A still layer drawn before, with no matte to cut it: only its own part goes on, straight from the cache.
    const still = l.matte ? null : cachedStill(sc, l, W, H);
    if (still) {
      if (still.pic) {
        main.ctx.globalAlpha = opacity;
        main.ctx.globalCompositeOperation = canvasBlend(l.blend);
        main.ctx.drawImage(still.pic.canvas as CanvasImageSource, still.x, still.y);
        main.ctx.globalAlpha = 1;
        main.ctx.globalCompositeOperation = 'source-over';
      }
      continue;
    }
    const pic = layerPicture(sc, l, W, H, s, pool, l.threeD ? cam : null);
    if (!pic) continue;
    if (l.matte && byId.get(l.matte.layer)) {
      const src = byId.get(l.matte.layer)!;
      const msc = { ...sc };
      const mpc = propCtx(msc, src, localTime(src, t));
      const mopacity = Math.max(0, Math.min(1, numAt(src.transform?.opacity, 100, mpc) / 100));
      let matte = visible(src, comp, t) ? layerPicture(msc, src, W, H, s, pool, src.threeD ? cam : null) : pool.take();
      if (matte && mopacity < 1) {
        const faded = pool.take();
        if (faded) {
          faded.ctx.globalAlpha = mopacity;
          faded.ctx.drawImage(matte.canvas as CanvasImageSource, 0, 0);
          pool.give(matte);
          matte = faded;
        }
      }
      if (matte) {
        applyMatte(pic, matte, l.matte.mode, W, H, comp.gpuComposite);
        pool.give(matte);
      }
    }
    if (comp.gpuComposite && gpuComposite(main,pic.canvas,l.blend ?? 'normal',opacity)) {
      pool.give(pic);
      continue;
    }
    main.ctx.globalAlpha = opacity;
    main.ctx.globalCompositeOperation = canvasBlend(l.blend);
    main.ctx.drawImage(pic.canvas as CanvasImageSource, 0, 0);
    main.ctx.globalAlpha = 1;
    main.ctx.globalCompositeOperation = 'source-over';
    pool.give(pic);
  }
  ctx.drawImage(main.canvas as CanvasImageSource, 0, 0, W, H);
  pool.give(main);
};

/** Where a layer's anchor is on the comp at t, and its box corners (for the editor's handles). */
export const layerHandles = (asked: Comp, id: string, t: number) => {
  const comp = grown(asked);
  const l = comp.layers.find((x) => x.id === id);
  if (!l) return null;
  const sc: Scene = { comp, t, opts: { assets: comp.assets, heard: heardOf(comp) }, byId: new Map(comp.layers.map((x) => [x.id, x])) };
  const M = worldMatrix(sc, l, t);
  const lt = localTime(l, t);
  const tr = transformAt(sc, l, lt);
  const anchor = applyM(M, tr.anchor[0], tr.anchor[1], tr.anchor[2] ?? 0);
  const measure = makeCanvas(4, 4)?.ctx;
  const box = measure ? contentBox(sc, l, propCtx(sc, l, lt), measure, true) : contentSize(l, sc) ? { x: 0, y: 0, ...contentSize(l, sc)! } : { x: -50, y: -50, w: 100, h: 100 };
  const corners = [
    [box.x, box.y],
    [box.x + box.w, box.y],
    [box.x + box.w, box.y + box.h],
    [box.x, box.y + box.h],
  ].map(([x, y]) => applyM(M, x, y, 0));
  const cam = l.threeD ? cameraAt(sc) : null;
  const screen = (p: number[]) => (cam ? project(cam, comp, p) : p).slice(0, 2);
  const axes = cam ? [[1,0,0],[0,1,0],[0,0,1]].map(axis => screen(anchor.map((v,i)=>v+axis[i]*comp.w*.09))) : null;
  return { axes, anchor: screen(anchor), corners: corners.map(screen), matrix: M };
};

export { localTime, compTime };
