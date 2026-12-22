import { spawn } from 'node:child_process';
import { ApiError } from '../errors.js';
import { cancelledError } from './http.js';
import { ffmpegBinary } from './media.js';

/** Loudness steps a second (services/soundSync.ts OUTLINE_RATE). */
export const OUTLINE_RATE = 200;
const RATE = 8000;
const STEP = RATE / OUTLINE_RATE;

/** A file's sound as its loudness, one byte (dB above −100, up to 100) for every 5 ms; null without sound. Read as it decodes: any length. */
export const soundOutline = async (input, { signal } = {}) => {
  const binary = await ffmpegBinary();
  if (!binary) throw new ApiError('Syncing by sound needs ffmpeg.', { status: 503, code: 'ffmpeg_missing' });
  return new Promise((resolve, reject) => {
    const child = spawn(binary, ['-hide_banner', '-loglevel', 'error', '-i', input, '-map', '0:a:0?', '-vn', '-ac', '1', '-af', `aresample=${RATE}:async=1:first_pts=0`, '-f', 'f32le', 'pipe:1'], { windowsHide: true });
    const stop = () => child.kill('SIGKILL');
    signal?.addEventListener('abort', stop, { once: true });
    const out = [];
    let sum = 0;
    let count = 0;
    let rest = Buffer.alloc(0);
    child.stdout.on('data', (chunk) => {
      const data = rest.length ? Buffer.concat([rest, chunk]) : chunk;
      const whole = data.length - (data.length % 4);
      for (let i = 0; i < whole; i += 4) {
        const v = data.readFloatLE(i);
        sum += v * v;
        if (++count === STEP) {
          out.push(Math.round(Math.min(100, Math.max(0, 100 + 10 * Math.log10(sum / STEP + 1e-10)))));
          sum = 0;
          count = 0;
        }
      }
      rest = data.subarray(whole);
    });
    child.stderr.resume();
    child.on('error', reject);
    child.on('close', () => {
      signal?.removeEventListener('abort', stop);
      if (signal?.aborted) reject(cancelledError());
      else resolve(out.length ? Buffer.from(out) : null);
    });
  });
};
