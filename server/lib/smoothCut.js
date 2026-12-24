import fs from 'node:fs';
import path from 'node:path';

/*
 * Smooth Cut (Resolve's, 2026-12-24): a jump cut in one shot hidden by the
 * frames between its two sides, made from how the picture moved from one to
 * the other (ffmpeg minterpolate). `aobmc` and `vsbmc` smeared faces when
 * tried; `obmc` with a bilateral search kept them whole.
 */

/** How many frames a Smooth Cut `seconds` long makes at `fps`: 2 to 24. */
export const smoothCount = (seconds, fps) => Math.min(24, Math.max(2, Math.round(seconds * fps)));

/**
 * Where a cut's two sides are on V1's clock: one moment, or either end of a
 * stretch left out of the MP4. `half` seconds of each side are covered.
 */
export const smoothSides = (at, seconds, removed = []) => {
  const gap = removed.find((r) => Math.abs(r.start - at) < 0.02 || Math.abs(r.end - at) < 0.02);
  const half = Math.max(0.04, seconds / 2);
  const [left, right] = gap ? [gap.start, gap.end] : [at, at];
  return { left, right, half, from: Math.max(0, left - half), to: right + half };
};

/** How far a Smooth Cut has got at `t` (0 to 1), or null when it is not on. */
export const smoothShare = (side, t) => {
  const span = side.half * 2;
  if (t >= side.from && t < side.left) return (t - (side.left - side.half)) / span;
  if (t >= side.right && t < side.to) return (t - side.right + side.half) / span;
  return null;
};

/** The arguments that make `count` frames between two pictures of one size, as `name_01`… with `ext`. */
export const smoothArgs = (first, second, count, output) => {
  const fps = 2 * (count + 1);
  return [
    '-hide_banner', '-loglevel', 'error', '-y',
    // Each picture twice: the second pair of frames is the one between them.
    '-loop', '1', '-framerate', '2', '-t', '1', '-i', first, '-loop', '1', '-framerate', '2', '-t', '1', '-i', second,
    '-filter_complex', `[0:v]format=yuv444p,setsar=1[a];[1:v]format=yuv444p,setsar=1[b];[a][b]concat=n=2:v=1,minterpolate=fps=${fps}:mi_mode=mci:mc_mode=obmc:me_mode=bilat:search_param=128:scd=none,select='between(n,${count + 2},${count * 2 + 1})',settb=1/25,setpts=N[v]`,
    // One picture a frame, on a clock of their own: on the filter's coarser one two of them fell
    // together, and a newer ffmpeg (Linux) then left one out.
    '-map', '[v]', '-fps_mode', 'passthrough', '-frames:v', String(count), '-start_number', '1', output,
  ];
};

/** The frames between two pictures, made in `dir`; their paths in order. */
export const smoothFrames = async (run, first, second, count, dir, name, ext = 'png') => {
  await run([...smoothArgs(first, second, count, path.join(dir, `${name}_%02d.${ext}`)).slice(0, -1), ...(ext === 'jpg' ? ['-q:v', '3'] : []), path.join(dir, `${name}_%02d.${ext}`)]);
  const files = Array.from({ length: count }, (_, i) => path.join(dir, `${name}_${String(i + 1).padStart(2, '0')}.${ext}`));
  if (!files.every((f) => fs.existsSync(f))) throw new Error('The frames between the two sides could not be made.');
  return files;
};
