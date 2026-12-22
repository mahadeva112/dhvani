import { drawTextCover, drawTextItem, loadCovers, textFrameKey, textMotion, type TextItem } from './textOverlay.ts';
import { lottieReady } from './lottieLayer.ts';

/*
 * The Screen page's replacements as B-roll: each one's animation (coming in,
 * its loop, going) drawn frame by frame on a clear picture and made into a
 * .mov with alpha, to lay over the video in DaVinci, Premiere or anything.
 * Frames that look the same are drawn once and held (a title standing still
 * for four seconds is one picture), so a clip is quick to make.
 */

/** One picture of a clip and how long it is held. */
export interface ClipFrame {
  /** Seconds into the clip the picture is drawn at. */
  at: number;
  /** Seconds it is held. */
  seconds: number;
}

/** The frame rates a clip can have (the ones editors use). */
export const CLIP_RATES = [23.976, 24, 25, 29.97, 30, 50, 59.94, 60] as const;

/** How a text looks at `t`, as a key: the same key, the same picture. */
const lookKey = (item: TextItem, t: number) => {
  const m = textMotion(item, t);
  const loop = item.loop && item.loop !== 'none' ? m.loopPhase.toFixed(4) : '';
  return `${m.inShare.toFixed(4)}|${m.outShare.toFixed(4)}|${loop}|${textFrameKey(item, m.ms)}${item.preset || item.build ? `|${Math.round(m.ms)}` : ''}`;
};

/**
 * The pictures of `item`'s clip at `fps`, one per run of same-looking frames,
 * each held for that run. A MotionCaption animation is drawn every frame (it
 * moves all through). The holds add up to the whole clip, in whole frames.
 */
export const clipFrames = (item: Pick<TextItem, 'start' | 'end'> & TextItem, fps: number): ClipFrame[] => {
  const count = Math.max(1, Math.round((item.end - item.start) * fps));
  const out: ClipFrame[] = [];
  let last = '';
  for (let n = 0; n < count; n++) {
    const at = n / fps;
    const key = lookKey(item, item.start + at);
    if (out.length && key === last) out[out.length - 1].seconds += 1 / fps;
    else out.push({ at, seconds: 1 / fps });
    last = key;
  }
  return out;
};

/** A clip's file name: the project, its number and its first words. */
export const clipName = (fileStem: string, n: number, item: Pick<TextItem, 'text'>) => {
  const words = item.text.trim().replace(/\s+/g, ' ').slice(0, 40);
  return `${fileStem} - screen text ${n}${words ? ` - ${words}` : ''}`;
};

/** The picture of `item` `at` seconds into its clip, on a clear `width` × `height` frame; with the cover that hides the old words when `cover`. */
export const drawClipFrame = (canvas: HTMLCanvasElement, item: TextItem, at: number, cover: boolean): Promise<Blob> => {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('The clip could not be drawn here.');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (cover && item.cover) drawTextCover(ctx, item, canvas.width, canvas.height);
  drawTextItem(ctx, item, canvas.width, canvas.height, textMotion(item, item.start + at));
  return new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('A clip picture could not be saved.'))), 'image/png'));
};

/** Gets the text's covers and font ready, so the first picture is drawn right. */
export const readyToDraw = async (item: TextItem) => {
  await loadCovers([item]);
  await lottieReady([item]);
  await document.fonts?.load(`700 32px "${item.font}"`, item.text || 'Aa').catch(() => undefined);
};

export interface MadeClip {
  path: string;
  bytes: number;
  frames: number;
  seconds: number;
}

/**
 * Makes `item`'s clip: draws its pictures here, sends them to Dhvani's
 * server, which writes the .mov (ProRes 4444 with alpha) in `folder`
 * (Documents\DHVANI\Screen text clips when none). A file already there is
 * never replaced: the new one gets " 2".
 */
export const makeScreenClip = async ({
  item,
  name,
  fps,
  width,
  height,
  cover,
  folder = null,
  replace = false,
  signal,
  onProgress,
}: {
  item: TextItem;
  name: string;
  fps: number;
  width: number;
  height: number;
  cover: boolean;
  folder?: string | null;
  /** Write over a file of that name (a DaVinci export made again into its own folder). */
  replace?: boolean;
  signal?: AbortSignal;
  onProgress?: (share: number) => void;
}): Promise<MadeClip> => {
  const { apiJson, apiPutBlob } = await import('./apiClient.ts');
  const { id } = await apiJson<{ id: string }>('/video-export', { body: {}, signal, retry: false });
  const base = `/video-export/${encodeURIComponent(id)}`;
  try {
    await readyToDraw(item);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const frames = clipFrames(item, fps);
    const sent: { file: string; seconds: number }[] = [];
    for (let i = 0; i < frames.length; i++) {
      if (signal?.aborted) throw new DOMException('Stopped', 'AbortError');
      const file = `c_${String(i + 1).padStart(5, '0')}.png`;
      await apiPutBlob(`${base}/files/${file}`, await drawClipFrame(canvas, item, frames[i].at, cover), { signal, retry: false });
      sent.push({ file, seconds: frames[i].seconds });
      onProgress?.((i + 1) / (frames.length + 1));
    }
    const made = await apiJson<MadeClip>(`${base}/clip`, { method: 'PUT', body: { name, fps, width, height, frames: sent, folder, replace }, signal, retry: false });
    onProgress?.(1);
    return made;
  } catch (err) {
    void fetch(`/api${base}`, { method: 'DELETE', keepalive: true }).catch(() => undefined);
    throw err;
  }
};
