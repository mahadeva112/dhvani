import { spawn } from 'node:child_process';
import { once } from 'node:events';
import path from 'node:path';
import { ApiError, badRequest } from '../errors.js';
import { logger } from '../logger.js';
import { cancelledError } from './http.js';

/*
 * Motion's effects on the video itself, in the MP4. They are drawn by the
 * page's own engine (services/comp/effects.ts), on the graphics card, which
 * ffmpeg does not have. So a stretch goes there and back while the MP4 is
 * made: ffmpeg reads it as the timeline plays it (its speed, its steadying,
 * its colours brought to normal), the page takes the frames, draws on each and
 * sends them back, and they are written as a file that stands in the
 * stretch's place for all that comes after.
 *
 * Frames are plain RGBA, `width` × `height`, one after another. Nothing is
 * kept in memory on the way but a few of them: each side waits for the other.
 */

const passes = new Map();
const keyOf = (id, name) => `${id}/${name}`;
/** What a stretch is called between here and the page: V1's (m) or a clip's (c), by its number. */
export const EFFECT_NAME = /^[mc]\d{1,5}$/;

/** The most a frame measures on its long side: more is seldom seen and takes long. */
const MOST = 3840;
const even = (n) => Math.max(2, Math.round(n / 2) * 2);
export const passSize = ({ width, height }) => {
  const k = Math.min(1, MOST / Math.max(width, height));
  return { width: even(width * k), height: even(height * k) };
};

/** The colours a file's picture is read by: as it says, else as players take it (a large one is BT.709). Written back the same way, so a picture nothing was drawn on is as it was. */
export const passMatrix = (colour, height) => {
  const said = colour[colour.indexOf('-colorspace') + 1];
  const known = { bt709: 'bt709', bt470bg: 'bt601', smpte170m: 'bt601', bt2020nc: 'bt2020' };
  return (colour.includes('-colorspace') && known[said]) || (height >= 720 ? 'bt709' : 'bt601');
};

export const readArgs = ({ input, filters, width, height, fps, frames, matrix }) => [
  '-hide_banner', '-loglevel', 'error', '-nostats', ...input,
  '-an', '-vf', [...filters, `fps=${fps}`, `scale=${width}:${height}:flags=lanczos:in_color_matrix=${matrix}`, 'format=rgba'].join(','),
  '-frames:v', String(frames), '-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1',
];
/**
 * What comes back, as a near lossless file. One that may be see-through
 * (`clear`) comes twice as tall: its colours above, and how solid each pixel
 * is below, in grey, as no quick codec keeps both.
 *
 * One made of a file that does not say its colours does not say them either:
 * ffmpeg would bring the video round it to what it says, and shift its colours.
 */
export const writeArgs = ({ width, height, fps, matrix, colour = [], clear, output }) => [
  '-hide_banner', '-loglevel', 'error', '-nostats', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${width}x${clear ? height * 2 : height}`, '-r', String(fps), '-i', 'pipe:0',
  '-vf', `scale=out_color_matrix=${matrix}:out_range=tv,format=${clear ? 'yuv444p' : 'yuv420p'}${colour.includes('-colorspace') ? '' : ',setparams=colorspace=unknown'}`, '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '8', '-g', '50', ...colour, '-y', output,
];
/** Filters that make a picture of what `clear` wrote: above, seen through as below says. `name` keeps its labels apart. */
export const clearFilter = (name) =>
  `split=2[${name}c][${name}g];[${name}c]crop=iw:ih/2:0:0[${name}t];[${name}g]crop=iw:ih/2:0:ih/2,format=gbrp,extractplanes=g[${name}m];[${name}t][${name}m]alphamerge`;

const ended = (child, what) =>
  new Promise((resolve, reject) => {
    let stderr = '';
    child.stderr.on('data', (chunk) => {
      stderr = (stderr + chunk).slice(-4000);
    });
    child.on('error', reject);
    child.on('close', (code, killed) => (code === 0 ? resolve() : reject(Object.assign(new Error(`${what}: ${killed ? 'stopped' : stderr.slice(-400) || `code ${code}`}`), { killed: Boolean(killed) }))));
  });

/**
 * One frame that goes before the others: the picture a transition holds still
 * while the stretch plays (services/joins.ts). Clear when there is none to read.
 *
 * It is the frame on screen at `at` seconds, as a player shows it: the last one
 * that has begun. A seek alone gives the next one that begins, and just before
 * a cut that is the shot after it.
 */
export const leadFrame = async (binary, { file, at = null, filters = [], width, height, matrix }) => {
  const size = width * height * 4;
  const read = async (input, first = []) => {
    const child = spawn(binary, readArgs({ input: [...input, '-i', file], filters: [...first, ...filters], width, height, fps: 25, frames: 1, matrix }), { stdio: ['ignore', 'pipe', 'pipe'] });
    const chunks = [];
    child.stdout.on('data', (chunk) => chunks.push(chunk));
    await ended(child, 'The picture beside a transition could not be read').catch((err) => logger.warn(err.message));
    const got = Buffer.concat(chunks);
    return got.length === size ? got : null;
  };
  if (at === null) return (await read([])) ?? Buffer.alloc(size);
  // A short stretch up to it, back to front; a longer one for a video of few frames. (Not `-t`: it counts from the first frame read.)
  for (const back of [0.25, 3]) {
    const from = Math.max(0, at - back);
    const got = await read(['-ss', from.toFixed(4)], [`trim=end=${(at - from + 0.0005).toFixed(4)}`, 'reverse']);
    if (got) return got;
  }
  return (await read(['-ss', at.toFixed(3)])) ?? Buffer.alloc(size);
};

/**
 * One stretch through the page: `announce` tells it which, how big and how
 * many frames. Resolves with the file made of what came back.
 */
export const throughPage = async ({ binary, id, name, dir, input, filters, width, height, fps, frames, at, matrix, colour, clear = false, lead = null, signal, announce }) => {
  if (signal?.aborted) throw cancelledError('ffmpeg');
  const output = path.join(dir, `effects_${name}.mp4`);
  const size = { width, height };
  const first = lead && (await leadFrame(binary, lead));
  if (signal?.aborted) throw cancelledError('ffmpeg');
  const writer = spawn(binary, writeArgs({ ...size, fps, matrix, colour, clear, output }), { stdio: ['pipe', 'ignore', 'pipe'] });
  const made = ended(writer, 'The effects could not be written');
  // Closed early, the next write says so: `made` has the reason.
  writer.stdin.on('error', () => {});
  const pass = { closed: new Promise((resolve) => writer.once('close', resolve)), bytes: 0, want: frames * width * height * 4 * (clear ? 2 : 1), writer, reader: null, busy: false, first, read: () => spawn(binary, readArgs({ input, filters, ...size, fps, frames, matrix }), { stdio: ['ignore', 'pipe', 'pipe'] }) };
  passes.set(keyOf(id, name), pass);
  const stop = () => {
    pass.reader?.kill('SIGKILL');
    writer.kill('SIGKILL');
  };
  signal?.addEventListener('abort', stop, { once: true });
  try {
    announce({ name, ...size, fps, frames, at, clear, ...(lead && { lead: { width: lead.width, height: lead.height } }) });
    await made;
    if (signal?.aborted) throw cancelledError('ffmpeg');
    return output;
  } catch (err) {
    if (signal?.aborted) throw cancelledError('ffmpeg');
    throw err;
  } finally {
    signal?.removeEventListener('abort', stop);
    passes.delete(keyOf(id, name));
    pass.reader?.kill('SIGKILL');
  }
};

const passOf = (id, name) => {
  const pass = passes.get(keyOf(id, name));
  if (!pass) throw new ApiError('That part of the export is over.', { status: 404, code: 'effects_over' });
  return pass;
};

/** The frames, to the page. */
export const sendFrames = (id, name, res) => {
  const pass = passOf(id, name);
  if (pass.reader) throw badRequest('Those frames are being read already.');
  const reader = (pass.reader = pass.read());
  // The page's read breaks off then, and it stops the export.
  ended(reader, 'The video could not be read for its effects').catch((err) => {
    if (!err.killed) logger.warn(err.message);
    res.destroy();
  });
  res.on('close', () => reader.exitCode === null && reader.kill('SIGKILL'));
  res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store, no-transform' });
  if (pass.first) res.write(pass.first);
  reader.stdout.pipe(res);
};

/** Some frames drawn on, from the page, in order; after the last the file is finished. */
export const takeFrames = async (id, name, req) => {
  const pass = passOf(id, name);
  if (pass.busy) throw badRequest('Frames come one batch after another.');
  pass.busy = true;
  try {
    for await (const chunk of req) {
      pass.bytes += chunk.length;
      if (pass.bytes > pass.want) {
        pass.writer.kill('SIGKILL');
        throw badRequest('More frames came back than went out.');
      }
      if (!pass.writer.stdin.write(chunk)) await Promise.race([once(pass.writer.stdin, 'drain'), pass.closed]);
    }
    const done = pass.bytes === pass.want;
    if (done) pass.writer.stdin.end();
    return { done };
  } finally {
    pass.busy = false;
  }
};
