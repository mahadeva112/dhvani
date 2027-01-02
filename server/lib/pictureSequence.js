import fs from 'node:fs';
import path from 'node:path';
import { ApiError } from '../errors.js';
import { matrixOf } from './colourMatrix.js';
import { ffmpegBinary, mediaReport } from './media.js';
import { readStreams, runWithProgress } from './smallerVideo.js';
import { hasClearParts } from './videoAnalyse.js';

/*
 * Numbered pictures as one video (Resolve's image sequence): a render out of
 * Blender or After Effects, a film's frames in EXR or DPX, a time lapse. They
 * come as one body: a header that says how long each is, then the files one
 * after another. What is made is a ProRes master with the clear parts kept,
 * which the editor then takes as it takes any camera file.
 */

/** What may be in one: what ffmpeg reads, by its ending. */
export const SEQUENCE_KINDS = new Set(['png', 'jpg', 'jpeg', 'bmp', 'webp', 'tif', 'tiff', 'exr', 'dpx']);
const MOST = 200_000;

/** The header of `file` (a packed body), checked: its ending, each picture's length and how many frames it stays. */
export const readPacked = async (file) => {
  const bad = (why) => new ApiError(`The pictures did not arrive whole (${why}).`, { status: 400, code: 'sequence_bad' });
  const handle = await fs.promises.open(file, 'r');
  try {
    const size = (await handle.stat()).size;
    const lead = Buffer.alloc(4);
    if (size < 8 || (await handle.read(lead, 0, 4, 0)).bytesRead < 4) throw bad('nothing came');
    const length = lead.readUInt32LE(0);
    if (length < 2 || length > 32 * 1024 * 1024 || length + 4 > size) throw bad('no list');
    const text = Buffer.alloc(length);
    await handle.read(text, 0, length, 4);
    let head;
    try {
      head = JSON.parse(text.toString('utf8'));
    } catch {
      throw bad('the list cannot be read');
    }
    const kind = String(head?.kind ?? '').toLowerCase();
    const pictures = Array.isArray(head?.pictures) ? head.pictures.map((p) => ({ size: Number(p?.size), stays: Number(p?.stays ?? 1) })) : [];
    if (!SEQUENCE_KINDS.has(kind)) throw bad('not pictures');
    if (!pictures.length || !pictures.every((p) => Number.isInteger(p.size) && p.size > 0 && Number.isInteger(p.stays) && p.stays >= 1)) throw bad('the list is wrong');
    if (pictures.reduce((sum, p) => sum + p.stays, 0) > MOST) throw new ApiError('That is more pictures than one video can take here.', { status: 400, code: 'sequence_long' });
    if (pictures.reduce((sum, p) => sum + p.size, 4 + length) !== size) throw bad('some are missing');
    return { kind, pictures, from: 4 + length };
  } finally {
    await handle.close();
  }
};

/** Each picture of `packed` as a file of its own in `dir`, numbered by frame; one that stays longer is there as many times. */
const unpack = async (packed, dir, { kind, pictures, from }, signal) => {
  let at = from;
  let frame = 0;
  for (const { size, stays } of pictures) {
    signal?.throwIfAborted();
    const name = (n) => path.join(dir, `f_${String(n).padStart(7, '0')}.${kind}`);
    const first = name(frame);
    await new Promise((resolve, reject) => {
      const out = fs.createWriteStream(first);
      fs.createReadStream(packed, { start: at, end: at + size - 1 }).on('error', reject).pipe(out).on('error', reject).on('finish', resolve);
    });
    // A file takes 1,023 more names on Windows: then a copy of it is the one that gets them.
    let held = first;
    for (let n = 1; n < stays; n++) {
      const next = name(frame + n);
      await fs.promises.link(held, next).catch(async () => {
        await fs.promises.copyFile(held, next);
        held = next;
      });
    }
    at += size;
    frame += stays;
  }
  return frame;
};

/** Light as the curve of a screen has it (sRGB), 16 bits. */
const SCREEN_CURVE = `'if(lte(val/maxval,0.0031308),val*12.92,(1.055*pow(val/maxval,1/2.4)-0.055)*maxval)'`;
/** An EXR's clear parts made as every other picture has them, in light, and then shown. */
const CLEAR_LIGHT = `format=gbrapf32le,unpremultiply=inplace=1,format=gbrap16le,lutrgb=r=${SCREEN_CURVE}:g=${SCREEN_CURVE}:b=${SCREEN_CURVE},`;

/** The ffmpeg arguments for a master of the numbered pictures `pattern`; or, with `one`, for a PNG of the first of them. */
export const sequenceArgs = (pattern, output, { kind, fps, clear, matrix, one = false }) => [
  '-hide_banner', '-loglevel', 'error', '-nostats', '-progress', 'pipe:1',
  // EXR holds light; it is shown by the curve screens have. With clear parts, its colours are held as dim as they are see-through: that is undone first, on the light itself.
  ...(kind === 'exr' && !clear ? ['-apply_trc', 'iec61966_2_1'] : []),
  '-framerate', String(fps), '-start_number', '0', '-i', pattern,
  ...(one
    ? ['-frames:v', '1', '-vf', `${kind === 'exr' && clear ? CLEAR_LIGHT : ''}scale=in_color_matrix=${matrix},format=${clear ? 'rgba' : 'rgb24'}`, '-c:v', 'png', '-f', 'image2pipe']
    : [
        // By way of RGB: pictures are written by other numbers than video is (colourMatrix.js).
        '-vf', `${kind === 'exr' && clear ? CLEAR_LIGHT : ''}scale=in_color_matrix=${matrix},format=${clear ? 'gbrap16le' : 'gbrp16le'},scale=out_color_matrix=bt709:out_range=tv,format=${clear ? 'yuva444p10le' : 'yuv422p10le'},setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=tv`,
        '-c:v', 'prores_ks', '-profile:v', clear ? '4' : '3', ...(clear ? ['-alpha_bits', '16'] : []), '-vendor', 'apl0',
        '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-f', 'mov',
      ]),
  '-y', output,
];

/** Makes `output` of the packed pictures in `packed`: a ProRes master at `fps`, or a PNG when there is only one. */
export const makeSequence = async (packed, output, { fps = 25, signal, onProgress } = {}) => {
  const binary = await ffmpegBinary();
  if (!binary) throw new ApiError('Reading these pictures needs ffmpeg.', { status: 503, code: 'ffmpeg_missing' });
  const head = await readPacked(packed);
  const dir = `${packed}.frames`;
  await fs.promises.mkdir(dir, { recursive: true });
  try {
    const frames = await unpack(packed, dir, head, signal);
    const report = (await mediaReport(path.join(dir, `f_0000000.${head.kind}`))) || '';
    const streams = readStreams(report);
    if (!streams.width) throw new ApiError('These pictures cannot be read here.', { status: 422, code: 'sequence_unread' });
    const one = frames === 1;
    await runWithProgress(binary, sequenceArgs(path.join(dir, `f_%07d.${head.kind}`), output, { kind: head.kind, fps, clear: hasClearParts(report), matrix: matrixOf(report, streams.height, true), one }), { signal, onTime: (s) => onProgress?.(Math.min(0.999, (s * fps) / frames)) });
    onProgress?.(1);
    return { frames, still: one, width: streams.width, height: streams.height, duration: frames / fps };
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
};
