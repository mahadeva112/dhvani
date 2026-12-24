import { apiJson } from './apiClient';
import { openHiddenVideo, seekVideo } from './personCutout';
import { smoothCount, smoothShare, smoothSides } from '../server/lib/smoothCut.js';
import type { CutFx } from './cutFx';

/*
 * Smooth Cut in the preview: the two frames either side of a cut on V1 are
 * read from the video, the server makes the frames between them (the MP4
 * makes its own the same way, at full size), and they are kept to be drawn
 * over the cut as it plays.
 */

export type SmoothState = 'making' | 'ready' | 'failed';
export interface SmoothFrames {
  state: SmoothState;
  frames: ImageBitmap[];
  /** Why it failed. */
  note?: string;
}
type Side = ReturnType<typeof smoothSides>;

/** Kept while the app is open, the least lately made let go first. */
const kept = new Map<string, SmoothFrames>();
const CAP = 40;
const listeners = new Set<() => void>();
export const watchSmooth = (changed: () => void) => {
  listeners.add(changed);
  return () => void listeners.delete(changed);
};
const tell = () => listeners.forEach((f) => f());

/** Frames a second the preview's are made for: enough for how short they are. */
const RATE = 25;
export const sideOf = (fx: CutFx, removed: readonly { start: number; end: number }[] = []): Side => smoothSides(fx.at, fx.seconds, [...removed]);

let line: Promise<unknown> = Promise.resolve();
let hidden: { url: string; video: HTMLVideoElement } | null = null;

const still = async (video: HTMLVideoElement, t: number): Promise<string> => {
  await seekVideo(video, t);
  const k = Math.min(1, 960 / Math.max(video.videoWidth, video.videoHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round((video.videoWidth * k) / 2) * 2;
  canvas.height = Math.round((video.videoHeight * k) / 2) * 2;
  canvas.getContext('2d')!.drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.92).split(',')[1];
};

/**
 * The frames for one cut, made the first time they are asked for.
 * `source`: the moment of V1's file shown at a time of the timeline.
 */
export const smoothFor = (url: string, fx: CutFx, side: Side, source: (t: number) => number | null): SmoothFrames => {
  const [a, b] = [source(Math.max(0, side.left - side.half - 0.02)), source(side.right + side.half + 0.02)];
  const count = smoothCount(side.half * 2, RATE);
  const key = `${url}|${a?.toFixed(3)}|${b?.toFixed(3)}|${count}`;
  const known = kept.get(key);
  if (known) return known;
  const entry: SmoothFrames = { state: 'making', frames: [] };
  kept.set(key, entry);
  while (kept.size > CAP) {
    const [oldest, was] = kept.entries().next().value as [string, SmoothFrames];
    was.frames.forEach((f) => f.close());
    kept.delete(oldest);
  }
  // One at a time: they share one video off screen.
  line = line
    .then(async () => {
      if (a === null || b === null) throw new Error('There is no picture on one side of the cut.');
      if (hidden?.url !== url) {
        hidden?.video.removeAttribute('src');
        hidden = { url, video: await openHiddenVideo(url) };
      }
      const [first, second] = [await still(hidden.video, a), await still(hidden.video, b)];
      const { frames } = await apiJson<{ frames: string[] }>('/media/smooth-cut', { body: { first, second, count } });
      entry.frames = await Promise.all(frames.map(async (f) => createImageBitmap(await (await fetch(`data:image/jpeg;base64,${f}`)).blob())));
      entry.state = 'ready';
    })
    .catch((err) => {
      entry.state = 'failed';
      entry.note = err instanceof Error ? err.message : 'The frames could not be made.';
    })
    .finally(tell);
  return entry;
};

/** The made frame at `t`, if a Smooth Cut is on there and ready. */
export const smoothAt = (cuts: { side: Side; made: SmoothFrames }[], t: number): ImageBitmap | null => {
  for (const { side, made } of cuts) {
    const share = made.state === 'ready' ? smoothShare(side, t) : null;
    if (share !== null) return made.frames[Math.min(made.frames.length - 1, Math.floor(share * made.frames.length))] ?? null;
  }
  return null;
};
