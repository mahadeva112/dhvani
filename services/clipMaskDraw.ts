import { MASK_NUMBERS, seenPath, type MaskNumber, type PathMask } from './clipMasks.ts';
import type { AnyCanvas, Ctx2D } from './comp/canvas.ts';
import type { Mask } from './comp/model.ts';
import { mapPath } from './comp/path.ts';
import { applyMask, maskPicture } from './comp/render.ts';
import { propAt } from './comp/value.ts';
import { followPoint } from './follow.ts';
import type { V1Backdrop } from './v1Fx.ts';

/** Draws them on the picture on `pic`, `t` on the clip's keyframe clock: what no mask lets through is clear. */
export const drawMasks = (pic: { canvas: AnyCanvas; ctx: Ctx2D }, masks: PathMask[], t: number) => {
  const { width: w, height: h } = pic.canvas;
  const s = Math.min(w, h) / 1080;
  const now = masks
    .filter((m) => m.mode !== 'none')
    .map((m): Mask => {
      const grown = m.follow?.size ? followPoint(m.follow, t, 0, 0).scale : 1;
      const number = (k: MaskNumber) => Number(propAt(m[k], MASK_NUMBERS[k][2], { t }));
      return { mode: m.mode, inverted: m.inverted, path: mapPath(seenPath(m, t), (x, y) => [x * w, y * h]), feather: number('feather') * s * grown, expansion: number('expansion') * s * grown, opacity: number('opacity') };
    });
  if (now.length) applyMask(pic, maskPicture(now, { t, fps: 30, seed: 1 }, w, h, () => {}, 1));
};

const pictures = new Map<string, HTMLImageElement>();
/** A backdrop's picture, once it is read; `loaded` is called then. */
export const backdropPicture = (src: string, loaded?: () => void): HTMLImageElement | null => {
  let img = pictures.get(src);
  if (!img) {
    img = new Image();
    img.src = src;
    if (pictures.size > 8) pictures.delete(pictures.keys().next().value as string);
    pictures.set(src, img);
  }
  if (img.complete && img.naturalWidth) return img;
  if (loaded) img.addEventListener('load', loaded, { once: true });
  return null;
};

/** What shows where V1 went clear, put behind the picture: a colour, or a picture that fills it. Nothing: left clear, which is black there. */
export const drawBehind = ({ canvas: { width: w, height: h }, ctx }: { canvas: AnyCanvas; ctx: Ctx2D }, bg: V1Backdrop | undefined, loaded?: () => void) => {
  if (!bg?.color && !bg?.image) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'destination-over';
  const img = bg.image ? backdropPicture(bg.image, loaded) : null;
  if (img) {
    const k = Math.max(w / img.naturalWidth, h / img.naturalHeight);
    ctx.drawImage(img, (w - img.naturalWidth * k) / 2, (h - img.naturalHeight * k) / 2, img.naturalWidth * k, img.naturalHeight * k);
  } else if (bg.color) {
    ctx.fillStyle = bg.color;
    ctx.fillRect(0, 0, w, h);
  }
  ctx.globalCompositeOperation = 'source-over';
};
