/*
 * An empty video (one colour, silent) for a project that starts from nothing:
 * AI apps make animations with no footage under them, and every project in
 * Dhvani stands on a video.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { ffmpegBinary } from './media.js';

/** The picture's size by its shape, 1080 on the short side. */
export const SHAPES = { '16:9': [1920, 1080], '9:16': [1080, 1920], '1:1': [1080, 1080], '4:5': [1080, 1350] };
export const MOST_SECONDS = 600;
/** This much is encoded and then repeated without encoding again, so ten minutes are ready in seconds. */
const PIECE_SECONDS = 5;

const refuse = (message, status = 400, code = 'blank_video') => Object.assign(new Error(message), { status, code });
const within = (value, least, most, fallback, name) => {
  if (value === undefined || value === null) return fallback;
  const n = Number(value);
  if (!Number.isFinite(n) || n < least || n > most) throw refuse(`${name} is from ${least} to ${most}; got ${value}.`);
  return n;
};

/** What is to be made of what was asked, or an error that says what to give. */
export const blankPlan = ({ shape, width, height, seconds, fps, color, name } = {}) => {
  if (shape !== undefined && !Object.hasOwn(SHAPES, shape)) throw refuse(`No shape ${shape}; there are: ${Object.keys(SHAPES).join(', ')}. Or give width and height.`);
  if ((width === undefined) !== (height === undefined)) throw refuse('Give width and height together, or a shape.');
  const [w, h] = SHAPES[shape ?? '16:9'];
  // H.264 takes only even sizes.
  const even = (n) => Math.round(n / 2) * 2;
  if (color !== undefined && !/^#[0-9a-f]{6}$/i.test(String(color))) throw refuse(`color is "#rrggbb"; got ${color}.`);
  return {
    width: even(within(width, 128, 3840, w, 'width')),
    height: even(within(height, 128, 3840, h, 'height')),
    seconds: within(seconds, 1, MOST_SECONDS, 10, 'seconds'),
    fps: within(fps, 12, 60, 30, 'fps'),
    color: String(color ?? '#000000').toLowerCase(),
    // Its file's name is the project's name.
    name: String(name ?? '').normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '').slice(0, 60).trim() || 'Animation',
  };
};

const ffmpeg = async (args) => {
  const binary = await ffmpegBinary();
  if (!binary) throw refuse('An empty project needs ffmpeg, and there is none here. Run npm install again, or install ffmpeg.', 503);
  await new Promise((resolve, reject) => {
    const child = spawn(binary, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: ['ignore', 'ignore', 'pipe'] });
    let said = '';
    child.stderr.on('data', (part) => (said = (said + part).slice(-600)));
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(refuse(`The empty video could not be made: ${said.trim() || `ffmpeg ended with ${code}`}`, 500))));
  });
};

/** Makes it. `is` says what was made; `remove` takes the file away again. */
export const makeBlankVideo = async (asked) => {
  const is = blankPlan(asked);
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'dhvani-blank-'));
  const remove = () => fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
  try {
    const piece = path.join(dir, '.piece.mp4');
    const file = path.join(dir, `${is.name}.mp4`);
    const source = `color=c=0x${is.color.slice(1)}:s=${is.width}x${is.height}:r=${is.fps}:d=${PIECE_SECONDS}`;
    await ffmpeg(['-f', 'lavfi', '-i', source, '-c:v', 'libx264', '-preset', 'ultrafast', '-bf', '0', '-g', String(Math.round(is.fps)), '-pix_fmt', 'yuv420p', piece]);
    await ffmpeg([
      '-stream_loop', '-1', '-i', piece, '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo',
      '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-t', String(is.seconds), '-movflags', '+faststart', file,
    ]);
    return { file, is, remove };
  } catch (err) {
    await remove();
    throw err;
  }
};
