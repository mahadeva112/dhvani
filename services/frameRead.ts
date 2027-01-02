import { playFile } from './playFile.ts';

/** Reading one frame of a video, small, for what is measured on it (Auto balance, Match a shot). */

const wait = (el: HTMLVideoElement, event: string, ms = 8000) =>
  new Promise<void>((resolve, reject) => {
    const off = () => {
      el.removeEventListener(event, done);
      el.removeEventListener('error', failed);
      window.clearTimeout(timer);
    };
    const done = () => {
      off();
      resolve();
    };
    const failed = () => {
      off();
      reject(new Error('That video could not be read.'));
    };
    const timer = window.setTimeout(failed, ms);
    el.addEventListener(event, done);
    el.addEventListener('error', failed);
  });

/** The frame at `t` seconds of `source` (a file or its address), `width` across, as RGBA. */
export const readFramePixels = async (source: Blob | string, t: number, width = 160): Promise<Uint8ClampedArray> => {
  const url = typeof source === 'string' ? source : URL.createObjectURL(playFile(source));
  try {
    const canvas = document.createElement('canvas');
    let drawn: CanvasImageSource;
    let w: number;
    let h: number;
    let video: HTMLVideoElement | null = null;
    if (typeof source !== 'string' && source.type.startsWith('image/')) {
      const img = new Image();
      img.src = url;
      await img.decode();
      [drawn, w, h] = [img, img.naturalWidth, img.naturalHeight];
    } else {
      video = document.createElement('video');
      video.muted = true;
      video.preload = 'auto';
      const ready = wait(video, 'loadeddata');
      video.src = url;
      await ready;
      const at = Math.min(Math.max(0, t), Math.max(0, (video.duration || t) - 0.05));
      if (Math.abs(video.currentTime - at) > 0.001) {
        const seeked = wait(video, 'seeked');
        video.currentTime = at;
        await seeked;
      }
      [drawn, w, h] = [video, video.videoWidth, video.videoHeight];
    }
    canvas.width = width;
    canvas.height = Math.max(2, Math.round((width * h) / Math.max(1, w)));
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(drawn, 0, 0, canvas.width, canvas.height);
    if (video) {
      video.removeAttribute('src');
      video.load();
    }
    return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  } finally {
    if (typeof source !== 'string') URL.revokeObjectURL(url);
  }
};

/** The colour (0–1 each) of the picture under a point of the viewer, as its file has it; null with no picture there. */
export const colourUnder = (stage: HTMLElement, x: number, y: number): [number, number, number] | null => {
  // The last one drawn is the one on top. A clip that is not up now is hidden, and V1's second player waits as `standby`.
  // A clip's video plays hidden and is seen on its canvas (components/useFrameCanvas.ts).
  const drawn = [...stage.querySelectorAll<HTMLVideoElement | HTMLImageElement | HTMLCanvasElement>('video, img, canvas[data-clip-frame]')].reverse();
  for (const el of drawn) {
    if (getComputedStyle(el).visibility === 'hidden' || 'standby' in el.dataset) continue;
    const box = el.getBoundingClientRect();
    const [w, h] = el instanceof HTMLVideoElement ? [el.videoWidth, el.videoHeight] : el instanceof HTMLCanvasElement ? [el.width, el.height] : [el.naturalWidth, el.naturalHeight];
    if (!w || !h || !box.width || !box.height) continue;
    // Shown whole inside its box (object-contain).
    const scale = Math.min(box.width / w, box.height / h);
    const px = (x - box.left - (box.width - w * scale) / 2) / scale;
    const py = (y - box.top - (box.height - h * scale) / 2) / scale;
    if (px < 0 || py < 0 || px >= w || py >= h) continue;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 5;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const size = Math.max(5, Math.round(w / 200));
    ctx.drawImage(el, Math.min(Math.max(0, px - size / 2), w - size), Math.min(Math.max(0, py - size / 2), h - size), size, size, 0, 0, 5, 5);
    const data = ctx.getImageData(0, 0, 5, 5).data;
    const sum = [0, 0, 0, 0];
    for (let i = 0; i < data.length; i += 4) for (let c = 0; c < 4; c++) sum[c] += data[i + c];
    if (sum[3] < 25 * 128) continue;
    return [sum[0] / 6375, sum[1] / 6375, sum[2] / 6375];
  }
  return null;
};
