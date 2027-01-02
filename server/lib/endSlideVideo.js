import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { logger } from '../logger.js';
import { leaves709, matrixOf, SAYS_709, tellsMatrix, to709 } from './colourMatrix.js';
import { LOOK_BACK, LOOK_HEIGHT, LOOK_WIDTH, findEndSlide } from './endSlideFind.js';
import { lengthForAll, planEndSlide, slideFor } from './endSlidePlan.js';
import { readEndSlides, slidePath } from './endSlides.js';
import { ffmpegBinary, mediaReport } from './media.js';
import { exportEncoderArgs, isHdr } from './videoExport.js';
import { readStreams, runWithProgress, workingEncoders } from './smallerVideo.js';

/*
 * The user's end slide in an MP4 made with no window open (Dub many, a dub an
 * AI app asked for): the original's ending found with ffmpeg, and the slide
 * over it, as Video edit puts it there (services/endSlide.ts).
 *
 * The picture is made again for it, where the plain MP4 only copies it: one at
 * a time on this computer, however many dubs are ready, and it can be stopped.
 */

const FPS = 25;
const num = (value, digits = 3) => String(Number(value.toFixed(digits)));

/**
 * How the video ends (endSlideFind.js): its last seconds as small grey pictures, read at once. Its last picture is there
 * to the end: a file can have one frame for a whole slide, or a sound that runs on.
 */
export const findEndingIn = async (video, { duration, speech = [] }) => {
  const binary = await ffmpegBinary();
  const from = Math.max(0, duration - LOOK_BACK - 1);
  const raw = await new Promise((resolve, reject) => {
    const child = spawn(binary, ['-v', 'error', '-ss', num(from), '-i', video, '-an', '-sn', '-dn', '-vf', `fps=${FPS},scale=${LOOK_WIDTH}:${LOOK_HEIGHT}:flags=area,format=gray,tpad=stop_mode=clone:stop=-1`, '-t', num(duration - from), '-f', 'rawvideo', '-'], { windowsHide: true });
    const parts = [];
    child.stdout.on('data', (part) => parts.push(part));
    child.stderr.resume();
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve(Buffer.concat(parts)) : reject(new Error(`ffmpeg exited ${code}`))));
  });
  const size = LOOK_WIDTH * LOOK_HEIGHT;
  const count = Math.floor(raw.length / size);
  if (count < FPS) return { kind: 'none', start: null, end: null, fade: 0, black: false, out: 0 };
  return findEndSlide({
    duration: Math.min(duration, from + count / FPS),
    speech,
    look: async (t) => {
      const n = Math.min(count - 1, Math.max(0, Math.round((t - from) * FPS)));
      return raw.subarray(n * size, (n + 1) * size);
    },
  });
};

/**
 * The filters that lay the slide (input 2) at `plan` over the video (input 0), `[v]` out. What the original shows from
 * there on is gone: black, or the talk's last picture held, is under the slide while it waits or comes up.
 */
export const slideGraph = ({ plan, ending, width, height, fps, duration, kind, fills, matrix, slideMatrix = null, fit = [], told }) => {
  const held = ending && plan.under && !plan.under.black;
  const from = held ? plan.under.start : ending ? ending.start : duration;
  const stays = Math.max(0.04, plan.end - from);
  const base = [
    ...(ending ? [`trim=end=${num(from)}`] : []),
    ...fit,
    held ? `tpad=stop_mode=clone:stop_duration=${num(stays)}` : `tpad=stop_mode=add:color=black:stop_duration=${num(stays)}`,
    ...(matrix === 'bt709' ? [`format=yuv420p,${SAYS_709}`] : [...to709(matrix), leaves709('yuv420p', told)]),
  ].join(',');
  const whole = `scale=${width}:${height}:force_original_aspect_ratio=`;
  const lies = fills
    ? `${whole}increase,crop=${width}:${height}`
    : `split[a][b];[a]${whole}increase,crop=${width}:${height},gblur=sigma=${Math.round(Math.min(width, height) / 14)},colorchannelmixer=rr=0.55:gg=0.55:bb=0.55[back];[b]${whole}decrease[front];[back][front]overlay=(W-w)/2:(H-h)/2:format=gbrp`;
  const moves = kind === 'video' ? [`setpts=(PTS-STARTPTS)/${num(plan.pace, 6)}`, `fps=${fps}`, `tpad=stop_mode=clone:stop_duration=${num(plan.held + 1)}`] : [`fps=${fps}`];
  const slide = [
    ...moves,
    `trim=duration=${num(plan.length + 0.5)}`,
    'setsar=1',
    // A video's own colours told: with nothing said in the file, ffmpeg before 7 takes an HD one for an SD one.
    ...(slideMatrix ? [`scale=in_color_matrix=${slideMatrix}`] : []),
    'format=gbrap',
  ].join(',');
  const shown = [leaves709('yuva420p', told), ...(plan.fade > 0 ? [`fade=t=in:st=0:d=${num(plan.fade)}:alpha=1`] : []), `setpts=PTS-STARTPTS+${num(plan.start)}/TB`].join(',');
  return [`[0:v]${base}[base]`, `[2:v]${slide},${lies}[lies]`, `[lies]${shown}[slide]`, `[base][slide]overlay=0:0:eof_action=pass:format=yuv420,${SAYS_709}[v]`].join(';');
};

/** How the video is seen: turned by its file (a phone's), and with its points made square. `odd` or not square, it is fitted first. */
export const seenSize = (report) => {
  const streams = readStreams(report);
  const sar = /\bSAR (\d+):(\d+)/.exec(report);
  const wide = sar && Number(sar[1]) > 0 && Number(sar[2]) > 0 ? Number(sar[1]) / Number(sar[2]) : 1;
  const turned = /rotation of -?(90|270)/.test(report);
  const [w, h] = turned ? [streams.height, streams.width] : [streams.width, streams.height];
  const even = (v) => Math.round(v) - (Math.round(v) % 2);
  const width = even(w * (turned ? 1 / wide : wide));
  const height = even(h);
  const square = Math.abs(wide - 1) < 0.002;
  return { width, height, fit: !square ? [`scale=${width}:${height}`, 'setsar=1'] : width !== w || height !== h ? [`crop=${width}:${height}:0:0`] : [] };
};

let line = Promise.resolve();
/** One after another: two at once take as long, and twice the memory. Stopped before its turn, it is not begun. */
const inTurn = (work, signal) => {
  if (signal?.aborted) return Promise.reject(signal.reason);
  let begun = false;
  const mine = line.then(() => {
    signal?.throwIfAborted();
    begun = true;
    return work();
  });
  line = mine.catch(() => {});
  if (!signal) return mine;
  // Waiting, it says so at once; begun, once ffmpeg has let go of its files.
  return new Promise((done, no) => {
    const stop = () => !begun && no(signal.reason);
    signal.addEventListener('abort', stop, { once: true });
    mine.then(done, no).finally(() => signal.removeEventListener('abort', stop));
  });
};

/** The video with the dub as its sound and the slide over its ending, as MP4. `onProgress`: the share made. */
export const muxWithSlide = (job, { signal, onProgress } = {}) => inTurn(() => muxNow(job, { signal, onProgress }), signal);
const muxNow = async ({ video, audio, out, slide, plan, ending }, { signal, onProgress }) => {
  // What is there already is never written over, nor cleared away after a run that failed.
  if (fs.existsSync(out)) throw new Error(`${out} is there already`);
  const binary = await ffmpegBinary();
  const report = (await mediaReport(video)) || '';
  const streams = readStreams(report);
  if (!streams.width || !streams.duration) throw new Error('the video could not be read');
  const fps = /(\d+(?:\.\d+)?) fps/.exec(report)?.[1] ?? '25';
  const size = seenSize(report);
  const ownReport = slide.file.kind === 'video' ? (await mediaReport(slide.path)) || '' : '';
  const graph = slideGraph({
    plan, ending, ...size, fps, duration: streams.duration, kind: slide.file.kind, fills: slide.fills,
    matrix: matrixOf(report, streams.height), slideMatrix: ownReport && matrixOf(ownReport, readStreams(ownReport).height), told: await tellsMatrix(binary),
  });
  const { size: bytes } = await fs.promises.stat(video);
  // As good as it came: a little over the source's own rate, for having been made again.
  const rate = Math.round(Math.min(80e6, Math.max(2.5e6, ((bytes * 8) / streams.duration) * 1.25)));
  const encoders = await workingEncoders();
  let last = null;
  for (const encoder of encoders) {
    try {
      await runWithProgress(binary, [
        '-hide_banner', '-loglevel', 'error', '-nostats', '-progress', 'pipe:1', '-n',
        '-i', video, '-i', audio,
        ...(slide.file.kind === 'image' ? ['-loop', '1', '-framerate', fps] : []), '-i', slide.path,
        '-filter_complex', graph,
        '-map', '[v]', '-map', '1:a:0', '-af', 'apad', '-t', num(plan.end),
        '-c:v', encoder.name, ...exportEncoderArgs(encoder, rate, 'high'), '-pix_fmt', encoder.pix,
        '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', out,
      ], { signal, onTime: (t) => onProgress?.(Math.min(1, t / plan.end)) });
      return;
    } catch (err) {
      last = err;
      await fs.promises.rm(out, { force: true });
      signal?.throwIfAborted();
    }
  }
  throw last ?? new Error('there is no video encoder here');
};

/** What a dub whose MP4 was to have the user's slide and has not is told. */
export const noSlideNote = (why) => ({
  moving: 'The original ends with a moving picture, so your end slide was not put over it. Open the dub to put it on.',
  said: 'The original is talked over to its end, so your end slide was not put there by itself. Open the dub to put it on.',
  hdr: 'This is an HDR video, so your end slide was not put on it here. Open the dub to put it on.',
  failed: 'Your end slide could not be put on this MP4. Open the dub to put it on.',
})[why] ?? null;

/** What the dub says before the original's slide ends here; with no `ending`, its last word of all. */
const spokenIn = (report, ending) => (report?.units ?? []).reduce((end, u) => (u.cutAway || u.placedEnd == null || (ending && u.srcStart >= ending.start - 0.3) ? end : Math.max(end, u.placedEnd)), 0);

/**
 * Makes the MP4 with the user's end slide when one goes on by itself: kept for
 * the dub language, switched on, and the original surely ends on one. Replies
 * `{ made, ending, why }`; `made` false, and nothing written, when the plain
 * MP4 is the one to make, and `why` when the user's slide was to go on and did
 * not: 'moving', 'said', 'hdr' or 'failed'. `ending`: what was found before, not
 * looked for again. Stopped by `signal`, it throws.
 */
export const makeWithEndSlide = async ({ video, audio, out, language, cues, report, ending: known = null, signal, onProgress }) => {
  const slides = readEndSlides();
  // An AI app may write "hindi".
  const named = slides.sets.find((s) => s.language === language)?.language ?? slides.sets.find((s) => s.language.toLowerCase() === String(language).trim().toLowerCase())?.language;
  if (!slides.on || !named) return { made: false, ending: known };
  let ending = known;
  try {
    const seen = (await mediaReport(video)) || '';
    const streams = readStreams(seen);
    if (!streams.width || !streams.duration) return { made: false, ending };
    ending ??= await findEndingIn(video, { duration: streams.duration, speech: cues.map((c) => [Number(c.startTime), Number(c.endTime)]) });
    if (ending.kind !== 'slide') return { made: false, ending, ...(ending.kind === 'moving' && { why: ending.said ? 'said' : 'moving' }) };
    // Its colours would be lost; the plain MP4 keeps them.
    if (isHdr(seen)) return { made: false, ending, why: 'hdr' };
    const { width, height } = seenSize(seen);
    const aspect = width / height;
    const pick = slideFor(slides, named, aspect);
    const file = pick && slidePath(pick.file.file);
    if (!file) return { made: false, ending, why: 'failed' };
    const plan = planEndSlide({ ending, spoken: spokenIn(report, ending), said: spokenIn(report, null), aspect, own: lengthForAll(slides, aspect), file: pick.file });
    await muxWithSlide({ video, audio, out, slide: { path: file, file: pick.file, fills: pick.fills }, plan, ending }, { signal, onProgress });
    return { made: true, ending };
  } catch (err) {
    signal?.throwIfAborted();
    logger.warn(`The end slide could not be put on ${video}: ${err.message}. The MP4 is made without it.`);
    return { made: false, ending, why: 'failed' };
  }
};
