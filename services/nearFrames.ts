import { openHiddenVideo, seekVideo } from './personCutout';

/*
 * The frames either side of the one shown, read off screen while the video is
 * stopped: noise reduction over time (services/noiseGl.ts) needs them, and
 * when stopped nothing has played before it.
 */

export interface NearFrames {
  before: ImageBitmap[];
  after: ImageBitmap[];
}
/** Big enough for the preview, and no smaller than the MP4 of an ordinary video: noise made smaller is noise already half gone. */
const MOST = 1920;

let open: { url: string; video: Promise<HTMLVideoElement> } | null = null;
let kept: { key: string; frames: NearFrames } | null = null;
let asked = '';
const close = (f: NearFrames) => [...f.before, ...f.after].forEach((b) => b.close());

const videoOf = (url: string) => {
  if (open?.url !== url) {
    void open?.video.then((v) => (v.removeAttribute('src'), v.load())).catch(() => undefined);
    open = { url, video: openHiddenVideo(url) };
    open.video.catch(() => (open = null));
  }
  return open.video;
};

/**
 * The `side` frames each side of the one at `moment` of a video (its address)
 * at `fps`; null until they are read, when `ready` is told. Only the last
 * moment asked for is read, and kept.
 */
export const nearFrames = (url: string, moment: number, fps: number, side: number, ready: () => void): NearFrames | null => {
  // A frame's own number: a moment inside it, not on its edge, is asked for.
  const n = Math.floor(moment * fps + 0.01);
  const key = `${url}|${n}|${side}`;
  if (kept?.key === key) return kept.frames;
  if (asked === key) return null;
  asked = key;
  void (async () => {
    // Not while the playhead is still being dragged.
    await new Promise((done) => setTimeout(done, 160));
    if (asked !== key) return;
    const frames: NearFrames = { before: [], after: [] };
    const old = kept;
    try {
      const video = await videoOf(url);
      // The nearest first, and shown as they come: they do the most.
      for (let k = 1; k <= side; k++) {
        for (const [way, list] of [[-1, frames.before], [1, frames.after]] as const) {
          const t = (n + way * k + 0.5) / fps;
          if (t < 0 || t >= (video.duration || Infinity)) continue;
          await seekVideo(video, t);
          if (asked !== key) return kept?.frames === frames ? undefined : close(frames);
          const by = Math.min(1, MOST / Math.max(video.videoWidth, 1));
          list.push(await createImageBitmap(video, by < 1 ? { resizeWidth: Math.round(video.videoWidth * by), resizeHeight: Math.max(1, Math.round(video.videoHeight * by)), resizeQuality: 'high' } : undefined));
        }
        if (asked !== key) return kept?.frames === frames ? undefined : close(frames);
        // Not under a picture being drawn from them.
        if (old && kept === old) setTimeout(() => close(old.frames), 1000);
        kept = { key, frames };
        ready();
      }
    } catch {
      // It cannot be read: the noise is then taken off in the picture alone until it plays.
    }
  })();
  return null;
};

/** One frame's pixels at their own size (the middle of a larger one), to measure its noise. */
export const framePixels = async (url: string, moment: number): Promise<{ px: Uint8ClampedArray; w: number; h: number }> => {
  asked = '';
  const video = await videoOf(url);
  await seekVideo(video, moment);
  const [w, h] = [Math.min(MOST, video.videoWidth), Math.min(1080, video.videoHeight)];
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(video, (video.videoWidth - w) / 2, (video.videoHeight - h) / 2, w, h, 0, 0, w, h);
  return { px: ctx.getImageData(0, 0, w, h).data, w, h };
};
