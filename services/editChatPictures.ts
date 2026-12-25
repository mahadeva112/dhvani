/*
 * The pictures of Video edit's Chat, in the browser: read, cut to the
 * picture's shape, sent small enough, and a change kept inside the place that
 * was marked for it (services/editChat.ts keepOutside).
 */

import { keepOutside, type Mark } from './editChat.ts';

/** The longest side a picture is kept at: as Generate's stills. */
const KEPT_SIDE = 1920;
/** The longest side a picture is sent at: the picture models work no larger. */
const SENT_SIDE = 1536;

const canvasOf = (width: number, height: number) => {
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.max(2, Math.round(width)), height: Math.max(2, Math.round(height)) });
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('The picture could not be drawn.');
  ctx.imageSmoothingQuality = 'high';
  return { canvas, ctx };
};
const fileOf = async (canvas: HTMLCanvasElement, name: string): Promise<File> => {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.93));
  if (!blob) throw new Error('The picture could not be saved.');
  return new File([blob], `${name.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Picture'}.jpg`, { type: 'image/jpeg', lastModified: Date.now() });
};
const open = async (picture: Blob) => {
  try {
    return await createImageBitmap(picture);
  } catch {
    throw new Error('That picture could not be opened. Use a PNG, JPEG or WebP.');
  }
};

/** Width ÷ height of a picture. */
export const shapeOf = async (picture: Blob): Promise<number> => {
  const img = await open(picture);
  const shape = img.width / img.height;
  img.close();
  return shape;
};

/** A picture as it is kept: cut to `aspect` from its middle, so it fills the frame. */
export const cutToShape = async (picture: Blob, aspect: number, name: string): Promise<File> => {
  const img = await open(picture);
  try {
    const w = Math.min(img.width, img.height * aspect);
    const h = Math.min(img.height, img.width / aspect);
    const scale = Math.min(1, KEPT_SIDE / Math.max(w, h));
    const { canvas, ctx } = canvasOf(w * scale, h * scale);
    ctx.drawImage(img, (img.width - w) / 2, (img.height - h) / 2, w, h, 0, 0, canvas.width, canvas.height);
    return await fileOf(canvas, name);
  } finally {
    img.close();
  }
};

/** A picture as the model is sent it: base64, no larger than it works. */
export const toSend = async (picture: Blob): Promise<string> => {
  const img = await open(picture);
  try {
    const scale = Math.min(1, SENT_SIDE / Math.max(img.width, img.height));
    const { canvas, ctx } = canvasOf(img.width * scale, img.height * scale);
    // Clear parts would go black in a JPEG.
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.93).split(',')[1];
  } finally {
    img.close();
  }
};

/**
 * The model's answer to a change, in the shape and size of the picture it was
 * made from. With a place marked, everything outside it is the old picture,
 * pixel for pixel; `redrawn` when the model drew it all anew and that was not
 * possible.
 */
export const changedPicture = async (was: Blob, answer: Blob, name: string, mark: Mark | null): Promise<{ file: File; redrawn: boolean }> => {
  const [old, made] = [await open(was), await open(answer)];
  try {
    const aspect = old.width / old.height;
    const w = Math.min(made.width, made.height * aspect);
    const h = Math.min(made.height, made.width / aspect);
    // As large as the sharper of the two, within what is kept.
    const side = Math.min(KEPT_SIDE, Math.max(old.width, old.height, w, h));
    const scale = side / Math.max(old.width, old.height);
    const { canvas, ctx } = canvasOf(old.width * scale, old.height * scale);
    ctx.drawImage(made, (made.width - w) / 2, (made.height - h) / 2, w, h, 0, 0, canvas.width, canvas.height);
    if (!mark) return { file: await fileOf(canvas, name), redrawn: false };
    const before = canvasOf(canvas.width, canvas.height);
    before.ctx.drawImage(old, 0, 0, canvas.width, canvas.height);
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const kept = keepOutside(before.ctx.getImageData(0, 0, canvas.width, canvas.height).data, pixels.data, canvas.width, canvas.height, mark);
    if (kept) ctx.putImageData(pixels, 0, 0);
    return { file: await fileOf(canvas, name), redrawn: !kept };
  } finally {
    old.close();
    made.close();
  }
};
