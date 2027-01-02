import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { ApiError } from '../errors.js';
import { logger } from '../logger.js';
import { cancelledError } from './http.js';
import { ffmpegBinary, mediaReport } from './media.js';

/**
 * A smaller copy of a video, for Dhvani to keep instead of the original
 * (asked when a big video is added, or from a project's menu).
 *
 * Only the picture is made again, smaller. The sound is copied packet for
 * packet (`-c:a copy`), never decoded or encoded, so everything Dhvani does
 * with it (transcription, the original lane, Sync, exports) hears exactly
 * what the original holds. The frame rate and timestamps are kept as they
 * are. The user's own file is only ever read.
 */

const ROOT = path.join(os.tmpdir(), 'dhvani-smaller');
/** Each running Dhvani has its own: another one starting tidies up, and took the files one was at work on. */
const DIR = path.join(ROOT, String(process.pid));
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The heights a copy can be made at. */
export const SMALLER_HEIGHTS = [720, 480, 360];

/** Video bits per second at each height (the sound is copied, so it is on top). */
export const VIDEO_BITRATE = { 720: 1_400_000, 480: 750_000, 360: 400_000 };

/** Sound codecs an MP4 holds and the app's player plays, so they can be copied as they are. */
const COPYABLE_AUDIO = new Set(['aac', 'mp3', 'opus', 'flac']);

/** Where the finished copy `id` waits for the page to fetch it; null for anything that isn't an id. */
export const smallerPath = (id, dir = DIR) => (typeof id === 'string' && ID.test(id) ? path.join(dir, `${id}.mp4`) : null);

/** What ffmpeg's report says about the first video and audio streams. */
export const readStreams = (report = '') => {
  const video = /Stream #\d+:\d+(?:\[[^\]]*\])?(?:\([^)]*\))?: Video: (\w+)[^\n]*?, (\d{2,5})x(\d{2,5})/.exec(report);
  const audio = /Stream #\d+:\d+(?:\[[^\]]*\])?(?:\([^)]*\))?: Audio: (\w+)/.exec(report);
  const duration = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(report);
  return {
    videoCodec: video?.[1] || null,
    width: video ? Number(video[2]) : null,
    height: video ? Number(video[3]) : null,
    audioCodec: audio?.[1] || null,
    duration: duration ? Number(duration[1]) * 3600 + Number(duration[2]) * 60 + Number(duration[3]) : null,
  };
};

/** How large a picture is shown, from its file's `-i` report: wide pixels counted, and one filmed upright the right way up. `square`: its pixels are not, and are to be made so. */
export const shownPicture = (report, { width, height }) => {
  // What the container says of them comes last on its line, and goes before what the picture says itself.
  const [, across, down] = [...(/Stream #[^\n]*Video:[^\n]*/.exec(report)?.[0] ?? '').matchAll(/SAR (\d+):(\d+)/g)].at(-1) ?? [];
  const told = Number(across) > 0 && Number(down) > 0 ? across / down : 1;
  // A hair from square is square.
  const wide = Math.abs(told - 1) < 0.01 ? 1 : told;
  const even = (v) => Math.round(v / 2) * 2;
  const size = wide === 1 ? [width, height] : wide > 1 ? [even(width * wide), height] : [width, even(height / wide)];
  const turn = /rotation of (-?\d+(?:\.\d+)?) degrees/.exec(report) ?? /\brotate\s*:\s*(-?\d+(?:\.\d+)?)/.exec(report);
  const [w, h] = turn && Math.abs(Math.round(Number(turn[1]))) % 180 === 90 ? size.reverse() : size;
  return { width: w, height: h, ...(wide !== 1 && { square: true }) };
};

/**
 * The encoders to try, fastest first: the graphics card's own (NVIDIA,
 * Intel, AMD, Apple), then x264 on the processor, which is always there.
 */
const ENCODERS = [
  { name: 'h264_nvenc', label: 'NVIDIA', platforms: ['win32', 'linux'], pix: 'yuv420p', args: (rate) => ['-preset', 'p4', '-rc', 'vbr', '-b:v', rate, '-maxrate', rate * 1.5, '-bufsize', rate * 2] },
  { name: 'h264_qsv', label: 'Intel', platforms: ['win32', 'linux'], pix: 'nv12', args: (rate) => ['-preset', 'faster', '-b:v', rate, '-maxrate', rate * 1.5, '-bufsize', rate * 2] },
  { name: 'h264_amf', label: 'AMD', platforms: ['win32'], pix: 'yuv420p', args: (rate) => ['-quality', 'speed', '-rc', 'vbr_peak', '-b:v', rate, '-maxrate', rate * 1.5] },
  { name: 'h264_videotoolbox', label: 'Apple', platforms: ['darwin'], pix: 'yuv420p', args: (rate) => ['-b:v', rate, '-maxrate', rate * 1.5] },
  { name: 'libx264', label: 'Processor', platforms: null, pix: 'yuv420p', args: (rate) => ['-preset', 'veryfast', '-crf', '26', '-maxrate', rate * 1.5, '-bufsize', rate * 2] },
];

/** H.265 (HEVC) encoders for Video edit's exports, fastest first, the processor last. */
const HEVC_ENCODERS = [
  { name: 'hevc_nvenc', label: 'NVIDIA', platforms: ['win32', 'linux'], pix: 'yuv420p', args: (rate) => ['-preset', 'p4', '-rc', 'vbr', '-b:v', rate, '-maxrate', rate * 1.5, '-bufsize', rate * 2] },
  { name: 'hevc_qsv', label: 'Intel', platforms: ['win32', 'linux'], pix: 'nv12', args: (rate) => ['-preset', 'faster', '-b:v', rate, '-maxrate', rate * 1.5, '-bufsize', rate * 2] },
  { name: 'hevc_amf', label: 'AMD', platforms: ['win32'], pix: 'yuv420p', args: (rate) => ['-quality', 'speed', '-rc', 'vbr_peak', '-b:v', rate, '-maxrate', rate * 1.5] },
  { name: 'hevc_videotoolbox', label: 'Apple', platforms: ['darwin'], pix: 'yuv420p', args: (rate) => ['-b:v', rate, '-maxrate', rate * 1.5] },
  { name: 'libx265', label: 'Processor', platforms: null, pix: 'yuv420p', args: (rate) => ['-preset', 'medium', '-b:v', rate, '-x265-params', 'log-level=error'] },
];
/** H.265 with 10 bits a colour: a sky or a wall graded has no steps in it. */
const HEVC10_ENCODERS = [
  { name: 'hevc_nvenc', label: 'NVIDIA', platforms: ['win32', 'linux'], pix: 'p010le', args: (rate) => ['-preset', 'p4', '-profile:v', 'main10', '-rc', 'vbr', '-b:v', rate, '-maxrate', rate * 1.5, '-bufsize', rate * 2] },
  { name: 'hevc_qsv', label: 'Intel', platforms: ['win32', 'linux'], pix: 'p010le', args: (rate) => ['-preset', 'faster', '-profile:v', 'main10', '-b:v', rate, '-maxrate', rate * 1.5, '-bufsize', rate * 2] },
  { name: 'hevc_videotoolbox', label: 'Apple', platforms: ['darwin'], pix: 'p010le', args: (rate) => ['-profile:v', 'main10', '-b:v', rate, '-maxrate', rate * 1.5] },
  { name: 'libx265', label: 'Processor', platforms: null, pix: 'yuv420p10le', args: (rate) => ['-preset', 'medium', '-b:v', rate, '-x265-params', 'log-level=error'] },
];
/** ProRes for a master (.mov), on the processor. */
const PRORES_ENCODERS = [{ name: 'prores_ks', label: 'Processor', platforms: null, pix: 'yuv422p10le', args: () => ['-profile:v', '2', '-vendor', 'apl0'] }];
/** DNxHR for editing and television (.mov), on the processor: the profile, and with it the depth, is picked by quality (videoExport.js). */
const DNXHR_ENCODERS = [{ name: 'dnxhd', label: 'Processor', platforms: null, pix: 'yuv422p10le', args: () => ['-profile:v', 'dnxhr_hqx'] }];
/** AV1 (.mp4), 10 bits as its main profile has: the newest cards make it themselves, the processor slowly. */
const AV1_ENCODERS = [
  { name: 'av1_nvenc', label: 'NVIDIA', platforms: ['win32', 'linux'], pix: 'p010le', args: (rate) => ['-preset', 'p4', '-rc', 'vbr', '-b:v', rate, '-maxrate', rate * 1.5, '-bufsize', rate * 2] },
  { name: 'av1_qsv', label: 'Intel', platforms: ['win32', 'linux'], pix: 'p010le', args: (rate) => ['-preset', 'faster', '-b:v', rate, '-maxrate', rate * 1.5, '-bufsize', rate * 2] },
  { name: 'av1_amf', label: 'AMD', platforms: ['win32'], pix: 'p010le', args: (rate) => ['-quality', 'balanced', '-rc', 'vbr_peak', '-b:v', rate, '-maxrate', rate * 1.5] },
  { name: 'libaom-av1', label: 'Processor', platforms: null, pix: 'yuv420p10le', args: (rate) => ['-b:v', rate, '-cpu-used', '8', '-row-mt', '1'] },
];
/** VP9 for the web (.webm), on the processor. */
const VP9_ENCODERS = [{ name: 'libvpx-vp9', label: 'Processor', platforms: null, pix: 'yuv420p', args: (rate) => ['-b:v', rate, '-deadline', 'good', '-cpu-used', '4', '-row-mt', '1'] }];
const ENCODER_LISTS = { h264: ENCODERS, h265: HEVC_ENCODERS, h265x: HEVC10_ENCODERS, prores: PRORES_ENCODERS, vp9: VP9_ENCODERS, dnxhr: DNXHR_ENCODERS, av1: AV1_ENCODERS };

const encodersByKind = new Map();

/** Runs ffmpeg, reporting each `-progress` block's out_time in seconds; aborting `signal` kills it. */
export const runWithProgress = (binary, args, { signal, onTime, quiet = false } = {}) =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(cancelledError('ffmpeg'));
    const child = spawn(binary, args);
    if (quiet && child.pid) {
      try {
        os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL);
      } catch {
        // Over already, or not allowed here: it runs as any other.
      }
    }
    // Stopped, it settles only once ffmpeg has exited: on Windows its files cannot be deleted while it holds them.
    const onAbort = () => child.kill('SIGKILL');
    signal?.addEventListener('abort', onAbort, { once: true });
    let stderr = '';
    let pending = '';
    child.stdout.on('data', (chunk) => {
      pending += chunk.toString();
      const lines = pending.split('\n');
      pending = lines.pop();
      for (const line of lines) {
        const match = /^out_time_us=(\d+)/.exec(line.trim());
        if (match) onTime?.(Number(match[1]) / 1e6);
      }
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
      if (stderr.length > 8000) stderr = stderr.slice(-8000);
    });
    child.on('error', reject);
    child.on('close', (code) => {
      signal?.removeEventListener('abort', onAbort);
      if (signal?.aborted) return reject(cancelledError('ffmpeg'));
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exited with code ${code}: ${stderr.slice(-600)}`));
    });
  });

/**
 * The encoders that really work here, fastest first. An encoder built into
 * ffmpeg can still fail without its card or driver, so each makes a tenth
 * of a second of picture before it is trusted. Asked once per run.
 */
export const workingEncoders = (kind = 'h264') => {
  const list = ENCODER_LISTS[kind] ?? ENCODERS;
  if (encodersByKind.has(kind)) return encodersByKind.get(kind);
  const found = (async () => {
    const binary = await ffmpegBinary();
    if (!binary) return [];
    const working = [];
    for (const encoder of list) {
      if (encoder.platforms && !encoder.platforms.includes(process.platform)) continue;
      try {
        await runWithProgress(binary, [
          '-hide_banner', '-loglevel', 'error',
          '-f', 'lavfi', '-i', 'color=c=gray:s=640x360:r=25:d=0.2',
          '-vf', `format=${encoder.pix}`,
          '-c:v', encoder.name, ...encoder.args(VIDEO_BITRATE[360]).map(String),
          '-f', 'null', '-',
        ]);
        working.push(encoder);
      } catch {
        // Not on this machine.
      }
    }
    logger.info(`Video encoders here${kind === 'h264' ? '' : ` (${kind})`}: ${working.map((e) => e.name).join(', ') || 'none'}`);
    return working;
  })();
  encodersByKind.set(kind, found);
  return found;
};

/** The encoder a copy would use now, as a label for the window ("NVIDIA"), or null. */
export const fastestEncoderLabel = async () => (await workingEncoders())[0]?.label ?? null;

/**
 * Makes `outputPath` a smaller copy of `inputPath` at `height` lines.
 * `onProgress` hears the share done (0..1). Tries the fastest encoder and
 * falls back to the next if one fails part way. Refuses (422) a video whose
 * sound cannot be copied into an MP4 as it is, or one already that small.
 */
export const makeSmallerVideo = async (inputPath, outputPath, { height, signal, onProgress, onEncoder } = {}) => {
  if (!SMALLER_HEIGHTS.includes(height)) throw new ApiError('Pick 720p, 480p or 360p.', { status: 400, code: 'bad_height' });
  const binary = await ffmpegBinary();
  if (!binary) throw new ApiError('Making a smaller copy needs ffmpeg.', { status: 503, code: 'ffmpeg_missing' });

  const streams = readStreams((await mediaReport(inputPath)) || '');
  if (!streams.videoCodec || !streams.height) throw new ApiError('This file has no picture to make smaller.', { status: 422, code: 'no_video' });
  if (streams.height <= height) {
    throw new ApiError(`This video is already ${streams.height}p, no bigger than ${height}p.`, { status: 422, code: 'already_small' });
  }
  if (streams.audioCodec && !COPYABLE_AUDIO.has(streams.audioCodec)) {
    throw new ApiError(`This video's sound (${streams.audioCodec}) cannot be kept exactly as it is in a smaller copy.`, {
      status: 422,
      code: 'audio_not_copyable',
    });
  }

  const encoders = await workingEncoders();
  if (encoders.length === 0) throw new ApiError('No video encoder works here.', { status: 503, code: 'no_encoder' });
  const rate = VIDEO_BITRATE[height];
  let lastError = null;
  for (const encoder of encoders) {
    onEncoder?.(encoder.label);
    onProgress?.(0);
    try {
      await runWithProgress(
        binary,
        [
          '-hide_banner', '-loglevel', 'error', '-nostats', '-progress', 'pipe:1',
          '-i', inputPath,
          '-map', '0:v:0', '-map', '0:a:0?',
          // Even width at the new height; the frame rate and every timestamp stay as they are.
          '-vf', `scale=-2:${height},format=${encoder.pix}`,
          '-fps_mode', 'passthrough',
          '-c:v', encoder.name, ...encoder.args(rate).map(String),
          '-c:a', 'copy',
          '-map_metadata', '0',
          '-movflags', '+faststart',
          '-y', outputPath,
        ],
        {
          signal,
          onTime: (seconds) => {
            if (streams.duration > 0) onProgress?.(Math.min(0.999, seconds / streams.duration));
          },
        }
      );
      onProgress?.(1);
      // A video already packed tight can come out about as big: then there is nothing to gain.
      const [{ size: before }, { size: after }] = await Promise.all([fs.promises.stat(inputPath), fs.promises.stat(outputPath)]);
      if (after > before * 0.8) {
        throw Object.assign(new ApiError('This video is already about as small as a copy would be, so it is kept as it is.', { status: 422, code: 'not_smaller' }), { final: true });
      }
      return { encoder: encoder.label, height, width: Math.round((streams.width / streams.height) * height / 2) * 2, duration: streams.duration };
    } catch (err) {
      if (signal?.aborted || err.final) throw err;
      lastError = err;
      logger.warn(`${encoder.name} could not make the smaller copy (${err.message.slice(0, 200)}); trying the next encoder.`);
    }
  }
  throw new ApiError(`The smaller copy could not be made: ${lastError?.message?.slice(0, 300) || 'unknown error'}`, { status: 500, code: 'smaller_failed' });
};

/*
 * Copies started from an upload that is already on disk: a video being added
 * goes up once (PUT /api/media/originals?smaller=480), and its sound is read
 * from it while its smaller copy is made from it at the same time. The page
 * follows a copy by id, and it is stopped when nothing has followed it for
 * a while.
 */
const jobs = new Map();

/** How long a copy goes on with nobody following it (the page closed or reloaded). */
export const UNWATCHED_MS = 60_000;

/**
 * Starts making the smaller copy of `inputPath` at `height`; returns its id.
 * The input is deleted when the copy ends, however it ends, and once
 * `inputFree` settles (whatever else reads it is done).
 */
export const startSmallerJob = (
  inputPath,
  { height, dir = DIR, make = makeSmallerVideo, unwatchedMs = UNWATCHED_MS, inputFree = Promise.resolve() } = {}
) => {
  const id = randomUUID();
  const output = smallerPath(id, dir);
  const job = { snapshot: { progress: 0, encoder: null }, result: null, listeners: new Set(), controller: new AbortController(), idle: null };
  jobs.set(id, job);
  const emit = (line) => {
    Object.assign(job.snapshot, line);
    for (const listener of job.listeners) listener(line);
  };
  let lastPct = -1;
  (async () => {
    try {
      await fs.promises.mkdir(dir, { recursive: true });
      const made = await make(inputPath, output, {
        height,
        signal: job.controller.signal,
        onEncoder: (encoder) => emit({ encoder }),
        onProgress: (share) => {
          const pct = Math.floor(share * 100);
          if (pct === lastPct) return;
          lastPct = pct;
          emit({ progress: share });
        },
      });
      const { size } = await fs.promises.stat(output);
      const timer = setTimeout(() => void fs.promises.rm(output, { force: true }).catch(() => {}), FETCH_GRACE_MS);
      timer.unref?.();
      job.result = { done: true, id, bytes: size, ...made };
    } catch (err) {
      await fs.promises.rm(output, { force: true }).catch(() => {});
      job.result = job.controller.signal.aborted ? { stopped: true } : { error: { message: err.message, code: err.code || 'smaller_failed' } };
    } finally {
      clearTimeout(job.idle);
      for (const listener of job.listeners) listener(job.result);
      // The sound may still be read from the same upload: it goes once that is done too.
      await inputFree.catch(() => {});
      await fs.promises.rm(inputPath, { force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
      const forget = setTimeout(() => jobs.delete(id), FETCH_GRACE_MS);
      forget.unref?.();
    }
  })();
  job.unwatchedMs = unwatchedMs;
  return id;
};

/**
 * Follows copy `id`: `onLine` hears where it is now, then each change, and
 * last `{ done, id, bytes, … }`, `{ error }` or `{ stopped }`. Returns the
 * function that stops following, or null when there is no such copy.
 */
export const watchSmallerJob = (id, onLine) => {
  const job = jobs.get(id);
  if (!job) return null;
  clearTimeout(job.idle);
  onLine({ ...job.snapshot });
  if (job.result) {
    onLine(job.result);
    return () => {};
  }
  job.listeners.add(onLine);
  return () => {
    job.listeners.delete(onLine);
    if (job.listeners.size === 0 && !job.result) {
      job.idle = setTimeout(() => job.controller.abort(), job.unwatchedMs);
      job.idle.unref?.();
    }
  };
};

/** Stops copy `id`; false when there is no such copy. */
export const stopSmallerJob = (id) => {
  const job = jobs.get(id);
  if (!job) return false;
  job.controller.abort();
  return true;
};

const running = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
};
/** Deletes what a server that stopped part way left behind (uploads, unpacked pictures and unfetched copies); never what another one that runs is at work on. */
export const sweepSmaller = async ({ dir = ROOT, alive = running } = {}) => {
  const names = await fs.promises.readdir(dir).catch(() => []);
  let swept = 0;
  for (const name of names) {
    const file = path.join(dir, name);
    if (/^\d+$/.test(name)) {
      if (alive(Number(name))) continue;
    } else {
      // By a Dhvani from before each had its own folder, which may be running.
      const stat = await fs.promises.stat(file).catch(() => null);
      if (!stat || Date.now() - stat.mtimeMs < 24 * 3600_000) continue;
    }
    await fs.promises.rm(file, { recursive: true, force: true }).catch(() => {});
    swept += 1;
  }
  return swept;
};

/** How long a finished copy waits to be fetched before it is deleted. */
export const FETCH_GRACE_MS = 10 * 60_000;

/**
 * Streams the upload in `stream` to a temp file and makes the smaller copy
 * from it. The upload is deleted as soon as the copy is made (or fails);
 * the copy waits in the temp folder for the page to fetch it, and is deleted
 * then, or after FETCH_GRACE_MS. Returns `{ id, bytes, encoder, width, height }`.
 */
export const storeSmallerCopy = async (stream, { height, signal, onProgress, onEncoder, onUploaded, dir = DIR, make = makeSmallerVideo } = {}) => {
  await fs.promises.mkdir(dir, { recursive: true });
  const id = randomUUID();
  const input = path.join(dir, `${id}.in`);
  const output = smallerPath(id, dir);
  try {
    await pipeline(stream, fs.createWriteStream(input), { signal });
    onUploaded?.();
    const made = await make(input, output, { height, signal, onProgress, onEncoder });
    const { size } = await fs.promises.stat(output);
    const timer = setTimeout(() => void fs.promises.rm(output, { force: true }).catch(() => {}), FETCH_GRACE_MS);
    timer.unref?.();
    return { id, bytes: size, ...made };
  } catch (err) {
    await fs.promises.rm(output, { force: true }).catch(() => {});
    throw err;
  } finally {
    await fs.promises.rm(input, { force: true }).catch(() => {});
  }
};
