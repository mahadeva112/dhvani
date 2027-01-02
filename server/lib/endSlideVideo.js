import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { logger } from '../logger.js';
import { leaves709, matrixOf, SAYS_709, tellsMatrix, to709 } from './colourMatrix.js';
import { LOOK_BACK, LOOK_HEIGHT, LOOK_WIDTH, findEndSlide } from './endSlideFind.js';
import { lengthForAll, planEndSlide, slideFor } from './endSlidePlan.js';
import { readEndSlides, slidePath } from './endSlides.js';
import { ffmpegBinary, mediaReport } from './media.js';
import { readStreams, runWithProgress, workingEncoders } from './smallerVideo.js';
import { exportEncoderArgs } from './videoExport.js';

/*
 * The user's end slide in an MP4 made with no window open (Dub many, a dub an
 * AI app asked for): the original's ending found with ffmpeg, and the slide
 * over it, as Video edit puts it there (services/endSlide.ts).
 */

const FPS = 25;
const num = (value, digits = 3) => String(Number(value.toFixed(digits)));

/** How the video ends (endSlideFind.js): its last seconds as small grey pictures, read at once. */
export const findEndingIn = async (video, { duration, speech = [] }) => {
  const binary = await ffmpegBinary();
  const from = Math.max(0, duration - LOOK_BACK - 1);
  const raw = await new Promise((resolve, reject) => {
    const child = spawn(binary, ['-v', 'error', '-ss', num(from), '-i', video, '-an', '-sn', '-dn', '-vf', `fps=${FPS},scale=${LOOK_WIDTH}:${LOOK_HEIGHT}:flags=area,format=gray`, '-f', 'rawvideo', '-'], { windowsHide: true });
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
export const slideGraph = ({ plan, ending, width, height, fps, duration, kind, fills, matrix, told }) => {
  const held = ending && plan.under && !plan.under.black;
  const from = held ? plan.under.start : ending ? ending.start : duration;
  const stays = Math.max(0.04, plan.end - from);
  const base = [
    ...(ending ? [`trim=end=${num(from)}`] : []),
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
    'format=gbrap',
  ].join(',');
  const shown = [leaves709('yuva420p', told), ...(plan.fade > 0 ? [`fade=t=in:st=0:d=${num(plan.fade)}:alpha=1`] : []), `setpts=PTS-STARTPTS+${num(plan.start)}/TB`].join(',');
  return [`[0:v]${base}[base]`, `[2:v]${slide},${lies}[lies]`, `[lies]${shown}[slide]`, `[base][slide]overlay=0:0:eof_action=pass:format=yuv420,${SAYS_709}[v]`].join(';');
};

/** The video with the dub as its sound and the slide over its ending, as MP4. */
export const muxWithSlide = async ({ video, audio, out, slide, plan, ending }) => {
  // What is there already is never written over, nor cleared away after a run that failed.
  if (fs.existsSync(out)) throw new Error(`${out} is there already`);
  const binary = await ffmpegBinary();
  const report = (await mediaReport(video)) || '';
  const streams = readStreams(report);
  if (!streams.width || !streams.duration) throw new Error('the video could not be read');
  const fps = /(\d+(?:\.\d+)?) fps/.exec(report)?.[1] ?? '25';
  const [width, height] = [streams.width - (streams.width % 2), streams.height - (streams.height % 2)];
  const graph = slideGraph({ plan, ending, width, height, fps, duration: streams.duration, kind: slide.file.kind, fills: slide.fills, matrix: matrixOf(report, height), told: await tellsMatrix(binary) });
  const { size } = await fs.promises.stat(video);
  // As good as it came: a little over the source's own rate, for having been made again.
  const rate = Math.round(Math.min(80e6, Math.max(2.5e6, ((size * 8) / streams.duration) * 1.25)));
  const encoders = await workingEncoders();
  let last = null;
  for (const encoder of encoders) {
    try {
      await runWithProgress(binary, [
        '-hide_banner', '-loglevel', 'error', '-n',
        '-i', video, '-i', audio,
        ...(slide.file.kind === 'image' ? ['-loop', '1', '-framerate', fps] : []), '-i', slide.path,
        '-filter_complex', graph,
        '-map', '[v]', '-map', '1:a:0', '-af', 'apad', '-t', num(plan.end),
        '-c:v', encoder.name, ...exportEncoderArgs(encoder, rate, 'high'), '-pix_fmt', encoder.pix,
        '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', out,
      ]);
      return;
    } catch (err) {
      last = err;
      await fs.promises.rm(out, { force: true });
    }
  }
  throw last ?? new Error('there is no video encoder here');
};

/** What the dub says before the original's slide ends here. */
const spokenIn = (report, ending) => (report?.units ?? []).reduce((end, u) => (u.cutAway || u.placedEnd == null || u.srcStart >= ending.start - 0.3 ? end : Math.max(end, u.placedEnd)), 0);

/**
 * Makes the MP4 with the user's end slide when one goes on by itself: kept for
 * the dub language, switched on, and the original surely ends on one. Replies
 * `{ made, ending }`; `made` false, and nothing written, when the plain MP4 is
 * the one to make. `ending`: what was found before, not looked for again.
 */
export const makeWithEndSlide = async ({ video, audio, out, language, cues, report, ending: known = null }) => {
  const slides = readEndSlides();
  if (!slides.on || !slides.sets.some((s) => s.language === language)) return { made: false, ending: known };
  let ending = known;
  try {
    const seen = (await mediaReport(video)) || '';
    const streams = readStreams(seen);
    if (!streams.width || !streams.duration || /smpte2084|arib-std-b67/.test(seen)) return { made: false, ending };
    ending ??= await findEndingIn(video, { duration: streams.duration, speech: cues.map((c) => [Number(c.startTime), Number(c.endTime)]) });
    if (ending.kind !== 'slide') return { made: false, ending };
    const turned = /rotation of -?(90|270)/.test(seen);
    const aspect = turned ? streams.height / streams.width : streams.width / streams.height;
    const pick = slideFor(slides, language, aspect);
    const file = pick && slidePath(pick.file.file);
    // A phone's turned video is laid out the other way round by ffmpeg: left as it is.
    if (!file || turned) return { made: false, ending };
    const plan = planEndSlide({ ending, spoken: spokenIn(report, ending), aspect, own: lengthForAll(slides, aspect), file: pick.file });
    await muxWithSlide({ video, audio, out, slide: { path: file, file: pick.file, fills: pick.fills }, plan, ending });
    return { made: true, ending };
  } catch (err) {
    logger.warn(`The end slide could not be put on ${video}: ${err.message}. The MP4 is made without it.`);
    return { made: false, ending };
  }
};
