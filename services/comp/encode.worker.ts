import type { Comp } from './model.ts';
import { renderComp } from './render.ts';

let surface: OffscreenCanvas | undefined;
let comp: Comp | undefined;
type Job = { frame: number; comp?: Comp } | ImageBitmap;
self.onmessage = async (event: MessageEvent<Job>) => {
  const input = event.data;
  try {
    if (input instanceof ImageBitmap) {
      surface ??= new OffscreenCanvas(input.width, input.height);
      const ctx = surface.getContext('2d')!;
      ctx.globalCompositeOperation = 'copy';
      ctx.drawImage(input, 0, 0);
    } else {
      comp ??= input.comp;
      if (!comp) throw new Error('Missing composition.');
      surface ??= new OffscreenCanvas(comp.w, comp.h);
      const ctx = surface.getContext('2d')!;
      ctx.clearRect(0, 0, comp.w, comp.h);
      const errors = new Set<string>();
      renderComp(ctx, comp, input.frame / comp.fps, comp.w, comp.h, { errors });
      if (errors.size) throw new Error([...errors][0]);
    }
    self.postMessage(await surface.convertToBlob({ type: 'image/png' }));
  } catch {
    self.postMessage(null);
  } finally {
    if (input instanceof ImageBitmap) input.close();
  }
};
