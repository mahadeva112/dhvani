/** A motion comp on the picture: carried by a text (TextItem.comp), fitted to the picture at the text's place. */
import { normalizeComp, type Comp } from './model.ts';
import { renderComp, compReady } from './render.ts';
import type { Ctx2D } from './canvas.ts';

export { normalizeComp, compReady };
/** The GPU path for effects: on where WebGL2 works; the app can turn it off (Settings) to draw on the CPU only. */
export { setGpuEnabled, gpuAvailable } from './gpu.ts';

/**
 * Draws `comp` at `ms` from its start, fitted inside width×height with its
 * middle at (x, y) (shares of the picture) and grown by `scale`.
 * Returns the box it covers.
 */
export const drawCompItem = (ctx: Ctx2D, comp: Comp, width: number, height: number, ms: number, x = 0.5, y = 0.5, scale = 1, errors?: Set<string>) => {
  const fit = Math.min(width / comp.w, height / comp.h) * scale;
  const w = comp.w * fit;
  const h = comp.h * fit;
  const left = x * width - w / 2;
  const top = y * height - h / 2;
  ctx.save();
  ctx.translate(left, top);
  renderComp(ctx, comp, ms / 1000, w, h, { errors });
  ctx.restore();
  return { x: left, y: top, w, h };
};

/** Every comp the texts carry, ready (images and fonts loaded) before an MP4 draws frames. */
export const compsReady = (items: { comp?: Comp }[]) => Promise.all(items.filter((t) => t.comp).map((t) => compReady(t.comp!))).then(() => undefined);
