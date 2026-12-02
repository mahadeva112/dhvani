import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { ApiError } from '../errors.js';
import { logger } from '../logger.js';
import { ffmpegBinary, mediaReport } from './media.js';
import { readStreams, runWithProgress, workingEncoders } from './smallerVideo.js';
import { safeFileName } from './davinciExport.js';

/**
 * Video edit's MP4: the video, the synced dub in place of its sound, and the
 * captions drawn over it, cut to the kept stretch.
 *
 * The page sends the video, the dub, and every look the captions take as a
 * picture the size of the MP4 (drawn with the preview's own drawing, so the
 * MP4 shows what the preview showed), each with how long it stays. ffmpeg
 * lays that run of pictures over the video. The dub's samples are only
 * encoded to AAC, nothing else is done to them. The user's own files are
 * only ever read.
 */

const ROOT = path.join(os.tmpdir(), 'dhvani-video-export');
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** The files a job may hold: source video, inserts, audio and caption pictures. */
const FILE_NAME = /^(video\.(mp4|mov|mkv|webm|m4v|avi|mts|mpg|mpeg|wmv)|insert_\d{5}\.media|dub\.(wav|mp3|m4a)|track_\d{2}\.(wav|mp3)|c_\d{5}\.png)$/i;
const CAPTION_FILE = /^c_\d{5}\.png$/;
const INSERT_FILE = /^insert_\d{5}\.media$/;

export const QUALITIES = ['high', 'standard', 'small'];

/** A job's folder, or null for anything that isn't a job id. */
export const jobDir = (id, root = ROOT) => (typeof id === 'string' && ID.test(id) ? path.join(root, id) : null);

/** A file of job `id`, or null when the name is not one a job holds. */
export const jobFile = (id, name, root = ROOT) => {
  const dir = jobDir(id, root);
  return dir && typeof name === 'string' && FILE_NAME.test(name) ? path.join(dir, name) : null;
};

/** Starts a job: its own folder for the files to come. Jobs a day old or more are cleared first. */
export const startJob = async (root = ROOT) => {
  await fs.promises.mkdir(root, { recursive: true });
  const day = Date.now() - 24 * 3600 * 1000;
  for (const name of await fs.promises.readdir(root).catch(() => [])) {
    const dir = path.join(root, name);
    const stat = await fs.promises.stat(dir).catch(() => null);
    if (stat && stat.mtimeMs < day) await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
  const id = randomUUID();
  await fs.promises.mkdir(path.join(root, id));
  return id;
};

export const dropJob = (id, root = ROOT) => {
  const dir = jobDir(id, root);
  return dir ? fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {}) : Promise.resolve();
};

/** Video bits per second for an MP4 `height` lines tall at a quality. */
export const videoBitrate = (height, quality = 'standard') => {
  const base = height >= 2000 ? 40_000_000 : height >= 1400 ? 20_000_000 : height >= 1000 ? 10_000_000 : height >= 700 ? 6_000_000 : 3_000_000;
  const share = { high: 1, standard: 0.6, small: 0.35 }[quality] ?? 0.6;
  return Math.round(base * share);
};

/** The encoder's own settings for an export: x264 by quality, the cards' encoders by bitrate. */
export const exportEncoderArgs = (encoder, rate, quality = 'standard') => {
  if (encoder.name === 'libx264') {
    const crf = { high: 18, standard: 21, small: 25 }[quality] ?? 21;
    return ['-preset', 'medium', '-crf', String(crf), '-maxrate', String(Math.round(rate * 1.5)), '-bufsize', String(rate * 2)];
  }
  return encoder.args(rate).map(String);
};

/**
 * The run of caption pictures as an ffconcat list: each picture for its
 * seconds. The last is named twice, as the concat reader needs to keep the
 * last one's length.
 */
export const concatList = (entries) => {
  const lines = ['ffconcat version 1.0'];
  for (const entry of entries) {
    lines.push(`file '${entry.file}'`, `duration ${Math.max(0.001, entry.duration).toFixed(3)}`);
  }
  if (entries.length > 0) lines.push(`file '${entries[entries.length - 1].file}'`);
  return `${lines.join('\n')}\n`;
};

/**
 * ffmpeg's arguments for the MP4. `start` and `duration` cut the video, the
 * dub and the tracks alike; `concat`, when given, is the caption pictures
 * laid over the picture at `width` × `height`. `tracks` (music, sounds) are
 * added to the dub at the levels they were rendered with; with `duck` they
 * are turned down while the dub speaks (a compressor keyed by the dub; the
 * dub itself is never touched). A video neither cut at its start, resized
 * nor drawn on keeps its own picture packets (`copy`).
 */
/**
 * An ffmpeg expression of `t` going straight between `points` ({ t, v }):
 * held before the first and after the last. One point, or all the same, is
 * a plain number.
 */
export const pathExpr = (points) => {
  const pts = points.filter((p) => Number.isFinite(p.t) && Number.isFinite(p.v)).sort((a, b) => a.t - b.t);
  if (pts.length === 0) return '0';
  if (pts.every((p) => p.v === pts[0].v)) return String(Math.round(pts[0].v));
  let expr = String(Math.round(pts[pts.length - 1].v));
  for (let n = pts.length - 2; n >= 0; n--) {
    const a = pts[n];
    const b = pts[n + 1];
    const span = b.t - a.t;
    const piece = span > 0 ? `${Math.round(a.v)}+(${Math.round(b.v) - Math.round(a.v)})*(t-${a.t.toFixed(3)})/${span.toFixed(3)}` : String(Math.round(b.v));
    expr = `if(lt(t,${b.t.toFixed(3)}),${piece},${expr})`;
  }
  return `if(lt(t,${pts[0].t.toFixed(3)}),${Math.round(pts[0].v)},${expr})`;
};

/** The crop filter for a window `width` × `height` whose corner follows `path` ({ t, x, y }). */
export const cropFilter = ({ width, height, path }) =>
  `crop=w=${width}:h=${height}:x='${pathExpr(path.map((p) => ({ t: p.t, v: p.x })))}':y='${pathExpr(path.map((p) => ({ t: p.t, v: p.y })))}'`;

/** The compressor's ratio for a dip of about `db` (negative) under speech at the dub's usual level. */
export const duckRatio = (db = -9) => Math.min(20, Math.max(1.5, 1 + Math.abs(Number(db) || 9) / 2.2));

export const buildExportArgs = ({ video, dub, tracks = [], inserts = [], duck = false, duckDb = -9, original = null, crop = null, concat = null, start = 0, duration, width, height, copyVideo = false, encoder = null, encoderArgs = [], output }) => {
  const seek = start > 0 ? ['-ss', start.toFixed(3)] : [];
  const args = ['-hide_banner', '-loglevel', 'error', '-nostats', '-progress', 'pipe:1', ...seek, '-i', video, ...seek, '-i', dub];
  for (const track of tracks) args.push(...seek, '-i', track);
  const captionsAt = 2 + tracks.length;
  if (concat) args.push('-f', 'concat', '-safe', '0', '-i', concat);
  // Each clip from its in point (`from`, seconds into its file), and further in when the trim starts after it.
  for (const clip of inserts) {
    const offset = Math.max(0, start - clip.start) + Math.max(0, Number(clip.from) || 0);
    if (offset > 0) args.push('-ss', offset.toFixed(3));
    args.push('-i', clip.file);
  }
  const pix = encoder?.pix || 'yuv420p';
  const filters = [];
  let videoOut = '0:v:0';
  // A window of the picture first (Frame), then the size of the MP4.
  const cut = crop ? `${cropFilter(crop)},` : '';
  if (!copyVideo) {
    const scaled = `[0:v]${cut}scale=${width}:${height}:flags=lanczos,setsar=1`;
    if (concat || inserts.length > 0) filters.push(`${scaled}[base]`);
    let picture = '[base]';
    for (const [index, clip] of inserts.entries()) {
      const input = captionsAt + (concat ? 1 : 0) + index;
      const from = Math.max(0, clip.start - start).toFixed(3);
      const to = (clip.end - start).toFixed(3);
      const layer = `[insert${index}]`;
      const composite = `[picture${index}]`;
      filters.push(
        `[${input}:v]setpts=PTS-STARTPTS+${from}/TB,scale=${width}:${height}:force_original_aspect_ratio=decrease:force_divisible_by=2:flags=lanczos,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1${layer}`,
        `${picture}${layer}overlay=0:0:format=auto:enable='gte(t,${from})*lt(t,${to})'${composite}`
      );
      picture = composite;
    }
    if (concat) {
      filters.push(
        `[${captionsAt}:v]scale=${width}:${height},format=rgba[cap]`,
        `${picture}[cap]overlay=0:0:eof_action=pass:format=auto,format=${pix}[v]`
      );
    } else {
      filters.push(`${inserts.length > 0 ? picture : `${scaled},`}format=${pix}[v]`);
    }
    videoOut = '[v]';
  }
  let audioOut = '1:a:0';
  // The bed under the dub: the tracks, and the video's own sound (its ambience) at `original` dB when asked.
  const bed = tracks.map((_, n) => `[${2 + n}:a]`);
  if (original !== null && Number.isFinite(Number(original))) {
    filters.push(`[0:a]volume=${Number(original).toFixed(1)}dB[orig]`);
    bed.push('[orig]');
  }
  if (bed.length > 0) {
    filters.push(bed.length === 1 ? `${bed[0]}anull[tr]` : `${bed.join('')}amix=inputs=${bed.length}:normalize=0:duration=longest[tr]`);
    if (duck) {
      filters.push('[1:a]asplit=2[dub][key]', `[tr][key]sidechaincompress=threshold=0.02:ratio=${duckRatio(duckDb).toFixed(2)}:attack=40:release=450[trd]`, '[dub][trd]amix=inputs=2:normalize=0:duration=first[a]');
    } else {
      filters.push('[1:a][tr]amix=inputs=2:normalize=0:duration=first[a]');
    }
    audioOut = '[a]';
  }
  if (filters.length > 0) args.push('-filter_complex', filters.join(';'));
  args.push('-map', videoOut, '-map', audioOut);
  if (copyVideo) args.push('-c:v', 'copy');
  else args.push('-c:v', encoder.name, ...encoderArgs);
  args.push('-c:a', 'aac', '-b:a', '256k', '-t', duration.toFixed(3), '-movflags', '+faststart', '-y', output);
  return args;
};

/** "talk - Hindi.mp4", or "talk - Hindi 2.mp4" when that is taken, in `folder`. */
export const freeName = (folder, name) => {
  const base = safeFileName(name, 'DHVANI video');
  for (let n = 1; n < 1000; n++) {
    const file = path.join(folder, `${base}${n === 1 ? '' : ` ${n}`}.mp4`);
    if (!fs.existsSync(file)) return file;
  }
  throw new ApiError('Too many videos of that name: pick another name.', { status: 400, code: 'too_many_names' });
};

/** Where finished MP4s go: Documents\DHVANI\Videos. */
export const videosFolder = () => {
  const docs = path.join(os.homedir(), 'Documents');
  return path.join(fs.existsSync(docs) ? docs : os.homedir(), 'DHVANI', 'Videos');
};

const moveFile = async (from, to) => {
  try {
    await fs.promises.rename(from, to);
  } catch (err) {
    if (err.code !== 'EXDEV') throw err;
    await fs.promises.copyFile(from, to);
    await fs.promises.rm(from, { force: true });
  }
};

/**
 * Makes job `id`'s MP4 and moves it into the Videos folder. `request`:
 * { name, start, end, width, height, quality, captions: [{ file, duration }] | null, duck }.
 * The job's track_NN files are mixed in with the dub.
 * `onProgress` hears the share made (0..1), `onEncoder` the encoder used.
 * Tries the fastest encoder, then the next if one fails part way.
 */
export const renderVideoExport = async (id, request, { signal, onProgress, onEncoder, root = ROOT, folder = videosFolder() } = {}) => {
  const dir = jobDir(id, root);
  if (!dir || !fs.existsSync(dir)) throw new ApiError('That export is not there any more: export again.', { status: 404, code: 'export_gone' });
  const names = await fs.promises.readdir(dir);
  const videoName = names.find((n) => /^video\./i.test(n));
  const dubName = names.find((n) => /^dub\./i.test(n));
  if (!videoName || !dubName) throw new ApiError('The video or the dub did not arrive: export again.', { status: 400, code: 'export_missing_files' });
  const video = path.join(dir, videoName);
  const dub = path.join(dir, dubName);
  const tracks = names.filter((n) => /^track_\d{2}\.(wav|mp3)$/i.test(n)).sort().map((n) => path.join(dir, n));
  // The video's own sound under the dub, when asked and when it has any.
  const original = Number.isFinite(Number(request.originalDb)) && request.originalDb !== null ? Number(request.originalDb) : null;
  const duckDb = Number.isFinite(Number(request.duckDb)) ? Number(request.duckDb) : -9;

  const binary = await ffmpegBinary();
  if (!binary) throw new ApiError('Making the MP4 needs ffmpeg.', { status: 503, code: 'ffmpeg_missing' });
  const streams = readStreams((await mediaReport(video)) || '');
  if (!streams.width || !streams.height) throw new ApiError('This video has no picture to export.', { status: 422, code: 'no_video' });
  const originalDb = original !== null && streams.audioCodec ? original : null;
  const duck = Boolean(request.duck) && (tracks.length > 0 || originalDb !== null);

  const even = (n) => Math.max(2, Math.round(n / 2) * 2);
  const width = even(Number(request.width) || streams.width);
  const height = even(Number(request.height) || streams.height);
  if (width > 7680 || height > 4320) throw new ApiError('That size is larger than 8K.', { status: 400, code: 'too_large' });
  const quality = QUALITIES.includes(request.quality) ? request.quality : 'standard';
  const start = Math.max(0, Number(request.start) || 0);
  const end = Number(request.end) > start ? Number(request.end) : streams.duration || start + 1;
  const duration = Math.max(0.1, end - start);
  const inserts = [];
  if (Array.isArray(request.inserts)) {
    for (const clip of request.inserts) {
      if (!INSERT_FILE.test(String(clip?.file)) || !names.includes(clip.file) || !Number.isFinite(clip.start) || !Number.isFinite(clip.end) || clip.start < 0 || clip.end <= clip.start) {
        throw new ApiError('A video insert is missing or has invalid timing: export again.', { status: 400, code: 'export_missing_insert' });
      }
      const from = clip.from === undefined ? 0 : Number(clip.from);
      if (!Number.isFinite(from) || from < 0) throw new ApiError('A video insert has an invalid in point: export again.', { status: 400, code: 'export_missing_insert' });
      if (clip.end > start && clip.start < end) inserts.push({ file: path.join(dir, clip.file), start: clip.start, end: Math.min(clip.end, end), from });
    }
  }

  let concat = null;
  if (Array.isArray(request.captions) && request.captions.length > 0) {
    for (const entry of request.captions) {
      if (!CAPTION_FILE.test(String(entry?.file)) || !names.includes(entry.file) || !(Number(entry.duration) > 0)) {
        throw new ApiError('A caption picture is missing: export again.', { status: 400, code: 'export_missing_captions' });
      }
    }
    concat = path.join(dir, 'captions.ffconcat');
    await fs.promises.writeFile(concat, concatList(request.captions.map((e) => ({ file: e.file, duration: Number(e.duration) }))));
  }
  // Frame: a window of the picture, its corner along a path; checked to stay inside the picture.
  let crop = null;
  if (request.crop && typeof request.crop === 'object') {
    const cw = even(Number(request.crop.width));
    const ch = even(Number(request.crop.height));
    const path = Array.isArray(request.crop.path) ? request.crop.path.slice(0, 2000) : [];
    if (!(cw > 0 && ch > 0 && cw <= streams.width && ch <= streams.height) || path.some((p) => !Number.isFinite(Number(p?.t)) || !Number.isFinite(Number(p?.x)) || !Number.isFinite(Number(p?.y)))) {
      throw new ApiError('The frame does not fit this video: set it again.', { status: 400, code: 'bad_crop' });
    }
    crop = {
      width: cw,
      height: ch,
      path: path.map((p) => ({ t: Number(p.t), x: Math.min(Math.max(Number(p.x), 0), streams.width - cw), y: Math.min(Math.max(Number(p.y), 0), streams.height - ch) })),
    };
  }
  const copyVideo = !concat && !crop && inserts.length === 0 && start === 0 && width === even(streams.width) && height === even(streams.height);
  const output = path.join(dir, 'out.mp4');
  const onTime = (seconds) => onProgress?.(Math.min(0.999, seconds / duration));

  const finish = async (encoderLabel) => {
    await fs.promises.mkdir(folder, { recursive: true });
    const target = freeName(folder, request.name);
    await moveFile(output, target);
    const { size } = await fs.promises.stat(target);
    onProgress?.(1);
    return { path: target, bytes: size, encoder: encoderLabel, width, height, duration };
  };

  if (copyVideo) {
    onEncoder?.('Copied');
    await runWithProgress(binary, buildExportArgs({ video, dub, tracks, duck, duckDb, original: originalDb, start, duration, width, height, copyVideo: true, output }), { signal, onTime });
    return finish('Copied');
  }

  const encoders = await workingEncoders();
  if (encoders.length === 0) throw new ApiError('No video encoder works here.', { status: 503, code: 'no_encoder' });
  const rate = videoBitrate(height, quality);
  let lastError = null;
  for (const encoder of encoders) {
    onEncoder?.(encoder.label);
    onProgress?.(0);
    try {
      await runWithProgress(
        binary,
        buildExportArgs({ video, dub, tracks, inserts, duck, duckDb, original: originalDb, crop, concat, start, duration, width, height, encoder, encoderArgs: exportEncoderArgs(encoder, rate, quality), output }),
        { signal, onTime }
      );
      return await finish(encoder.label);
    } catch (err) {
      if (signal?.aborted) throw err;
      lastError = err;
      logger.warn(`${encoder.name} could not make the MP4 (${String(err.message).slice(0, 200)}); trying the next encoder.`);
    }
  }
  throw new ApiError(`The MP4 could not be made: ${String(lastError?.message || 'unknown error').slice(0, 300)}`, { status: 500, code: 'export_failed' });
};
