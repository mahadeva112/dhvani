import { apiGet, apiGetAudio, apiGetLines, apiPutBlobLines, DhvaniApiError } from './apiClient';

/**
 * A smaller copy of a big video, for Dhvani to keep in place of the
 * original (server/lib/smallerVideo.js makes it). Only the picture is made
 * smaller; the sound is copied as it is, so nothing Dhvani hears changes.
 */

export type SmallerHeight = 720 | 480 | 360;
export const SMALLER_HEIGHTS: SmallerHeight[] = [720, 480, 360];

/** Videos bigger than this are asked about when they are added. */
export const SMALLER_ASK_BYTES = 500 * 1024 * 1024;

/** Video bits per second at each height, as the server makes them (VIDEO_BITRATE there). */
const VIDEO_BITRATE: Record<SmallerHeight, number> = { 720: 1_400_000, 480: 750_000, 360: 400_000 };

/** The sound is copied, so it is on top of the picture; a talk's is often about this much. */
const SOUND_BITRATE_GUESS = 128_000;

export const isVideoFile = (file: { name: string; type?: string }) =>
  (file.type || '').startsWith('video/') || /\.(mp4|mov|mkv|webm|avi|m4v)$/i.test(file.name);

/** About how big a copy of a `seconds` long video at `height` comes out, never more than the file itself. */
export const smallerBytesGuess = (seconds: number, height: SmallerHeight, fileBytes: number) =>
  Math.min(fileBytes, Math.round((seconds * (VIDEO_BITRATE[height] + SOUND_BITRATE_GUESS)) / 8));

/**
 * About how many minutes a copy takes: a graphics card's encoder makes one
 * about thirty times faster than the video plays (measured 35-44x on NVIDIA),
 * the processor about six. A guess for the window, never a promise.
 */
export const smallerMinutesGuess = (seconds: number, encoder: string | null) =>
  Math.max(1, Math.round(seconds / (encoder && encoder !== 'Processor' ? 30 : 6) / 60));

/** "4.1 GB", "382 MB". */
export const formatBytes = (bytes: number) =>
  bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`;

/** A video's length and picture size, read from its header by the page; null when it cannot say (within `timeoutMs`). */
export const readVideoInfo = (file: Blob, timeoutMs = 8000): Promise<{ duration: number; width: number; height: number } | null> =>
  new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    const done = (info: { duration: number; width: number; height: number } | null) => {
      clearTimeout(timer);
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(url);
      resolve(info);
    };
    const timer = setTimeout(() => done(null), timeoutMs);
    video.preload = 'metadata';
    video.muted = true;
    video.onloadedmetadata = () =>
      done(Number.isFinite(video.duration) && video.videoHeight > 0 ? { duration: video.duration, width: video.videoWidth, height: video.videoHeight } : null);
    video.onerror = () => done(null);
    video.src = url;
  });

let encoderAsked: Promise<string | null> | null = null;

/** The encoder a copy would use here ("NVIDIA", "Intel", "AMD", "Apple", "Processor"), or null. Asked once. */
export const fastestEncoder = (): Promise<string | null> => {
  encoderAsked ??= apiGet<{ encoder: string | null }>('/media/smaller/encoder', { retry: false })
    .then((reply) => reply.encoder ?? null)
    .catch(() => {
      encoderAsked = null;
      return null;
    });
  return encoderAsked;
};

export interface SmallerProgress {
  /** 'upload': the video is going to the local server; 'encode': the copy is being made. */
  phase: 'upload' | 'encode';
  /** 0..1 of the copy made. */
  share: number;
  encoder: string | null;
}

/**
 * Makes a smaller copy of `file` at `height` lines and returns it as a File
 * named like the original, with an .mp4 ending. Aborting `signal` stops the
 * work on the server too.
 */
export const makeSmallerCopy = async (
  file: File,
  height: SmallerHeight,
  { signal, onProgress }: { signal?: AbortSignal; onProgress?: (progress: SmallerProgress) => void } = {}
): Promise<{ file: File; encoder: string | null; bytes: number }> => {
  let encoder: string | null = null;
  let finished: { id: string; bytes: number; encoder: string } | null = null;
  let failure: DhvaniApiError | null = null;
  onProgress?.({ phase: 'upload', share: 0, encoder });
  await apiPutBlobLines(
    `/media/smaller?height=${height}`,
    file,
    (line) => {
      if (line.encoder) encoder = line.encoder;
      if (line.uploaded || line.encoder) onProgress?.({ phase: 'encode', share: 0, encoder });
      if (typeof line.progress === 'number') onProgress?.({ phase: 'encode', share: line.progress, encoder });
      if (line.done) finished = line;
      if (line.error) failure = new DhvaniApiError(line.error.message, { code: line.error.code });
    },
    { signal }
  );
  if (failure) throw failure;
  if (!finished) throw new DhvaniApiError('The smaller copy stopped before it was finished.', { code: 'smaller_failed' });
  const { id, bytes } = finished as { id: string; bytes: number; encoder: string };
  const blob = await apiGetAudio(`/media/smaller/${encodeURIComponent(id)}`, { signal, retry: false });
  const name = `${file.name.replace(/\.[^.]+$/, '')}.mp4`;
  return { file: new File([blob], name, { type: 'video/mp4', lastModified: file.lastModified }), encoder, bytes };
};

/**
 * Follows a copy the server started from the upload that read the video's
 * sound (loadOriginal with smallerHeight), so a big video goes up only once,
 * and returns it as a File like makeSmallerCopy. Aborting `signal` stops it
 * on the server too.
 */
export const followSmallerCopy = async (
  jobId: string,
  file: File,
  { signal, onProgress }: { signal?: AbortSignal; onProgress?: (progress: SmallerProgress) => void } = {}
): Promise<{ file: File; encoder: string | null; bytes: number }> => {
  const path = `/media/smaller/jobs/${encodeURIComponent(jobId)}`;
  const stop = () => void fetch(`/api${path}`, { method: 'DELETE', keepalive: true }).catch(() => undefined);
  signal?.addEventListener('abort', stop, { once: true });
  let encoder: string | null = null;
  let finished: { id: string; bytes: number } | null = null;
  let failure: DhvaniApiError | null = null;
  try {
    await apiGetLines(
      `${path}/events`,
      (line) => {
        if (line.encoder) encoder = line.encoder;
        if (typeof line.progress === 'number') onProgress?.({ phase: 'encode', share: line.progress, encoder });
        if (line.done) finished = line;
        if (line.error) failure = new DhvaniApiError(line.error.message, { code: line.error.code });
        if (line.stopped) failure = new DhvaniApiError('The smaller copy was stopped.', { code: 'smaller_stopped' });
      },
      { signal }
    );
  } finally {
    signal?.removeEventListener('abort', stop);
  }
  if (failure) throw failure;
  if (!finished) throw new DhvaniApiError('The smaller copy stopped before it was finished.', { code: 'smaller_failed' });
  const { id, bytes } = finished as { id: string; bytes: number };
  const blob = await apiGetAudio(`/media/smaller/${encodeURIComponent(id)}`, { signal, retry: false });
  const name = `${file.name.replace(/\.[^.]+$/, '')}.mp4`;
  return { file: new File([blob], name, { type: 'video/mp4', lastModified: file.lastModified }), encoder, bytes };
};

/** Stops a copy the server started from an upload, without following it. */
export const stopSmallerCopy = (jobId: string) =>
  void fetch(`/api/media/smaller/jobs/${encodeURIComponent(jobId)}`, { method: 'DELETE', keepalive: true }).catch(() => undefined);

/* --------------------------- "Do the same from now on" --------------------------- */

const ALWAYS_KEY = 'dhvani.smallerVideo.always';

/** What to do with a big video without asking, or null to ask. */
export const readSmallerAlways = (): SmallerHeight | 'keep' | null => {
  try {
    const value = localStorage.getItem(ALWAYS_KEY);
    if (value === 'keep') return 'keep';
    const height = Number(value);
    return SMALLER_HEIGHTS.includes(height as SmallerHeight) ? (height as SmallerHeight) : null;
  } catch {
    return null;
  }
};

export const saveSmallerAlways = (choice: SmallerHeight | 'keep' | null) => {
  try {
    if (choice === null) localStorage.removeItem(ALWAYS_KEY);
    else localStorage.setItem(ALWAYS_KEY, String(choice));
  } catch {
    // Private window or storage blocked: it asks next time.
  }
};
