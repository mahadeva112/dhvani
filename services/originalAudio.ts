import { isVideoFile } from './videoName.ts';
import type { AudioMetadata, AudioSegment } from '../types';
import { apiGetAudio, apiJson, apiPutBlob, apiPutBlobWithProgress, DhvaniApiError } from './apiClient.ts';
import { analyzeAudio, audioBufferToWav, blobBytes, decodeAudioBlobUrl, detectSpeechSegments, httpBytes, HttpBytesError, readPcmPeaks, tooBigToDecodeWhole, type AudioAnalysisOptions, type ByteSource } from './audioService.ts';
import { isStreamedAudio, type StreamedAudio, type WaveAudio } from './waveform.ts';
import { localPathOf } from './readByPath.ts';

/**
 * The original of a project, opened without holding its samples: as its
 * peaks and levels, its samples read a stretch at a time when they are
 * needed. Two and a half hours of stereo video audio decoded in the page is
 * 3.5 GB; held this way it is about 30 MB.
 *
 * A plain PCM WAV is read straight from the file. Anything else (a video,
 * an MP3) goes to the server, which keeps its audio track as a 16-bit WAV in
 * the temp folder while the project is open (server/lib/originals.js) and
 * hands out stretches of it; closing the project deletes it, and so does the
 * page going any other way (a crash, a kill), some minutes later. Without ffmpeg
 * the original is decoded whole in the page, as it always was.
 */
/** How long to wait before holding an original again once the request holding it ended (the server restarted). */
const HOLD_AGAIN_MS = 2000;
/**
 * A hold silent this long is taken for gone: the server beats every 10 s,
 * and a proxy in between (the dev server) can keep a request open after the
 * server behind it went. Well inside the minute a server gives a page to
 * hold its original again.
 */
const HOLD_QUIET_MS = 25_000;

/**
 * Holds the original at `url` open on the server while the project is open:
 * a request kept open, so a page closed or killed without a word lets go of
 * it and the server deletes it some minutes later (server/lib/originals.js HOLD_GRACE_MS). When
 * the request ends while the project is still open (the server restarted),
 * it is held again; only a server that no longer has it (404) ends that, and
 * `onGone` is told so the original is sent again. Returns the function that
 * lets go.
 */
const holdOpen = (url: string, onGone?: () => void) => {
  let open = true;
  let request: AbortController | null = null;
  void (async () => {
    while (open) {
      const current = new AbortController();
      request = current;
      let quiet: ReturnType<typeof setTimeout> | undefined;
      const heard = () => {
        clearTimeout(quiet);
        quiet = setTimeout(() => current.abort(), HOLD_QUIET_MS);
      };
      try {
        heard();
        const response = await fetch(`${url}/hold`, { signal: current.signal, cache: 'no-store' });
        if (response.status === 404) {
          // The server let it go (nothing held it for its grace): the project, still open, sends it again.
          if (open) onGone?.();
          return;
        }
        const reader = response.body?.getReader();
        if (reader) while (!(await reader.read()).done) heard();
      } catch {
        // The server went away, the hold went quiet, or the project closed.
      } finally {
        clearTimeout(quiet);
      }
      if (open) await new Promise((done) => setTimeout(done, HOLD_AGAIN_MS));
    }
  })();
  return () => {
    open = false;
    request?.abort();
  };
};

/** How reading a file that goes to the server is going, and what to make from the same upload. */
export interface OriginalRead {
  /** Bytes of the file sent to the local server so far. */
  onProgress?: (sent: number, total: number) => void;
  /** Also make a smaller copy of the video at this height, from this same upload. */
  smallerHeight?: number;
  /** The id of the smaller copy the server started, once it says (services/smallerVideo.ts followSmallerCopy). */
  onSmallerJob?: (jobId: string) => void;
}

const originalUrl = (id: string) => `/api/media/originals/${encodeURIComponent(id)}`;

/**
 * The original of `file`, kept on the server as `id` (`bytes` long), held
 * open while its project is open. If the server lets it go while the project
 * is still open (its hold lapsed and the server deleted it), it
 * is sent again from `file` and read on from the new copy: the same file
 * through the same ffmpeg gives the same WAV, so what was read before still
 * holds. Only a copy of another length is refused.
 */
export const keepOnServer = (file: File, firstId: string, bytes: number) => {
  let id = firstId;
  let closed = false;
  let letGo = () => {};
  let again: Promise<void> | null = null;
  let attached: StreamedAudio | null = null;
  const reopen = () =>
    (again ??= (async () => {
      try {
        if (closed) throw new Error('The project is closed.');
        const old = id;
        letGo();
        console.warn(`The server no longer had the original ${old}; sending it again.`);
        const fresh = await apiPutBlob<{ id: string; bytes: number }>('/media/originals', file);
        if (closed) {
          void fetch(originalUrl(fresh.id), { method: 'DELETE', keepalive: true }).catch(() => undefined);
          throw new Error('The project is closed.');
        }
        if (fresh.bytes !== bytes) {
          void fetch(originalUrl(fresh.id), { method: 'DELETE', keepalive: true }).catch(() => undefined);
          throw new Error(`The original came back a different length (${fresh.bytes} bytes, was ${bytes}).`);
        }
        id = fresh.id;
        if (attached) attached.serverOriginal = id;
        letGo = holdOpen(originalUrl(id), () => void reopen().catch(() => undefined));
      } finally {
        again = null;
      }
    })());
  letGo = holdOpen(originalUrl(id), () => void reopen().catch(() => undefined));
  const source: ByteSource = {
    size: bytes,
    get origin() {
      return { url: originalUrl(id), size: bytes };
    },
    async bytes(start, end) {
      try {
        return await httpBytes(originalUrl(id), bytes).bytes(start, end);
      } catch (err) {
        if (!(err instanceof HttpBytesError) || err.status !== 404 || closed) throw err;
        await reopen();
        return httpBytes(originalUrl(id), bytes).bytes(start, end);
      }
    },
  };
  // keepalive: the page may be leaving (pagehide), and the delete must still reach the server.
  const close = async () => {
    closed = true;
    letGo();
    await fetch(originalUrl(id), { method: 'DELETE', keepalive: true }).catch(() => undefined);
  };
  const attach = (audio: StreamedAudio) => {
    attached = audio;
    audio.close = close;
    audio.serverOriginal = id;
  };
  return { source, close, attach };
};

/**
 * The original kept by the server from where `file` is on this computer
 * (readByPath.ts: the desktop app, turned on), so it is not uploaded; null to
 * upload it as before. A file moved or changed, or an older server, is uploaded.
 */
const storeFromPath = async (file: File): Promise<{ id: string; bytes: number; smallerJob?: undefined } | null> => {
  const at = localPathOf(file);
  if (!at) return null;
  try {
    return await apiJson<{ id: string; bytes: number }>('/media/originals/from-path', {
      body: { path: at, size: file.size, lastModified: file.lastModified },
      retry: false,
    });
  } catch (err) {
    // No ffmpeg, or no sound: an upload would be refused the same.
    if (err instanceof DhvaniApiError && (err.code === 'ffmpeg_missing' || err.code === 'no_audio')) throw err;
    console.warn('The original could not be read where it is; uploading it instead:', err);
    return null;
  }
};

export const loadOriginal = async (
  file: File,
  options?: AudioAnalysisOptions,
  read: OriginalRead = {}
): Promise<{ segments: AudioSegment[]; buffer: WaveAudio; metadata: AudioMetadata }> => {
  // Windows knows no type for a camera's MXF: by its name then.
  if (!file.type.startsWith('audio/') && !isVideoFile(file)) {
    throw new Error('Invalid file type. Please upload an audio (MP3, WAV, etc.) or video file.');
  }
  let audio: WaveAudio | null = await readPcmPeaks(blobBytes(file), { levels: true });
  let serverError: unknown = null;
  if (!audio) {
    try {
      const query = read.smallerHeight ? `?smaller=${read.smallerHeight}` : '';
      // A smaller copy is made from the upload itself, so a video added as one is still uploaded.
      const fromPath = read.smallerHeight ? null : await storeFromPath(file);
      // Read where it is: nothing to upload, the server is already taking the sound out.
      if (fromPath) read.onProgress?.(file.size, file.size);
      const { id, bytes, smallerJob } =
        fromPath ??
        (await apiPutBlobWithProgress<{ id: string; bytes: number; smallerJob?: string }>(`/media/originals${query}`, file, {
          onProgress: read.onProgress,
        }));
      if (smallerJob) read.onSmallerJob?.(smallerJob);
      const kept = keepOnServer(file, id, bytes);
      try {
        audio = await readPcmPeaks(kept.source, { levels: true });
      } catch (err) {
        await kept.close();
        throw err;
      }
      if (audio) kept.attach(audio);
      else await kept.close();
    } catch (err) {
      serverError = err;
      // No ffmpeg, an older server, a full drive: the original still opens, decoded whole in the page as before.
      if (!(err instanceof DhvaniApiError) || err.code !== 'ffmpeg_missing') console.warn(`The original could not be read a stretch at a time${tooBigToDecodeWhole(file.size) ? '' : '; decoding it whole'}:`, err);
    }
  }
  if (!audio) {
    // Too big to decode whole (a full drive, say): why the server could not read it says more than the size does.
    if (tooBigToDecodeWhole(file.size) && serverError instanceof DhvaniApiError && serverError.code !== 'ffmpeg_missing') throw serverError;
    return analyzeAudio(file, options);
  }
  const segments = options?.detect === false ? [] : detectSpeechSegments(audio, options);
  return { segments, buffer: audio, metadata: { duration: audio.duration, fileName: file.name, fileType: file.type || 'audio/wav' } };
};

/** Lets the server delete the WAV it keeps for `audio` (an original read from it); anything else is left to the page. */
export const closeOriginal = (audio: WaveAudio | null | undefined) => {
  if (isStreamedAudio(audio)) void audio.close?.();
};

/** Extract the first audio stream, on the video's clock, for a timeline track. */
export const loadTimelineAudio = async (file: File, duration: number, signal: AbortSignal) => {
  let wav: Blob | null = null;
  try {
    const { id } = await apiPutBlobWithProgress<{ id: string }>(`/media/originals?clipDuration=${duration}`, file, { signal });
    const path = `/media/originals/${encodeURIComponent(id)}`;
    try {
      wav = await apiGetAudio(path, { signal });
    } finally {
      void fetch(`/api${path}`, { method: 'DELETE', keepalive: true }).catch(() => undefined);
    }
  } catch (err) {
    if (!(err instanceof DhvaniApiError)) throw err;
    if (err.code === 'no_audio') return null;
    if (err.code !== 'ffmpeg_missing') throw err;
  }
  signal.throwIfAborted();
  const url = URL.createObjectURL(wav ?? file);
  try {
    const buffer = await decodeAudioBlobUrl(url);
    signal.throwIfAborted();
    return { buffer, blob: wav ?? audioBufferToWav(buffer) };
  } finally {
    URL.revokeObjectURL(url);
  }
};
