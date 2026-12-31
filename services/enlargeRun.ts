import { closeModel, openModel, runModel } from './aiModel';
import { addPiece, cutIn, keepColours, pieceOf } from './enlarge';
import { storedSize } from './eraseRun';
import { openHiddenVideo, readFps, seekVideo } from './personCutout';
import { frameAt, frameTime } from './personMasks';
import { makePainted, makePlain } from './renderMake';

/*
 * Enlarge, on a stretch of a video or on a picture (the sums are in
 * services/enlarge.ts): twice as large, its fine detail drawn in by Swin2SR on
 * this computer (server/lib/aiModels.js). A stretch comes back as a video of
 * its own; nothing of the old one is changed.
 */

const stopped = () => new DOMException('Stopped', 'AbortError');

/** One picture made twice as large; `data` is the plainly enlarged one, drawn over in place. */
const enlargeInto = async (data: Uint8ClampedArray, small: Uint8ClampedArray, w: number, h: number, signal: AbortSignal, onPart?: (share: number) => void) => {
  await openModel('enlarge', 'swin2sr-x2.onnx');
  const [across, down] = [cutIn(w), cutIn(h)];
  const [W, H] = [w * 2, h * 2];
  const sum = new Float32Array(W * H * 4);
  let done = 0;
  for (const y of down.at)
    for (const x of across.at) {
      if (signal.aborted) throw stopped();
      const { data: made } = await runModel('enlarge', 'swin2sr-x2.onnx', { pixel_values: { type: 'float32', data: pieceOf(small, w, h, x, y, across.size, down.size), dims: [1, 3, down.size, across.size] } });
      addPiece(sum, W, H, made, x, y, across.size, down.size, { w, h });
      onPart?.(++done / (across.at.length * down.at.length));
    }
  keepColours(data, sum, W, H);
};

const canvasOf = (w: number, h: number) => {
  const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
  return { canvas, ctx: canvas.getContext('2d', { willReadFrequently: true })! };
};

export interface EnlargeJob {
  file: Blob;
  name: string;
  /** The stretch of the file, seconds. */
  from: number;
  to: number;
}
export const runEnlarge = async (job: EnlargeJob, { signal, onProgress }: { signal: AbortSignal; onProgress?: (share: number, left: number | null) => void }): Promise<{ file: File; duration: number }> => {
  const url = URL.createObjectURL(job.file);
  let video: HTMLVideoElement | null = null;
  try {
    video = await openHiddenVideo(url);
    const fps = await readFps(video);
    const { w, h } = await storedSize(video);
    const first = frameAt(job.from, fps);
    const count = Math.max(1, Math.round((job.to - job.from) * fps));
    const from = first / fps;
    // Made larger the plain way first: its frames and colours are the MP4 maker's own, and the detail is drawn into them.
    const plain = await makePlain(job.file, job.name, { from, to: from + count / fps, width: w * 2, height: h * 2 }, { signal, onProgress: () => undefined });
    const { ctx } = canvasOf(w, h);
    let began = 0;
    const file = await makePainted(
      plain,
      job.name,
      { from: 0, to: count / fps, width: w * 2, height: h * 2 },
      async (image, n) => {
        if (image.width !== w * 2 || image.height !== h * 2) throw new Error(`The video's frames are ${image.width} × ${image.height}, not ${w * 2} × ${h * 2}.`);
        await seekVideo(video!, frameTime(first + Math.min(count - 1, n), fps), signal);
        ctx.drawImage(video!, 0, 0, w, h);
        await enlargeInto(image.data, ctx.getImageData(0, 0, w, h).data, w, h, signal);
        // The first frame is slower than the rest: the time left goes by those after it.
        const now = performance.now();
        if (n === 0) began = now;
        onProgress?.((n + 1) / count, n === 0 ? null : ((now - began) / n / 1000) * (count - 1 - n));
      },
      { signal, onProgress: () => undefined },
      'larger'
    );
    return { file, duration: count / fps };
  } finally {
    if (video) {
      video.removeAttribute('src');
      video.load();
    }
    URL.revokeObjectURL(url);
    void closeModel('enlarge', 'swin2sr-x2.onnx');
  }
};

/** A picture file made twice as large, as a PNG; what is see-through stays so. */
export const enlargePicture = async (file: Blob, name: string, { signal, onProgress }: { signal: AbortSignal; onProgress?: (share: number, left: number | null) => void }): Promise<File> => {
  const img = await createImageBitmap(file);
  const [w, h] = [img.width, img.height];
  try {
    const small = canvasOf(w, h);
    small.ctx.drawImage(img, 0, 0);
    const large = canvasOf(w * 2, h * 2);
    large.ctx.imageSmoothingQuality = 'high';
    large.ctx.drawImage(img, 0, 0, w * 2, h * 2);
    const image = large.ctx.getImageData(0, 0, w * 2, h * 2);
    const began = performance.now();
    await enlargeInto(image.data, small.ctx.getImageData(0, 0, w, h).data, w, h, signal, (share) => onProgress?.(share, share < 0.1 ? null : ((performance.now() - began) / 1000 / share) * (1 - share)));
    large.ctx.putImageData(image, 0, 0);
    const blob = await new Promise<Blob | null>((done) => large.canvas.toBlob(done, 'image/png'));
    if (!blob) throw new Error('The larger picture could not be written.');
    return new File([blob], `${name.replace(/\.[^.]+$/, '')} (larger).png`, { type: 'image/png' });
  } finally {
    img.close();
    void closeModel('enlarge', 'swin2sr-x2.onnx');
  }
};
