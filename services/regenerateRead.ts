import { apiJson } from './apiClient';
import { MAX_REGEN_SHOTS, frameDiff, shotsFrom, type RegenShot } from './regenerate';

/* Regenerate: reading a stretch of video on the page (its shots, a frame of each) and asking the server what each shot shows. */

/** Where a moment of the timeline is in the source file. */
export interface StretchSource {
  url: string;
  /** Timeline seconds → seconds in the file. */
  fileTime: (t: number) => number;
}

/** One hidden <video> that seeks in order and draws frames; closed with `close`. */
const openFrames = async (url: string, signal: AbortSignal) => {
  const video = document.createElement('video');
  video.muted = true;
  video.preload = 'auto';
  video.playsInline = true;
  video.src = url;
  const once = (event: string) =>
    new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('The video did not answer in time.')), 15000);
      const done = () => {
        window.clearTimeout(timer);
        video.removeEventListener('error', fail);
        resolve();
      };
      const fail = () => {
        window.clearTimeout(timer);
        reject(new Error('The video could not be read.'));
      };
      video.addEventListener(event, done, { once: true });
      video.addEventListener('error', fail, { once: true });
    });
  if (video.readyState < 1) await once('loadedmetadata');
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('The frames could not be drawn.');
  const seek = async (t: number) => {
    signal.throwIfAborted();
    const at = Math.max(0, Math.min(t, (video.duration || t) - 0.05));
    if (Math.abs(video.currentTime - at) > 0.001) {
      video.currentTime = at;
      await once('seeked');
    }
  };
  const draw = (maxSide: number) => {
    const scale = Math.min(1, maxSide / Math.max(video.videoWidth || 1, video.videoHeight || 1));
    canvas.width = Math.max(2, Math.round((video.videoWidth || 2) * scale));
    canvas.height = Math.max(2, Math.round((video.videoHeight || 2) * scale));
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  };
  return {
    /** Small RGBA pixels of the frame at `t`, for telling shots apart. */
    pixels: async (t: number) => {
      await seek(t);
      draw(48);
      return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    },
    /** The frame at `t` as a JPEG data URL. */
    jpeg: async (t: number, maxSide: number, quality = 0.85) => {
      await seek(t);
      draw(maxSide);
      return canvas.toDataURL('image/jpeg', quality);
    },
    aspect: () => (video.videoWidth && video.videoHeight ? video.videoWidth / video.videoHeight : 16 / 9),
    close: () => {
      video.removeAttribute('src');
      video.load();
    },
  };
};

const ratio = (aspect: number) => {
  const known: [string, number][] = [['16:9', 16 / 9], ['9:16', 9 / 16], ['1:1', 1], ['4:5', 4 / 5], ['4:3', 4 / 3]];
  return known.reduce((best, k) => (Math.abs(k[1] - aspect) < Math.abs(best[1] - aspect) ? k : best))[0];
};

/**
 * The shots of `start`–`end` (timeline seconds) and what each shows, with its
 * written words in `language`. Frames are sampled every 0.2 s (or fewer on a
 * long stretch) to find the cuts.
 */
export const readStretch = async (
  source: StretchSource,
  { start, end, language, note }: { start: number; end: number; language: string; note: string },
  signal: AbortSignal,
  onStep: (text: string) => void
): Promise<RegenShot[]> => {
  const frames = await openFrames(source.url, signal);
  try {
    onStep('Finding the shots');
    const step = Math.max(0.2, (end - start) / 240);
    const times: number[] = [];
    for (let t = start; t < end - 0.04; t += step) times.push(Math.round(t * 1000) / 1000);
    const diffs: number[] = [];
    let before: Uint8ClampedArray | null = null;
    for (const t of times) {
      const now = await frames.pixels(source.fileTime(t));
      if (before) diffs.push(frameDiff(before, now));
      before = new Uint8ClampedArray(now);
    }
    const spans = shotsFrom(start, end, times, diffs, { maxShots: MAX_REGEN_SHOTS });
    onStep(`Reading ${spans.length} shot${spans.length === 1 ? '' : 's'}`);
    const sent: { start: number; end: number; first: string; last: string }[] = [];
    const thumbs: string[] = [];
    for (const s of spans) {
      const head = source.fileTime(Math.min(s.end, s.start + 0.05));
      const tail = source.fileTime(Math.max(s.start, s.end - 0.1));
      thumbs.push(await frames.jpeg(head, 240, 0.7));
      sent.push({ start: s.start, end: s.end, first: (await frames.jpeg(head, 640)).split(',')[1], last: (await frames.jpeg(tail, 640)).split(',')[1] });
    }
    const read = await apiJson<{ shots: { description: string; motion: string; texts: { kind?: 'subtitle' | 'text'; text: string; translation: string; box: RegenShot['texts'][number]['box']; color: string; background: string }[] }[] }>(
      '/regenerate/read',
      { body: { language, note, aspect: ratio(frames.aspect()), shots: sent }, signal, retry: false }
    );
    return spans.map((s, i) => {
      const r = read.shots[i];
      return {
        ...s,
        description: r?.description ?? '',
        motion: r?.motion ?? '',
        texts: (r?.texts ?? []).map((t) => ({ ...(t.kind === 'subtitle' && { kind: 'subtitle' as const }), text: t.text, replace: t.translation, box: t.box, color: t.color, background: t.background })),
        thumb: thumbs[i],
      };
    });
  } finally {
    frames.close();
  }
};
