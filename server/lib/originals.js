import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { ApiError } from '../errors.js';
import { extractOriginalWav } from './media.js';
import { logger } from '../logger.js';

/**
 * The originals of open projects, as WAVs the app reads a stretch at a time
 * (GET with a Range) instead of decoding a long video whole in the page.
 * Each is made when its project opens and kept while a page holds it open
 * (createHolds); it is deleted when the project closes, or HOLD_GRACE_MS
 * after the last page holding it is gone, however it went. They live in the temp
 * folder, never beside the user's files.
 */
const DIR = path.join(os.tmpdir(), 'dhvani-originals');
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Where the original `id` is kept; null for anything that isn't an id. */
export const originalPath = (id, dir = DIR) => (typeof id === 'string' && ID.test(id) ? path.join(dir, `${id}.wav`) : null);

/**
 * True for a WAV the app reads as it is: 16-bit integer or 32-bit float PCM
 * (services/audioService.ts pcmWavLayout reads exactly these).
 */
export const isPlainWav = (head) => {
  if (!Buffer.isBuffer(head) || head.length < 12 || head.toString('latin1', 0, 4) !== 'RIFF' || head.toString('latin1', 8, 12) !== 'WAVE') return false;
  for (let at = 12; at + 8 <= head.length; ) {
    const id = head.toString('latin1', at, at + 4);
    const size = head.readUInt32LE(at + 4);
    if (id === 'fmt ' && at + 24 <= head.length) {
      const format = head.readUInt16LE(at + 8);
      const channels = head.readUInt16LE(at + 10);
      const align = head.readUInt16LE(at + 20);
      const bits = head.readUInt16LE(at + 22);
      const plain = (format === 1 && bits === 16) || (format === 3 && bits === 32);
      return plain && channels >= 1 && align === channels * (bits / 8);
    }
    at += 8 + size + (size % 2);
  }
  return false;
};

const readHead = async (file, bytes = 64 * 1024) => {
  const handle = await fs.promises.open(file, 'r');
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(bytes), 0, bytes, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
};

/**
 * Keeps the media in `stream` as the original of a project being opened: a
 * plain PCM WAV as it is, anything else (a video, an MP3) as its first audio
 * track in 16-bit WAV (extractOriginalWav). A 503 with code `ffmpeg_missing`
 * when that needs ffmpeg and there is none.
 */
export const storeOriginal = async (stream, { signal, dir = DIR, extract = extractOriginalWav, takeUpload, clipDuration } = {}) => {
  await fs.promises.mkdir(dir, { recursive: true });
  const id = randomUUID();
  const input = path.join(dir, `${id}.in`);
  const output = originalPath(id, dir);
  // Something else that reads the upload (a smaller video copy) and deletes it when done,
  // told when this is done reading it (`read`), so it is not deleted from under the extraction.
  let handedOver = false;
  let doneReading = () => {};
  const read = new Promise((resolve) => (doneReading = resolve));
  try {
    await pipeline(stream, fs.createWriteStream(input), { signal });
    if (isPlainWav(await readHead(input))) {
      await fs.promises.rename(input, output);
    } else {
      handedOver = Boolean(takeUpload?.(input, read));
      const made = await extract(input, output, { signal, clipDuration });
      if (!made) throw new ApiError('Reading a long video a little at a time needs ffmpeg.', { status: 503, code: 'ffmpeg_missing' });
    }
    const { size } = await fs.promises.stat(output);
    if (size < 64) throw new ApiError('The media has no audio track.', { status: 422, code: 'no_audio' });
    return { id, bytes: size };
  } catch (err) {
    await fs.promises.rm(output, { force: true }).catch(() => {});
    throw err;
  } finally {
    doneReading();
    if (!handedOver) await fs.promises.rm(input, { force: true }).catch(() => {});
  }
};

/** How far a file's modified time may be from the page's (File.lastModified) and still be the same file. */
const SAME_TIME_MS = 2000;

/**
 * Keeps the original of a project being opened, read where it is on this
 * computer (`sourcePath`) instead of uploaded: a 9 GB video is not copied to
 * the temp folder first. Only a file of exactly the size and modified time
 * the page has (`size`, `lastModified`) is read, so nothing but the file the
 * user picked is ever opened. The file is opened read-only and never changed.
 * Its sound is kept as storeOriginal keeps it.
 */
export const storeOriginalFromPath = async (sourcePath, { size, lastModified, signal, dir = DIR, extract = extractOriginalWav } = {}) => {
  const notThere = () => new ApiError('That file is not where it was, or it changed.', { status: 404, code: 'source_missing' });
  if (typeof sourcePath !== 'string' || !path.isAbsolute(sourcePath)) throw notThere();
  let stats;
  try {
    stats = await fs.promises.stat(sourcePath);
  } catch {
    throw notThere();
  }
  if (!stats.isFile() || stats.size !== Number(size) || Math.abs(stats.mtimeMs - Number(lastModified)) > SAME_TIME_MS) throw notThere();
  await fs.promises.mkdir(dir, { recursive: true });
  const id = randomUUID();
  const output = originalPath(id, dir);
  try {
    if (isPlainWav(await readHead(sourcePath))) {
      // The page reads a plain WAV itself; should one be sent here, a copy is kept, as an upload would be.
      await fs.promises.copyFile(sourcePath, output);
    } else {
      const made = await extract(sourcePath, output, { signal });
      if (!made) throw new ApiError('Reading a long video a little at a time needs ffmpeg.', { status: 503, code: 'ffmpeg_missing' });
    }
    const { size: bytes } = await fs.promises.stat(output);
    if (bytes < 64) throw new ApiError('The media has no audio track.', { status: 422, code: 'no_audio' });
    return { id, bytes };
  } catch (err) {
    await fs.promises.rm(output, { force: true }).catch(() => {});
    throw err;
  }
};

export const dropOriginal = async (id, dir = DIR) => {
  const file = originalPath(id, dir);
  if (file) await fs.promises.rm(file, { force: true });
};

/**
 * How long an original nothing holds is kept: a page reloading, or a server
 * restarting, holds it again well within this. Long, because deleting one a
 * project still has open breaks its renders until it is sent again, while
 * keeping one a crashed page left behind only costs temp space for a while.
 */
export const HOLD_GRACE_MS = 10 * 60_000;

/** An original's id as the log shows it. */
const short = (id) => String(id).slice(0, 8);

/**
 * Which originals pages hold open. A page holds its project's original by
 * keeping a request open (GET /api/media/originals/:id/hold), so a page that
 * is closed, reloaded or killed lets go of it without having to say so; the
 * original is deleted HOLD_GRACE_MS after nothing holds it.
 */
export const createHolds = ({ graceMs = HOLD_GRACE_MS, drop = (id) => dropOriginal(id), log = logger } = {}) => {
  const count = new Map();
  const timers = new Map();
  const cancel = (id) => {
    clearTimeout(timers.get(id));
    timers.delete(id);
  };
  /** Deletes `id` after the grace, unless something holds it by then. */
  const dropLater = (id) => {
    if (count.get(id)) return;
    cancel(id);
    const timer = setTimeout(() => {
      timers.delete(id);
      if (count.get(id)) return;
      log.info(`Original ${short(id)}: nothing held it for ${Math.round(graceMs / 1000)} s; deleted.`);
      void Promise.resolve(drop(id)).catch(() => {});
    }, graceMs);
    timer.unref?.();
    timers.set(id, timer);
  };
  /** Holds `id`; the function returned lets go (once). */
  const hold = (id) => {
    const wasWaiting = timers.has(id);
    cancel(id);
    count.set(id, (count.get(id) ?? 0) + 1);
    if (wasWaiting) log.info(`Original ${short(id)}: held again.`);
    const since = Date.now();
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      const left = (count.get(id) ?? 1) - 1;
      if (left > 0) count.set(id, left);
      else {
        count.delete(id);
        log.info(`Original ${short(id)}: let go after ${Math.round((Date.now() - since) / 1000)} s; kept ${Math.round(graceMs / 1000)} s for the page to hold it again.`);
        dropLater(id);
      }
    };
  };
  /** `id` was just read: a page is still using it, so the wait before deleting it starts again. */
  const touch = (id) => {
    if (timers.has(id)) dropLater(id);
  };
  /** Deletes `id` now, held or not: its project closed. */
  const dropNow = async (id) => {
    cancel(id);
    count.delete(id);
    await drop(id);
  };
  return { hold, touch, dropLater, dropNow, isHeld: (id) => Boolean(count.get(id)), isWaiting: (id) => timers.has(id) };
};

export const holds = createHolds();

/**
 * The original `id` lent to work that needs its sound (a transcription), so
 * a big video's sound is not sent again: a second name for the same file
 * (a copy where the drive can't), in `into`, which the caller deletes when
 * done. The project closing deletes only its own name, so the work runs on.
 * A 404 `original_missing` once it is gone.
 */
export const borrowOriginal = async (id, { dir = DIR, into = path.join(os.tmpdir(), 'dhvani-uploads') } = {}) => {
  const source = originalPath(id, dir);
  if (!source || !fs.existsSync(source)) {
    throw new ApiError('That original is not open here any more.', { status: 404, code: 'original_missing' });
  }
  await fs.promises.mkdir(into, { recursive: true });
  const lent = path.join(into, `${randomUUID()}.wav`);
  try {
    await fs.promises.link(source, lent);
  } catch {
    try {
      await fs.promises.copyFile(source, lent);
    } catch {
      await fs.promises.rm(lent, { force: true }).catch(() => {});
      throw new ApiError('That original is not open here any more.', { status: 404, code: 'original_missing' });
    }
  }
  const { size } = await fs.promises.stat(lent);
  return { path: lent, size };
};

/**
 * When the server starts: uploads cut short are deleted, and every original
 * left is deleted after the grace unless a page still open holds it again
 * (the server restarted under it). Returns how many of each.
 */
export const sweepOriginals = async ({ dir = DIR, using = holds } = {}) => {
  let names = [];
  try {
    names = await fs.promises.readdir(dir);
  } catch {
    return { uploads: 0, originals: 0 };
  }
  let uploads = 0;
  let originals = 0;
  for (const name of names) {
    const id = name.replace(/\.wav$/, '');
    if (name.endsWith('.wav') && originalPath(id, dir)) {
      using.dropLater(id);
      originals++;
    } else if (name.endsWith('.in')) {
      await fs.promises.rm(path.join(dir, name), { force: true }).catch(() => {});
      uploads++;
    }
  }
  return { uploads, originals };
};
