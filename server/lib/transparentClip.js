import { SAYS_709 } from './colourMatrix.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { ApiError } from '../errors.js';
import { ffmpegBinary } from './media.js';
import { concatList, jobDir, jobFile } from './videoExport.js';
import { safeFileName } from './davinciExport.js';

/*
 * A text's animation as a clip with a clear background (B-roll to lay over a
 * video in any editor): the page draws each different-looking frame as a PNG
 * with alpha, ffmpeg holds each for its seconds and writes ProRes 4444 with
 * alpha in a .mov, which Resolve, Premiere and Final Cut lay over the picture.
 */

/** Where the clips go unless another folder is picked: Documents\DHVANI\Screen text clips. */
export const clipsFolder = () => {
  const docs = path.join(os.homedir(), 'Documents');
  return path.join(fs.existsSync(docs) ? docs : os.homedir(), 'DHVANI', 'Screen text clips');
};

/** `name`.mov in `folder`, or "name 2.mov", "name 3.mov"… : a file already there is never replaced. */
export const freeName = (folder, name, ext = '.mov', exists = fs.existsSync) => {
  const stem = safeFileName(name, 'Screen text');
  for (let n = 1; n < 1000; n++) {
    const file = path.join(folder, `${stem}${n > 1 ? ` ${n}` : ''}${ext}`);
    if (!exists(file)) return file;
  }
  throw new ApiError('Too many clips with that name in the folder.', { status: 409, code: 'name_taken' });
};

/** A rate as ffmpeg takes it exactly: 29.97 is 30000/1001. */
export const rateArg = (fps) => ({ 23.976: '24000/1001', 29.97: '30000/1001', 59.94: '60000/1001' })[fps] ?? String(fps);

/** ffmpeg's arguments: the frames list in, ProRes 4444 with alpha out, `frames` frames at `fps`. */
export const clipArgs = ({ list, fps, frames, width, height, out, music, webm = false }) => [
  '-hide_banner',
  '-y',
  '-f', 'concat',
  '-safe', '0',
  '-i', list,
  ...(music ? ['-f','wav','-i',music,'-map','0:v:0','-map','1:a:0','-af','apad','-t',String(frames/fps)] : []),
  // Written by BT.709 and said so: an editor reads an HD clip that way, and ffmpeg before 7 writes BT.601 when it is not told.
  '-vf', `scale=${width}:${height}:flags=lanczos:out_color_matrix=bt709,fps=${rateArg(fps)},format=${webm ? 'yuva420p' : 'yuva444p10le'},${SAYS_709}`,
  '-frames:v', String(frames),
  ...(webm ? ['-c:v','libvpx-vp9','-auto-alt-ref','0','-b:v','0','-crf','18'] : [
  '-c:v', 'prores_ks',
  '-profile:v', '4444',
  '-alpha_bits', '16',
  '-vendor', 'apl0']),
  '-r', rateArg(fps),
  ...(music ? ['-c:a',webm?'libopus':'pcm_s16le','-ar','48000'] : ['-an']),
  out,
];

const FPS = new Set([23.976, 24, 25, 29.97, 30, 50, 59.94, 60]);

/**
 * Makes one clip from job `id`'s pictures. `frames`: [{ file: 'c_00001.png', seconds }] in order.
 * Answers { path, bytes }.
 */
export const renderTransparentClip = async (id, { name, fps, width, height, frames, folder, format, music, replace = false }, { signal } = {}) => {
  const dir = jobDir(id);
  if (!dir || !fs.existsSync(dir)) throw new ApiError('That clip is not there any more: make it again.', { status: 404, code: 'export_gone' });
  const rate = Number(fps);
  if (!FPS.has(rate)) throw new ApiError(`${fps} is not a frame rate a clip can have.`, { status: 400, code: 'bad_setting' });
  const w = Math.round(Number(width));
  const h = Math.round(Number(height));
  if (!(w >= 16 && w <= 7680 && h >= 16 && h <= 4320)) throw new ApiError('The clip size is not one ffmpeg can make.', { status: 400, code: 'bad_setting' });
  const entries = [];
  for (const f of Array.isArray(frames) ? frames.slice(0, 100000) : []) {
    const file = jobFile(id, f?.file);
    const seconds = Number(f?.seconds);
    if (!file || !fs.existsSync(file) || !(seconds > 0)) throw new ApiError('A picture of the clip is missing: make it again.', { status: 400, code: 'bad_frames' });
    entries.push({ file: path.basename(file), duration: seconds });
  }
  if (!entries.length) throw new ApiError('The clip has no pictures.', { status: 400, code: 'bad_frames' });
  const total = entries.reduce((s, e) => s + e.duration, 0);
  const count = Math.max(1, Math.round(total * rate));
  const binary = await ffmpegBinary();
  if (!binary) throw new ApiError('Making a clip needs ffmpeg.', { status: 503, code: 'ffmpeg_missing' });
  const list = path.join(dir, 'clip.ffconcat');
  await fs.promises.writeFile(list, concatList(entries));
  const where = folder || clipsFolder();
  await fs.promises.mkdir(where, { recursive: true });
  // A DaVinci export made again writes over its own clip; anything else gets a free name.
  const webm = format === 'webm';
  const out = webm ? freeName(where, name, '.webm') : replace === true ? path.join(where, `${safeFileName(name, 'Screen text')}.mov`) : freeName(where, name);
  const part = webm ? `${out.slice(0, -5)}.part.webm` : `${out.slice(0, -4)}.part.mov`;
  await new Promise((resolve, reject) => {
    const child = execFile(binary, clipArgs({ list, fps: rate, frames: count, width: w, height: h, out: part, webm, music: music===true ? jobFile(id,"dub.wav") : undefined }), { cwd: dir, maxBuffer: 16 * 1024 * 1024, windowsHide: true }, (err, _stdout, stderr) => {
      if (signal?.aborted) return reject(new ApiError('Stopped.', { status: 499, code: 'cancelled' }));
      if (err) return reject(new ApiError(`ffmpeg could not make the clip: ${String(stderr || err.message).trim().split('\n').slice(-2).join(' ')}`, { status: 500, code: 'clip_failed' }));
      resolve();
    });
    signal?.addEventListener('abort', () => child.kill(), { once: true });
  }).catch(async (err) => {
    await fs.promises.rm(part, { force: true });
    throw err;
  });
  await fs.promises.rename(part, out);
  return { path: out, bytes: (await fs.promises.stat(out)).size, frames: count, seconds: count / rate };
};
