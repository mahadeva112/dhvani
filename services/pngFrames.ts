/*
 * PNGs of a canvas, many in a row (the title frames of an MP4). A canvas'
 * own toBlob waits for the page to be idle, up to half a second for each one
 * however small it is; a worker makes it at once.
 */

export interface PngMaker {
  /** A PNG of the canvas as it is at this call; it may be drawn on again right after. Null when no worker can: use toBlob then. */
  png: (canvas: HTMLCanvasElement) => Promise<Blob | null>;
  close: () => void;
}

export const pngMaker = (most = 4): PngMaker => {
  let works = typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined' && typeof createImageBitmap !== 'undefined';
  const all: Worker[] = [];
  const free: Worker[] = [];
  const waiting: ((w: Worker | null) => void)[] = [];
  const stop = () => {
    works = false;
    all.splice(0).forEach((w) => w.terminate());
    free.length = 0;
    waiting.splice(0).forEach((go) => go(null));
  };
  const take = async (): Promise<Worker | null> => {
    if (!works) return null;
    const idle = free.pop();
    if (idle) return idle;
    if (all.length >= most) return new Promise((resolve) => waiting.push(resolve));
    try {
      const w = new Worker(new URL('./pngFrame.worker.ts', import.meta.url), { type: 'module' });
      all.push(w);
      return w;
    } catch {
      stop();
      return null;
    }
  };
  const give = (w: Worker) => {
    const next = waiting.shift();
    if (next) next(w);
    else free.push(w);
  };
  return {
    png: async (canvas) => {
      if (!works) return null;
      // Read now: the canvas is drawn on again while this one is made.
      const picture = await createImageBitmap(canvas).catch(() => null);
      const w = picture && (await take());
      if (!w) {
        picture?.close();
        return null;
      }
      const blob = await new Promise<Blob | null>((resolve) => {
        w.onmessage = (e: MessageEvent<Blob | null>) => resolve(e.data);
        w.onerror = () => resolve(null);
        w.postMessage(picture, [picture]);
      });
      if (blob) give(w);
      else stop();
      return blob;
    },
    close: stop,
  };
};
