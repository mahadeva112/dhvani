import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { ApiError } from '../errors.js';
import { logger } from '../logger.js';
import { cancelledError } from './http.js';
import { ffmpegBinary, mediaReport } from './media.js';
import { readStreams, runWithProgress } from './smallerVideo.js';

/*
 * Story (Video edit › AI tools): what is in the raw footage, before any AI
 * looks at it. One pass over the file, as tiny grey pictures ten times a
 * second, tells where the shots change, how light each is and how much the
 * camera shakes; then one still is taken of each stretch for the AI (and the
 * user) to see. The file is only read, and nothing here leaves the computer.
 */

/** The grey pictures the pass reads: small enough to go through hours, big enough to see the camera move. */
export const GREY = { width: 96, height: 54, fps: 10 };
/** A shot shorter than this is a flash. */
export const MIN_SHOT = 0.6;
/** Two cuts closer than this are one: a camera's flash, a whip. Farther apart, what is between them is a shot too short to use, kept off the one after it. */
const FLASH = 0.3;
/** A stretch the AI judges by one still is never made shorter than this; long footage gets longer ones. */
const LOOK_SECONDS = 8;
/** Stills taken at once: each is its own ffmpeg that seeks to its moment. */
const AT_ONCE = 4;

const ms = (v) => Math.round(v * 1000) / 1000;

/** How far the picture moved between two grey frames, in pixels, to a part of one: the camera's own move. */
export const shiftBetween = (a, b, { width: w, height: h } = GREY, reach = 4) => {
  const sad = (dx, dy) => {
    let sum = 0;
    let n = 0;
    for (let y = reach; y < h - reach; y += 3) {
      const row = y * w;
      const other = (y + dy) * w + dx;
      for (let x = reach; x < w - reach; x += 3) {
        sum += Math.abs(a[row + x] - b[other + x]);
        n++;
      }
    }
    return sum / n;
  };
  let best = { dx: 0, dy: 0, at: sad(0, 0) };
  let worst = best.at;
  for (let dy = -reach; dy <= reach; dy++)
    for (let dx = -reach; dx <= reach; dx++) {
      if (dx === 0 && dy === 0) continue;
      const at = sad(dx, dy);
      worst = Math.max(worst, at);
      // Not moved, unless it clearly was: a flat picture fits everywhere.
      if (at < best.at - 0.02) best = { dx, dy, at };
    }
  // A sky or a wall looks the same wherever it is laid: nothing to tell a move by.
  if (worst - best.at < 4) return { dx: 0, dy: 0 };
  // Between whole pixels: the lowest point of the curve through its neighbours.
  const between = (left, right) => {
    const curve = left - 2 * best.at + right;
    return curve > 0.05 ? Math.max(-0.5, Math.min(0.5, (left - right) / (2 * curve))) : 0;
  };
  const inside = (v) => Math.abs(v) < reach;
  return {
    dx: best.dx + (inside(best.dx) ? between(sad(best.dx - 1, best.dy), sad(best.dx + 1, best.dy)) : 0),
    dy: best.dy + (inside(best.dy) ? between(sad(best.dx, best.dy - 1), sad(best.dx, best.dy + 1)) : 0),
  };
};

/** Takes the grey frames as they come and keeps only numbers of each. */
export const createMeasure = (size = GREY) => {
  const bytes = size.width * size.height;
  let last = null;
  const frames = [];
  return {
    frames,
    push(frame) {
      let sum = 0;
      for (let i = 0; i < bytes; i++) sum += frame[i];
      const light = sum / bytes;
      let change = 0;
      let move = { dx: 0, dy: 0 };
      if (last) {
        for (let i = 0; i < bytes; i++) change += Math.abs(frame[i] - last[i]);
        change /= bytes;
        // A cut is no camera move, and nothing is seen to move in the dark.
        if (change > 0.3 && change < 30 && light > 8) move = shiftBetween(last, frame, size);
      }
      frames.push({ light, change, dx: move.dx, dy: move.dy });
      last = Uint8Array.from(frame.subarray(0, bytes));
    },
  };
};

/**
 * Where the shots change: a jump in the picture that stands out from what
 * was going on round it, so a fast pan is not cut and a real cut in one is.
 */
export const cutsIn = (frames, fps = GREY.fps) => {
  const cuts = [];
  for (let i = 1; i < frames.length; i++) {
    const d = frames[i].change;
    if (d < 14) continue;
    let around = 0;
    for (let k = Math.max(1, i - 4); k <= Math.min(frames.length - 1, i + 4); k++) if (k !== i) around = Math.max(around, frames[k].change);
    if (d < 1.8 * around && d < 55) continue;
    const at = i / fps;
    if (at < MIN_SHOT || frames.length / fps - at < MIN_SHOT || (cuts.length && at - cuts[cuts.length - 1] < FLASH)) continue;
    cuts.push(at);
  }
  return cuts;
};

/** How light a stretch is (0 black to 100 white) and how much its camera shakes (% of the width a frame, 0 on a stand; a smooth pan is 0 too). */
export const stretchOf = (frames, from, to, fps = GREY.fps, size = GREY) => {
  const part = frames.slice(Math.max(0, Math.ceil(from * fps)), Math.max(1, Math.floor(to * fps)));
  if (!part.length) return { light: 0, shake: 0 };
  const light = part.reduce((n, f) => n + f.light, 0) / part.length;
  let jolt = 0;
  for (let i = 2; i < part.length; i++) jolt += Math.hypot(part[i].dx - part[i - 1].dx, part[i].dy - part[i - 1].dy);
  return { light: Math.round((light / 255) * 100), shake: Math.round((jolt / Math.max(1, part.length - 2) / size.width) * 1000) / 10 };
};

/**
 * The shots as stretches to look at, at most `max`: a long take in several,
 * so each still stands for what is round it. Only a flash is left out.
 */
export const looksIn = (cuts, duration, max) => {
  const edges = [0, ...cuts.filter((t) => t > 0 && t < duration), duration];
  const shots = edges.slice(1).map((end, i) => ({ from: edges[i], to: end })).filter((s) => s.to - s.from >= MIN_SHOT);
  const pieces = (long) => shots.flatMap((s) => {
    const n = Math.max(1, Math.round((s.to - s.from) / long));
    const each = (s.to - s.from) / n;
    return Array.from({ length: n }, (_, i) => ({ from: ms(s.from + i * each), to: ms(i === n - 1 ? s.to : s.from + (i + 1) * each) }));
  });
  let long = LOOK_SECONDS;
  let list = pieces(long);
  while (list.length > max && long < duration) list = pieces((long *= 1.25));
  // More real shots than there is room for: the longest ones, in their order.
  if (list.length > max) list = [...list].sort((a, b) => b.to - b.from - (a.to - a.from)).slice(0, max).sort((a, b) => a.from - b.from);
  return list;
};

export const greyArgs = (input, size = GREY) => [
  '-hide_banner', '-nostats', '-loglevel', 'error',
  '-i', input,
  '-map', '0:v:0', '-an', '-sn', '-dn',
  '-vf', `fps=${size.fps},scale=${size.width}:${size.height}:flags=fast_bilinear,format=gray`,
  '-f', 'rawvideo', 'pipe:1',
];

export const stillArgs = (input, at, output) => [
  '-hide_banner', '-nostats', '-loglevel', 'error',
  '-ss', at.toFixed(3), '-i', input,
  '-map', '0:v:0', '-frames:v', '1',
  '-vf', 'scale=320:320:force_original_aspect_ratio=decrease:flags=bicubic,format=yuvj420p', '-q:v', '5',
  '-y', output,
];

const measureFile = (binary, input, duration, { signal, onProgress }) =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(cancelledError('ffmpeg'));
    const child = spawn(binary, greyArgs(input));
    const onAbort = () => child.kill('SIGKILL');
    signal?.addEventListener('abort', onAbort, { once: true });
    const bytes = GREY.width * GREY.height;
    const measure = createMeasure();
    let held = Buffer.alloc(0);
    let tail = '';
    child.stdout.on('data', (chunk) => {
      held = held.length ? Buffer.concat([held, chunk]) : chunk;
      let at = 0;
      for (; at + bytes <= held.length; at += bytes) measure.push(held.subarray(at, at + bytes));
      held = Buffer.from(held.subarray(at));
      if (duration > 0) onProgress?.(Math.min(0.999, measure.frames.length / GREY.fps / duration));
    });
    child.stderr.on('data', (chunk) => {
      tail = (tail + chunk.toString()).slice(-2000);
    });
    child.on('error', reject);
    child.on('close', (code) => {
      signal?.removeEventListener('abort', onAbort);
      if (signal?.aborted) return reject(cancelledError('ffmpeg'));
      // A file cut short still gives what came before its end.
      if (code === 0 || measure.frames.length > 10) resolve(measure.frames);
      else reject(new ApiError(`This video could not be read: ${tail.slice(-300).trim() || `ffmpeg stopped (${code})`}`, { status: 422, code: 'footage_unreadable' }));
    });
  });

/**
 * The footage at `input`, as stretches with a still of each (JPEG, base64):
 * `{ duration, width, height, sound, looks: [{ from, to, light, shake, still }] }`.
 */
export const seeFootage = async (input, dir, { max = 24, signal, onProgress } = {}) => {
  const binary = await ffmpegBinary();
  if (!binary) throw new ApiError('Looking at the footage needs ffmpeg.', { status: 503, code: 'ffmpeg_missing' });
  const streams = readStreams((await mediaReport(input)) || '');
  if (!streams.videoCodec) throw new ApiError('This file has no picture.', { status: 422, code: 'no_video' });
  const frames = await measureFile(binary, input, streams.duration || 0, { signal, onProgress: (share) => onProgress?.(share * 0.85) });
  const duration = streams.duration || frames.length / GREY.fps;
  const spans = looksIn(cutsIn(frames), Math.min(duration, frames.length / GREY.fps), max);
  const looks = new Array(spans.length);
  let next = 0;
  let done = 0;
  await Promise.all(
    Array.from({ length: Math.min(AT_ONCE, spans.length) }, async () => {
      for (let n = next++; n < spans.length; n = next++) {
        const { from, to } = spans[n];
        const file = path.join(dir, `still-${n}.jpg`);
        // A still that cannot be taken leaves its stretch out, not the whole file.
        const taken = await runWithProgress(binary, stillArgs(input, (from + to) / 2, file), { signal }).then(() => fs.promises.readFile(file)).catch((err) => {
          if (signal?.aborted) throw err;
          return null;
        });
        if (taken?.length) looks[n] = { from, to, ...stretchOf(frames, from, to), still: taken.toString('base64') };
        onProgress?.(0.85 + (0.15 * ++done) / spans.length);
      }
    })
  );
  const seen = looks.filter(Boolean);
  logger.info(`Story: ${seen.length} stretch(es) seen in ${duration.toFixed(1)} s of footage.`);
  return { duration: ms(duration), width: streams.width, height: streams.height, sound: Boolean(streams.audioCodec), looks: seen };
};
