import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { ApiError } from '../errors.js';
import { logger } from '../logger.js';
import { cancelledError } from './http.js';
import { ffmpegBinary, mediaReport } from './media.js';
import { readStreams, runWithProgress, workingEncoders } from './smallerVideo.js';

/*
 * Video edit's auto tools on the server: where the shots change in a video
 * (Scene detect), and a light copy of a big video to edit with (Proxy).
 * The user's file is only read; both work on an upload in the temp folder.
 */

/** How sure ffmpeg must be that the picture changed, by the window's Few / Normal / Many. */
export const SCENE_THRESHOLDS = { few: 0.45, normal: 0.32, many: 0.2 };

/** A shot shorter than this is a flash, not a shot: its change is dropped. */
export const MIN_SHOT_SECONDS = 0.6;

/** The frame times in ffmpeg showinfo lines ("… pts_time:12.345 …"). */
export const showinfoTimes = (text = '') => {
  const times = [];
  for (const m of String(text).matchAll(/\[Parsed_showinfo[^\]]*\][^\n]*?pts_time:\s*(-?\d+(?:\.\d+)?)/g)) {
    const t = Number(m[1]);
    if (Number.isFinite(t)) times.push(t);
  }
  return times;
};

/**
 * Shot changes cleaned for the timeline: in order, rounded to the ms, none
 * in the first or last `minShot` of the video, and none closer than
 * `minShot` to the one before (the first of a burst is kept: a flash or a
 * dissolve fires several frames in a row).
 */
export const cleanSceneCuts = (times, duration, minShot = MIN_SHOT_SECONDS) => {
  const sorted = [...times].filter((t) => Number.isFinite(t)).sort((a, b) => a - b);
  const kept = [];
  for (const t of sorted) {
    if (t < minShot) continue;
    if (duration > 0 && t > duration - minShot) continue;
    if (kept.length > 0 && t - kept[kept.length - 1] < minShot) continue;
    kept.push(Math.round(t * 1000) / 1000);
  }
  return kept;
};

/** The ffmpeg arguments that print each frame where the picture changes more than `threshold`. */
export const sceneArgs = (input, threshold) => [
  '-hide_banner', '-nostats', '-loglevel', 'info',
  '-progress', 'pipe:1',
  '-i', input,
  '-map', '0:v:0', '-an', '-sn', '-dn',
  // Small first: the change score reads the whole picture, and 192 px wide is plenty for it and far quicker.
  '-vf', `scale=192:-2:flags=fast_bilinear,select='gt(scene,${threshold})',showinfo`,
  '-f', 'null', '-',
];

/**
 * Where the shots change in the video at `input`: seconds from its start.
 * `onProgress` hears the share read (0..1).
 */
export const findScenes = async (input, { threshold = SCENE_THRESHOLDS.normal, signal, onProgress } = {}) => {
  const binary = await ffmpegBinary();
  if (!binary) throw new ApiError('Finding shots needs ffmpeg.', { status: 503, code: 'ffmpeg_missing' });
  const streams = readStreams((await mediaReport(input)) || '');
  if (!streams.videoCodec) throw new ApiError('This file has no picture to find shots in.', { status: 422, code: 'no_video' });
  const duration = streams.duration || 0;
  const level = Math.min(0.9, Math.max(0.05, Number(threshold) || SCENE_THRESHOLDS.normal));
  const text = await new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(cancelledError('ffmpeg'));
    const child = spawn(binary, sceneArgs(input, level));
    const onAbort = () => child.kill('SIGKILL');
    signal?.addEventListener('abort', onAbort, { once: true });
    let found = '';
    let tail = '';
    let pendingErr = '';
    let pendingOut = '';
    child.stderr.on('data', (chunk) => {
      pendingErr += chunk.toString();
      const lines = pendingErr.split('\n');
      pendingErr = lines.pop();
      for (const line of lines) {
        if (line.includes('Parsed_showinfo') && line.includes('pts_time:')) found += `${line}\n`;
        else tail = (tail + line + '\n').slice(-4000);
      }
    });
    child.stdout.on('data', (chunk) => {
      pendingOut += chunk.toString();
      const lines = pendingOut.split('\n');
      pendingOut = lines.pop();
      for (const line of lines) {
        const m = /^out_time_us=(\d+)/.exec(line.trim());
        if (m && duration > 0) onProgress?.(Math.min(0.999, Number(m[1]) / 1e6 / duration));
      }
    });
    child.on('error', reject);
    child.on('close', (code) => {
      signal?.removeEventListener('abort', onAbort);
      if (signal?.aborted) return reject(cancelledError('ffmpeg'));
      if (pendingErr.includes('Parsed_showinfo')) found += pendingErr;
      if (code === 0) resolve(found);
      else reject(new ApiError(`Finding shots failed: ${tail.slice(-400)}`, { status: 500, code: 'scenes_failed' }));
    });
  });
  onProgress?.(1);
  const cuts = cleanSceneCuts(showinfoTimes(text), duration);
  logger.info(`Scene detect: ${cuts.length} shot change(s) at ${level} in ${duration.toFixed(1)} s.`);
  return { cuts, duration };
};

/** The heights a proxy can be made at. */
export const PROXY_HEIGHTS = [720, 540, 360];
const PROXY_BITRATE = { 720: 2_500_000, 540: 1_500_000, 360: 800_000 };

/** The ffmpeg arguments for a proxy: picture only, small, a keyframe every half second so seeking is quick. */
export const proxyArgs = (input, output, height, encoder) => [
  '-hide_banner', '-loglevel', 'error', '-nostats', '-progress', 'pipe:1',
  ...(encoder.name==='libx264'?[]:['-hwaccel','auto']),
  '-i', input,
  '-map', '0:v:0', '-an', '-sn', '-dn',
  '-vf', `scale=-2:${height},format=${encoder.pix}`,
  // Every frame at its own time, as the original: the proxy plays on the same clock.
  '-fps_mode', 'passthrough',
  '-c:v', encoder.name, ...encoder.args(PROXY_BITRATE[height]).map(String),
  '-g', '12', '-keyint_min', '1',
  '-movflags', '+faststart',
  '-y', output,
];

/**
 * Makes `output` a proxy of `input`: the same picture, `height` lines,
 * no sound. Only for editing; exports always read the original. Refuses
 * (422) a video that is no bigger than the proxy would be.
 */
export const makeProxyVideo = async (input, output, { height = 540, signal, onProgress, onEncoder } = {}) => {
  if (!PROXY_HEIGHTS.includes(height)) throw new ApiError('Pick 720p, 540p or 360p.', { status: 400, code: 'bad_height' });
  const binary = await ffmpegBinary();
  if (!binary) throw new ApiError('Making a proxy needs ffmpeg.', { status: 503, code: 'ffmpeg_missing' });
  const streams = readStreams((await mediaReport(input)) || '');
  if (!streams.videoCodec || !streams.height) throw new ApiError('This file has no picture to make a proxy of.', { status: 422, code: 'no_video' });
  if (streams.height <= height) {
    throw new ApiError(`This video is ${streams.height}p already: a ${height}p proxy would not be lighter.`, { status: 422, code: 'already_small' });
  }
  const encoders = await workingEncoders();
  if (encoders.length === 0) throw new ApiError('No video encoder works here.', { status: 503, code: 'no_encoder' });
  let lastError = null;
  for (const encoder of encoders) {
    onEncoder?.(encoder.label);
    onProgress?.(0);
    try {
      await runWithProgress(binary, proxyArgs(input, output, height, encoder), {
        signal,
        onTime: (seconds) => {
          if (streams.duration > 0) onProgress?.(Math.min(0.999, seconds / streams.duration));
        },
      });
      onProgress?.(1);
      return {
        encoder: encoder.label,
        height,
        width: Math.round(((streams.width / streams.height) * height) / 2) * 2,
        duration: streams.duration,
        source: { width: streams.width, height: streams.height },
      };
    } catch (err) {
      if (signal?.aborted) throw err;
      lastError = err;
      await fs.promises.rm(output, { force: true }).catch(() => {});
      logger.warn(`${encoder.name} could not make the proxy (${String(err.message).slice(0, 200)}); trying the next encoder.`);
    }
  }
  throw new ApiError(`The proxy could not be made: ${lastError?.message?.slice(0, 300) || 'unknown error'}`, { status: 500, code: 'proxy_failed' });
};
