import { apiGetAudio, apiPutBlobLines, DhvaniApiError } from './apiClient';

/*
 * Video edit's auto tools that need ffmpeg (server/lib/videoAnalyse.js):
 * where the shots change (Scene detect), and a light proxy of a big video
 * to edit with. Both send the video to the app's own server on this
 * computer; nothing leaves it.
 */

export type SceneLevel = 'few' | 'normal' | 'many';
export const SCENE_LEVELS: { id: SceneLevel; label: string; hint: string }[] = [
  { id: 'few', label: 'Few', hint: 'Only clear cuts' },
  { id: 'normal', label: 'Normal', hint: 'Most cuts' },
  { id: 'many', label: 'Many', hint: 'Soft changes too' },
];

export interface AnalyseProgress {
  /** 'upload': the video is going to the local server; 'work': ffmpeg is reading it. */
  phase: 'upload' | 'work';
  share: number;
}

/** Where the shots change in `video`: seconds from its start, in order. */
export const findScenes = async (
  video: Blob,
  level: SceneLevel,
  { signal, onProgress }: { signal?: AbortSignal; onProgress?: (p: AnalyseProgress) => void } = {}
): Promise<number[]> => {
  let cuts: number[] | null = null;
  let failure: DhvaniApiError | null = null;
  onProgress?.({ phase: 'upload', share: 0 });
  await apiPutBlobLines(
    `/media/scenes?level=${level}`,
    video,
    (line) => {
      if (line.uploaded) onProgress?.({ phase: 'work', share: 0 });
      if (typeof line.progress === 'number') onProgress?.({ phase: 'work', share: line.progress });
      if (line.done) cuts = Array.isArray(line.cuts) ? line.cuts.filter((t: unknown): t is number => typeof t === 'number' && Number.isFinite(t)) : [];
      if (line.error) failure = new DhvaniApiError(line.error.message, { code: line.error.code });
    },
    { signal }
  );
  if (failure) throw failure;
  if (!cuts) throw new DhvaniApiError('Finding shots stopped before it was finished.', { code: 'scenes_failed' });
  return cuts;
};

export type ProxyHeight = 720 | 540 | 360;

/** A proxy of `video` at `height` lines, picture only, as a File. */
export const makeProxy = async (
  video: Blob,
  name: string,
  height: ProxyHeight,
  { signal, onProgress }: { signal?: AbortSignal; onProgress?: (p: AnalyseProgress) => void } = {}
): Promise<File> => {
  let finished: { id: string } | null = null;
  let failure: DhvaniApiError | null = null;
  onProgress?.({ phase: 'upload', share: 0 });
  await apiPutBlobLines(
    `/media/proxy?height=${height}`,
    video,
    (line) => {
      if (line.uploaded || line.encoder) onProgress?.({ phase: 'work', share: 0 });
      if (typeof line.progress === 'number') onProgress?.({ phase: 'work', share: line.progress });
      if (line.done) finished = line;
      if (line.error) failure = new DhvaniApiError(line.error.message, { code: line.error.code });
    },
    { signal }
  );
  if (failure) throw failure;
  if (!finished) throw new DhvaniApiError('The proxy stopped before it was finished.', { code: 'proxy_failed' });
  const blob = await apiGetAudio(`/media/smaller/${encodeURIComponent((finished as { id: string }).id)}`, { signal, retry: false });
  return new File([blob], `${name.replace(/\.[^.]+$/, '')} (proxy).mp4`, { type: 'video/mp4' });
};

/** The proxy height for a video `height` lines tall: about a quarter of its pixels, never above 720; null when it is small already. */
export const proxyHeightFor = (height: number): ProxyHeight | null => (height > 1440 ? 720 : height > 720 ? 540 : height > 540 ? 360 : null);

/** The stretch [from, to] of `video` backwards, its sound too, as a File; and the stretch it took. */
export const makeReversed = async (
  video: File,
  from: number,
  to: number,
  { signal, onProgress }: { signal?: AbortSignal; onProgress?: (p: AnalyseProgress) => void } = {}
): Promise<{ file: File; from: number; to: number }> => {
  let finished: { id: string; from: number; to: number } | null = null;
  let failure: DhvaniApiError | null = null;
  onProgress?.({ phase: 'upload', share: 0 });
  await apiPutBlobLines(
    `/media/reverse?from=${from.toFixed(4)}&to=${to.toFixed(4)}`,
    video,
    (line) => {
      if (typeof line.progress === 'number') onProgress?.({ phase: 'work', share: line.progress });
      if (line.done) finished = line;
      if (line.error) failure = new DhvaniApiError(line.error.message, { code: line.error.code });
    },
    { signal }
  );
  if (failure) throw failure;
  if (!finished) throw new DhvaniApiError('Turning the clip round stopped before it was finished.', { code: 'reverse_failed' });
  const made = finished as { id: string; from: number; to: number };
  const blob = await apiGetAudio(`/media/smaller/${encodeURIComponent(made.id)}`, { signal, retry: false });
  return { file: new File([blob], `${video.name.replace(/\.[^.]+$/, '')} (backwards).mp4`, { type: 'video/mp4' }), from: made.from, to: made.to };
};

/** A file's loudness every 5 ms, to line it up with another (services/soundSync.ts); null when it has no sound. */
export const soundOutline = async (file: Blob, { signal }: { signal?: AbortSignal } = {}): Promise<Uint8Array | null> => {
  let got: { outline: string | null } | null = null;
  let failure: DhvaniApiError | null = null;
  await apiPutBlobLines(
    '/media/sound-outline',
    file,
    (line) => {
      if (line.done) got = line;
      if (line.error) failure = new DhvaniApiError(line.error.message, { code: line.error.code });
    },
    { signal }
  );
  if (failure) throw failure;
  if (!got) throw new DhvaniApiError('Reading the sound stopped before it was finished.', { code: 'outline_failed' });
  const { outline } = got as { outline: string | null };
  return outline ? Uint8Array.from(atob(outline), (c) => c.charCodeAt(0)) : null;
};
