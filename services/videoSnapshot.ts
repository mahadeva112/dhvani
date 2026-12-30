import type { LookMath } from './videoLooks';
import { isMoved, type ClipTransform } from './videoEdit.ts';
import { gradeGl, type GradePass } from './gradeGl.ts';

/*
 * Snapshot: the video's picture at the playhead saved as a PNG, through the
 * Frame's window and with the look on it, at the video's own pixels. The look
 * is applied to the pixels with the same sums as the preview and the MP4.
 */

/** The look on RGBA pixels in place: the channel mix, then each channel's line, then its power (Colour's Gamma), held to 0..255. */
export const applyLookToPixels = (data: Uint8ClampedArray, { matrix: m, slope, intercept, gamma = [1, 1, 1] }: LookMath) => {
  const add = intercept.map((v) => v * 255);
  const curved = gamma.some((g) => Math.abs(g - 1) > 0.0001);
  const curve = (v: number, c: number) => (curved ? 255 * Math.pow(Math.min(1, Math.max(0, v / 255)), gamma[c]) : v);
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    // Uint8ClampedArray rounds and holds each value to 0..255 on write.
    data[i] = curve(Math.min(255, Math.max(0, m[0] * r + m[1] * g + m[2] * b)) * slope[0] + add[0], 0);
    data[i + 1] = curve(Math.min(255, Math.max(0, m[3] * r + m[4] * g + m[5] * b)) * slope[1] + add[1], 1);
    data[i + 2] = curve(Math.min(255, Math.max(0, m[6] * r + m[7] * g + m[8] * b)) * slope[2] + add[2], 2);
  }
};

/** "Talk 1m02.5s.png" for the picture at 62.5 s. */
export const snapshotName = (stem: string, t: number) => {
  const s = Math.max(0, t);
  const base = (stem.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Dhvani').slice(0, 80);
  return `${base} ${Math.floor(s / 60)}m${(s % 60).toFixed(1).padStart(4, '0')}s.png`;
};

/** The picture `video` shows now as a PNG: `crop` (video pixels) or the whole frame, moved as V1 Transform says, with `look` on it. */
export const snapshotPng = async (
  video: HTMLVideoElement,
  crop: { left: number; top: number; width: number; height: number } | null,
  look: LookMath | null,
  move: ClipTransform | null = null,
  /** Every look on it, windows and nodes with them, by the graphics card; `look` when there is none. */
  passes: GradePass[] = []
): Promise<Blob> => {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) throw new Error('The video has no picture to save yet.');
  const box = crop ?? { left: 0, top: 0, width: vw, height: vh };
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(box.width);
  canvas.height = Math.round(box.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: Boolean(look) });
  if (!ctx) throw new Error('The picture could not be drawn.');
  if (move && isMoved(move)) {
    // On black, zoomed and turned about the middle, moved by shares of the frame: as the MP4 does it.
    const { width: w, height: h } = canvas;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.translate(w / 2 + move.x * w, h / 2 + move.y * h);
    ctx.rotate((move.rotation * Math.PI) / 180);
    ctx.scale(move.zoom, move.zoom);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(video, box.left, box.top, box.width, box.height, -w / 2, -h / 2, w, h);
    ctx.restore();
  } else {
    ctx.drawImage(video, box.left, box.top, box.width, box.height, 0, 0, canvas.width, canvas.height);
  }
  const card = passes.length > 0 ? gradeGl() : null;
  if (card?.draw(canvas, canvas.width, canvas.height, passes)) {
    ctx.globalCompositeOperation = 'copy';
    ctx.drawImage(card.canvas, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
  } else if (look) {
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
    applyLookToPixels(pixels.data, look);
    ctx.putImageData(pixels, 0, 0);
  }
  return new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('The picture could not be saved.'))), 'image/png'));
};
