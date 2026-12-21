/** Canvases to draw layers on, and the canvas names for blend modes. */
import type { BlendMode } from './model.ts';

export type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export type AnyCanvas = HTMLCanvasElement | OffscreenCanvas;

/** A blank canvas of w×h, or null where there is none (as in tests). */
export const makeCanvas = (w: number, h: number): { canvas: AnyCanvas; ctx: Ctx2D } | null => {
  const W = Math.max(1, Math.round(w));
  const H = Math.max(1, Math.round(h));
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(W, H);
    const ctx = canvas.getContext('2d');
    return ctx ? { canvas, ctx } : null;
  }
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    return ctx ? { canvas, ctx } : null;
  }
  return null;
};

/** Reused canvases, so a frame does not make hundreds of new ones. */
export class CanvasPool {
  private free: { canvas: AnyCanvas; ctx: Ctx2D }[] = [];
  readonly w: number;
  readonly h: number;
  constructor(w: number, h: number) {
    this.w = w;
    this.h = h;
  }
  take(): { canvas: AnyCanvas; ctx: Ctx2D } | null {
    const c = this.free.pop() ?? makeCanvas(this.w, this.h);
    if (!c) return null;
    c.ctx.setTransform(1, 0, 0, 1, 0, 0);
    c.ctx.globalAlpha = 1;
    c.ctx.globalCompositeOperation = 'source-over';
    c.ctx.filter = 'none';
    c.ctx.clearRect(0, 0, this.w, this.h);
    return c;
  }
  give(c: { canvas: AnyCanvas; ctx: Ctx2D } | null) {
    if (c && this.free.length < 24) this.free.push(c);
  }
}

// One pool per size, kept between frames: a frame then makes no new canvases at all.
const pools = new Map<string, CanvasPool>();
/** The pool of canvases of w×h, shared by every frame and every comp. */
export const sharedPool = (w: number, h: number) => {
  const W = Math.max(1, Math.round(w));
  const H = Math.max(1, Math.round(h));
  const key = `${W}x${H}`;
  let p = pools.get(key);
  if (!p) {
    // Sizes come and go as the preview resizes: keep the latest few.
    if (pools.size > 12) pools.delete(pools.keys().next().value as string);
    p = new CanvasPool(W, H);
    pools.set(key, p);
  }
  return p;
};
/** A clear canvas of w×h from its pool; give it back with returnCanvas once done. */
export const borrowCanvas = (w: number, h: number) => sharedPool(w, h).take();
export const returnCanvas = (c: { canvas: AnyCanvas; ctx: Ctx2D } | null | undefined) => {
  if (c) sharedPool(c.canvas.width, c.canvas.height).give(c);
};

const BLEND: Record<BlendMode, GlobalCompositeOperation> = {
  normal: 'source-over',
  multiply: 'multiply',
  screen: 'screen',
  overlay: 'overlay',
  darken: 'darken',
  lighten: 'lighten',
  colorDodge: 'color-dodge',
  colorBurn: 'color-burn',
  hardLight: 'hard-light',
  softLight: 'soft-light',
  difference: 'difference',
  exclusion: 'exclusion',
  hue: 'hue',
  saturation: 'saturation',
  color: 'color',
  luminosity: 'luminosity',
  add: 'lighter',
};
export const canvasBlend = (m: BlendMode | undefined): GlobalCompositeOperation => (m ? BLEND[m] ?? 'source-over' : 'source-over');
