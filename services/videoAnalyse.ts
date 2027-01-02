import { apiGetAudio, apiPutBlobLines, DhvaniApiError } from './apiClient';

/*
 * Video edit's auto tools that need ffmpeg (server/lib/videoAnalyse.js):
 * where the shots change (Scene detect), and a light copy of a big video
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

/** How the name of a light copy ends that has its video's sound, unchanged. */
export const LIGHT_WITH_SOUND = ' (light, with sound).mp4';

/**
 * A light copy of `video` to edit with, `side` lines on its shorter side, and what ffmpeg read of the video.
 * `quiet`: made by itself, after other work on the computer. `only`: the page cannot show the video itself, so
 * its clear parts are kept too.
 */
export const makeLightCopy = async (
  video: Blob,
  name: string,
  side: number,
  { signal, onProgress, quiet = true, only = false }: { signal?: AbortSignal; onProgress?: (p: AnalyseProgress) => void; quiet?: boolean; only?: boolean } = {}
): Promise<{ copy: File; about: { width: number; height: number; seconds: number } }> => {
  type Made = { id: string; sound?: boolean; clear?: boolean; duration?: number | null; source?: { width: number; height: number } };
  let finished: Made | null = null;
  let failure: DhvaniApiError | null = null;
  onProgress?.({ phase: 'upload', share: 0 });
  await apiPutBlobLines(
    `/media/proxy?side=${Math.round(side)}${quiet ? '&quiet=1' : ''}${only ? '&only=1' : ''}`,
    video,
    (line) => {
      if (line.uploaded || line.encoder) onProgress?.({ phase: 'work', share: 0 });
      if (typeof line.progress === 'number') onProgress?.({ phase: 'work', share: line.progress });
      if (line.done) finished = line as unknown as Made;
      if (line.error) failure = new DhvaniApiError(line.error.message, { code: line.error.code });
    },
    { signal }
  );
  if (failure) throw failure;
  if (!finished) throw new DhvaniApiError('The light copy stopped before it was finished.', { code: 'proxy_failed' });
  const { id, sound, clear, duration, source } = finished as Made;
  const blob = await apiGetAudio(`/media/smaller/${encodeURIComponent(id)}`, { signal, retry: false });
  const copy = new File([blob], `${name.replace(/\.[^.]+$/, '')}${clear ? ' (light).webm' : sound ? LIGHT_WITH_SOUND : ' (light).mp4'}`, { type: clear ? 'video/webm' : 'video/mp4' });
  return { copy, about: { width: source?.width ?? 0, height: source?.height ?? 0, seconds: duration ?? 0 } };
};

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
