/** Makes a PNG of a picture handed over, for services/pngFrames.ts; null when it cannot. */
let surface: OffscreenCanvas | null = null;
self.onmessage = async ({ data: picture }: MessageEvent<ImageBitmap>) => {
  try {
    if (!surface || surface.width !== picture.width || surface.height !== picture.height) surface = new OffscreenCanvas(picture.width, picture.height);
    const ctx = surface.getContext('2d')!;
    ctx.globalCompositeOperation = 'copy';
    ctx.drawImage(picture, 0, 0);
    self.postMessage(await surface.convertToBlob({ type: 'image/png' }));
  } catch {
    self.postMessage(null);
  } finally {
    picture.close();
  }
};
