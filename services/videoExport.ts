import { DhvaniApiError, apiJson, apiPutBlob, apiPutBlobLines, apiPutBlobWithProgress } from './apiClient';
import { captionFont, drawCaption, type CaptionStyle } from './captionStyle';
import { insertFrom, insertTrack, videoInsertEnd, type SaidWord, type VideoInsert, type VideoTrim } from './videoEdit';
import { overlayRun, type ExportQuality } from './videoExportPlan';
import { drawTextItem, type TextItem } from './textOverlay';
export { EXPORT_HEIGHTS, captionRun, exportSize, type CaptionFrame, type ExportQuality } from './videoExportPlan';

/*
 * Video edit's MP4, from the page's side: the captions drawn as pictures the
 * size of the MP4 with the preview's own drawing, then the video, the dub
 * and those pictures sent to the local server, which makes the MP4 with
 * ffmpeg (server/lib/videoExport.js).
 */

export interface VideoExportProgress {
  /** 'captions': drawing them; 'upload': sending the video and dub; 'encode': making the MP4. */
  phase: 'captions' | 'upload' | 'encode';
  /** 0..1 of the phase. */
  share: number;
  encoder: string | null;
}

export interface VideoExportResult {
  path: string;
  bytes: number;
  encoder: string;
  width: number;
  height: number;
  duration: number;
}

const pad5 = (n: number) => String(n).padStart(5, '0');
const VIDEO_EXTS = new Set(['mp4', 'mov', 'mkv', 'webm', 'm4v', 'avi', 'mts', 'mpg', 'mpeg', 'wmv']);

/** Runs `work` on each item, `limit` at a time. */
const eachLimited = async <T,>(items: T[], limit: number, work: (item: T, index: number) => Promise<void>) => {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const at = next++;
        await work(items[at], at);
      }
    })
  );
};

/**
 * Makes the MP4 in Documents\DHVANI\Videos and returns where it is.
 * `burn` draws the captions over the picture; without it the MP4 has none.
 * `texts` (titles, names) are always drawn, as the Text tab placed them.
 * Aborting `signal` stops it, on the server too.
 */
export const exportVideoMp4 = async ({
  video,
  videoName,
  inserts,
  insertLimit,
  dub,
  captions,
  words,
  style,
  burn,
  texts = [],
  trim,
  size,
  quality,
  name,
  tracks = [],
  duck = false,
  duckDb = -9,
  originalDb = null,
  crop = null,
  signal,
  onProgress,
}: {
  video: Blob;
  videoName: string;
  inserts?: VideoInsert[] | null;
  insertLimit?: number;
  dub: Blob;
  /** Music and sounds to mix in, each as its own file at the level it was rendered with. */
  tracks?: Blob[];
  /** Turn the tracks (and the video's own sound) down while the dub speaks, by about `duckDb`. */
  duck?: boolean;
  duckDb?: number;
  /** The video's own sound under the dub at this level (dB), or null to leave it out. */
  originalDb?: number | null;
  /** The Frame's window: its size in the video's pixels and its corner along the kept stretch. */
  crop?: { width: number; height: number; path: { t: number; x: number; y: number }[] } | null;
  captions: { start: number; end: number; text: string }[];
  words: SaidWord[];
  style: CaptionStyle;
  burn: boolean;
  /** Text over the picture, as the Text tab set it. */
  texts?: TextItem[];
  trim: VideoTrim;
  size: { width: number; height: number };
  quality: ExportQuality;
  name: string;
  signal?: AbortSignal;
  onProgress?: (progress: VideoExportProgress) => void;
}): Promise<VideoExportResult> => {
  const { id } = await apiJson<{ id: string }>('/video-export', { body: {}, signal, retry: false });
  const base = `/video-export/${encodeURIComponent(id)}`;
  let rendering = false;
  const drop = () => void fetch(`/api${base}`, { method: 'DELETE', keepalive: true }).catch(() => undefined);
  try {
    let entries: { file: string; duration: number }[] | null = null;
    if ((burn && captions.length > 0) || texts.length > 0) {
      const run = overlayRun(burn ? captions : [], words, style, texts, trim);
      const textById = new Map(texts.map((t) => [t.id, t]));
      const canvas = document.createElement('canvas');
      canvas.width = size.width;
      canvas.height = size.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new DhvaniApiError('The captions could not be drawn here.', { code: 'no_canvas' });
      // Draw with the font itself, not a stand-in while it loads.
      await document.fonts?.load(captionFont(style, 32), [...run.frames.slice(1, 40).map((f) => f.caption?.text ?? ''), ...texts.map((t) => t.text)].join(' ') || 'Aa').catch(() => undefined);
      let drawn = 0;
      onProgress?.({ phase: 'captions', share: 0, encoder: null });
      // Drawing is quick; sending is the slow part, so a few go at once.
      await eachLimited(run.frames, 4, async (frame, index) => {
        if (signal?.aborted) throw new DOMException('Stopped', 'AbortError');
        const blob = await new Promise<Blob>((resolve, reject) => {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          if (frame.caption) drawCaption(ctx, frame.caption.text, style, canvas.width, canvas.height, frame.caption.saying, { inShare: frame.caption.inShare, outShare: frame.caption.outShare });
          for (const shown of frame.texts) {
            const item = textById.get(shown.id);
            if (item) drawTextItem(ctx, item, canvas.width, canvas.height, { inShare: shown.inShare, outShare: shown.outShare, loopPhase: shown.loopPhase });
          }
          canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('A caption picture could not be made.'))), 'image/png');
        });
        await apiPutBlob(`${base}/files/c_${pad5(index)}.png`, blob, { signal, retry: false });
        drawn++;
        onProgress?.({ phase: 'captions', share: drawn / run.frames.length, encoder: null });
      });
      entries = run.entries.map((entry) => ({ file: `c_${pad5(entry.frame)}.png`, duration: Math.round(entry.duration * 1000) / 1000 }));
    }

    // Bottom track first, so each clip is laid over the ones under it; one copy of a file used by several clips.
    const sent = new Map<File, string>();
    const videoClips = [...(inserts ?? [])]
      .sort((a, b) => insertTrack(a) - insertTrack(b) || a.start - b.start)
      .flatMap((clip) => {
        const end = videoInsertEnd(clip, insertLimit ?? trim.end);
        if (!(end > Math.max(clip.start, trim.start) && clip.start < trim.end)) return [];
        const known = sent.get(clip.file);
        const file = known ?? `insert_${pad5(sent.size)}.media`;
        if (!known) sent.set(clip.file, file);
        return [{ file, start: clip.start, end, from: insertFrom(clip), blob: clip.file, upload: !known }];
      });
    const ext = (videoName.split('.').pop() || '').toLowerCase();
    const total = video.size + dub.size + tracks.reduce((s, t) => s + t.size, 0) + videoClips.reduce((sum, clip) => sum + (clip.upload ? clip.blob.size : 0), 0) || 1;
    onProgress?.({ phase: 'upload', share: 0, encoder: null });
    await apiPutBlobWithProgress(`${base}/files/video.${VIDEO_EXTS.has(ext) ? ext : 'mp4'}`, video, {
      signal,
      onProgress: (sent) => onProgress?.({ phase: 'upload', share: sent / total, encoder: null }),
    });
    await apiPutBlobWithProgress(`${base}/files/dub.${dub.type.includes('mpeg') ? 'mp3' : 'wav'}`, dub, {
      signal,
      onProgress: (sent) => onProgress?.({ phase: 'upload', share: (video.size + sent) / total, encoder: null }),
    });
    let sentBefore = video.size + dub.size;
    for (const [n, track] of tracks.entries()) {
      const before = sentBefore;
      await apiPutBlobWithProgress(`${base}/files/track_${String(n).padStart(2, '0')}.${track.type.includes('mpeg') ? 'mp3' : 'wav'}`, track, {
        signal,
        onProgress: (sent) => onProgress?.({ phase: 'upload', share: (before + sent) / total, encoder: null }),
      });
      sentBefore += track.size;
    }
    for (const clip of videoClips) {
      if (!clip.upload) continue;
      const before = sentBefore;
      await apiPutBlobWithProgress(`${base}/files/${clip.file}`, clip.blob, {
        signal,
        onProgress: (sent) => onProgress?.({ phase: 'upload', share: (before + sent) / total, encoder: null }),
      });
      sentBefore += clip.blob.size;
    }

    let encoder: string | null = null;
    let done: VideoExportResult | null = null;
    let failure: DhvaniApiError | null = null;
    rendering = true;
    onProgress?.({ phase: 'encode', share: 0, encoder });
    const request = { name, start: trim.start, end: trim.end, width: size.width, height: size.height, quality, captions: entries, duck, duckDb, originalDb, crop, inserts: videoClips.map(({ file, start, end, from }) => ({ file, start, end, from })) };
    await apiPutBlobLines(
      `${base}/render`,
      new Blob([JSON.stringify(request)], { type: 'application/json' }),
      (line) => {
        if (line.encoder) encoder = line.encoder;
        if (typeof line.progress === 'number' || line.encoder) onProgress?.({ phase: 'encode', share: line.progress ?? 0, encoder });
        if (line.done) done = line as VideoExportResult;
        if (line.error) failure = new DhvaniApiError(line.error.message, { code: line.error.code });
      },
      { signal }
    );
    if (failure) throw failure;
    if (!done) throw new DhvaniApiError('The MP4 stopped before it was finished.', { code: 'export_failed' });
    return done;
  } catch (err) {
    // The render clears its own files; anything stopped before it is dropped here.
    if (!rendering) drop();
    throw err;
  }
};

/** Shows a finished MP4 in Explorer or Finder. */
export const revealExportedVideo = (path: string) => apiJson('/video-export/reveal', { body: { path } });
