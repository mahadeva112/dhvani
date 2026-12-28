import { makeCanvas } from './canvas.ts';
import type { Comp } from './model.ts';
import { renderComp } from './render.ts';

/*
 * A comp made for one shape of picture on a picture of another. Fitted whole,
 * a lower third made at 16:9 is a third of its size on a tall reel, its words
 * too small to read. Here what it draws keeps its size against the picture's
 * short side, as far as there is room for it, and its place: low on the left
 * stays low on the left. One that fills its frame is fitted whole, as before.
 */

/** A box in shares of the frame. */
export interface Share {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** What a comp draws lies in this box, over its whole length; null when nothing shows (or there is nothing to draw on). */
export const drawnBox = (comp: Comp): Share | null => {
  const k = 240 / Math.max(comp.w, comp.h);
  const w = Math.max(1, Math.round(comp.w * k));
  const h = Math.max(1, Math.round(comp.h * k));
  const pic = makeCanvas(w, h);
  if (!pic) return null;
  let [x0, y0, x1, y1] = [w, h, 0, 0];
  for (const share of [0.12, 0.3, 0.5, 0.7, 0.88]) {
    pic.ctx.setTransform(1, 0, 0, 1, 0, 0);
    pic.ctx.clearRect(0, 0, w, h);
    renderComp(pic.ctx, comp, comp.duration * share, w, h);
    const { data } = pic.ctx.getImageData(0, 0, w, h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        if (data[(y * w + x) * 4 + 3] < 24) continue;
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x + 1);
        y1 = Math.max(y1, y + 1);
      }
  }
  return x1 > x0 && y1 > y0 ? { x: x0 / w, y: y0 / h, w: (x1 - x0) / w, h: (y1 - y0) / h } : null;
};

/** The most of the picture it takes, either way: a little stays free at the edges. */
const MOST = 0.92;
/** Where a comp's middle goes on a picture `aspect` wide for its height, and how much larger than fitted whole. */
export const laidOn = (comp: Pick<Comp, 'w' | 'h'>, aspect: number, box: Share | null): { x: number; y: number; scale: number } => {
  const same = { x: 0.5, y: 0.5, scale: 1 };
  if (!box || !(aspect > 0) || Math.abs(Math.log(comp.w / comp.h / aspect)) < 0.03) return same;
  // The picture in the comp's px, their short sides alike.
  const short = Math.min(comp.w, comp.h);
  const pic = { w: aspect >= 1 ? short * aspect : short, h: aspect >= 1 ? short : short / aspect };
  const whole = Math.min(pic.w / comp.w, pic.h / comp.h);
  const drawn = { w: box.w * comp.w, h: box.h * comp.h };
  const size = Math.min(1, (pic.w * MOST) / drawn.w, (pic.h * MOST) / drawn.h);
  if (size <= whole * 1.02) return same;
  // The free room on its two sides keeps its shares.
  const middle = (from: number, length: number, comp1: number, pic1: number) => {
    const free = 1 - length;
    const share = free > 0.01 ? from / free : 0.5;
    const start = share * (pic1 - length * comp1 * size);
    return (start + (0.5 - from) * comp1 * size) / pic1;
  };
  const round = (v: number) => Math.round(v * 10000) / 10000;
  return { x: round(middle(box.x, box.w, comp.w, pic.w)), y: round(middle(box.y, box.h, comp.h, pic.h)), scale: round(size / whole) };
};
