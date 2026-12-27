import { frameAt, frameTime } from './personMasks.ts';
import { openHiddenVideo, seekVideo } from './personCutout.ts';
import type { Gray } from './spotTrack.ts';

/*
 * Many frames of a video in a row, small and grey, by number. Going to each
 * frame takes some 40 to 70 ms and playing gives one only as fast as the video
 * runs, so the row is cut in short pieces and a few videos off screen each
 * play another one, all at once. A frame dropped on the way is gone to by
 * itself; where nothing comes from playing (a covered window shows no frames)
 * every frame is gone to, still a few at a time.
 */

type FrameVideo = HTMLVideoElement & { requestVideoFrameCallback?: (cb: (now: number, meta: { mediaTime: number }) => void) => number; cancelVideoFrameCallback?: (id: number) => void };

const LANES = 4;
/** Frames in a piece. */
const PIECE = 16;
/** Nothing new for this long while playing: the rest are gone to. */
const WAIT_MS = 300;

const stopped = () => new DOMException('Stopped', 'AbortError');

export class FrameReader {
  private videos: Promise<HTMLVideoElement>[] = [];
  /** Whether playing gives frames here; not known until tried. */
  private plays = true;
  private url: string;
  readonly fps: number;
  readonly width: number;
  readonly height: number;

  constructor(url: string, fps: number, width: number, height: number) {
    this.url = url;
    this.fps = fps;
    this.width = width;
    this.height = height;
  }

  /** The frames numbered in `list` (one by one up, or one by one down), in that order. */
  async *frames(list: number[], signal: AbortSignal): AsyncGenerator<Gray> {
    const pieces: number[][] = [];
    for (let i = 0; i < list.length; i += PIECE) pieces.push(list.slice(i, i + PIECE));
    const lanes = Math.min(LANES, pieces.length);
    const made: Promise<Map<number, Uint8Array>>[] = [];
    // Each lane takes every fourth piece, one after another: the pieces ahead are never more than the lanes.
    const start = (k: number) => {
      if (k >= pieces.length) return;
      const before = k >= lanes ? made[k - lanes] : null;
      made[k] = Promise.resolve(before).then(() => this.piece(k % lanes, pieces[k], signal));
      // Told of only where it is waited for.
      made[k].catch(() => undefined);
    };
    for (let k = 0; k < lanes; k++) start(k);
    for (let k = 0; k < pieces.length; k++) {
      const got = await made[k];
      start(k + lanes);
      for (const n of pieces[k]) {
        if (signal.aborted) throw stopped();
        const grey = got.get(n)!;
        got.delete(n);
        const px = new Float32Array(grey.length);
        for (let i = 0; i < px.length; i++) px[i] = grey[i] / 255;
        yield { w: this.width, h: this.height, px };
      }
    }
  }

  private async piece(lane: number, numbers: number[], signal: AbortSignal): Promise<Map<number, Uint8Array>> {
    if (signal.aborted) throw stopped();
    const video: FrameVideo = await (this.videos[lane] ??= openHiddenVideo(this.url));
    const canvas = document.createElement('canvas');
    canvas.width = this.width;
    canvas.height = this.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('The video could not be read here.');
    ctx.imageSmoothingQuality = 'high';
    const take = () => {
      ctx.drawImage(video, 0, 0, this.width, this.height);
      const { data } = ctx.getImageData(0, 0, this.width, this.height);
      const grey = new Uint8Array(this.width * this.height);
      for (let i = 0, j = 0; i < grey.length; i++, j += 4) grey[i] = (77 * data[j] + 150 * data[j + 1] + 29 * data[j + 2] + 128) >> 8;
      return grey;
    };
    const want = [...numbers].sort((a, b) => a - b);
    const got = new Map<number, Uint8Array>();
    const first = want[0];
    const last = want[want.length - 1];
    if (this.plays && want.length > 3 && video.requestVideoFrameCallback) {
      await seekVideo(video, frameTime(first, this.fps), signal);
      got.set(first, take());
      await new Promise<void>((resolve) => {
        let asked = 0;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const end = () => {
          clearTimeout(timer);
          signal.removeEventListener('abort', end);
          video.cancelVideoFrameCallback?.(asked);
          video.pause();
          resolve();
        };
        const wait = () => {
          clearTimeout(timer);
          timer = setTimeout(end, WAIT_MS);
        };
        const tick = (_now: number, meta: { mediaTime: number }) => {
          const n = frameAt(meta.mediaTime, this.fps);
          if (n <= last && !got.has(n)) got.set(n, take());
          if (n >= last) return end();
          wait();
          asked = video.requestVideoFrameCallback!(tick);
        };
        signal.addEventListener('abort', end, { once: true });
        asked = video.requestVideoFrameCallback!(tick);
        video.playbackRate = 1;
        wait();
        video.play().catch(end);
      });
      if (got.size < want.length / 3) this.plays = false;
    }
    for (const n of want) {
      if (got.has(n)) continue;
      await seekVideo(video, frameTime(n, this.fps), signal);
      got.set(n, take());
    }
    return got;
  }

  close() {
    for (const made of this.videos)
      void made?.then(
        (video) => {
          video.pause();
          video.removeAttribute('src');
          video.load();
        },
        () => undefined
      );
    this.videos = [];
  }
}
