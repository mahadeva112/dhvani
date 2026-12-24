import type { ImageSegmenter } from '@mediapipe/tasks-vision';
import wasmLoaderPath from '@mediapipe/tasks-vision/vision_wasm_internal.js?url';
import wasmBinaryPath from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url';
import modelPath from '../assets/models/selfie_segmenter.tflite?url';
import { drawTextItem, type TextItem, type TextMotion } from './textOverlay';
import type { ClipTransform } from './videoEdit';
import { MaskStore, fpsFromSteps, frameTime, refineMask, resizeMask, type PersonMask } from './personMasks';

export { MaskStore, PERSON_SEEN, frameAt, frameTime, personShare, type PersonMask } from './personMasks';

/*
 * Text behind person: the speaker cut out of a frame on this computer, with
 * MediaPipe's selfie segmenter (Apache-2.0) shipped inside the app, so
 * nothing is uploaded and no credits are spent. A text on T2 gets a hole of
 * the person's shape, so they stand in front of it. The preview and the MP4
 * cut the same way, from the same mask.
 */

/** Where the video's whole frame lies on the canvas being drawn (it reaches past it when the Frame crops). */
export interface FramePlace {
  x: number;
  y: number;
  w: number;
  h: number;
  /** V1 Transform at this moment: the picture zoomed, moved and turned about the canvas's centre (the MP4's frame). */
  move?: ClipTransform | null;
}

/** The frame is shrunk to this many pixels on its long side before cutting: the model sees 256 px, and a small mask is quick to keep and draw. */
const CUT_SIDE = 384;
/** The cut is then sharpened to the picture's own edges at this size (long side) with a guided filter. */
const REFINE_SIDE = 640;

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
export const cutPerson = (segmenter: ImageSegmenter, source: CanvasImageSource, width: number, height: number, refine = true): PersonMask | null => {
  if (!(width > 0 && height > 0)) return null;
  const k = Math.min(1, CUT_SIDE / Math.max(width, height));
  const w = Math.max(2, Math.round(width * k));
  const h = Math.max(2, Math.round(height * k));
  scratch ??= document.createElement('canvas');
  if (scratch.width !== w || scratch.height !== h) {
    scratch.width = w;
    scratch.height = h;
  }
  const ctx = scratch.getContext('2d', { willReadFrequently: false });
  if (!ctx) return null;
  ctx.drawImage(source, 0, 0, w, h);
  let mask: PersonMask | null = null;
  // The masks live only inside the callback, which runs before segment() returns: copied out, as bytes.
  segmenter.segment(scratch, (result) => {
    const m = result.confidenceMasks?.[0];
    if (!m) return;
    const f = m.getAsFloat32Array();
    const data = new Uint8Array(f.length);
    for (let i = 0; i < f.length; i++) data[i] = f[i] <= 0 ? 0 : f[i] >= 1 ? 255 : Math.round(f[i] * 255);
    mask = { width: m.width, height: m.height, data };
  });
  return mask ? (refine ? sharpen(mask, source, width, height) : mask) : null;
};

let guideCanvas: HTMLCanvasElement | null = null;

/** The model's small cut, enlarged and pulled onto the frame's real edges (hair, shoulders, fingers); on any trouble the model's own cut. */
const sharpen = (mask: PersonMask, source: CanvasImageSource, width: number, height: number): PersonMask => {
  try {
    const k = Math.min(1, REFINE_SIDE / Math.max(width, height));
    const w = Math.max(2, Math.round(width * k));
    const h = Math.max(2, Math.round(height * k));
    guideCanvas ??= document.createElement('canvas');
    if (guideCanvas.width !== w || guideCanvas.height !== h) {
      guideCanvas.width = w;
      guideCanvas.height = h;
    }
    const gctx = guideCanvas.getContext('2d', { willReadFrequently: true });
    if (!gctx) return mask;
    gctx.imageSmoothingQuality = 'high';
    gctx.drawImage(source, 0, 0, w, h);
    const px = gctx.getImageData(0, 0, w, h).data;
    const guide = new Float32Array(w * h);
    for (let i = 0; i < guide.length; i++) guide[i] = (0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2]) / 255;
    return refineMask(resizeMask(mask, w, h), guide, Math.max(3, Math.round(Math.max(w, h) / 110)), 4e-4);
  } catch {
    return mask;
  }
};

/** The frames' cuts of the video being edited, by its address, kept while the app is open (one video at a time). */
const stores = new Map<string, MaskStore>();
/** The kept cuts of `url`; with `fps`, made when there are none yet (or they were for another rate). */
export const maskStoreFor = (url: string, fps?: number): MaskStore | null => {
  const known = stores.get(url);
  if (known && (fps === undefined || Math.abs(known.fps - fps) < 1e-3)) return known;
  if (fps === undefined) return null;
  stores.clear();
  const made = new MaskStore(fps);
  stores.set(url, made);
  return made;
};

/**
 * Cuts frame `n` of `video` (and the one before it, for the softening) into
 * `store` unless it is there, on a video off screen: for the MP4 and for
 * preparing the cuts ahead of play. Returns the cut to draw.
 */
export const cutFrameInto = async (store: MaskStore, segmenter: ImageSegmenter, video: HTMLVideoElement, n: number, signal?: AbortSignal) => {
  for (const k of [n - 2, n - 1, n, n + 1, n + 2]) {
    if (k < 0 || (Number.isFinite(video.duration) && k > Math.floor(video.duration * store.fps))) continue;
    if (store.has(k)) continue;
    await seekVideo(video, frameTime(k, store.fps), signal);
    store.set(k, cutPerson(segmenter, video, video.videoWidth, video.videoHeight));
  }
  return store.maskFor(n) ?? null;
};

/** The model's edge, with Grow and Edge: below `lo` not the person, above `hi` the person, a smooth step between. */
export const holeRamp = (edge: number, grow: number) => {
  const centre = 0.5 - Math.max(-1, Math.min(1, grow)) * 0.35;
  const half = 0.03 + Math.max(0, Math.min(1, edge)) * 0.22;
  return { lo: Math.max(0, centre - half), hi: Math.min(1, centre + half) };
};

const holes = new WeakMap<PersonMask, Map<string, HTMLCanvasElement>>();

/** The person as a picture whose opacity is the hole to cut, for one Edge and Grow; made once per mask and setting. */
export const personPicture = (mask: PersonMask, edge: number, grow: number) => holePicture(mask, edge, grow);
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
  // Each of the 256 levels once, then looked up.
  const ramp = new Uint8Array(256);
  for (let v = 0; v < 256; v++) {
    const k = Math.min(1, Math.max(0, (v / 255 - lo) / span));
    ramp[v] = Math.round(k * k * (3 - 2 * k) * 255);
  }
  for (let i = 0; i < mask.data.length; i++) image.data[i * 4 + 3] = ramp[mask.data[i]];
  ctx.putImageData(image, 0, 0);
  if (!byKey) {
    byKey = new Map();
    holes.set(mask, byKey);
  }
  byKey.set(key, canvas);
  return canvas;
};

/** The person's picture laid where the video's frame is, moved as V1 Transform moves the picture (about the canvas's centre, as the MP4 does). */
const drawPlaced = (ctx: CanvasRenderingContext2D, picture: CanvasImageSource, place: FramePlace) => {
  const m = place.move;
  if (m && (Math.abs(m.zoom - 1) > 1e-4 || Math.abs(m.x) > 1e-4 || Math.abs(m.y) > 1e-4 || Math.abs(m.rotation) > 1e-3)) {
    const { width, height } = ctx.canvas;
    ctx.translate(width / 2 + m.x * width, height / 2 + m.y * height);
    ctx.rotate((m.rotation * Math.PI) / 180);
    ctx.scale(m.zoom, m.zoom);
    ctx.translate(-width / 2, -height / 2);
  }
  ctx.drawImage(picture, place.x, place.y, place.w, place.h);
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
  place: FramePlace,
  /** 'low' while playing: enlarging the small cut smoothly costs several ms a frame at 'high', and its edge is soft anyway. */
  smoothing: ImageSmoothingQuality = 'high'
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
      lctx.imageSmoothingQuality = smoothing;
      drawPlaced(lctx, hole, place);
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
  lctx.save();
  lctx.imageSmoothingEnabled = true;
  lctx.imageSmoothingQuality = 'high';
  drawPlaced(lctx, hole, place);
  lctx.restore();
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
  window: { left: number; top: number; width: number; height: number } | null,
  move: ClipTransform | null = null
): FramePlace => {
  if (!video || !window) return { x: 0, y: 0, w: width, h: height, move };
  const sx = width / window.width;
  const sy = height / window.height;
  return { x: -window.left * sx, y: -window.top * sy, w: video.width * sx, h: video.height * sy, move };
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

type FrameVideo = HTMLVideoElement & { requestVideoFrameCallback?: (cb: (now: number, meta: { mediaTime: number }) => void) => number };

/** The own time of the frame `video` shows once put at `t` (null when it does not say within a moment). */
const frameShownAt = (video: FrameVideo, t: number) =>
  new Promise<number | null>((resolve) => {
    let settled = false;
    const finish = (v: number | null) => {
      if (settled) return;
      settled = true;
      resolve(v);
    };
    video.requestVideoFrameCallback!((_now, meta) => finish(meta.mediaTime));
    setTimeout(() => finish(null), 1500);
    seekVideo(video, t).catch(() => finish(null));
  });

/** From frames shown while playing a moment: off screen, a video may show only every other frame, so this is the fallback. */
const fpsFromPlaying = (v: FrameVideo, fallback: number): Promise<number> =>
  new Promise((resolve) => {
    const times: number[] = [];
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      v.pause();
      resolve(fpsFromSteps(times.slice(1).map((t, n) => t - times[n]), fallback));
    };
    const tick = (_now: number, meta: { mediaTime: number }) => {
      times.push(meta.mediaTime);
      if (times.length >= 14) finish();
      else v.requestVideoFrameCallback!(tick);
    };
    v.requestVideoFrameCallback!(tick);
    v.play().catch(finish);
    setTimeout(finish, 2000);
  });

/**
 * The video's frames per second (`fallback` when it cannot be told). Read
 * from two frames side by side: put at a moment, then just before the frame
 * found there, each frame says its own time, and the gap between them is
 * one frame, whatever the screen shows. The cut-out finds its frames by
 * this rate, so a wrong one puts the cut behind the picture as it plays.
 */
export const readFps = async (video: HTMLVideoElement, fallback = 30): Promise<number> => {
  const v = video as FrameVideo;
  if (typeof v.requestVideoFrameCallback !== 'function') return fallback;
  const length = Number.isFinite(v.duration) ? v.duration : 0;
  const steps: number[] = [];
  for (const at of [0.37, 0.71]) {
    const t = length > 0.5 ? length * at : 0;
    if (!(t > 0.2)) break;
    const later = await frameShownAt(v, t);
    if (later === null || later < 0.05) continue;
    const before = await frameShownAt(v, later - 0.002);
    if (before === null || !(later - before > 0.004 && later - before < 0.2)) continue;
    steps.push(later - before);
  }
  if (steps.length > 0) {
    const step = Math.min(...steps);
    return fpsFromSteps([step, step, step, step], fallback);
  }
  return fpsFromPlaying(v, fallback);
};
