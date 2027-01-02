import { playFile } from './playFile.ts';
import { makeCanvas } from './comp/canvas';
import type { Effect } from './comp/model';
import { openHiddenVideo, seekVideo } from './personCutout';
import { drawEffects } from './videoEffects';

/*
 * The held picture of a transition of both pictures (services/joins.ts) in
 * the preview: one frame read from the video off screen the first time it is
 * asked for, and kept. The MP4 gets its own from the exporter.
 */

export interface HeldFrom {
  /** The video's address, or the file of a clip. */
  url?: string;
  file?: File;
  still?: boolean;
  /** The moment of it, seconds. */
  t: number;
}
interface Kept {
  frame: ImageBitmap | null;
  done: boolean;
}
const kept = new Map<string, Kept>();
const CAP = 60;
const listeners = new Set<() => void>();
export const watchHeld = (changed: () => void) => {
  listeners.add(changed);
  return () => void listeners.delete(changed);
};

const ids = new WeakMap<File, string>();
let files = 0;
const nameOf = ({ url, file }: HeldFrom) => {
  if (!file) return url ?? '';
  let id = ids.get(file);
  if (!id) ids.set(file, (id = `file${++files}`));
  return id;
};
/** The videos open off screen, the one used last at the end. */
const open: { name: string; video: HTMLVideoElement; own?: string }[] = [];
const videoOf = async (from: HeldFrom, name: string) => {
  const at = open.findIndex((v) => v.name === name);
  if (at >= 0) {
    const [found] = open.splice(at, 1);
    open.push(found);
    return found.video;
  }
  const own = from.file ? URL.createObjectURL(playFile(from.file)) : undefined;
  const video = await openHiddenVideo(own ?? from.url!);
  open.push({ name, video, own });
  while (open.length > 3) {
    const old = open.shift()!;
    old.video.removeAttribute('src');
    old.video.load();
    if (old.own) URL.revokeObjectURL(old.own);
  }
  return video;
};
/** Big enough for the preview on a large screen. */
const MOST = 1600;
const read = async (from: HeldFrom, name: string): Promise<ImageBitmap> => {
  if (from.still && from.file) return createImageBitmap(from.file);
  const video = await videoOf(from, name);
  await seekVideo(video, from.t);
  const k = Math.min(1, MOST / Math.max(video.videoWidth, video.videoHeight, 1));
  return createImageBitmap(video, { resizeWidth: Math.max(1, Math.round(video.videoWidth * k)), resizeHeight: Math.max(1, Math.round(video.videoHeight * k)), resizeQuality: 'high' });
};

let line: Promise<unknown> = Promise.resolve();
/** The frame, or null while it is being read (those who watch are told when it is there). */
export const heldFrame = (from: HeldFrom): ImageBitmap | null => {
  const name = nameOf(from);
  const key = `${name}|${from.still ? 'still' : from.t.toFixed(3)}`;
  const had = kept.get(key);
  if (had) return had.frame;
  const entry: Kept = { frame: null, done: false };
  kept.set(key, entry);
  while (kept.size > CAP) {
    const [oldest, was] = kept.entries().next().value as [string, Kept];
    was.frame?.close();
    kept.delete(oldest);
  }
  // One at a time: a video off screen shows one moment.
  line = line
    .then(async () => {
      if (kept.get(key) !== entry) return;
      entry.frame = await read(from, name);
    })
    // One that cannot be read: the cut is then a plain one.
    .catch(() => undefined)
    .finally(() => {
      entry.done = true;
      listeners.forEach((f) => f());
    });
  return null;
};

const dressed = new WeakMap<ImageBitmap, { key: string; canvas: HTMLCanvasElement }>();
/** The frame with the effects that are on it there, `from` seconds into them. Always a canvas: the graphics card takes an ImageBitmap the other way up. */
export const heldWith = (frame: ImageBitmap, effects: Effect[], from: number): CanvasImageSource => {
  const key = JSON.stringify([effects, from]);
  const had = dressed.get(frame);
  if (had?.key === key) return had.canvas;
  const pic = makeCanvas(frame.width, frame.height);
  if (!pic) return frame;
  pic.ctx.drawImage(frame, 0, 0);
  if (effects.length) drawEffects(pic, effects, from);
  dressed.set(frame, { key, canvas: pic.canvas as HTMLCanvasElement });
  return pic.canvas as HTMLCanvasElement;
};
