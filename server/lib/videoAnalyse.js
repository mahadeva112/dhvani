import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { ApiError } from '../errors.js';
import { logger } from '../logger.js';
import { cancelledError } from './http.js';
import { ffmpegBinary, mediaReport } from './media.js';
import { pictureFormat } from './arrangeVideo.js';
import { matrixOf } from './colourMatrix.js';
import { readStreams, runWithProgress, shownPicture, workingEncoders } from './smallerVideo.js';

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

/** How many lines the shorter side of a light copy may have. */
export const LIGHT_SIDES = { least: 240, most: 1080 };
/** Bits a second for a copy of this many pixels at this many frames a second: 4 Mbit for 1280×720 at 25. */
export const lightRate = (width, height, fps = 25) => Math.round(Math.max(500_000, 4_000_000 * ((width * height) / (1280 * 720)) * Math.max(1, fps / 30) ** 0.6));
/** A picture with clear parts, from its `-i` report: a copy in H.264 would lose them. Its cover picture may have some. */
export const hasClearParts = (report = '') => {
  const picture = (report.match(/Video:[^\n]*/g) ?? []).find((line) => !line.includes('(attached pic)')) ?? '';
  return /\b(yuva\w*|rgba\w*|bgra\w*|argb|abgr|gbrap\w*|ya\d+\w*|pal8)\b/.test(picture) || /alpha_mode\s*:\s*1/i.test(report);
};

/**
 * How a light copy takes its video's sound along, so that the sound jumps as
 * quickly as the picture: the very same packets, or the same samples in FLAC.
 * Null when it cannot be had unchanged, or there is a choice of sounds.
 */
export const lightSound = (report = '') => {
  const sounds = report.match(/Stream #\d+:\d+[^\n]*: Audio: \w+/g) ?? [];
  if (sounds.length !== 1) return null;
  // More than an MP4 takes.
  if (Number(new RegExp(`${sounds[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^\\n]*?, (\\d+) channels`).exec(report)?.[1]) > 8) return null;
  const codec = /Audio: (\w+)/.exec(sounds[0])[1];
  if (codec === 'aac' || codec === 'mp3') return ['-c:a', 'copy'];
  return /^(pcm_|flac$|alac$)/.test(codec) ? ['-c:a', 'flac', '-strict', '-2'] : null;
};

/** The ffmpeg arguments for a light copy: small, a key frame each quarter of a second so that it jumps and plays backwards without a wait (20 pictures a second back with four clips at one in 12, 28 at one in 6), its sound untouched (`sound`) or left out. */
export const proxyArgs = (input, output, { side, rate, encoder, colour = [], untold = null, sound = null }) => [
  '-hide_banner', '-loglevel', 'error', '-nostats', '-progress', 'pipe:1',
  ...(encoder.name === 'libx264' ? [] : ['-hwaccel', 'auto']),
  // A recording cut out of a longer one may not start at 0, and is played by the times it has.
  '-copyts',
  '-i', input,
  '-map', '0:V:0', ...(sound ? ['-map', '0:a:0', ...sound] : ['-an']), '-sn', '-dn',
  // The shorter side, whichever way round it is shown.
  // ffmpeg 7.1 and later turns a picture that does not say its colours into the ones it is to say: told before (server/lib/colourMatrix.js), it leaves them.
  '-vf', `scale=w='if(gt(iw,ih),-2,${side})':h='if(gt(iw,ih),${side},-2)'${untold ? `:in_color_matrix=${untold}:out_color_matrix=${untold},setparams=colorspace=${untold}` : ''},format=${encoder.pix}`,
  // Every frame at its own time, as the original, and not to the nearest 25th (a screen recorded has few frames, then many): the copy plays on the same clock.
  '-fps_mode', 'passthrough', '-enc_time_base', '-1',
  '-c:v', encoder.name, ...encoder.args(rate).map(String),
  '-g', '6', '-keyint_min', '1', '-bf', '0',
  // A file that does not say its colours is taken by its size, and the copy has another: it says what the original was taken for.
  ...colour,
  '-movflags', '+faststart',
  '-y', output,
];

/** The same for a picture with clear parts, as a WebM that keeps them; without its sound, which such a picture hardly ever has. */
export const clearProxyArgs = (input, output, { side, rate, matrix = null }) => [
  '-hide_banner', '-loglevel', 'error', '-nostats', '-progress', 'pipe:1',
  '-copyts', '-i', input,
  '-map', '0:V:0', '-an', '-sn', '-dn',
  '-vf', `scale=w='if(gt(iw,ih),-2,${side})':h='if(gt(iw,ih),${side},-2)'${matrix ? `:in_color_matrix=${matrix}` : ''}:out_color_matrix=bt709:out_range=tv,format=yuva420p,setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709`,
  '-fps_mode', 'passthrough',
  '-c:v', 'libvpx-vp9', '-auto-alt-ref', '0', '-b:v', String(rate), '-deadline', 'realtime', '-cpu-used', '7', '-row-mt', '1',
  '-g', '6', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
  '-f', 'webm', '-y', output,
];

/**
 * Makes `output` a light copy of `input` to edit with: the same picture, its
 * shorter side `side` lines, its sound as it is where that can be. Exports
 * always read the original.
 * `quiet`: made by itself while the user works, so after everything else on
 * the computer. A picture with clear parts is refused (422), unless the page
 * has nothing else to show of it (`only`): then the copy is a WebM.
 */
export const makeProxyVideo = async (input, output, { side = 720, quiet = false, only = false, signal, onProgress, onEncoder } = {}) => {
  const binary = await ffmpegBinary();
  if (!binary) throw new ApiError('Making a light copy needs ffmpeg.', { status: 503, code: 'ffmpeg_missing' });
  const report = (await mediaReport(input)) || '';
  const streams = readStreams(report);
  if (!streams.videoCodec || !streams.height) throw new ApiError('This file has no picture to make a light copy of.', { status: 422, code: 'no_video' });
  const clear = hasClearParts(report);
  if (clear && !only) throw new ApiError('This picture has clear parts, which a light copy would lose.', { status: 422, code: 'has_alpha' });
  const lines = Math.round(Math.min(side, streams.width, streams.height) / 2) * 2;
  const share = lines / Math.min(streams.width, streams.height);
  const fps = Number(/, ([\d.]+) fps/.exec(report)?.[1]) || 25;
  const rate = lightRate(streams.width * share, streams.height * share, fps);
  const { width, height } = shownPicture(report, streams);
  const source = { width, height };
  if (clear) {
    onEncoder?.('Processor');
    onProgress?.(0);
    await runWithProgress(binary, clearProxyArgs(input, output, { side: lines, rate, matrix: /Video:[^\n]*\byuv/.test(report) ? matrixOf(report, streams.height) : null }), { signal, quiet, onTime: (seconds) => streams.duration > 0 && onProgress?.(Math.min(0.999, seconds / streams.duration)) });
    onProgress?.(1);
    return { encoder: 'Processor', side: lines, sound: false, clear: true, duration: streams.duration, source };
  }
  const said = pictureFormat(report).colour;
  const taken = matrixOf(report, streams.height) === 'bt709' ? 'bt709' : 'smpte170m';
  const colour = said.includes('-colorspace') ? said : ['-colorspace', taken, '-color_primaries', taken, '-color_trc', taken];
  const untold = !said.includes('-colorspace') && taken === 'bt709' ? taken : null;
  const sound = lightSound(report);
  const encoders = await workingEncoders();
  if (encoders.length === 0) throw new ApiError('No video encoder works here.', { status: 503, code: 'no_encoder' });
  let lastError = null;
  let begun = false;
  // A sound that an MP4 will not take after all stops it before the first frame: then the picture alone.
  const tries = [...encoders.map((encoder) => ({ encoder, sound })), ...(sound ? encoders.map((encoder) => ({ encoder, sound: null })) : [])];
  for (const [n, { encoder, sound: along }] of tries.entries()) {
    if (begun && n >= encoders.length) break;
    onEncoder?.(encoder.label);
    onProgress?.(0);
    try {
      await runWithProgress(binary, proxyArgs(input, output, { side: lines, rate, encoder, colour, untold, sound: along }), {
        signal,
        quiet,
        onTime: (seconds) => {
          begun ||= seconds > 1;
          if (streams.duration > 0) onProgress?.(Math.min(0.999, seconds / streams.duration));
        },
      });
      onProgress?.(1);
      return { encoder: encoder.label, side: lines, sound: along !== null, duration: streams.duration, source };
    } catch (err) {
      if (signal?.aborted) throw err;
      lastError = err;
      await fs.promises.rm(output, { force: true }).catch(() => {});
      logger.warn(`${encoder.name} could not make the light copy (${String(err.message).slice(0, 200)}); trying the next encoder.`);
    }
  }
  throw new ApiError(`The light copy could not be made: ${lastError?.message?.slice(0, 300) || 'unknown error'}`, { status: 500, code: 'proxy_failed' });
};
