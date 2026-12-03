import type { ImageSegmenter } from '@mediapipe/tasks-vision';
import wasmLoaderPath from '@mediapipe/tasks-vision/vision_wasm_internal.js?url';
import wasmBinaryPath from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url';
import modelPath from '../assets/models/selfie_segmenter.tflite?url';
import { drawTextItem, type TextItem, type TextMotion } from './textOverlay';

/*
 * Text behind person: the speaker cut out of a frame on this computer, with
 * MediaPipe's selfie segmenter (Apache-2.0) shipped inside the app, so
 * nothing is uploaded and no credits are spent. A text on T2 gets a hole of
 * the person's shape, so they stand in front of it. The preview and the MP4
 * cut the same way, from the same mask.
 */

/** How sure the model is that each pixel is a person, 0–1, row by row, over the video's whole frame. */
export interface PersonMask {
  width: number;
  height: number;
  data: Float32Array;
}

/** Where the video's whole frame lies on the canvas being drawn (it reaches past it when the Frame crops). */
export interface FramePlace {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The frame is shrunk to this width before cutting: the model sees 256 px, and the mask stays small to read back. */
const CUT_WIDTH = 512;

let loading: Promise<ImageSegmenter> | null = null;

/** The cutter, made once: on the graphics chip when it can, else the processor. */
export const loadPersonCutout = (): Promise<ImageSegmenter> => {
  if (!loading) {
    loading = (async () => {
      const { ImageSegmenter: Segmenter } = await import('@mediapipe/tasks-vision');
      const modelAssetPath = new URL(modelPath, document.baseURI).href;
      const make = (delegate: 'GPU' | 'CPU') =>
        Segmenter.createFromOptions(
          { wasmLoaderPath, wasmBinaryPath },
          { baseOptions: { modelAssetPath, delegate }, runningMode: 'IMAGE', outputConfidenceMasks: true, outputCategoryMask: false }
        );
      try {
        return await make('GPU');
      } catch {
        return await make('CPU');
      }
    })();
    // A failed load is tried again the next time it is asked for.
    loading.catch(() => {
      loading = null;
    });
  }
  return loading;
};

let ready: ImageSegmenter | null = null;
/** The cutter if it has loaded, else null (and it starts loading). */
export const personCutoutNow = (): ImageSegmenter | null => {
  if (ready) return ready;
  void loadPersonCutout()
    .then((s) => {
      ready = s;
    })
    .catch(() => undefined);
  return null;
};

let scratch: HTMLCanvasElement | null = null;

/** The person in one frame of `source` (a video showing the frame, or a picture of it); null when it cannot be read. */
export const cutPerson = (segmenter: ImageSegmenter, source: CanvasImageSource, width: number, height: number): PersonMask | null => {
  if (!(width > 0 && height > 0)) return null;
  const w = Math.min(CUT_WIDTH, Math.round(width));
  const h = Math.max(2, Math.round((w * height) / width));
  scratch ??= document.createElement('canvas');
  if (scratch.width !== w || scratch.height !== h) {
    scratch.width = w;
    scratch.height = h;
  }
  const ctx = scratch.getContext('2d', { willReadFrequently: false });
  if (!ctx) return null;
  ctx.drawImage(source, 0, 0, w, h);
  let mask: PersonMask | null = null;
  // The masks live only inside the callback, which runs before segment() returns: copied out.
  segmenter.segment(scratch, (result) => {
    const m = result.confidenceMasks?.[0];
    if (m) mask = { width: m.width, height: m.height, data: new Float32Array(m.getAsFloat32Array()) };
  });
  return mask;
};

/** How much of the frame is a person, 0–1. */
export const personShare = (mask: PersonMask) => {
  let n = 0;
  for (let i = 0; i < mask.data.length; i++) if (mask.data[i] > 0.5) n++;
  return n / Math.max(1, mask.data.length);
};

/** The model's edge, with Grow and Edge: below `lo` not the person, above `hi` the person, a smooth step between. */
export const holeRamp = (edge: number, grow: number) => {
  const centre = 0.5 - Math.max(-1, Math.min(1, grow)) * 0.35;
  const half = 0.03 + Math.max(0, Math.min(1, edge)) * 0.22;
  return { lo: Math.max(0, centre - half), hi: Math.min(1, centre + half) };
};

const holes = new WeakMap<PersonMask, Map<string, HTMLCanvasElement>>();

/** The person as a picture whose opacity is the hole to cut, for one Edge and Grow; made once per mask and setting. */
const holePicture = (mask: PersonMask, edge: number, grow: number): HTMLCanvasElement | null => {
  const key = `${edge.toFixed(2)}:${grow.toFixed(2)}`;
  let byKey = holes.get(mask);
  const known = byKey?.get(key);
  if (known) return known;
  const canvas = document.createElement('canvas');
  canvas.width = mask.width;
  canvas.height = mask.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const image = ctx.createImageData(mask.width, mask.height);
  const { lo, hi } = holeRamp(edge, grow);
  const span = Math.max(1e-3, hi - lo);
  for (let i = 0; i < mask.data.length; i++) {
    const k = Math.min(1, Math.max(0, (mask.data[i] - lo) / span));
    image.data[i * 4 + 3] = Math.round(k * k * (3 - 2 * k) * 255);
  }
  ctx.putImageData(image, 0, 0);
  if (!byKey) {
    byKey = new Map();
    holes.set(mask, byKey);
  }
  byKey.set(key, canvas);
  return canvas;
};

let layer: HTMLCanvasElement | null = null;

/**
 * Texts on T2 drawn on `ctx`, each with the person cut out of it, so the
 * person shows through in front. Without a mask they draw whole. Returns
 * where each was drawn, by id.
 */
export const drawBehindTexts = (
  ctx: CanvasRenderingContext2D,
  shown: { item: TextItem; motion: TextMotion }[],
  mask: PersonMask | null,
  place: FramePlace
): Map<string, { x: number; y: number; w: number; h: number }> => {
  const boxes = new Map<string, { x: number; y: number; w: number; h: number }>();
  const { width, height } = ctx.canvas;
  layer ??= document.createElement('canvas');
  if (layer.width !== width || layer.height !== height) {
    layer.width = width;
    layer.height = height;
  }
  const lctx = layer.getContext('2d');
  if (!lctx) return boxes;
  for (const { item, motion } of shown) {
    lctx.clearRect(0, 0, width, height);
    const box = drawTextItem(lctx, item, width, height, motion);
    if (box) boxes.set(item.id, box);
    const hole = mask ? holePicture(mask, item.edge, item.grow) : null;
    if (hole) {
      lctx.save();
      lctx.globalCompositeOperation = 'destination-out';
      lctx.imageSmoothingEnabled = true;
      lctx.imageSmoothingQuality = 'high';
      lctx.drawImage(hole, place.x, place.y, place.w, place.h);
      lctx.restore();
    }
    ctx.drawImage(layer, 0, 0);
  }
  return boxes;
};

/** The person tinted over the picture, to see where the cut falls (Show the cut-out). */
export const drawCutOut = (ctx: CanvasRenderingContext2D, mask: PersonMask, place: FramePlace) => {
  const hole = holePicture(mask, 0.3, 0);
  if (!hole) return;
  const { width, height } = ctx.canvas;
  layer ??= document.createElement('canvas');
  if (layer.width !== width || layer.height !== height) {
    layer.width = width;
    layer.height = height;
  }
  const lctx = layer.getContext('2d');
  if (!lctx) return;
  lctx.clearRect(0, 0, width, height);
  lctx.drawImage(hole, place.x, place.y, place.w, place.h);
  lctx.globalCompositeOperation = 'source-in';
  lctx.fillStyle = 'rgba(139, 92, 246, 0.42)';
  lctx.fillRect(0, 0, width, height);
  lctx.globalCompositeOperation = 'source-over';
  ctx.drawImage(layer, 0, 0);
};

/** Where the video's frame lies on a `width` × `height` canvas showing the Frame's window (or the whole frame). */
export const framePlace = (
  width: number,
  height: number,
  video: { width: number; height: number } | null,
  window: { left: number; top: number; width: number; height: number } | null
): FramePlace => {
  if (!video || !window) return { x: 0, y: 0, w: width, h: height };
  const sx = width / window.width;
  const sy = height / window.height;
  return { x: -window.left * sx, y: -window.top * sy, w: video.width * sx, h: video.height * sy };
};

/** Puts `video` at `t` and waits until that frame can be drawn. */
export const seekVideo = (video: HTMLVideoElement, t: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException('Stopped', 'AbortError'));
    const target = Math.min(Math.max(0, t), Number.isFinite(video.duration) ? Math.max(0, video.duration - 0.001) : t);
    if (Math.abs(video.currentTime - target) < 1e-4 && video.readyState >= 2 && !video.seeking) return resolve();
    const done = () => {
      video.removeEventListener('seeked', done);
      video.removeEventListener('error', fail);
      resolve();
    };
    const fail = () => {
      video.removeEventListener('seeked', done);
      video.removeEventListener('error', fail);
      reject(new Error('The video could not be read for the cut-out.'));
    };
    video.addEventListener('seeked', done);
    video.addEventListener('error', fail);
    video.currentTime = target;
  });

/** A muted video of `url` off screen, its first frame ready. */
export const openHiddenVideo = (url: string) =>
  new Promise<HTMLVideoElement>((resolve, reject) => {
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.addEventListener('loadeddata', () => resolve(v), { once: true });
    v.addEventListener('error', () => reject(new Error('The video could not be opened for the cut-out.')), { once: true });
    v.src = url;
  });

/**
 * The video's frames per second, read from the frames it shows while it
 * plays a moment (muted, off screen); `fallback` when that cannot be told.
 */
export const readFps = (video: HTMLVideoElement, fallback = 30): Promise<number> =>
  new Promise((resolve) => {
    type Frames = HTMLVideoElement & { requestVideoFrameCallback?: (cb: (now: number, meta: { mediaTime: number }) => void) => number };
    const v = video as Frames;
    if (typeof v.requestVideoFrameCallback !== 'function') return resolve(fallback);
    const times: number[] = [];
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      v.pause();
      const steps = times.slice(1).map((t, n) => t - times[n]).filter((d) => d > 0.004 && d < 0.2).sort((a, b) => a - b);
      if (steps.length < 4) return resolve(fallback);
      const step = steps[Math.floor(steps.length / 2)];
      // Snap to the usual rates (23.976, 25, 29.97, 30, 50, 59.94, 60) when close.
      const fps = 1 / step;
      const usual = [23.976, 24, 25, 29.97, 30, 48, 50, 59.94, 60].find((r) => Math.abs(r - fps) < 0.6);
      resolve(usual ?? Math.round(fps * 100) / 100);
    };
    const tick = (_now: number, meta: { mediaTime: number }) => {
      times.push(meta.mediaTime);
      if (times.length >= 14) finish();
      else v.requestVideoFrameCallback!(tick);
    };
    v.requestVideoFrameCallback(tick);
    v.play().catch(finish);
    setTimeout(finish, 2000);
  });
