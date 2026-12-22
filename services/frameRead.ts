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
  const url = typeof source === 'string' ? source : URL.createObjectURL(source);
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
