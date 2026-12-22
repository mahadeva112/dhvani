import fs from 'node:fs';
import path from 'node:path';
import { ApiError } from '../errors.js';
import { ffmpegBinary, mediaReport } from './media.js';
import { clipPictureSize, reportFps } from './videoExport.js';
import { readStreams, runWithProgress } from './smallerVideo.js';

/*
 * Play backwards (Video edit's clips): a stretch of a file made again with
 * its last frame first, its sound turned round with it. ffmpeg holds what it
 * reverses in memory, so the picture goes in short pieces, last one first,
 * joined without encoding again. The user's file is only read.
 */

/** Memory one piece's frames may take, bytes. */
const PIECE_BYTES = 400e6;

/** The pieces of [from, to] in the order they are made, each a whole number of frames, cut between frames. */
export const reversePieces = (from, to, fps, frameBytes) => {
  const first = Math.round(from * fps);
  const last = Math.max(first + 1, Math.round(to * fps));
  const per = Math.max(2, Math.min(Math.round(fps * 2), Math.floor(PIECE_BYTES / Math.max(1, frameBytes))));
  const pieces = [];
  for (let end = last; end > first; end -= per) {
    const start = Math.max(first, end - per);
    // Half a frame early, so a time written a hair off never takes or loses a frame.
    pieces.push({ start: Math.max(0, (start - 0.5) / fps), seconds: (end - start) / fps, frames: end - start });
  }
  return pieces;
};

export const makeReversed = async (input, output, { from = 0, to = Infinity, signal, onProgress } = {}) => {
  const binary = await ffmpegBinary();
  if (!binary) throw new ApiError('Playing backwards needs ffmpeg.', { status: 503, code: 'ffmpeg_missing' });
  const report = (await mediaReport(input)) || '';
  const streams = readStreams(report);
  if (!streams.videoCodec || !(streams.duration > 0)) throw new ApiError('This clip has no picture to play backwards.', { status: 422, code: 'no_video' });
  const start = Math.max(0, from);
  const end = Math.min(streams.duration, to);
  if (!(end - start > 0.04)) throw new ApiError('There is nothing of this clip to play backwards.', { status: 400, code: 'empty_stretch' });
  const fps = reportFps(report);
  const { width, height } = clipPictureSize(report);
  const pieces = reversePieces(start, end, fps, width * height * 1.5);
  const names = [];
  let done = 0;
  try {
    for (const [n, piece] of pieces.entries()) {
      const name = `${output}.${n}.mp4`;
      names.push(name);
      await runWithProgress(
        binary,
        ['-hide_banner', '-loglevel', 'error', '-nostats', '-progress', 'pipe:1', ...(piece.start > 0 ? ['-ss', piece.start.toFixed(5)] : []), '-i', input, '-t', piece.seconds.toFixed(5), '-an', '-vf', `fps=${fps},trim=end_frame=${piece.frames},reverse`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '14', '-bf', '0', '-pix_fmt', 'yuv420p', '-video_track_timescale', '90000', '-y', name],
        { signal }
      );
      done += piece.seconds;
      onProgress?.(Math.min(0.95, (done / (end - start)) * 0.95));
    }
    const list = `${output}.txt`;
    names.push(list);
    await fs.promises.writeFile(list, pieces.map((_, n) => `file '${path.basename(`${output}.${n}.mp4`).replace(/'/g, "'\\''")}'\n`).join(''));
    const sound = streams.audioCodec ? ['-ss', start.toFixed(5), '-t', (end - start).toFixed(5), '-i', input] : [];
    await runWithProgress(
      binary,
      ['-hide_banner', '-loglevel', 'error', '-nostats', '-progress', 'pipe:1', '-f', 'concat', '-safe', '0', '-i', list, ...sound, '-map', '0:v:0', ...(sound.length ? ['-map', '1:a:0', '-af', 'areverse', '-c:a', 'aac', '-b:a', '256k'] : []), '-c:v', 'copy', '-movflags', '+faststart', '-f', 'mp4', '-y', output],
      { signal }
    );
    onProgress?.(1);
    return { from: start, to: end, duration: pieces.reduce((sum, p) => sum + p.frames, 0) / fps };
  } finally {
    for (const name of names) await fs.promises.rm(name, { force: true }).catch(() => {});
  }
};
