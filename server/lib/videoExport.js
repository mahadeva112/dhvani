import fs from 'node:fs';
import { duckRatio, soundNeeded } from './soundMix.js';
import { isMono, renderSoundMix } from './soundRender.js';
import { spawn } from 'node:child_process';
import { fitExportDialogue } from './autoDialogue.js';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { ApiError, badRequest } from '../errors.js';
import { logger } from '../logger.js';
import { ffmpegBinary, mediaReport } from './media.js';
import { noiseChain, noiseSettings } from './noiseClean.js';
import { cleanPictureFx, keyCube, keySettings as pickedColour, pictureFilters } from './pictureTools.js';
import { stepFilters, stepSettings, writeStepFiles } from './gradeSteps.js';
import { personFilters } from './personFilters.js';
import { smoothCount, smoothFrames, smoothSides } from './smoothCut.js';
import { arrangeSound, arrangeVideo, pictureFormat, runSettings } from './arrangeVideo.js';
import { readStreams, runWithProgress, shownPicture, workingEncoders } from './smallerVideo.js';
import { safeFileName } from './davinciExport.js';
import { EFFECT_NAME, clearFilter, passMatrix, passSize, throughPage } from './pageEffects.js';
import { inRoom, hdrIn, hdrTags, hdrX265, leavesRoom, ordinaryCube, ordinaryIn } from './hdrRoom.js';
import { colourOut, movingMask, sidesMask, stillMask } from './quickMask.js';
import { graph709, leaves709, matrixOf, tellsMatrix, to709 } from './colourMatrix.js';
import { clipLook, keyValue, layerPlacement, visiblePart } from './clipPlacement.js';
import { blurFrames, chromaMatrix, cleanChroma, cleanRamp, glitchFilters, rampSetpts, rampSource, rampSteps, tiltExpr, TILT_DEPTH, windowMask } from './clipFx.js';

export { keyValue };

/**
 * Video edit's MP4: the video, the synced dub in place of its sound, and the
 * captions drawn over it, cut to the kept stretch.
 *
 * The page sends the video, the dub, and every look the captions take as a
 * picture the size of the MP4 (drawn with the preview's own drawing, so the
 * MP4 shows what the preview showed), each with how long it stays. ffmpeg
 * lays that run of pictures over the video. Dialogue alignment runs on a temporary copy before mixing. The user's own files are
 * only ever read.
 */

const ROOT = path.join(os.tmpdir(), 'dhvani-video-export');
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** The files a job may hold: source video, inserts, audio and caption pictures. */
const FILE_NAME = /^(video\.(mp4|mov|mkv|webm|m4v|avi|mts|mpg|mpeg|wmv)|insert_\d{5}\.media|cut_\d{5}\.ivf|dub\.(wav|mp3|m4a)|track_\d{2,}\.(wav|mp3)|c_\d{5}\.png)$/i;
const CAPTION_FILE = /^c_\d{5}\.png$/;
const INSERT_FILE = /^insert_\d{5}\.media$/;
const CUT_FILE = /^cut_\d{5}\.ivf$/;
const STILL_FILE = 'still.jpg';

export const QUALITIES = ['high', 'standard', 'small'];

/** A job's folder, or null for anything that isn't a job id. */
export const jobDir = (id, root = ROOT) => (typeof id === 'string' && ID.test(id) ? path.join(root, id) : null);

/** A file of job `id`, or null when the name is not one a job holds. */
export const jobFile = (id, name, root = ROOT) => {
  const dir = jobDir(id, root);
  return dir && typeof name === 'string' && FILE_NAME.test(name) ? path.join(dir, name) : null;
};

/**
 * Starts a job: its own folder for the files to come. Jobs a day old or more
 * are cleared first; one that made stills after a quarter of an hour, as the
 * page drops it five minutes after the last look unless the app was closed.
 */
export const startJob = async (root = ROOT) => {
  await fs.promises.mkdir(root, { recursive: true });
  const minutes = (n) => Date.now() - n * 60_000;
  for (const name of await fs.promises.readdir(root).catch(() => [])) {
    const dir = path.join(root, name);
    const stat = await fs.promises.stat(dir).catch(() => null);
    if (stat && stat.mtimeMs < minutes(fs.existsSync(path.join(dir, STILL_FILE)) ? 15 : 24 * 60)) await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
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

/**
 * What an export can be made as (pack 3, 2026-12-17): its file type and what it is called.
 * H.264, H.265 and AV1 in an MP4, ProRes and DNxHR in a MOV (masters for editing), VP9 in a WebM (the web).
 */
export const EXPORT_CODECS = {
  h264: { ext: 'mp4', label: 'H.264' },
  h265: { ext: 'mp4', label: 'H.265' },
  h265x: { ext: 'mp4', label: 'H.265 10-bit' },
  // HDR, made by the 10-bit encoders (hdrRoom.js).
  hlg: { ext: 'mp4', label: 'HDR (HLG)' },
  pq: { ext: 'mp4', label: 'HDR10 (PQ)' },
  prores: { ext: 'mov', label: 'ProRes 422' },
  dnxhr: { ext: 'mov', label: 'DNxHR' },
  av1: { ext: 'mp4', label: 'AV1' },
  vp9: { ext: 'webm', label: 'VP9' },
};
/** Masters for editing: their size is their own, and their sound is not squeezed. */
const isMaster = (codec) => codec === 'prores' || codec === 'dnxhr';

/** The HDR formats, by the curve they are written in; null for any other. */
const hdrKind = (codec) => (codec === 'hlg' || codec === 'pq' ? codec : null);

/** A codec asked for, or H.264 for anything else. */
export const exportCodec = (raw) => (typeof raw === 'string' && Object.hasOwn(EXPORT_CODECS, raw) ? raw : 'h264');

/** Frame rates an export can be set to, as ffmpeg's fps filter takes them (NTSC ones exactly). */
const FPS_VALUES = { 23.976: '24000/1001', 24: '24', 25: '25', 29.97: '30000/1001', 30: '30', 50: '50', 59.94: '60000/1001', 60: '60' };

/** The frame rate asked for, as ffmpeg's fps filter takes it, or null to keep the video's own. */
export const exportFps = (raw) => {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return null;
  const key = Object.keys(FPS_VALUES).find((k) => Math.abs(Number(k) - n) < 0.01);
  return key ? FPS_VALUES[key] : null;
};

/** The sound's settings: AAC at `kbps` in an MP4, 24-bit PCM in a ProRes MOV, Opus in a WebM; at 44.1 or 48 kHz when asked. */
export const exportAudioArgs = (codec = 'h264', kbps = 256, sampleRate = 0) => {
  const bits = Math.min(320, Math.max(96, Math.round(Number(kbps) || 256)));
  const rate = [44100, 48000].includes(Number(sampleRate)) ? ['-ar', String(Number(sampleRate))] : [];
  if (isMaster(codec)) return ['-c:a', 'pcm_s24le', ...rate];
  // Opus takes 48 kHz only.
  if (codec === 'vp9') return ['-c:a', 'libopus', '-b:a', `${bits}k`, '-ar', '48000'];
  return ['-c:a', 'aac', '-b:a', `${bits}k`, ...rate];
};

/**
 * The encoder's own settings for an export: the processor's by quality (or at the bitrate asked for,
 * `fixedRate`), the cards' by bitrate; ProRes by quality (HQ, 422, LT).
 */
export const exportEncoderArgs = (encoder, rate, quality = 'standard', fixedRate = false, hdrOut = null) => {
  const max = ['-maxrate', String(Math.round(rate * 1.5)), '-bufsize', String(rate * 2)];
  if (encoder.name === 'libx264') {
    if (fixedRate) return ['-preset', 'medium', '-b:v', String(rate), ...max];
    const crf = { high: 18, standard: 21, small: 25 }[quality] ?? 21;
    return ['-preset', 'medium', '-crf', String(crf), ...max];
  }
  if (encoder.name === 'libx265') {
    const crf = { high: 20, standard: 24, small: 28 }[quality] ?? 24;
    return ['-preset', 'medium', ...(fixedRate ? ['-b:v', String(rate)] : ['-crf', String(crf)]), '-x265-params', hdrOut ? hdrX265(hdrOut) : 'log-level=error', '-tag:v', 'hvc1'];
  }
  if (encoder.name === 'prores_ks') return ['-profile:v', { high: '3', standard: '2', small: '1' }[quality] ?? '2', '-vendor', 'apl0'];
  if (encoder.name === 'dnxhd') return ['-profile:v', { high: 'dnxhr_hqx', standard: 'dnxhr_hq', small: 'dnxhr_sq' }[quality] ?? 'dnxhr_hq'];
  if (encoder.name === 'libaom-av1') {
    const crf = { high: 26, standard: 31, small: 37 }[quality] ?? 31;
    return [...(fixedRate ? ['-b:v', String(rate)] : ['-crf', String(crf), '-b:v', '0']), '-cpu-used', '7', '-row-mt', '1', '-tiles', '2x2', '-g', '250'];
  }
  if (encoder.name === 'libvpx-vp9') {
    const crf = { high: 31, standard: 33, small: 36 }[quality] ?? 33;
    return [...(fixedRate ? ['-b:v', String(rate)] : ['-crf', String(crf), '-b:v', '0']), '-deadline', 'good', '-cpu-used', '4', '-row-mt', '1'];
  }
  const own = encoder.args(rate).map(String);
  // The cards' H.265 tagged so Apple's players open it too.
  return encoder.name.startsWith('hevc_') ? [...own, '-tag:v', 'hvc1'] : own;
};

/**
 * The run of caption pictures as an ffconcat list: each picture for its
 * seconds. The last is named twice, as the concat reader needs to keep the
 * last one's length. ffmpeg reads a picture as a 25 fps video, and would move
 * every change to a 1/25 s step (two pictures at once, one never seen): the
 * rate given counts in 1/90000 s, which 24, 25, 29.97, 30 and 60 all divide.
 */
export const concatList = (entries) => {
  const lines = ['ffconcat version 1.0'];
  const name = (entry) => lines.push(`file '${entry.file}'`, 'option framerate 90000');
  // Rounded where each ends, not each by itself, so a long run of short ones does not drift.
  const us = (seconds) => Math.round(seconds * 1e6);
  let at = 0;
  for (const entry of entries) {
    const end = Math.max(at + 0.001, at + entry.duration);
    name(entry);
    lines.push(`duration ${((us(end) - us(at)) / 1e6).toFixed(6)}`);
    at = end;
  }
  if (entries.length > 0) name(entries[entries.length - 1]);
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

/** Keyframes from a request (services/videoEdit.ts ClipKeys): finite, in time order, at most 200 each; null with none. `params` are the settings kept. */
export const KEY_EASES = new Set(['in', 'out', 'inOut', 'hold']);
export const CROP_KEYS = ['cropLeft', 'cropRight', 'cropTop', 'cropBottom'];
export const keySettings = (raw, params = ['zoom', 'x', 'y', 'rotation', 'opacity', ...CROP_KEYS, 'tiltX', 'tiltY']) => {
  if (raw === undefined || raw === null) return null;
  const bad = () => new ApiError('A keyframe has invalid settings: export again.', { status: 400, code: 'export_bad_keys' });
  if (typeof raw !== 'object') throw bad();
  const range = { zoom: [0.05, 8], x: [-2, 2], y: [-2, 2], rotation: [-360, 360], opacity: [0, 1], cropLeft: [0, 0.45], cropRight: [0, 0.45], cropTop: [0, 0.45], cropBottom: [0, 0.45], tiltX: [-80, 80], tiltY: [-80, 80] };
  const out = {};
  for (const param of params) {
    const list = raw[param];
    if (list === undefined || list === null) continue;
    if (!Array.isArray(list)) throw bad();
    const keys = list.slice(0, 200).map((k) => {
      const t = Number(k?.t);
      const v = Number(k?.v);
      if (!Number.isFinite(t) || !Number.isFinite(v)) throw bad();
      const v1 = Math.min(range[param][1], Math.max(range[param][0], v));
      return KEY_EASES.has(k?.e) ? { t, v: v1, e: k.e } : { t, v: v1 };
    });
    keys.sort((a, b) => a.t - b.t);
    if (keys.length > 0) out[param] = keys;
  }
  return Object.keys(out).length > 0 ? out : null;
};

/** Whether keyframes move the picture (zoom, place or turn). */
export const keysMove = (keys) => Boolean(keys) && ['zoom', 'x', 'y', 'rotation', 'tiltX', 'tiltY'].some((p) => keys[p]?.length > 0);

/** Whether a picture is turned in depth (3D): it is then drawn by its corners, frame by frame. */
export const isTilted = (transform, keys) => Boolean(transform?.tiltX || transform?.tiltY || keys?.tiltX?.length || keys?.tiltY?.length);

/** Whether keyframes cut the picture's sides over time. */
export const keysCrop = (keys) => Boolean(keys) && CROP_KEYS.some((p) => keys[p]?.length > 0);

/** A share `U` (an expression, 0–1) shaped by ease `e`, as an ffmpeg expression: clipPlacement.js easeShare. */
const easeExpr = (e, U) => {
  switch (e) {
    case 'in':
      return `pow(${U},2)`;
    case 'out':
      return `(1-pow(1-${U},2))`;
    case 'inOut':
      return `(pow(${U},2)*(3-2*${U}))`;
    default:
      return U;
  }
};

/** The same as an ffmpeg expression of `T` (an expression of time, seconds). */
export const keyExpr = (list, T, fallback) => {
  if (!list || list.length === 0) return num(fallback, 6);
  if (list.every((k) => k.v === list[0].v)) return num(list[0].v, 6);
  let expr = num(list[list.length - 1].v, 6);
  for (let n = list.length - 2; n >= 0; n--) {
    const a = list[n];
    const b = list[n + 1];
    const span = b.t - a.t;
    const U = `((${T}-${num(a.t, 4)})/${num(span, 4)})`;
    const piece = span > 0 && a.e !== 'hold' && b.v !== a.v ? `${num(a.v, 6)}+(${num(b.v - a.v, 6)})*${easeExpr(a.e, U)}` : span > 0 ? num(a.v, 6) : num(b.v, 6);
    expr = `if(lt(${T},${num(b.t, 4)}),${piece},${expr})`;
  }
  return `if(lt(${T},${num(list[0].t, 4)}),${num(list[0].v, 6)},${expr})`;
};

/**
 * Keyed crop on a picture stretched to the frame (`width` × `height`): its
 * cut sides made clear, frame by frame (the sum's T is the filter's time, `from0`
 * seconds after the keyframes' clock's 0 here). `base` is the plain crop.
 */
export const cropMask = (keys, base, from0, width, height) => {
  const T = `(${num(from0, 4)}+T)`;
  const L = keyExpr(keys?.cropLeft, T, base.left);
  const R = keyExpr(keys?.cropRight, T, base.right);
  const Tp = keyExpr(keys?.cropTop, T, base.top);
  const B = keyExpr(keys?.cropBottom, T, base.bottom);
  return sidesMask({ across: `gte(X,W*(${L}))*lt(X,W*(1-(${R})))`, down: `gte(Y,H*(${Tp}))*lt(Y,H*(1-(${B})))`, width, height });
};

/**
 * A picture moved by keyframes, drawn by ffmpeg's perspective filter: the
 * input (the kept part stretched to the frame's `width` × `height`, with 2
 * clear pixels round it) lands where `layerPlacement` puts the kept part at
 * each frame. `T` is the frame's time on the keyframes' clock; `w`, `h` the
 * clip fitted in the frame at zoom 1 and `crop` its cut sides. Lay the
 * result at -2, -2.
 */
export const movingCorners = ({ keys, base, crop, w, h, width, height, T }) => {
  const Z = `(${keyExpr(keys?.zoom, T, base.zoom)})`;
  const X = `(${keyExpr(keys?.x, T, base.x)})`;
  const Y = `(${keyExpr(keys?.y, T, base.y)})`;
  const R = `((${keyExpr(keys?.rotation, T, base.rotation)})*PI/180)`;
  const tilted = isTilted(base, keys);
  const A = tilted ? `((${keyExpr(keys?.tiltX, T, base.tiltX ?? 0)})*PI/180)` : null;
  const B = tilted ? `((${keyExpr(keys?.tiltY, T, base.tiltY ?? 0)})*PI/180)` : null;
  const { left = 0, right = 0, top = 0, bottom = 0 } = crop || {};
  // Each corner of the kept part from the whole picture's middle, unzoomed; turned in depth (3D) about that middle when tilted.
  const halfW = num((w * (1 - left - right) * (width + 4)) / (2 * width), 6);
  const halfH = num((h * (1 - top - bottom) * (height + 4)) / (2 * height), 6);
  const dx = num(((left - right) / 2) * w, 6);
  const dy = num(((top - bottom) / 2) * h, 6);
  const cx = `(${num(width / 2, 3)}+${width}*${X})`;
  const cy = `(${num(height / 2, 3)}+${height}*${Y})`;
  const corner = (su, sv) => {
    const lx = `(${dx}+(${su})*${halfW})`;
    const ly = `(${dy}+(${sv})*${halfH})`;
    const p = tilted ? tiltExpr(lx, ly, A, B, num(TILT_DEPTH * height, 3)) : { x: lx, y: ly };
    return [`${cx}+${Z}*((${p.x})*cos(${R})-(${p.y})*sin(${R}))+2`, `${cy}+${Z}*((${p.x})*sin(${R})+(${p.y})*cos(${R}))+2`];
  };
  const points = [corner(-1, -1), corner(1, -1), corner(-1, 1), corner(1, 1)];
  const args = points.flatMap(([x, y], n) => [`x${n}='${x}'`, `y${n}='${y}'`]).join(':');
  return `pad=${width + 4}:${height + 4}:2:2:color=black@0,perspective=${args}:sense=destination:eval=frame:interpolation=linear`;
};

/** ffmpeg's frames per second from its `-i` report; 30 when it says none. */
export const reportFps = (report = '') => {
  const m = /Video:[^\n]*?, (\d+(?:\.\d+)?) fps/.exec(report);
  const fps = m ? Number(m[1]) : 0;
  return fps >= 10 && fps <= 120 ? fps : 30;
};

export { duckRatio };

/**
 * A clip file's picture as it plays (ffmpeg turns a phone video by its
 * rotation, so its width and height swap), and its length; from its `-i` report.
 */
export const clipPictureSize = (report = '') => {
  const streams = readStreams(report);
  return { ...(streams.width ? shownPicture(report, streams) : { width: streams.width, height: streams.height }), duration: streams.duration };
};
/** A picture with wide or narrow pixels (HDV, XDCAM, DV) at the size it is shown, before anything is measured on it. */
const squarePixels = (size) => (size?.square ? [`scale=${size.width}:${size.height}:flags=lanczos`, 'setsar=1'] : []);

/** A clip's look and timing settings from the request: checked to be numbers, held in range; anything unset is as an old clip has it. */
/** The wipes, slides and iris a clip can come in with (services/videoEdit.ts WipeKind). */
const REVEALS = new Set([
  'wipeLeft', 'wipeRight', 'wipeUp', 'wipeDown', 'slideLeft', 'slideRight', 'slideUp', 'slideDown', 'iris',
  'whipLeft', 'whipRight', 'zoomBlur', 'lightLeak',
]);
/** The moving ones (services/videoEdit.ts motionWipeAt): blur, zoom, warm light and a fade up as they come in. */
const MOTION_REVEALS = new Set(['whipLeft', 'whipRight', 'zoomBlur', 'lightLeak']);

/**
 * A moving transition's filters on a layer `w`×`h` (filter time 0 at its
 * start, `R` seconds long), matching motionWipeAt in services/videoEdit.ts:
 * a whip smears sideways (strong, then softer); a zoom blur rushes in from
 * 1.35× and soft to sharp; a light leak washes it warm and bright, peaking a
 * third of the way in. Zoom blur and light leak also fade it up. A whip's
 * flight itself is the overlay's move (slideShift).
 */
export const motionRevealFilters = (kind, R, w, h, fps, frameWidth) => {
  if (!MOTION_REVEALS.has(kind) || !(R > 0)) return [];
  const r = num(R, 4);
  const at = (share) => num(R * share, 4);
  const out = [];
  if (kind === 'whipLeft' || kind === 'whipRight') {
    const strong = Math.max(2, Math.min(1024, Math.round(frameWidth * 0.03)));
    const soft = Math.max(1, Math.round(strong / 3));
    out.push(`avgblur=sizeX=${strong}:sizeY=1:enable='lt(t,${at(0.4)})'`, `avgblur=sizeX=${soft}:sizeY=1:enable='between(t,${at(0.4)},${at(0.75)})'`);
    return out;
  }
  if (kind === 'zoomBlur') {
    // The picture drawn bigger about its middle, 1.35× at the start easing to 1× (frame count, as perspective has no t).
    const Z = `(1+0.35*pow(1-clip(in/${num(fps, 3)}/${r},0,1),3))`;
    const cx = num(w / 2, 3);
    const cy = num(h / 2, 3);
    const corner = (su, sv) => [`${cx}+(${su})*${cx}*${Z}`, `${cy}+(${sv})*${cy}*${Z}`];
    const args = [corner(-1, -1), corner(1, -1), corner(-1, 1), corner(1, 1)].flatMap(([x, y], n) => [`x${n}='${x}'`, `y${n}='${y}'`]).join(':');
    out.push(`perspective=${args}:sense=destination:eval=frame:interpolation=linear`);
    const sigma = Math.max(1, frameWidth * 0.012);
    out.push(`gblur=sigma=${num(sigma, 2)}:enable='lt(t,${at(0.3)})'`, `gblur=sigma=${num(sigma / 2.5, 2)}:enable='between(t,${at(0.3)},${at(0.65)})'`);
    out.push(`fade=t=in:st=0:d=${at(0.4)}:alpha=1`);
    return out;
  }
  // Light leak: L rises to 1 by a third of the way, then falls to 0 at the end.
  const P = `clip(T/${r},0,1)`;
  const L = `if(lt(${P},0.35),${P}/0.35,(1-${P})/0.65)`;
  out.push(
    `geq=r='min(255,r(X,Y)*(1+0.5*${L})+95*${L})':g='min(255,g(X,Y)*(1+0.25*${L})+45*${L})':b='max(0,b(X,Y)*(1-0.15*${L}))':` +
      `a='alpha(X,Y)*min(1,1.6*T/${r})':enable='lt(t,${r})'`
  );
  return out;
};

/**
 * A wipe or iris as a mask on a layer's alpha (quickMask.js), in frame pixels: the
 * piece sits at `x0`,`y0` in a `w`×`h` frame, and `P` is how far in it is.
 * Left, Right, Up (top), Down (bottom): the edge it comes from.
 */
export const revealMask = (kind, x0, y0, w, h, P) => {
  const X = `(X+${num(x0, 2)})`;
  const Y = `(Y+${num(y0, 2)})`;
  switch (kind) {
    case 'wipeLeft':
      return `lt(${X},${w}*${P})`;
    case 'wipeRight':
      return `gt(${X},${w}*(1-${P}))`;
    case 'wipeUp':
      return `lt(${Y},${h}*${P})`;
    case 'wipeDown':
      return `gt(${Y},${h}*(1-${P}))`;
    case 'iris':
      return `lt(hypot(${X}-${num(w / 2, 2)},${Y}-${num(h / 2, 2)}),${P}*${num(Math.hypot(w, h) / 2, 2)})`;
    default:
      return null;
  }
};

/** A slide as a move of the layer, in frame pixels: how far it is off at `P` of the way in. */
const slideShift = (kind, w, h, P) => {
  const rest = `(1-${P})`;
  if (kind === 'slideLeft') return { x: `-${w}*${rest}`, y: '0' };
  if (kind === 'slideRight') return { x: `${w}*${rest}`, y: '0' };
  if (kind === 'slideUp') return { x: '0', y: `-${h}*${rest}` };
  if (kind === 'slideDown') return { x: '0', y: `${h}*${rest}` };
  // A whip flies in fast and settles (ease out), from beyond its side.
  if (kind === 'whipLeft') return { x: `-${w}*pow(${rest},3)`, y: '0' };
  if (kind === 'whipRight') return { x: `${w}*pow(${rest},3)`, y: '0' };
  return null;
};

/** A clip's mask (services/clipMask.ts), held in range; null when it has none. */
export const maskSettings = (raw) => {
  if (!raw || typeof raw !== 'object' || (raw.shape !== 'ellipse' && raw.shape !== 'rect')) return null;
  const n = (v, lo, hi, d) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : d);
  return { shape: raw.shape, x: n(raw.x, -0.5, 1.5, 0.5), y: n(raw.y, -0.5, 1.5, 0.5), w: n(raw.w, 0.02, 3, 0.7), h: n(raw.h, 0.02, 3, 0.7), feather: n(raw.feather, 0, 0.5, 0.15), invert: raw.invert === true };
};

/** A mask on the clip's own frames (W×H of its file), on its alpha: the same shape as maskAlpha. */
export const maskFilter = (m) => {
  const f = num(Math.max(0.001, m.feather), 4);
  const u = `(X+0.5)/W`;
  const v = `(Y+0.5)/H`;
  const inside =
    m.shape === 'ellipse'
      ? `clip((1-hypot((${u}-${num(m.x, 4)})/${num(m.w / 2, 4)},(${v}-${num(m.y, 4)})/${num(m.h / 2, 4)}))/${f},0,1)`
      : `clip(min(1-abs(${u}-${num(m.x, 4)})/${num(m.w / 2, 4)},1-abs(${v}-${num(m.y, 4)})/${num(m.h / 2, 4)})/${f},0,1)`;
  return stillMask(m.invert ? `(1-${inside})` : inside);
};

/** True for a picture file, read from its first bytes: PNG, JPEG, GIF, BMP or WebP (the clip files are all named .media). */
export const isPictureFile = async (file) => {
  let handle;
  try {
    handle = await fs.promises.open(file, 'r');
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(12), 0, 12, 0);
    const b = buffer.subarray(0, bytesRead);
    return (
      (b.length >= 8 && b[0] === 0x89 && b.toString('ascii', 1, 4) === 'PNG') ||
      (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) ||
      (b.length >= 4 && b.toString('ascii', 0, 4) === 'GIF8') ||
      (b.length >= 10 && b.toString('ascii', 0, 2) === 'BM' && b.readUInt32LE(6) === 0) ||
      (b.length >= 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP')
    );
  } catch {
    return false;
  } finally {
    await handle?.close();
  }
};

/**
 * Seconds a stream is laid early. Its frames are where the video's own are, or
 * a hair after them (a WebM rounds its times to a thousandth, `fps=29.97` is
 * not quite 30000/1001): then V1 flashed through for its first frame, and each
 * of its own showed a frame late.
 */
const EARLY = 0.002;
/** A stream put at `seconds` of the film. On a fine clock first: ffmpeg cuts a time to its clock's step, and after `fps`, or from an MXF, a step is a whole frame. */
const startsAt = (seconds) => `settb=1/1000000,setpts='PTS-STARTPTS+${(seconds - EARLY).toFixed(5)}/TB'`;

export const insertSettings = (clip) => {
  const bad = () => new ApiError('A video clip has invalid settings: export again.', { status: 400, code: 'export_bad_insert' });
  const value = (v, fallback) => {
    if (v === undefined || v === null) return fallback;
    const n = Number(v);
    if (typeof v === 'boolean' || !Number.isFinite(n)) throw bad();
    return n;
  };
  const group = (raw, keys) => {
    if (raw === undefined || raw === null) return {};
    if (typeof raw !== 'object') throw bad();
    return Object.fromEntries(keys.map((k) => [k, value(raw[k], undefined)]).filter(([, v]) => v !== undefined));
  };
  const speed = value(clip.speed, 1);
  if (speed <= 0) throw bad();
  const fadeIn = value(clip.fadeIn, 0);
  const fadeOut = value(clip.fadeOut, 0);
  if (fadeIn < 0 || fadeOut < 0) throw bad();
  const look = clipLook({ transform: group(clip.transform, ['zoom', 'x', 'y', 'rotation', 'tiltX', 'tiltY']), crop: group(clip.crop, ['left', 'right', 'top', 'bottom']), opacity: value(clip.opacity, 1) });
  // A dip to black or white at either end (services/videoEdit.ts insertLayers).
  const dip = (raw) => {
    if (raw === undefined || raw === null) return undefined;
    const seconds = value(raw?.seconds, 0);
    if (typeof raw !== 'object' || seconds < 0 || (raw.color !== 'black' && raw.color !== 'white')) throw bad();
    return seconds > 0 ? { seconds, color: raw.color } : undefined;
  };
  const dipIn = dip(clip.dipIn);
  const dipOut = dip(clip.dipOut);
  // A wipe, slide or iris bringing it in (services/videoEdit.ts insertLayers).
  let reveal;
  if (clip.reveal !== undefined && clip.reveal !== null) {
    const seconds = value(clip.reveal?.seconds, 0);
    if (typeof clip.reveal !== 'object' || seconds < 0 || !REVEALS.has(clip.reveal.kind)) throw bad();
    if (seconds > 0) reveal = { seconds, kind: clip.reveal.kind };
  }
  const keys = keySettings(clip.keys);
  const mask = maskSettings(clip.mask);
  // Pack 5: a still (image, solid colour, blur box), its blur box and strength, its blend mode, and stabilise.
  const still = STILLS.has(clip.still) ? clip.still : undefined;
  const box = still === 'blur' ? { w: Math.min(1, Math.max(0.02, value(clip.box?.w, 0.25))), h: Math.min(1, Math.max(0.02, value(clip.box?.h, 0.34))) } : undefined;
  const blur = still === 'blur' ? Math.min(1, Math.max(0, value(clip.blur, 0.5))) : undefined;
  const blend = BLENDS[clip.blend] && clip.blend !== 'normal' && still !== 'blur' ? clip.blend : undefined;
  const stabilise = clip.stabilise === true && !still && clip.freeze !== true;
  // Effects (server/lib/clipFx.js): a speed ramp, green screen, glitch bursts, motion blur.
  const ramp = !still && clip.freeze !== true ? cleanRamp(clip.ramp) : null;
  const chroma = still === 'blur' ? null : cleanChroma(clip.chroma);
  let glitch = null;
  if (Array.isArray(clip.glitch) && still !== 'blur') {
    glitch = clip.glitch.slice(0, 400).map((g) => ({ a: value(g?.a, 0), b: value(g?.b, 0), shift: Math.min(0.1, Math.max(-0.1, value(g?.shift, 0))) })).filter((g) => g.b > g.a);
    if (!glitch.length) glitch = null;
  }
  const motionBlur = still === 'blur' ? 0 : Math.min(1, Math.max(0, value(clip.motionBlur, 0)));
  // Its own look (Clip inspector › Color): the same sums as a look on the Look lane, over all of it.
  const look1 = clip.look && still !== 'blur' ? lookSettings([{ ...clip.look, start: 0, end: LOOK_ALL }], 0, LOOK_ALL)[0] : null;
  // In an HDR film: the table that brings its camera's log in (services/hdrRoom.ts).
  // Several, or for a part of it, where a look on the lane says which camera it was; times on the clip's own clock.
  const enter = clip.enter && !still ? lookSettings([clip.enter].flat().slice(0, 50).map((e) => ({ ...e, start: value(e?.start, 0), end: value(e?.end, LOOK_ALL) })), 0, LOOK_ALL).filter((e) => e.lut) : [];
  // One side of the person coloured, or what is behind them blurred, on the clip's own clock.
  const person = clip.person && still !== 'blur' ? personLooks([{ ...clip.person, start: 0, end: LOOK_ALL }], 0, LOOK_ALL)[0] : null;
  return {
    ...(EFFECT_NAME.test(clip.effects) && still !== 'blur' && { effects: clip.effects }),
    ...(look1 && { grade: look1 }),
    ...(enter.length > 0 && { enter }),
    ...(person && { person }),
    ...((clip.slow === 'blend' || clip.slow === 'smooth') && !still && clip.freeze !== true && { slow: clip.slow }),
    speed: Math.min(4, Math.max(0.25, speed)),
    freeze: clip.freeze === true || Boolean(still),
    fadeIn,
    fadeOut,
    ...(dipIn && { dipIn }),
    ...(dipOut && { dipOut }),
    ...(reveal && { reveal }),
    ...look,
    ...(keys && { keys }),
    ...(still && { still }),
    ...(box && { box, blur }),
    ...(blend && { blend }),
    ...(clip.ownColor === true && still !== 'blur' && { ownColor: true }),
    ...(stabilise && { stabilise }),
    ...(mask && still !== 'blur' && { mask }),
    ...(ramp && { ramp }),
    ...(chroma && { chroma }),
    ...(glitch && { glitch, glitchAmount: Math.min(1, Math.max(0.05, value(clip.glitchAmount, 0.5))) }),
    ...(motionBlur > 0 && { motionBlur }),
  };
};

/** Whether a file's picture is HDR (PQ or HLG), from its `-i` report. */
export const isHdr = (report = '') => /Video:[^\n]*\b(smpte2084|arib-std-b67)\b/.test(report);
/** How an HDR file is read: brought to ordinary colours, or as it is said (`hdrIn`, in an HDR film). */
const hdrRead = (hdr) => (typeof hdr === 'string' ? hdr : HDR_TO_NORMAL);
/** HDR brought to ordinary colours: its light worked out, squeezed into what a normal screen shows, and written as BT.709. */
export const HDR_TO_NORMAL = 'zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p';

/** Slow motion's in-between frames: enough of them that the slowest part has one for each of the MP4's (`fps`); none at full speed. */
export const slowFilter = (slow, slowest, fps) => {
  if ((slow !== 'blend' && slow !== 'smooth') || !(slowest < 0.95)) return null;
  const rate = num(Math.min(240, fps / Math.max(0.1, slowest)), 3);
  return `minterpolate=fps=${rate}:mi_mode=${slow === 'blend' ? 'blend' : 'mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1'}`;
};

/** Loudness targets (pack 6): integrated LUFS, true peak, range. Off unless the export asks. */
export const LOUDNESS_TARGETS = { youtube: { I: -14, TP: -1, LRA: 11 }, broadcast: { I: -23, TP: -1, LRA: 7 } };

/** loudnorm's measure report from ffmpeg's log; null when it isn't there. */
export const loudnormReport = (log = '') => {
  const at = log.lastIndexOf('"input_i"');
  if (at < 0) return null;
  const open = log.lastIndexOf('{', at);
  const close = log.indexOf('}', at);
  try {
    const r = JSON.parse(log.slice(open, close + 1));
    const n = (v) => Number(v);
    const out = { I: n(r.input_i), TP: n(r.input_tp), LRA: n(r.input_lra), thresh: n(r.input_thresh), offset: n(r.target_offset) };
    // Silence reads −inf: nothing to bring up.
    return Object.values(out).every(Number.isFinite) ? out : null;
  } catch {
    return null;
  }
};

/** Runs ffmpeg and gives back its log. */
const runForLog = (binary, args, signal) =>
  new Promise((resolve, reject) => {
    const child = spawn(binary, args);
    const onAbort = () => child.kill('SIGKILL');
    signal?.addEventListener('abort', onAbort, { once: true });
    let log = '';
    child.stderr.on('data', (chunk) => {
      log += chunk.toString();
      if (log.length > 200000) log = log.slice(-100000);
    });
    child.on('error', reject);
    child.on('close', (code) => {
      signal?.removeEventListener('abort', onAbort);
      if (signal?.aborted) return reject(new Error('cancelled'));
      if (code === 0) resolve(log);
      else reject(new Error(`ffmpeg exited with code ${code}: ${log.slice(-600)}`));
    });
  });

/** Video edit's stills (services/videoEdit.ts StillKind). */
const STILLS = new Set(['image', 'solid', 'blur']);
/** Blend modes as ffmpeg's blend filter names them. */
export const BLENDS = { normal: 'normal', screen: 'screen', multiply: 'multiply', overlay: 'overlay', add: 'addition' };

/** A path inside a filter's option, quoted: forward slashes, the drive's colon escaped. */
export const filterPath = (file) => `'${String(file).replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "'\\''")}'`;

/** A blur box's sigma at `height` lines: services/videoEdit.ts blurSigma. */
export const blurSigmaAt = (blur, height) => (2 + 28 * Math.min(1, Math.max(0, Number.isFinite(blur) ? blur : 0.5))) * (height / 1080);

/**
 * A blur box (services/videoEdit.ts): the picture under it cut out at its box,
 * blurred and laid back, its place following its position keyframes, with
 * its opacity and fades. Output time `t`; `start` is the export's trim start.
 */
export const blurPlan = (clip, { start = 0, end, frame }) => {
  const shown = Math.max(clip.start, start) - start;
  const hidden = Math.min(clip.end, end) - start;
  if (!(hidden > shown + 0.0005)) return null;
  const look = clipLook(clip);
  const even = (n) => Math.max(2, Math.round(n / 2) * 2);
  const w = Math.min(frame.width, even((clip.box?.w ?? 0.25) * frame.width));
  const h = Math.min(frame.height, even((clip.box?.h ?? 0.34) * frame.height));
  // Its keyframes count from the clip's start; output time t is that plus (clip.start − start).
  const T = `(t-${num(clip.start - start, 4)})`;
  const X = keyExpr(clip.keys?.x, T, look.transform.x);
  const Y = keyExpr(clip.keys?.y, T, look.transform.y);
  const left = `clip(${frame.width}*(0.5+(${X}))-${w / 2},0,${frame.width - w})`;
  const top = `clip(${frame.height}*(0.5+(${Y}))-${h / 2},0,${frame.height - h})`;
  const filters = [`crop=w=${w}:h=${h}:x='${left}':y='${top}'`, `gblur=sigma=${num(blurSigmaAt(clip.blur, frame.height), 3)}`];
  const length = clip.end - clip.start;
  const fadeIn = Math.min(length, Math.max(0, Number(clip.fadeIn) || 0));
  const fadeOut = Math.min(length, Math.max(0, Number(clip.fadeOut) || 0));
  const opacityKeyed = clip.keys?.opacity?.length > 0;
  if (fadeIn > 0 || fadeOut > 0 || look.opacity < 0.9995 || opacityKeyed) {
    filters.push('format=rgba');
    if (!opacityKeyed && look.opacity < 0.9995) filters.push(`colorchannelmixer=aa=${num(look.opacity, 4)}`);
    if (fadeIn > 0) filters.push(`fade=t=in:st=${num(clip.start - start, 3)}:d=${num(fadeIn, 3)}:alpha=1`);
    if (fadeOut > 0) filters.push(`fade=t=out:st=${num(clip.end - fadeOut - start, 3)}:d=${num(fadeOut, 3)}:alpha=1`);
  }
  return { filters, overlay: `overlay=x='${left}':y='${top}':format=auto:enable='gte(t,${num(shown, 3)})*lt(t,${num(hidden, 3)})'` };
};

const num = (v, places = 3) => {
  const s = Number(v).toFixed(places).replace(/\.?0+$/, '');
  return s === '-0' ? '0' : s;
};

/** A clip's picture in more than 8 bits, with its see-through; and the filters that leave it so. */
const DEEP_CLIP = 'format=gbrap12le';
const KEEPS_DEEP = /^(settb|setpts|tpad|trim|scale|crop|setsar|setparams|zscale|lut3d|colorchannelmixer|null|format=gbrap12le|format=gbrp\|gbrap)/;

/**
 * One clip's picture as ffmpeg draws it (services/videoEdit.ts `insertLayers`
 * gives the layer: `start`/`end` on the timeline, the file's time `from` at
 * `start`, `speed`, `freeze`, `fadeIn`/`fadeOut`, `opacity`, `transform`,
 * `crop`; `width`/`height` are the clip's own picture size, `duration` its
 * file's length when known). `start`/`end` here are the export's kept
 * stretch and `frame` the MP4's size. Null when nothing of it shows.
 *
 * Its filters, in order: one frame held (freeze) or the file sped up or
 * slowed, its last frame held past the file's end (a dissolve's tail), the
 * part of the picture that lands in the frame cut out and scaled to its size,
 * turned on a clear ground, its opacity and fades on its alpha; then laid
 * with its middle where `layerPlacement` puts it, in output time.
 */
export const insertPlan = (clip, { start = 0, end, frame, fps = 30, deep = false }) => {
  const length = clip.end - clip.start;
  const lead = Math.max(0, start - clip.start);
  const until = Math.min(length, end - clip.start);
  if (!(until > lead + 0.0005)) return null;
  const look = clipLook(clip);
  const keys = clip.keys || null;
  const fadesKeyed = keys?.opacity?.length > 0;
  if (fadesKeyed ? keys.opacity.every((k) => k.v <= 0) : look.opacity <= 0) return null;
  const cropKeyed = keysCrop(keys);
  const moving = keysMove(keys) || cropKeyed || isTilted(look.transform, keys);
  const size = clip.width > 0 && clip.height > 0 ? { width: clip.width, height: clip.height } : frame;
  const place = layerPlacement(look, size, frame);
  // A keyframed clip is drawn whole every frame; a still one only where it lands in the frame.
  const part = moving ? null : visiblePart(place, look.transform.rotation, frame);
  if (!moving && !part) return null;
  const freeze = Boolean(clip.freeze);
  const speed = freeze ? 1 : Math.min(4, Math.max(0.25, Number(clip.speed) || 1));
  const fadeIn = Math.min(length, Math.max(0, Number(clip.fadeIn) || 0));
  const fadeOut = Math.min(length, Math.max(0, Number(clip.fadeOut) || 0));
  const dipIn = clip.dipIn ? Math.min(length, Math.max(0, Number(clip.dipIn.seconds) || 0)) : 0;
  const dipOut = clip.dipOut ? Math.min(length, Math.max(0, Number(clip.dipOut.seconds) || 0)) : 0;
  const tail = Math.max(fadeOut, dipOut);
  const reveal = clip.reveal && REVEALS.has(clip.reveal.kind) ? { kind: clip.reveal.kind, seconds: Math.min(length, Math.max(0, Number(clip.reveal.seconds) || 0)) } : null;
  const revealIn = reveal?.seconds ?? 0;
  // Where its own filters start, seconds after the layer's start: at the trim when no fade is cut by it, else early enough to draw the fade whole.
  let from0 = Math.min(lead, tail > 0 ? length - tail : Infinity);
  if (from0 < Math.max(fadeIn, dipIn, revealIn)) from0 = 0;
  from0 = Math.max(0, from0);
  const inPoint = Math.max(0, Number(clip.from) || 0);
  // A speed ramp: its file's time at each moment of the clip, in steps (server/lib/clipFx.js).
  const steps = !freeze && clip.ramp ? rampSteps(clip.ramp, Math.max(length, until)) : null;
  let seek = freeze ? inPoint : inPoint + (steps ? rampSource(steps, from0) : from0 * speed);
  // A still from the very end of its file: a little before it, so there is a frame to hold.
  if (freeze && clip.duration > 0) seek = Math.min(seek, Math.max(0, clip.duration - 0.1));
  const span = until - from0;

  /** Its file as the timeline plays it: what the page draws its effects on, and else what everything below starts from. */
  const read = clip.hdr ? [hdrRead(clip.hdr)] : [];
  // Stabilise: the detect pass's moves undone first, on the file's own frames (renderVideoExport ran it on the same stretch).
  if (!freeze && clip.stabFile) read.push(`vidstabtransform=input=${filterPath(clip.stabFile)}:smoothing=15:optzoom=1:interpol=bilinear`);
  read.push(...squarePixels(clip));
  const between = freeze ? null : slowFilter(clip.slow, steps ? Math.min(...steps.map((p) => p.v)) : speed, fps);
  if (between) read.push(between);
  if (freeze) read.push('trim=end_frame=1', 'setpts=PTS-STARTPTS');
  else if (steps) read.push(rampSetpts(steps, from0));
  else read.push(Math.abs(speed - 1) < 0.0005 ? 'setpts=PTS-STARTPTS' : `setpts=(PTS-STARTPTS)/${num(speed, 4)}`);
  const whole = [`tpad=stop_mode=clone:stop_duration=${span.toFixed(3)}`, `trim=duration=${span.toFixed(3)}`];
  read.push(...whole);
  // With its effects drawn on it, it is a file of exactly this stretch, see-through where they left it so.
  const filters = clip.madeFile ? ['setpts=PTS-STARTPTS', clearFilter(`mk${(personMade += 1)}`), ...whole] : [...read];
  if (!clip.hdr) filters.push(...to709(clip.matrix));
  // An HDR film: an ordinary clip comes in as bright as it is on an ordinary screen, one in a camera's log as the light it filmed. What the page drew on is ordinary too.
  // A green screen is taken out before that: its colour was picked on the picture as it is.
  const keyed = clip.chroma ? [colourOut(chromaMatrix(cleanChroma(clip.chroma)))] : [];
  const entering = clip.roomCube && (!clip.hdr || clip.madeFile);
  if (entering) filters.push(...keyed, ...v1IntoRoom({ cube: clip.roomCube, enters: clip.roomEnters ?? [] }, from0, { clear: true, until: from0 + span }));
  // One side of the person coloured, and what is behind them blurred, on the file's own frames; `CUT_AT` is the cut's input once it has a number.
  // The picture as it is here: one the page drew on comes back at the size it was drawn at.
  const here = clip.madeFile ? passSize(size) : size;
  if (clip.person && clip.width > 0 && clip.height > 0) {
    const p = clip.person;
    const name = `pc${(personMade += 1)}`;
    const box = { ...here, start: 0, end: span + 0.1, at: p.at - from0, only: p.only, blur: p.blur };
    // In the chain's own middle: what comes in is named, and what goes out is what comes next.
    filters.push([`null[${name}in]`, ...personFilters({ ...box, input: `[${name}in]`, mask: CUT_AT, output: '', name, grade: p.grade ? lookFilter({ ...p.grade, start: 0, end: LOOK_ALL }, 0, box) : '' })].join(';'));
  }
  // A mask on the file's own frames, before it is cut to what lands in the frame (its shares are of the whole picture).
  const mask = clip.mask ? maskSettings(clip.mask) : null;
  if (mask) filters.push(maskFilter(mask));
  // Green screen: the key colour made clear and its spill greyed, the same matrix the preview's SVG filter runs.
  if (!entering) filters.push(...keyed);
  if (clip.grade) filters.push(deep ? DEEP_CLIP : 'format=rgba', lookFilter(clip.grade, 0, { fx: false, deep }), ...(clip.grade.fx ? [clearKept(clip.grade.fx, here)] : []));

  if (moving) {
    // Keyframed: the kept part stretched to the frame, then moved, zoomed and turned frame by frame.
    // Keyed crop: the whole picture goes through, its cut sides made clear frame by frame (it stays where it was in the whole picture).
    const { left, right, top, bottom } = look.crop;
    if (!cropKeyed && (left > 0 || right > 0 || top > 0 || bottom > 0)) {
      filters.push(`crop=w=iw*${num(1 - left - right, 6)}:h=ih*${num(1 - top - bottom, 6)}:x=iw*${num(left, 6)}:y=ih*${num(top, 6)}:exact=1`);
    }
    filters.push(`scale=${frame.width}:${frame.height}:flags=lanczos`, 'setsar=1', 'format=rgba', `fps=${num(fps, 3)}`);
    if (cropKeyed) filters.push(cropMask(keys, look.crop, from0, frame.width, frame.height));
    const cropIn = cropKeyed ? null : look.crop;
    filters.push(movingCorners({ keys, base: look.transform, crop: cropIn, w: place.w, h: place.h, width: frame.width, height: frame.height, T: `(${num(from0, 4)}+in/${num(fps, 3)})` }));
  } else {
    // The kept part's picture: only the piece that lands in the frame, cut from the file's own pixels.
    const { left, right, top, bottom } = look.crop;
    const keptX = 1 - left - right;
    const keptY = 1 - top - bottom;
    const fx0 = (part.u0 + place.keptWidth / 2) / place.keptWidth;
    const fx1 = (part.u1 + place.keptWidth / 2) / place.keptWidth;
    const fy0 = (part.v0 + place.keptHeight / 2) / place.keptHeight;
    const fy1 = (part.v1 + place.keptHeight / 2) / place.keptHeight;
    const cx = left + keptX * fx0;
    const cw = keptX * (fx1 - fx0);
    const cy = top + keptY * fy0;
    const ch = keptY * (fy1 - fy0);
    if (cx > 0.00001 || cy > 0.00001 || cw < 0.99999 || ch < 0.99999) {
      filters.push(`crop=w=iw*${num(cw, 6)}:h=ih*${num(ch, 6)}:x=iw*${num(cx, 6)}:y=ih*${num(cy, 6)}:exact=1`);
    }
    const sw = Math.max(2, Math.round(part.u1 - part.u0));
    const sh = Math.max(2, Math.round(part.v1 - part.v0));
    filters.push(`scale=${sw}:${sh}:flags=lanczos`, 'setsar=1', 'format=rgba');
    const turn = ((look.transform.rotation % 360) + 360) % 360;
    if (turn > 0.0001 && turn < 359.9999) {
      const a = num((look.transform.rotation * Math.PI) / 180, 6);
      filters.push(`rotate=a=${a}:ow=rotw(${a}):oh=roth(${a}):fillcolor=black@0`);
    }
  }
  if (fadesKeyed) {
    // Opacity keyframes: one step of see-through for each stretch it stays within 1/50 of (filter time is 0 at from0 here).
    const step = 1 / Math.max(10, fps);
    let runStart = from0;
    let runLevel = null;
    const close = (at) => {
      if (runLevel !== null && runLevel < 0.9995) filters.push(`colorchannelmixer=aa=${num(runLevel, 4)}:enable='between(t,${num(runStart - from0, 4)},${num(at - from0 - 0.0005, 4)})'`);
    };
    for (let at = from0; at < until + step; at += step) {
      const level = Math.round(Math.min(1, Math.max(0, keyValue(keys.opacity, at, look.opacity))) * 50) / 50;
      if (level === runLevel) continue;
      close(at);
      runStart = at;
      runLevel = level;
    }
    close(until + step);
  } else if (look.opacity < 0.9995) filters.push(`colorchannelmixer=aa=${num(look.opacity, 4)}`);
  // Dips: the colour channels to black or white, the see-through edges kept (plain "black" would fade those too).
  // In an HDR film white is as on paper, not as bright as the screen goes.
  const dipColor = (c) => (c === 'white' ? (clip.roomCube ? '0xBFBFBF' : 'white') : 'black@0.99');
  if (dipIn > 0 && from0 === 0) filters.push(`fade=t=in:st=0:d=${dipIn.toFixed(3)}:c=${dipColor(clip.dipIn.color)}`);
  if (dipOut > 0) filters.push(`fade=t=out:st=${(length - dipOut - from0).toFixed(3)}:d=${dipOut.toFixed(3)}:c=${dipColor(clip.dipOut.color)}`);
  if (fadeIn > 0 && from0 === 0) filters.push(`fade=t=in:st=0:d=${fadeIn.toFixed(3)}:alpha=1`);
  if (fadeOut > 0) filters.push(`fade=t=out:st=${(length - fadeOut - from0).toFixed(3)}:d=${fadeOut.toFixed(3)}:alpha=1`);
  // A wipe or iris: its alpha masked while it comes in, in frame pixels (filter time is 0 at from0 here).
  const pieceW = moving ? frame.width : Math.max(2, Math.round(part.u1 - part.u0));
  const pieceH = moving ? frame.height : Math.max(2, Math.round(part.v1 - part.v0));
  const pieceAt = moving ? { x: -2, y: -2 } : (() => {
    const r0 = (look.transform.rotation * Math.PI) / 180;
    const uc0 = (part.u0 + part.u1) / 2;
    const vc0 = (part.v0 + part.v1) / 2;
    return { x: place.centerX + uc0 * Math.cos(r0) - vc0 * Math.sin(r0) - pieceW / 2, y: place.centerY + uc0 * Math.sin(r0) + vc0 * Math.cos(r0) - pieceH / 2 };
  })();
  if (reveal && revealIn > 0 && from0 === 0) {
    const mask = revealMask(reveal.kind, pieceAt.x, pieceAt.y, frame.width, frame.height, `clip(T/${num(revealIn, 4)},0,1)`);
    const coming = `enable='lt(t,${num(revealIn, 4)})'`;
    // Turned, the picture is as large as ffmpeg makes it: then the sum is done on all of it.
    const turned = !moving && Math.abs(look.transform.rotation % 360) > 0.0001;
    if (mask && (reveal.kind === 'iris' || turned)) filters.push(movingMask(mask, coming));
    else if (mask) filters.push(sidesMask({ [/Left|Right/.test(reveal.kind) ? 'across' : 'down']: mask, width: moving ? pieceW + 4 : pieceW, height: moving ? pieceH + 4 : pieceH, enable: coming }));
    filters.push(...motionRevealFilters(reveal.kind, revealIn, pieceW, pieceH, fps, frame.width));
  }
  // Glitch bursts and motion blur, on the layer as drawn (filter time 0 at from0).
  if (clip.glitch?.length) filters.push(...glitchFilters(clip.glitch, from0, pieceW, clip.glitchAmount ?? 0.5));
  if (blurFrames(clip.motionBlur) > 1) filters.push(`tmix=frames=${blurFrames(clip.motionBlur)}`);
  if (lead - from0 > 0.0005) filters.push(`trim=start=${(lead - from0).toFixed(3)}`);
  const shown = Math.max(0, clip.start + lead - start);
  const hidden = clip.start + until - start;
  filters.push(startsAt(shown));

  // In a 10-bit film a clip keeps its own 10 bits, unless something on it is drawn by a filter that knows 8 only.
  if (deep) {
    const eight = filters.lastIndexOf('format=rgba');
    if (eight >= 0 && filters.every((f, n) => n === eight || KEEPS_DEEP.test(f))) filters[eight] = DEEP_CLIP;
  }
  const enable = `enable='gte(t,${shown.toFixed(3)})*lt(t,${hidden.toFixed(3)})'`;
  // A slide: the layer laid off to one side, coming in over its first seconds (output time).
  const slide = reveal && revealIn > 0 ? slideShift(reveal.kind, frame.width, frame.height, `clip((t-${num(clip.start - start, 4)})/${num(revealIn, 4)},0,1)`) : null;
  const at = (base, shift) => (shift && shift !== '0' ? `'${base}+${shift}'` : base);
  const fileSpan = freeze ? 0 : steps ? rampSource(steps, until) - rampSource(steps, from0) : span * speed;
  const source = { filters: read, from0, span };
  if (clip.madeFile) seek = 0;
  if (moving) return { seek, fileSpan, filters, source, overlay: `overlay=x=${at('-2', slide?.x)}:y=${at('-2', slide?.y)}:format=auto:${enable}` };
  // The piece's middle, turned with the picture about the kept part's middle.
  const r = (look.transform.rotation * Math.PI) / 180;
  const uc = (part.u0 + part.u1) / 2;
  const vc = (part.v0 + part.v1) / 2;
  const x = place.centerX + uc * Math.cos(r) - vc * Math.sin(r);
  const y = place.centerY + uc * Math.sin(r) + vc * Math.cos(r);
  return {
    seek,
    fileSpan,
    filters,
    source,
    overlay: `overlay=x=${at(`${num(x, 2)}-w/2`, slide?.x)}:y=${at(`${num(y, 2)}-h/2`, slide?.y)}:format=auto:${enable}`,
  };
};

/**
 * Looks (services/videoLooks.ts): a colour grade over a stretch, as one 3 × 3
 * channel mix then a straight line per channel, the same sums the preview's
 * SVG filter runs. `look` is { start, end, matrix[9], slope[3], intercept[3] }
 * on the dub's clock; `start` is the export's trim start.
 */
/** A LUT's .cube text from its packed table (16-bit, red fastest), mixed with no change at `strength`. */
export const cubeFromPacked = ({ size, bytes, strength = 1 }) => {
  const lines = [`LUT_3D_SIZE ${size}`];
  const n = size;
  for (let b = 0; b < n; b++)
    for (let g = 0; g < n; g++)
      for (let r = 0; r < n; r++) {
        const i = ((b * n + g) * n + r) * 3;
        const id = [r / (n - 1), g / (n - 1), b / (n - 1)];
        const v = [0, 1, 2].map((c) => {
          const raw = bytes.readUInt16LE((i + c) * 2) / 65535;
          return id[c] + strength * (raw - id[c]);
        });
        lines.push(v.map((x) => x.toFixed(6)).join(' '));
      }
  return `${lines.join('\n')}\n`;
};

/** A look's hue curves as a .cube of 2 steps: black, white, and where the six pure colours go (some outside 0–1, which ffmpeg keeps until the end). */
export const hueCube = (corners) => {
  // r changes fastest: black, red, green, yellow, blue, magenta, cyan, white.
  const at = (k) => corners.slice(k * 3, k * 3 + 3);
  const rows = [[0, 0, 0], at(0), at(2), at(1), at(4), at(5), at(3), [1, 1, 1]];
  return `LUT_3D_SIZE 2\n${rows.map((v) => v.map((x) => x.toFixed(6)).join(' ')).join('\n')}\n`;
};

/** ffmpeg's curves points: "0/0 0.5/0.6 1/1". */
const curvePoints = (pts) => pts.map(([x, y]) => `${num(x, 4)}/${num(y, 4)}`).join(' ');

/** The end of a look over all of a clip. */
const LOOK_ALL = 1e6;

/** V1's effects (services/v1Fx.ts) from a request made safe, with only those the stretch exported reaches; at most 200. */
export const mainFxSettings = (raw, start, end) => {
  if (!Array.isArray(raw)) return [];
  const bad = () => new ApiError('An effect on the video has invalid settings: export again.', { status: 400, code: 'export_bad_effect' });
  return raw.slice(0, 600).flatMap((fx) => {
    const from = Number(fx?.start);
    const to = Number(fx?.end);
    if (!Number.isFinite(from) || !Number.isFinite(to) || from < 0 || to <= from) throw bad();
    if (to <= start || from >= end) return [];
    const chroma = cleanChroma(fx.chroma);
    const image = chroma && typeof fx.bg?.image === 'string' ? /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(fx.bg.image)?.[1] : null;
    const color = chroma && /^#[0-9a-f]{6}$/i.test(fx.bg?.color) ? fx.bg.color.toLowerCase() : '#000000';
    const glitch = Array.isArray(fx.glitch)
      ? fx.glitch.slice(0, 5000).map((g) => ({ a: Number(g?.a), b: Number(g?.b), shift: Math.min(0.1, Math.max(-0.1, Number(g?.shift) || 0)) })).filter((g) => g.b > g.a && g.a >= 0)
      : [];
    // Its speeds were scaled to keep the stretch's length, so they may pass a clip's own limits.
    const ramp = Array.isArray(fx.ramp) ? fx.ramp.slice(0, 40).map((p) => ({ t: Number(p?.t), v: Number(p?.v) })) : null;
    if (ramp && (ramp.length < 2 || ramp.some((p, n) => !Number.isFinite(p.t) || !(p.v >= 0.005 && p.v <= 200) || (n > 0 && p.t <= ramp[n - 1].t)))) throw bad();
    const motionBlur = Math.min(1, Math.max(0, Number(fx.motionBlur) || 0));
    const effects = EFFECT_NAME.test(fx.effects);
    // A transition of both pictures: the part of the stretch it is on, and the moment whose picture is held beside it.
    const [a, b] = [Number(fx.window?.from), Number(fx.window?.to)];
    const window = Number.isFinite(a) && Number.isFinite(b) && b > a ? { from: a, to: b } : null;
    const lead = effects && Number.isFinite(Number(fx.lead?.at)) && fx.lead ? { at: Math.max(0, Number(fx.lead.at)) } : null;
    if (window && (window.to <= start || window.from >= end)) return [];
    if (!chroma && !glitch.length && !ramp && !motionBlur && fx.stabilise !== true && !effects) return [];
    return [{ start: from, end: to, ...(window && { window }), ...(lead && { lead }), ...(effects && { effects: fx.effects }), ...(chroma && { chroma, color, ...(image && { image }) }), ...(glitch.length && { glitch, glitchAmount: Math.min(1, Math.max(0.05, Number(fx.glitchAmount) || 0.5)) }), ...(ramp && { ramp, ...((fx.slow === 'blend' || fx.slow === 'smooth') && { slow: fx.slow }) }), ...(motionBlur && { motionBlur }), ...(fx.stabilise === true && { stabilise: true }) }];
  });
};

/** Where an effect's stretch is read in V1's file and how long it plays: null when the export or the file does not reach it. */
export const mainFxSpan = (fx, { start, end, sourceDuration = null }) => {
  const from = Math.max(fx.start, start, fx.window?.from ?? 0);
  const to = Math.min(fx.end, end, fx.window?.to ?? Infinity, sourceDuration > 0 ? sourceDuration : Infinity);
  if (!(to - from > 0.02)) return null;
  const from0 = from - fx.start;
  const steps = fx.ramp ? rampSteps(fx.ramp, fx.end - fx.start) : null;
  const seek = steps ? fx.start + rampSource(steps, from0) : from;
  return { from, to, from0, steps, seek, span: to - from, fileSpan: steps ? rampSource(steps, to - fx.start) - rampSource(steps, from0) : to - from };
};

/** V1's file over an effect's stretch, as the timeline plays it: what everything else is drawn on. With Motion's effects on it already (`madeFile`) it is a file of exactly that. */
const mainFxRead = (fx, at, { fps, hdr }) => {
  const read = hdr && !fx.madeFile ? [hdrRead(hdr)] : [];
  if (fx.stabFile && !fx.madeFile) read.push(`vidstabtransform=input=${filterPath(fx.stabFile)}:smoothing=15:optzoom=1:interpol=bilinear`);
  const steps = fx.madeFile ? null : at.steps;
  const between = steps ? slowFilter(fx.slow, Math.min(...steps.map((p) => p.v)), fps) : null;
  if (between) read.push(between);
  return [...read, steps ? rampSetpts(steps, at.from0) : 'setpts=PTS-STARTPTS', `tpad=stop_mode=clone:stop_duration=${at.span.toFixed(3)}`, `trim=duration=${at.span.toFixed(3)}`];
};

/**
 * One V1 effect as filtergraph statements: V1's own file read again for that
 * stretch (`input`), its effects drawn at the file's size, laid over the
 * picture so far (`base`), into `output`. `size` is the file's picture.
 */
export const mainFxFilters = (fx, at, { input, image = null, base, output, name, start, size, fps = 30, hdr = false, matrix = null, room = null }) => {
  const out = [];
  const pre = [...(fx.madeFile ? [] : squarePixels(size)), ...(hdr ? [] : to709(matrix)), ...mainFxRead(fx, at, { fps, hdr })];
  // How an ordinary picture comes into an HDR film, each stretch of it by its own camera; what the page drew on an HDR video is ordinary, whatever it was before.
  const into = (clear) => (!room || (hdr && !fx.madeFile) ? [] : v1IntoRoom(hdr ? { cube: room.cube, enters: [] } : room, at.from, { clear, until: at.to }));
  const post = [];
  if (fx.glitch) post.push(...glitchFilters(fx.glitch, at.from0, size.width, fx.glitchAmount));
  if (blurFrames(fx.motionBlur) > 1) post.push(`tmix=frames=${blurFrames(fx.motionBlur)}`);
  const shown = at.from - start;
  post.push(startsAt(shown));
  if (fx.chroma) {
    // The colour taken out, over what is put behind it.
    out.push(`${input}${pre.join(',')},split=2[${name}a][${name}b]`, `[${name}a]format=rgba,drawbox=c=0x${fx.color.slice(1)}:t=fill[${name}c]`, `[${name}b]${[colourOut(chromaMatrix(fx.chroma), { opaque: true }), ...into(true)].join(',')}[${name}k]`);
    let behind = `[${name}c]`;
    if (image) {
      out.push(`${image}${matrix ? 'scale=in_color_matrix=bt601,format=gbrp,' : ''}scale=${size.width}:${size.height}:force_original_aspect_ratio=increase,crop=${size.width}:${size.height},setsar=1[${name}i]`, `${behind}[${name}i]overlay=0:0:eof_action=repeat[${name}d]`);
      behind = `[${name}d]`;
    }
    if (room) {
      out.push(`${behind}${ordinaryIn(room.cube).join(',')}[${name}o]`);
      behind = `[${name}o]`;
    }
    out.push(`${behind}[${name}k]overlay=0:0:format=${room ? 'yuv420p10' : 'auto'},${post.join(',')}[${name}]`);
  } else out.push(`${input}${[...pre, ...into(false), ...post].join(',')}[${name}]`);
  const laid = room ? 'yuv420p10' : 'auto';
  // Its last picture stays to the end of the stretch: in a video whose frames lie between the MP4's, the last of them came after the file's own end and went without.
  out.push(`${base}[${name}]overlay=0:0:eof_action=repeat:format=${laid}:enable='gte(t,${shown.toFixed(3)})*lt(t,${(at.to - start).toFixed(3)})'${output}`);
  return out;
};

/** The decoder a see-through WebM needs: ffmpeg's own read VP8 and VP9 without what is clear. Null for any other file. */
export const clearDecoder = (report) => (/alpha_mode\s*:\s*1/i.test(report || '') ? (/Video: vp9/i.test(report) ? 'libvpx-vp9' : /Video: vp8/i.test(report) ? 'libvpx' : null) : null);

/** Cut effects on V1 (services/cutFx.ts): checked, in range, only those the stretch exported reaches. */
const CUT_FX_KINDS = new Set(['whip', 'zoomBlur', 'lightLeak', 'flash', 'dip', 'glitch', 'smooth']);
export const cutFxSettings = (raw, start = 0, end = Infinity) => {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new ApiError('The cut effects are invalid: export again.', { status: 400, code: 'export_bad_cutfx' });
  return raw
    .filter((fx) => fx && typeof fx === 'object' && CUT_FX_KINDS.has(fx.kind) && Number.isFinite(Number(fx.at)))
    .map((fx) => ({ kind: fx.kind, at: Number(fx.at), seconds: Math.min(3, Math.max(0.1, Number(fx.seconds) || 0.5)) }))
    .filter((fx) => fx.at + fx.seconds / 2 > start && fx.at - fx.seconds / 2 < end)
    .slice(0, 200);
};

/**
 * One cut effect as filters on the whole picture (after the looks), on the
 * export's clock (t 0 at `start`), matching cutFxLook: P rises to 1 at the cut
 * and falls back to 0 `seconds`/2 either side. Blur goes up in three steps;
 * zoom, light, white and black follow P frame by frame.
 */
export const cutFxFilters = (fx, start = 0, fps = 30, frameWidth = 1920, width = frameWidth, height = 1080, hdr = false) => {
  const at = fx.at - start;
  const half = Math.max(0.05, fx.seconds / 2);
  const a = num(Math.max(0, at - half), 4);
  const b = num(at + half, 4);
  const on = `enable='between(t,${a},${b})'`;
  const P = (v) => `max(0,1-abs(${v}-${num(at, 4)})/${num(half, 4)})`;
  const near = (share) => `enable='between(t,${num(at - half * share, 4)},${num(at + half * share, 4)})'`;
  const out = [];
  const blurSteps = (strength, sideways) => {
    for (const [share, amount] of [[1, 0.35], [0.66, 0.65], [0.33, 1]]) {
      const px = frameWidth * strength * amount;
      if (px < 1) continue;
      out.push(sideways ? `avgblur=sizeX=${Math.min(1024, Math.round(px))}:sizeY=1:${near(share)}` : `gblur=sigma=${num(px / 2, 2)}:${near(share)}`);
    }
  };
  const zoom = (most, power) => {
    // The picture drawn bigger about its middle (frame count: perspective has no t).
    const Z = `(1+${most}*pow(${P(`in/${num(fps, 3)}`)},${power}))`;
    const cx = num(width / 2, 3);
    const cy = num(height / 2, 3);
    const corner = (su, sv) => [`${cx}+(${su})*${cx}*${Z}`, `${cy}+(${sv})*${cy}*${Z}`];
    const args = [corner(-1, -1), corner(1, -1), corner(-1, 1), corner(1, 1)].flatMap(([x, y], n) => [`x${n}='${x}'`, `y${n}='${y}'`]).join(':');
    out.push(`perspective=${args}:sense=destination:eval=frame:interpolation=linear:${on}`);
  };
  switch (fx.kind) {
    case 'whip':
      zoom(0.04, 1);
      blurSteps(0.045, true);
      break;
    case 'zoomBlur':
      zoom(0.3, 2);
      blurSteps(0.02, false);
      break;
    case 'lightLeak':
      // Warm: brighter, more red, less blue (YUV: luma up, Cr up, Cb down), strongest on the cut.
      out.push(`geq=lum='min(255,lum(X,Y)*(1+0.35*${P('T')})+40*${P('T')})':cb='cb(X,Y)-28*${P('T')}':cr='min(255,cr(X,Y)+34*${P('T')})':${on}`);
      break;
    case 'flash':
      // An HDR film goes to white as on paper: all its screen has would blind.
      out.push(`eq=brightness='${hdr ? 0.65 : 0.9}*pow(${P('t')},2)':eval=frame:${on}`);
      break;
    case 'dip':
      out.push(`eq=brightness='-1*${P('t')}':eval=frame:${on}`);
      break;
    case 'glitch': {
      // services/cutFx.ts glitchCutShift: the colours split sideways over the middle two thirds, with grain and a flicker.
      const px = Math.max(1, Math.round(frameWidth * 0.014 * 0.8));
      out.push(`rgbashift=rh=${px}:bh=-${px}:edge=smear:${near(2 / 3)}`, `noise=alls=24:allf=t:${near(2 / 3)}`, `eq=brightness=0.05:${near(2 / 3)}`);
      break;
    }
  }
  return out;
};

/** V1's fades (services/v1Fades.ts placeFades): checked, in range, on the timeline's clock. */
export const v1FadeSettings = (raw, start = 0, end = Infinity) => {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new ApiError('The fades on V1 are invalid: export again.', { status: 400, code: 'export_bad_fades' });
  return raw
    .slice(0, 4000)
    .map((f) => ({ side: f?.side === 'out' ? 'out' : 'in', start: Number(f?.start), end: Number(f?.end), until: Number(f?.until) }))
    .filter((f) => [f.start, f.end, f.until].every(Number.isFinite) && f.end > f.start && f.until >= f.end && f.until > start && f.start < end);
};

/**
 * V1's fades as filters on its own picture, before the clips go over it, on
 * the export's clock (t 0 at `start`). Each works only while it plays (black
 * from a fade out to V1's next piece), as fadeLevel has it in the preview.
 */
export const v1FadeFilters = (fades, start = 0) => {
  if (fades.length === 0) return [];
  // The fade filter knows no time before 0: with one already going when the export starts, the clock is moved on by whole seconds, and back.
  const by = Math.max(0, Math.ceil(start - Math.min(...fades.map((f) => f.start))));
  const at = (t) => num(t - start + by, 4);
  const drawn = fades.map((f) => `fade=t=${f.side}:st=${at(f.start)}:d=${num(f.end - f.start, 4)}:enable='gte(t,${at(f.start)})*lt(t,${at(f.until - 0.0005)})'`);
  return by > 0 ? [`setpts=PTS+${by}/TB`, ...drawn, `setpts=PTS-${by}/TB`] : drawn;
};

/** Stands in a clip's filters for the input that is its cut-out, until inputs are numbered. */
const CUT_AT = '[CUT_AT]';
let personMade = 0;
let clearMade = 0;
/** Sharpen, grain and vignette on a clip: they have no see-through, so the clip's own is set aside and put back after. */
const clearKept = (fx, size) => {
  clearMade += 1;
  const n = clearMade;
  return `format=rgba,split=2[fxp${n}][fxa${n}];[fxa${n}]alphaextract[fxm${n}];[fxp${n}]${pictureFilters(fx, '', size)}[fxd${n}];[fxd${n}][fxm${n}]alphamerge,format=rgba`;
};

/** Every kind of red, green and blue in 8 bits, so that one that is so already stays as it is. */
const EIGHT_BITS = 'rgb24|bgr24|rgba|bgra|argb|abgr|0rgb|0bgr|rgb0|bgr0|gbrp|gbrap';
/** `fx: false`: without its sharpen, grain and vignette, which a clip gets with its see-through kept (clearKept). */
export const lookFilter = (look, start = 0, { fx = true, deep = false, width, height } = {}) => {
  const on = `enable='between(t,${Math.max(0, look.start - start).toFixed(3)},${(look.end - start).toFixed(3)})'`;
  const m = look.matrix;
  const names = ['rr', 'rg', 'rb', 'gr', 'gg', 'gb', 'br', 'bg', 'bb'];
  const mix = `colorchannelmixer=${names.map((n, i) => `${n}=${num(m[i], 4)}`).join(':')}:${on}`;
  const gamma = Array.isArray(look.gamma) ? look.gamma : [1, 1, 1];
  const line = (c) => {
    // `deep`: the picture has more than 8 bits, and its white is `maxval`.
    const add = look.intercept[c] * (deep ? 1 : 255);
    const white = deep ? 'maxval' : '255';
    const straight = `clip(val*${num(look.slope[c], 4)}${add < 0 ? '-' : '+'}${num(Math.abs(add), deep ? 5 : 2)}${deep ? '*maxval' : ''},0,${white})`;
    // Colour's Gamma: each channel raised to its power after the line, as the preview's feFuncX type gamma.
    return Math.abs(gamma[c] - 1) > 0.0001 ? `clip(${white}*pow(${straight}/${white},${num(gamma[c], 4)}),0,${white})` : straight;
  };
  // Pack 7: a LUT first (written beside the job as a .cube), curves last (each channel, then the master: ffmpeg's own order).
  const lut = look.lutFile ? `lut3d=file=${filterPath(look.lutFile)}:interp=tetrahedral:${on},` : '';
  const c = look.curves;
  const curves = c ? `,curves=interp=pchip${['master', 'r', 'g', 'b'].filter((k) => c[k]).map((k) => `:${k === 'master' ? 'm' : k}='${curvePoints(c[k])}'`).join('')}:${on}` : '';
  // Hue curves last: the six pure colours moved, a 2-step LUT read in tetrahedra (services/hueCurves.ts).
  const hues = look.hueFile ? `,lut3d=file=${filterPath(look.hueFile)}:interp=tetrahedral:${on}` : '';
  // One colour picked and changed, then sharpen, grain and vignette (server/lib/pictureTools.js).
  const key = look.keyFile ? `,lut3d=file=${filterPath(look.keyFile)}:interp=tetrahedral:${on}` : '';
  const picture = fx ? pictureFilters(look.fx, on, { width, height, deep }) : '';
  // Its line counts to 255: a 10-bit video (a phone's, a good camera's) is brought to 8 first, or all of it comes out four times too dark.
  const flat = deep ? '' : `format=${EIGHT_BITS},`;
  return `${flat}${lut}${mix},lutrgb=r='${line(0)}':g='${line(1)}':b='${line(2)}':${on}${curves}${hues}${key}${picture ? `,${picture}` : ''}`;
};

/**
 * V1 Transform: the main picture (already the MP4's size) zoomed about its
 * middle, turned, and moved by shares of the frame, on black. Statements
 * taking `input` to `output`; null when the transform changes nothing.
 */
export const mainMoveFilters = (transform, width, height, input, output, keys = null, fps = 30) => {
  if (keysMove(keys)) {
    // Keyframed: moved frame by frame (the MP4's clock: 0 at the trim's start).
    const base = clipLook({ transform: transform ?? {} }).transform;
    const moving = movingCorners({ keys, base, crop: null, w: width, h: height, width, height, T: `(in/${num(fps, 3)})` });
    return [
      `${input}split=2[v1bg][v1fg]`,
      '[v1bg]drawbox=c=black:t=fill[v1black]',
      `[v1fg]format=rgba,fps=${num(fps, 3)},${moving}[v1moved]`,
      `[v1black][v1moved]overlay=x=-2:y=-2:format=auto${output}`,
    ];
  }
  if (!transform) return null;
  const { zoom, x, y, rotation } = clipLook({ transform }).transform;
  const turn = ((rotation % 360) + 360) % 360;
  const turned = turn > 0.005 && turn < 359.995;
  if (Math.abs(zoom - 1) < 0.0005 && Math.abs(x) < 0.0005 && Math.abs(y) < 0.0005 && !turned) return null;
  const sw = Math.max(2, Math.round((width * zoom) / 2) * 2);
  const sh = Math.max(2, Math.round((height * zoom) / 2) * 2);
  const a = num((rotation * Math.PI) / 180, 6);
  const moved = [`scale=${sw}:${sh}:flags=lanczos`, 'setsar=1', ...(turned ? ['format=rgba', `rotate=a=${a}:ow=rotw(${a}):oh=roth(${a}):fillcolor=black@0`] : [])];
  return [
    `${input}split=2[v1bg][v1fg]`,
    '[v1bg]drawbox=c=black:t=fill[v1black]',
    `[v1fg]${moved.join(',')}[v1moved]`,
    `[v1black][v1moved]overlay=x=(main_w-overlay_w)/2+${num(x * width, 2)}:y=(main_h-overlay_h)/2+${num(y * height, 2)}:format=auto${output}`,
  ];
};

/** A window's shape, soft edge and side, made safe. */
const windowKind = (w) => {
  const path = Array.isArray(w.path) ? w.path.slice(0, 60).filter((p) => Array.isArray(p) && p.length === 2 && p.every((v) => Number.isFinite(v) && v >= 0 && v <= 1)) : [];
  const shape = w.shape === 'oval' ? 'oval' : w.shape === 'draw' && path.length > 2 ? 'draw' : 'rect';
  const soft = Math.min(1, Math.max(0, Number(w.soft) || 0));
  return { ...(shape !== 'rect' && { shape }), ...(shape === 'draw' && { path }), ...(soft && { soft }), ...(w.outside === true && { outside: true }) };
};

/** Looks from a request made safe: real times inside [start, end), sums held in range; at most 200. */
export const lookSettings = (raw, start, end) => {
  if (!Array.isArray(raw)) return [];
  const bad = () => new ApiError('A look on the video has invalid settings: export again.', { status: 400, code: 'export_bad_look' });
  const list = (v, n, lo, hi) => {
    if (!Array.isArray(v) || v.length !== n || v.some((x) => !Number.isFinite(Number(x)))) throw bad();
    return v.map((x) => Math.min(hi, Math.max(lo, Number(x))));
  };
  const out = [];
  for (const look of raw.slice(0, 200)) {
    const s = Number(look?.start);
    const e = Number(look?.end);
    if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) throw bad();
    const matrix = list(look.matrix, 9, -4, 4);
    const slope = list(look.slope, 3, 0, 4);
    const intercept = list(look.intercept, 3, -1, 1);
    const gamma = look.gamma === undefined ? [1, 1, 1] : list(look.gamma, 3, 0.1, 10);
    // Pack 7: curves (points 0–1 per channel and master) and a LUT (16-bit table, base64), each checked.
    const curve = (pts) => {
      if (pts === undefined) return null;
      if (!Array.isArray(pts) || pts.length < 2 || pts.length > 16 || pts.some((p) => !Array.isArray(p) || !Number.isFinite(Number(p[0])) || !Number.isFinite(Number(p[1])))) throw bad();
      return pts.map((p) => [Math.min(1, Math.max(0, Number(p[0]))), Math.min(1, Math.max(0, Number(p[1])))]).sort((a, b) => a[0] - b[0]);
    };
    const curves = look.curves && typeof look.curves === 'object' ? { master: curve(look.curves.master), r: curve(look.curves.r), g: curve(look.curves.g), b: curve(look.curves.b) } : null;
    let lut = null;
    if (look.lut !== undefined && look.lut !== null) {
      const size = Number(look.lut.size);
      if (!Number.isInteger(size) || size < 2 || size > 65 || typeof look.lut.data !== 'string') throw bad();
      const bytes = Buffer.from(look.lut.data, 'base64');
      if (bytes.length !== size ** 3 * 6) throw bad();
      lut = { size, bytes, strength: Math.min(1, Math.max(0, Number(look.lut.strength) || 1)) };
    }
    let hues = null;
    if (look.hues !== undefined && look.hues !== null) hues = list(look.hues, 18, -4, 4);
    const windowOf=(w)=>w&&[w.x,w.y,w.w,w.h].every(Number.isFinite)&&w.w>0&&w.w<=1&&w.h>0&&w.h<=1?{...windowKind(w),x:w.x,y:w.y,w:w.w,h:w.h,points:Array.isArray(w.points)?w.points.slice(0,32).filter(p=>p&&[p.t,p.x,p.y].every(v=>Number.isFinite(v)&&Math.abs(v)<1e6)):[]}:null
    const window=windowOf(look.window)
    // A graph of nodes with windows of their own (server/lib/gradeSteps.js), in place of the sums.
    const steps = stepSettings(look.steps, windowOf, bad);
    const denoise=Number.isFinite(look.denoise)?Math.max(0,Math.min(10,look.denoise)):0
    if (e > start && s < end) out.push({ ...(window?{window}:{}),...(steps && { steps }),...(denoise?{denoise}:{}),start: Math.max(s, start), end: Math.min(e, end), matrix, slope, intercept, gamma, ...(curves && { curves }), ...(lut && { lut }), ...(hues && { hues }), ...(pickedColour(look.key) && { key: pickedColour(look.key) }), ...(cleanPictureFx(look.fx) && { fx: cleanPictureFx(look.fx) }) });
  }
  return out;
};

/** The looks on one side of the person, and background blurs, from a request: each with the cut the page sent (server/lib/personFilters.js). */
export const personLooks = (raw, start, end) => {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 200).flatMap((p) => {
    const span = { start: Number(p?.start), end: Number(p?.end), at: Number(p?.at) };
    if (!CUT_FILE.test(String(p?.file)) || !Object.values(span).every(Number.isFinite)) throw new ApiError('A cut-out of the person is missing: export again.', { status: 400, code: 'export_missing_cut' });
    const only = p.only === 'person' || p.only === 'background' ? p.only : undefined;
    const blur = Math.min(1, Math.max(0, Number(p.blur) || 0));
    const grade = only && p.math ? lookSettings([{ ...p.math, start: span.start, end: span.end }], start, end)[0] : undefined;
    if (!(span.end > start && span.start < end) || (!blur && !grade)) return [];
    return [{ file: p.file, at: span.at, start: Math.max(span.start, start), end: Math.min(span.end, end), only, blur, ...(grade && { grade }) }];
  });
};

/**
 * The stretches of an MP4 `duration` seconds long that are kept when `removed` (seconds on the
 * MP4's own clock, 0 at the trim's start) are left out: V1 pieces cut away in Video edit.
 */
export const keptParts = (duration, removed = []) => {
  const gaps = (Array.isArray(removed) ? removed : [])
    .map((r) => ({ start: Math.max(0, Number(r?.start)), end: Math.min(duration, Number(r?.end)) }))
    .filter((r) => Number.isFinite(r.start) && Number.isFinite(r.end) && r.end - r.start >= 0.02)
    .sort((a, b) => a.start - b.start);
  const out = [];
  let at = 0;
  for (const gap of gaps) {
    if (gap.start - at >= 0.02) out.push({ start: at, end: gap.start });
    at = Math.max(at, gap.end);
  }
  if (duration - at >= 0.02) out.push({ start: at, end: duration });
  return out;
};

/** Above this many kept stretches they are joined in groups. */
const KEPT_AT_ONCE = 24;

/**
 * The filters that join the `keep` stretches of picture `v` and sound `a` into [vk] and [ak]. Every stretch is a
 * branch every frame goes through, so with many (the Script panel can cut hundreds of pauses at once) they are cut
 * in groups first: 400 stretches are 20 groups of 20, 40 branches for a frame and not 400.
 */
export const joinKept = (keep, v, a) => {
  const filters = [];
  const at = (t) => t.toFixed(3);
  /** `parts` cut out of `pv` and `pa` and joined as `out`. With `inner`, a stretch is a group: its times stay as they were, for its own parts. */
  const join = (parts, pv, pa, name, out) => {
    const n = parts.length;
    const vs = n === 1 ? [pv] : parts.map((_, i) => `[cv${name}${i}]`);
    const as = n === 1 ? [pa] : parts.map((_, i) => `[ca${name}${i}]`);
    if (n > 1) filters.push(`${pv}split=${n}${vs.join('')}`, `${pa}asplit=${n}${as.join('')}`);
    parts.forEach((part, i) => {
      const reset = part.inner ? ['', ''] : [',setpts=PTS-STARTPTS', ',asetpts=PTS-STARTPTS'];
      const [kv, ka] = part.inner ? [`[gv${i}]`, `[ga${i}]`] : [`[kv${name}${i}]`, `[ka${name}${i}]`];
      filters.push(`${vs[i]}trim=start=${at(part.start)}:end=${at(part.end)}${reset[0]}${kv}`, `${as[i]}atrim=start=${at(part.start)}:end=${at(part.end)}${reset[1]}${ka}`);
      if (part.inner) join(part.inner, kv, ka, `${i}_`, [`[kv${name}${i}]`, `[ka${name}${i}]`]);
    });
    filters.push(`${parts.map((_, i) => `[kv${name}${i}][ka${name}${i}]`).join('')}concat=n=${n}:v=1:a=1${out[0]}${out[1]}`);
  };
  let parts = keep;
  if (keep.length > KEPT_AT_ONCE) {
    const size = Math.ceil(Math.sqrt(keep.length));
    parts = [];
    for (let i = 0; i < keep.length; i += size) {
      const inner = keep.slice(i, i + size);
      parts.push({ start: inner[0].start, end: inner[inner.length - 1].end, inner });
    }
  }
  join(parts, v, a, '', ['[vk]', '[ak]']);
  return filters;
};

/** Windows starts no program with a longer command than 32,767 letters; the filters go in a file before that. */
const LONG_FILTERS = 16000;

/** `args` with a long filter graph in a file in `dir` instead of on the command line. */
export const graphInFile = async (args, dir) => {
  const at = args.indexOf('-filter_complex');
  if (at < 0 || args[at + 1].length <= LONG_FILTERS) return args;
  const file = path.join(dir, 'filters.txt');
  await fs.promises.writeFile(file, args[at + 1]);
  return [...args.slice(0, at), '-filter_complex_script', file, ...args.slice(at + 2)];
};

/**
 * `dubReady`: the dub given is the finished sound of this very stretch (soundRender.js), so it is read from its start.
 * `videoFrom`: the second of the timeline the video file starts at (a still's rearranged V1 is made only round its moment).
 * `still`: no video but one picture, a JPEG of what shows `still` seconds into the stretch.
 * `matrix`: what V1's colours are written by (colourMatrix.js): the whole graph is then kept in BT.709, and says so. Null leaves it to ffmpeg (an HDR video kept as it is). `told`: this ffmpeg has to be told so at every step (`tellsMatrix`).
 */
export const buildExportArgs = ({ video, videoFrom = 0, still = null, matrix = null, told = false, sourceDuration = null, dub, dubReady = false, master, tracks = [], inserts = [], looks = [], noise = [], cutFx = [], v1Fades = [], mainFx = [], persons = [], pictureSize = null, hdr = false, mainBlur = 0, transform = null, blank = false, clear = false, transformKeys = null, fps = 30, duck = false, duckDb = -9, original = null, crop = null, concat = null, start = 0, duration, keep = null, lead = 0, width, height, copyVideo = false, encoder = null, encoderArgs = [], outFps = null, audioArgs = ['-c:a', 'aac', '-b:a', '256k'], loudness = null, measureOnly = false, noSound = false, room = null, output }) => {
  const seek = start > 0 ? ['-ss', start.toFixed(3)] : [];
  // ReviewPicture holds V1's last frame under later clips. A trim may begin entirely in that tail.
  const extend = sourceDuration > 0 && start + duration > sourceDuration;
  const tailOnly = extend && start >= sourceDuration;
  const pictureSeek = tailOnly ? ['-sseof', '-1'] : videoFrom > 0 ? ['-ss', Math.max(0, start - videoFrom).toFixed(3)] : seek;
  const args = ['-hide_banner', '-loglevel', 'error', '-nostats', '-progress', 'pipe:1', ...pictureSeek, '-i', video, ...(dubReady ? [] : seek), '-i', dub];
  for (const track of tracks) args.push(...seek, '-i', track);
  const captionsAt = 2 + tracks.length;
  if (concat) args.push('-f', 'concat', '-safe', '0', '-i', concat);
  const pix = encoder?.pix || 'yuv420p';
  // A 10-bit file: the looks work in 12, so a graded sky has no steps, and a clip keeps the bits it has; texts and captions are laid on as they are.
  const deep = /10/.test(pix) && !clear;
  // Each clip from its in point (`from`, seconds into its file), and further in when the trim starts after it.
  const plans = copyVideo
    ? []
    : inserts
        .map((clip) =>
          clip.still === 'blur'
            ? { clip, blur: blurPlan(clip, { start, end: start + duration, frame: { width, height } }) }
            : { clip, plan: insertPlan(clip, { start, end: start + duration, frame: { width, height }, fps, deep }) }
        )
        .filter((p) => p.plan || p.blur);
  // Each clip's file is one input (a blur box has none: it blurs what is under it).
  const inputOf = new Map();
  for (const entry of plans) {
    if (!entry.plan) continue;
    inputOf.set(entry, inputOf.size);
    if (entry.clip.decoder && !entry.clip.madeFile) args.push('-c:v', entry.clip.decoder);
    if (entry.plan.seek > 0) args.push('-ss', entry.plan.seek.toFixed(3));
    args.push('-i', entry.clip.madeFile ?? entry.clip.file);
  }
  // The person's cut-outs of clips, after the clips themselves.
  const cutOf = new Map();
  for (const entry of plans) {
    if (!entry.plan || !entry.clip.person) continue;
    cutOf.set(entry, inputOf.size + cutOf.size);
    args.push('-i', entry.clip.person.file);
  }
  const rgb = deep ? 'gbrp12le' : 'gbrp';
  const whole = (list) => (matrix && told ? graph709(list.join(';')) : list.join(';'));
  // Written once, by the matrix it leaves with: twice costs a shade of the colour. A picture made in RGB does not say one of its own.
  // A card's own 10 bits (p010) only at the very end: ffmpeg turns a picture green that is in them already when it is made over once more.
  const mid = matrix && pix === 'p010le' ? 'yuv420p10le' : pix;
  /** A layer with 8 bits brought the whole film down to them. */
  const depth = !deep ? 'auto' : room || /420|p010/.test(pix) ? 'yuv420p10' : /422/.test(pix) ? 'yuv422p10' : 'auto';
  const laid = matrix && !told && !copyVideo ? `scale=out_color_matrix=bt709:out_range=tv,format=${mid}` : `format=${mid}`;
  const filters = [];
  // V1's effects, on its own picture before everything else: its file read again for each stretch.
  let mainIn = '[0:v]';
  if (hdr && !copyVideo && (room || !tailOnly)) {
    filters.push(`[0:v]${[hdrRead(hdr), ...squarePixels(pictureSize)].join(',')}[v1sdr]`);
    mainIn = '[v1sdr]';
  }
  // An HDR film: V1 is brought in as it was filmed, by its camera's table where a look says it was in log, else as an ordinary picture.
  const intoRoom = room ? v1IntoRoom(room, start) : [];
  const entering = hdr ? [] : [...squarePixels(pictureSize), ...to709(matrix), ...intoRoom];
  if (entering.length && !copyVideo) {
    filters.push(`[0:v]${entering.join(',')}[v1in]`);
    mainIn = '[v1in]';
  }
  if (!copyVideo && !blank && !tailOnly) {
    let next = captionsAt + (concat ? 1 : 0) + inputOf.size + cutOf.size;
    for (const [n, fx] of mainFx.entries()) {
      const at = mainFxSpan(fx, { start, end: start + duration, sourceDuration });
      if (!at) continue;
      const from = fx.madeFile ? 0 : Math.max(0, at.seek - videoFrom);
      args.push(...(from > 0 ? ['-ss', from.toFixed(3)] : []), '-i', fx.madeFile ?? video);
      const input = `[${next++}:v]`;
      let image = null;
      if (fx.imageFile) {
        args.push('-i', fx.imageFile);
        image = `[${next++}:v]`;
      }
      const output = `[v1fx${n}]`;
      filters.push(...mainFxFilters(fx, at, { input, image, base: mainIn, output, name: `m${n}`, start, size: pictureSize ?? { width, height }, fps, hdr, matrix, room }));
      mainIn = output;
    }
    // Smooth Cuts: the frames made between a cut's two sides, over the ones that were there.
    for (const [n, fx] of cutFx.entries()) {
      for (const [k, part] of (fx.smooth ?? []).entries()) {
        args.push('-framerate', num(fps, 3), '-start_number', String(part.first), '-t', num(part.count / fps, 4), '-i', part.files);
        const [seq, output] = [`[sm${n}_${k}]`, `[v1s${n}_${k}]`];
        filters.push(`[${next++}:v]${startsAt(part.at - start)}${room ? `,${(hdr ? [inRoom] : intoRoom).join(',')}` : ''}${seq}`, `${mainIn}${seq}overlay=eof_action=repeat:format=${depth}:enable='gte(t,${num(part.at - start - 0.5 / fps, 4)})*lt(t,${num(part.at - start + (part.count - 0.5) / fps, 4)})'${output}`);
        mainIn = output;
      }
    }
    // Looks on the person alone, or behind them: on the video's own picture, before it is cut or moved.
    for (const [n, p] of persons.entries()) {
      args.push('-i', p.file);
      const output = `[v1p${n}]`;
      const size = pictureSize?.width ? pictureSize : { width, height };
      filters.push(...personFilters({ input: mainIn, mask: `[${next++}:v]`, output, name: `vp${n}`, width: size.width, height: size.height, start: p.start - start, end: p.end - start, at: p.at - start, only: p.only, blur: p.blur, grade: p.grade ? lookFilter(p.grade, start, size) : '' }));
      mainIn = output;
    }
  }
  let videoOut = '0:v:0';
  // A window of the picture first (Frame), then the size of the MP4.
  const cut = crop ? `${cropFilter(crop)},` : '';
  if (!copyVideo) {
    // V1 off: its picture black (the clips, looks and captions still go over it); its frames keep the clock.
    // V1 motion blur: neighbouring frames blended (server/lib/clipFx.js blurFrames), before it is moved.
    const v1Blur = blurFrames(mainBlur) > 1 ? `,tmix=frames=${blurFrames(mainBlur)}` : '';
    const hold = extend ? `,tpad=stop_mode=clone:stop_duration=${duration.toFixed(3)},trim=duration=${duration.toFixed(3)}` : '';
    // Noise off first, on V1's own picture at the MP4's size: what is laid over it, and its colours, come after.
    const cleaned = noise.length > 0 && !blank && !clear ? `,${noiseChain(noise, start, deep)}` : '';
    const last = tailOnly ? 'reverse,trim=end_frame=1,setpts=PTS-STARTPTS,' : '';
    const scaled = `${mainIn}${last}${cut}scale=${width}:${height}:flags=lanczos,setsar=1${cleaned}${hold}${v1Blur}${clear ? ',format=rgba,colorchannelmixer=rr=0:gg=0:bb=0:aa=0' : blank ? ',drawbox=x=0:y=0:w=iw:h=ih:color=black:t=fill' : ''}`;
    // V1 Transform: the main picture moved on black, before the clips go over it.
    const moved = mainMoveFilters(transform, width, height, '[main]', '[base]', transformKeys, fps);
    const regional=looks.some(l=>l.window||l.denoise||l.steps)
    const labelled = regional || Boolean(moved) || Boolean(concat) || plans.length > 0 || cutFx.length > 0 || v1Fades.length > 0 || Boolean(v1Blur);
    if (moved) filters.push(`${scaled}[main]`, ...moved);
    else if (labelled) filters.push(`${scaled}[base]`);
    let picture = '[base]';
    // V1's own fades, under everything laid over it. Off or on a clear ground there is no picture to fade.
    const fading = blank || clear ? [] : v1FadeFilters(v1Fades, start);
    if (fading.length > 0) {
      // In 10 bits before it darkens: half-way down, 8 bits have half the shades left.
      filters.push(`[base]${[...(deep ? ['format=yuv420p10le|yuv422p10le|yuv444p10le'] : []), ...fading].join(',')}[v1faded]`);
      picture = '[v1faded]';
    }
    // One that keeps its own colour goes on after the looks; with none on the video every clip keeps its place.
    const after = (entry) => looks.length > 0 && Boolean(entry.clip.ownColor);
    const lay = (entry, index) => {
      const composite = `[picture${index}]`;
      if (entry.blur) {
        // A blur box: the picture so far, a piece of it blurred and laid back.
        filters.push(`${picture}split=2[bp${index}][bq${index}]`, `[bq${index}]${entry.blur.filters.join(',')}[bb${index}]`, `[bp${index}][bb${index}]${entry.blur.overlay}${composite}`);
        picture = composite;
        return;
      }
      const { plan, clip } = entry;
      const input = captionsAt + (concat ? 1 : 0) + inputOf.get(entry);
      const layer = `[insert${index}]`;
      const chain = cutOf.has(entry) ? plan.filters.join(',').replaceAll(CUT_AT, `[${captionsAt + (concat ? 1 : 0) + cutOf.get(entry)}:v]`) : plan.filters.join(',');
      filters.push(`[${input}:v]${chain}${layer}`);
      const mode = BLENDS[clip.blend];
      // On a clear ground there is nothing yet to mix with: laid as it is.
      if (mode && mode !== 'normal' && !clear) {
        // A blend mode: the layer laid on a clear frame, mixed with the picture by the mode, and kept only where the layer shows (its alpha).
        filters.push(
          `${picture}split=2[ba${index}][bc${index}]`,
          `[bc${index}]format=rgba,colorchannelmixer=aa=0[clr${index}]`,
          `[clr${index}]${layer}${plan.overlay.replace('format=auto', 'format=rgb')},format=gbrap,split=2[fa${index}][fb${index}]`,
          `[fb${index}]alphaextract,format=gbrp[mask${index}]`,
          `[fa${index}]format=gbrp[top${index}]`,
          `[ba${index}]format=gbrp,split=2[base${index}][keep${index}]`,
          `[base${index}][top${index}]blend=all_mode=${mode}[mix${index}]`,
          `[keep${index}][mix${index}][mask${index}]maskedmerge${composite}`
        );
      } else filters.push(`${picture}${layer}${plan.overlay.replace('format=auto', `format=${depth}`)}${composite}`);
      picture = composite;
    };
    for (const [index, entry] of plans.entries()) if (!after(entry)) lay(entry, index);
    // Looks over the whole picture (clips included), under the captions.
    const graded = looks.length ? `${deep ? `format=${rgb},` : ''}${looks.map((look) => lookFilter(look, start, { deep, width, height })).join(',')}` : '';
    if(regional){
      looks.forEach((l,i)=>{
        const on="enable='between(t,"+Math.max(0,l.start-start)+","+(l.end-start)+")'"
        const grade=(l.denoise?'hqdn3d='+l.denoise+':'+on+',':'')+(deep?'format='+rgb+',':'')+lookFilter(l,start,{deep,width,height})
        const next='[region'+i+']',w=l.window
        if(l.steps){
          // What is clear stays clear: the steps have no see-through of their own.
          const from=clear?'[stepc'+i+']':picture,to=clear?'[stepd'+i+']':next
          if(clear)filters.push(picture+'format=rgba,split=2[stepc'+i+'][stepa'+i+']','[stepa'+i+']alphaextract[stepm'+i+']')
          const before=l.denoise?'hqdn3d='+l.denoise+':'+on+',':''
          const place=(win,k,size)=>win.points?.length?'('+pathExpr(win.points.map(p=>({t:p.t-start,v:p[k]*10000})))+')/10000*'+size:num(win[k],5)+'*'+size
          const after=pictureFilters(l.fx,on,{width,height,deep})
          filters.push(...stepFilters(l.steps,{input:from+before,output:(after?','+after:'')+to,tag:'st'+i+'_',width,height,on:on.slice(8,-1),place,filePath:filterPath,format:rgb}))
          if(clear)filters.push(to+'[stepm'+i+']alphamerge'+next)
          picture=next
          return
        }
        if(!w)filters.push(picture+grade+next)
        else{
          const center=k=>w.points.length?'('+pathExpr(w.points.map(p=>({t:p.t-start,v:p[k]*10000}))).replace(/\bt\b/g,'T')+')/10000':String(w[k])
          if(l.maskFile){
            // A shaped, soft or turned-about window: the look laid on through its mask, which moves with what it follows.
            const place=(k,size)=>w.points.length?'('+pathExpr(w.points.map(p=>({t:p.t-start,v:p[k]*10000})))+')/10000*'+size:num(w[k],5)+'*'+size
            const mw=Math.max(2,Math.round(w.w*width)),mh=Math.max(2,Math.round(w.h*height))
            filters.push(picture+'format='+rgb+',split=3[raw'+i+'][fx'+i+'][ground'+i+']',
              '[fx'+i+']'+grade+',format='+rgb+'[processed'+i+']',
              '[ground'+i+']format=gbrp,drawbox=c=black:t=fill[black'+i+']',
              'movie='+filterPath(l.maskFile)+',scale='+mw+':'+mh+':flags=bilinear,format=gbrp[shape'+i+']',
              '[black'+i+'][shape'+i+"]overlay=x='"+place('x','main_w')+"-overlay_w/2':y='"+place('y','main_h')+"-overlay_h/2':eval=frame:eof_action=repeat:format=gbrp,format="+rgb+(w.outside?',negate':'')+'[mask'+i+']',
              '[raw'+i+'][processed'+i+'][mask'+i+']maskedmerge'+next)
            picture=next
            return
          }
          const inside='lte(abs(X/W-('+center('x')+')),'+w.w/2+')*lte(abs(Y/H-('+center('y')+')),'+w.h/2+')'
          filters.push(picture+(deep?'format='+rgb+',':'')+'split[raw'+i+'][fx'+i+']','[fx'+i+']'+grade+(deep?',format='+rgb:'')+'[processed'+i+']',"[raw"+i+"][processed"+i+"]blend=all_expr='if("+inside+",B,A)'"+next)
        }
        picture=next
      })
    }else if (graded && labelled) {
      // What is clear stays clear: the looks have no see-through of their own.
      if (clear) filters.push(`${picture}format=rgba,split=2[gc0][ga0]`, '[ga0]alphaextract[gm0]', `[gc0]${graded}[gd0]`, '[gd0][gm0]alphamerge[graded]');
      else filters.push(`${picture}${graded}[graded]`);
      picture = '[graded]';
    }
    for (const [index, entry] of plans.entries()) if (after(entry)) lay(entry, index);
    // Cut effects on V1's cuts (whip, zoom blur, light leak, flash, dip), over the whole picture, under the captions.
    const cutChain = cutFx.flatMap((fx) => cutFxFilters(fx, start, fps, width, width, height, Boolean(room))).join(',');
    if (cutChain) {
      filters.push(`${picture}format=yuv444p,${cutChain}[cutfx]`);
      picture = '[cutfx]';
    }
    if (concat) {
      filters.push(
        `[${captionsAt}:v]scale=${width}:${height},format=rgba${room ? `,${ordinaryIn(room.cube, { clear: true }).join(',')}` : ''}[cap]`,
        `${picture}[cap]overlay=0:0:eof_action=pass:format=auto,${laid}[v]`
      );
    } else {
      filters.push(`${labelled ? picture : `${scaled},${graded ? `${graded},` : ''}`}${laid}[v]`);
    }
    videoOut = '[v]';
  }
  if (still !== null) {
    // Every frame up to the moment is written over the one before, so the file ends as the one on screen then. No sound.
    // By way of RGB: ffmpeg 7 leaves the matrix as it is from one YUV to another, and the colours come out wrong.
    // A frame that starts at the very moment counts: files that keep whole milliseconds (WebM, MKV) are up to one off, and trim rounds once more.
    filters.push(`[v]trim=end=${num(Math.max(0, still) + 0.003, 5)},scale=in_color_matrix=${matrix ? 'bt709' : 'auto'},format=gbrp,scale=out_color_matrix=bt601:out_range=full,format=yuvj444p[still]`);
    args.push('-filter_complex', whole(filters), '-map', '[still]', '-an', '-q:v', '3', '-update', '1', '-y', output);
    return args;
  }
  const gain=(key,min=-12,max=12)=>Number.isFinite(master?.[key])?Math.max(min,Math.min(max,master[key])):0;
  const voice=gain('voice',-60);
  const padSpeech = extend || (sourceDuration > 0 && tracks.length > 0);
  if (padSpeech) filters.push(`[1:a]apad=whole_dur=${duration.toFixed(3)},atrim=duration=${duration.toFixed(3)}[padded]`);
  const inputSpeech = padSpeech ? '[padded]' : '[1:a]';
  if (voice) filters.push(inputSpeech + 'volume=' + voice + 'dB[voice]');
  let speech = voice ? '[voice]' : inputSpeech;
  const surround = master?.layout === '5.1' || master?.layout === '7.1.4';
  const routed = surround || master?.layout === 'stereo';
  const frontEnd = [];
  if (gain('highPass', 0, 300) >= 20) frontEnd.push('highpass=f=' + gain('highPass', 20, 300));
  if (gain('gateDb', -80, 0)) frontEnd.push('agate=threshold=' + (10 ** (gain('gateDb', -80, 0) / 20)).toFixed(6) + ':ratio=3:attack=5:release=180');
  if (frontEnd.length) {
    filters.push(speech + frontEnd.join(',') + '[cleanvoice]');
    speech = '[cleanvoice]';
  }
  // Stereo balance for each bus, or a dedicated centre channel and separate ambience sends.
  const balance = key => {
    const p = gain(key, -100, 100) / 100;
    return 'aformat=channel_layouts=stereo,pan=stereo|FL=' + Math.min(1,1-p) + '*FL|FR=' + Math.min(1,1+p) + '*FR';
  };
  const send = (key, fallback) => {
    const db = Number.isFinite(master?.[key]) ? gain(key,-60,0) : fallback;
    return db <= -60 ? '0' : (10 ** (db / 20)).toFixed(6);
  };
  const layout = surround ? master.layout : 'stereo';
  if (routed) {
    const route = surround ? 'aformat=channel_layouts=mono,pan=' + layout + '|FC=c0' : balance('voicePan');
    filters.push(speech + route + '[voiceout]');
    speech = '[voiceout]';
  }
  let audioOut = speech === '[1:a]' ? '1:a:0' : speech;
  // The bed under the dub: the tracks, and the video's own sound (its ambience) at `original` dB when asked.
  const bed = tracks.map((_, n) => `[${2 + n}:a]`);
  if (!tailOnly && original !== null && Number.isFinite(Number(original))) {
    filters.push(`[0:a]volume=${Number(original).toFixed(1)}dB[orig]`);
    bed.push('[orig]');
  }
  if (bed.length > 0) {
    filters.push(bed.length === 1 ? `${bed[0]}anull[tr]` : `${bed.join('')}amix=inputs=${bed.length}:normalize=0:duration=longest[tr]`);
    const bedDb=gain('bed',-60)
    let bedInput=bedDb?'[bed_bus]':'[tr]'
    if(bedDb)filters.push('[tr]volume='+bedDb+'dB[bed_bus]')
    if (routed) {
      const rear = send('rearDb', -12), height = send('heightDb', -18);
      const extra = layout === '7.1.4'
        ? `|SL=${rear}*FL|SR=${rear}*FR|TFL=${height}*FL|TFR=${height}*FR|TBL=${height}*FL|TBR=${height}*FR`
        : '';
      const route = surround
        ? `aformat=channel_layouts=stereo,pan=${layout}|FL=FL|FR=FR|BL=${rear}*FL|BR=${rear}*FR${extra}`
        : balance('bedPan');
      filters.push(bedInput + route + '[bedout]');
      bedInput = '[bedout]';
    }
    if (duck) {
      filters.push(speech+'asplit=2[dub][key]', `${bedInput}[key]sidechaincompress=threshold=0.02:ratio=${duckRatio(duckDb).toFixed(2)}:attack=40:release=450[trd]`, '[dub][trd]amix=inputs=2:normalize=0:duration=first[a]');
    } else {
      filters.push(speech+bedInput+'amix=inputs=2:normalize=0:duration=first[a]');
    }
    audioOut = '[a]';
  }
  if(Array.isArray(master?.automation)){
    const pts=master.automation.filter(p=>p&&Number.isFinite(p.t)&&Number.isFinite(p.v)).slice(0,48).map(p=>({t:p.t-start,v:Math.round(Math.max(-60,Math.min(12,p.v))*10)}))
    if(pts.length){
      filters.push((audioOut.startsWith('[')?audioOut:'['+audioOut+']')+"volume='pow(10,("+pathExpr(pts)+")/200)':eval=frame[automated]")
      audioOut='[automated]'
    }
  }
  // V1 pieces left out (`keep`: the stretches kept, on the MP4's clock): each kept stretch of picture and sound, joined.
  // Done after everything above, so captions, clips and looks keep the trim's clock and go with their picture.
  let total = duration;
  if (keep && keep.length > 0 && !copyVideo) {
    const v = videoOut === '[v]' ? '[v]' : `[${videoOut}]`;
    const a = audioOut.startsWith('[') ? audioOut : `[${audioOut}]`;
    filters.push(...joinKept(keep, v, a));
    videoOut = '[vk]';
    audioOut = '[ak]';
    total = keep.reduce((sum, part) => sum + part.end - part.start, 0);
  }
  // The lead-in: black and silence before everything, added last so all above keeps the trim's clock.
  if (lead > 0 && !copyVideo) {
    filters.push(`${videoOut.startsWith('[') ? videoOut : `[${videoOut}]`}tpad=start_duration=${lead.toFixed(3)}:start_mode=add:color=black[vl]`);
    filters.push(`${audioOut.startsWith('[') ? audioOut : `[${audioOut}]`}adelay=${Math.round(lead * 1000)}:all=1[al]`);
    videoOut = '[vl]';
    audioOut = '[al]';
  }
  // Another frame rate, asked for: the finished picture's frames dropped or repeated to it, last of all.
  if (outFps && !copyVideo) {
    filters.push(`${videoOut.startsWith('[') ? videoOut : `[${videoOut}]`}fps=${outFps}[vr]`);
    videoOut = '[vr]';
  }
  if(Array.isArray(master?.bands)&&master.bands.some(v=>Number.isFinite(v)&&v<0)){
    const input=audioOut.startsWith('[')?audioOut:'['+audioOut+']'
    filters.push(input+'acrossover=split=200 4000:order=4th[low][mid][high]')
    const bands=['low','mid','high'].map((name,i)=>{
      const threshold=master.bands[i]
      if(!Number.isFinite(threshold)||threshold>=0)return '['+name+']'
      filters.push('['+name+']acompressor=threshold='+(10**(Math.max(-48,threshold)/20)).toFixed(6)+':ratio=3:attack=12:release=150[mb'+i+']')
      return '[mb'+i+']'
    })
    filters.push(bands.join('')+'amix=inputs=3:normalize=0[bandmix]')
    audioOut='[bandmix]'
  }
  const chain=[];
  if(gain('bass'))chain.push('bass=f=120:g='+gain('bass'));
  if(gain('mid'))chain.push('equalizer=f=1000:t=q:w=1:g='+gain('mid'));
  if(gain('treble'))chain.push('treble=f=8000:g='+gain('treble'));
  const threshold=gain('threshold',-48,0);
  if(threshold)chain.push('acompressor=threshold='+(10**(threshold/20)).toFixed(6)+':ratio=3:attack=15:release=180');
  const a0=gain('startDb',-60),a1=gain('endDb',-60);
  if(a0||a1){
    const seconds=Math.max(.01,Number(total)+Number(lead)||.01);
    chain.push("volume='pow(10,("+a0+"+("+ (a1-a0) +")*min(1,t/"+seconds+"))/20)':eval=frame");
  }
  if (gain('ceilingDb', -18, 0)) chain.push('alimiter=limit=' + (10 ** (gain('ceilingDb', -18, 0) / 20)).toFixed(6) + ':level=false:latency=true');
  if(chain.length){
    filters.push((audioOut.startsWith('[')?audioOut:'['+audioOut+']')+chain.join(',')+'[master]');
    audioOut='[master]';
  }
  // A loudness target (pack 6, only when asked): loudnorm last, linear from the measure pass's numbers, back to the output's rate.
  if (loudness) {
    const m = loudness.measured;
    const linear = m ? `:measured_I=${m.I}:measured_TP=${m.TP}:measured_LRA=${m.LRA}:measured_thresh=${m.thresh}:offset=${m.offset}:linear=true` : ':print_format=json';
    const rateIndex = audioArgs.indexOf('-ar');
    const outRate = rateIndex >= 0 ? audioArgs[rateIndex + 1] : '48000';
    filters.push(`${audioOut.startsWith('[') ? audioOut : `[${audioOut}]`}loudnorm=I=${loudness.I}:TP=${loudness.TP}:LRA=${loudness.LRA}${linear},aresample=${outRate}[aln]`);
    audioOut = '[aln]';
  }
  if (matrix && !copyVideo && videoOut.startsWith('[')) {
    filters.push(`${videoOut}${room ? leavesRoom(room.kind, pix) : leaves709(pix, told)}[v709]`);
    videoOut = '[v709]';
  }
  if (filters.length > 0) args.push('-filter_complex', copyVideo ? filters.join(';') : whole(filters));
  if (measureOnly) {
    // The measure pass: the sound only, through loudnorm's report, nowhere.
    args[args.indexOf('-loglevel') + 1] = 'info';
    args.push('-map', audioOut, '-vn', '-f', 'null', '-');
    return args;
  }
  // A clip for an editor, whose sound goes there by itself.
  const silent = noSound && !audioOut.startsWith('[');
  args.push('-map', videoOut, ...(silent ? [] : ['-map', audioOut]));
  if (copyVideo) args.push('-c:v', 'copy');
  else args.push('-c:v', encoder.name, ...encoderArgs, ...(room ? hdrTags(room.kind) : []));
  args.push(...(silent ? ['-an'] : audioArgs), '-t', (total + (copyVideo ? 0 : lead)).toFixed(3));
  // MP4 and MOV put their index first, so a player starts before the file has all come.
  if (!/\.webm$/i.test(output)) args.push('-movflags', '+faststart');
  args.push('-y', output);
  return args;
};

/**
 * V1 or a clip, an ordinary picture, into an HDR film: each stretch a camera's
 * table has by that, the rest as it is on an ordinary screen. Times as the
 * looks have them, or on the clip's own clock; its first picture is at `start`.
 */
const v1IntoRoom = ({ cube, enters }, start, { clear = false, until = Infinity } = {}) => {
  // One table for all that is shown of it: nothing to switch.
  const whole = enters.find((e) => e.start <= start + 0.0005 && e.end >= until - 0.0005);
  if (whole) return ordinaryIn(whole.cube, { clear });
  const when = enters.map((e, n) => {
    const on = (x) => `between(t,${Math.max(0, x.start - start).toFixed(3)},${(x.end - start).toFixed(3)})`;
    // Two that meet: the frame where they do is the first one's.
    return [on(e), ...enters.slice(0, n).map((x) => `not(${on(x)})`)].join('*');
  });
  const [format, plain, ...written] = ordinaryIn(cube, { clear, on: when.length ? `not(${when.map((w) => `(${w})`).join('+')})` : '' });
  return [format, plain, ...enters.map((e, n) => ordinaryIn(e.cube, { clear, on: when[n] })[1]), ...written];
};

/** "talk - Hindi.mp4", or "talk - Hindi 2.mp4" when that is taken, in `folder` (`ext`: mp4, mov, webm). */
export const freeName = (folder, name, ext = 'mp4') => {
  const base = safeFileName(name, 'Dhvani video');
  for (let n = 1; n < 1000; n++) {
    const file = path.join(folder, `${base}${n === 1 ? '' : ` ${n}`}.${ext}`);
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

/** What a look needs beside the job: its LUT, its hue curves, its window's mask. */
const writeLookFiles = async (look, dir, name) => {
  if (look.lut) {
    look.lutFile = path.join(dir, `${name}.cube`);
    await fs.promises.writeFile(look.lutFile, cubeFromPacked(look.lut));
  }
  if (look.hues) {
    look.hueFile = path.join(dir, `${name}_hues.cube`);
    await fs.promises.writeFile(look.hueFile, hueCube(look.hues));
  }
  if (look.key) {
    look.keyFile = path.join(dir, `${name}_colour.cube`);
    await fs.promises.writeFile(look.keyFile, keyCube(look.key));
  }
  if (look.steps) await writeStepFiles(look.steps, dir, name);
  const w = look.window;
  if (w && (w.shape || w.soft || w.outside)) {
    look.maskFile = path.join(dir, `${name}_window.pgm`);
    await fs.promises.writeFile(look.maskFile, Buffer.concat([Buffer.from('P5\n256 256\n255\n'), Buffer.from(windowMask(w, 256))]));
  }
};

/**
 * The stretch of a rearranged V1 a still needs: a little round its moment (a
 * Smooth Cut looks at both its sides), and what a speed ramp over it reads.
 * `skip` is where its file starts, on a whole frame.
 */
export const stillSpan = (request, fps) => {
  const [start, end] = [Number(request.start) || 0, Number(request.end)];
  const read = mainFxSettings(request.mainFx, start, end).flatMap((fx) => mainFxSpan(fx, { start, end }) ?? []);
  const beside = besideOf(request);
  const from = Math.min(start - 2, ...read.map((r) => r.seek - 0.5), ...beside.map((t) => t - 0.5));
  const skip = Math.max(0, Math.floor(from * fps) / fps);
  return { start: skip, end: Math.max(end + 2, ...read.map((r) => r.seek + r.fileSpan + 0.5), ...beside.map((t) => t + 0.5)), skip };
};
/** The moments of V1 whose picture a transition holds still: they may lie past what is exported. */
const besideOf = (request) => mainFxSettings(request.mainFx, Number(request.start) || 0, Number(request.end) > 0 ? Number(request.end) : Infinity).flatMap((fx) => (fx.lead ? [fx.lead.at] : []));

/** 29.97 is 30000/1001: over an hour the difference is frames. */
const exactFps = (fps) => {
  const film = (Math.ceil(fps) * 1000) / 1001;
  return Math.abs(film - fps) < 0.006 ? film : fps;
};
/**
 * The moment up to which frames are taken for a picture of `at`. The MP4 puts
 * each frame on the nearest of its own, and a file whose sound starts a touch
 * before its picture has them all a few ms late: half a frame on, the one the
 * MP4 shows at `at` is in and the next is not.
 */
export const stillUntil = (at, fps) => {
  const exact = exactFps(fps);
  const frame = Math.floor((at + 0.0006) * exact);
  return Math.max(Math.min(at, (frame + 1) / exact - 0.006), frame / exact + Math.min(0.5 / exact, 0.021) - 0.004);
};

/**
 * A still's request with its stretch starting on a frame of the video, as the
 * MP4's does: moves are worked out frame by frame from there, so a start
 * between two frames would show them up to a frame behind. What is timed from
 * the start goes with it.
 */
export const stillOnFrame = (request, fps) => {
  const exact = exactFps(fps);
  const asked = Math.max(0, Number(request.start) || 0);
  // A hair early, so that frame is never left out by a rounding.
  const start = Math.max(0, Math.floor(asked * exact + 1e-6) / exact - 0.002);
  const later = asked - start;
  const moved = (list) => (Array.isArray(list) ? list.map((k) => (Number.isFinite(Number(k?.t)) ? { ...k, t: Number(k.t) + later } : k)) : list);
  return {
    ...request,
    start,
    ...(request.transformKeys && typeof request.transformKeys === 'object' && { transformKeys: Object.fromEntries(Object.entries(request.transformKeys).map(([k, list]) => [k, moved(list)])) }),
    ...(request.crop && typeof request.crop === 'object' && { crop: { ...request.crop, path: moved(request.crop.path) } }),
    // The one picture drawn over it stays through the whole stretch.
    ...(Array.isArray(request.captions) && { captions: request.captions.map((c) => ({ ...c, duration: Number(c?.duration) + later + 1 })) }),
  };
};

/** The detect pass of Stabilise over `span` seconds of a file from `seek`, its moves written to `result`. */
const stabiliseArgs = (file, seek, span, result) => ['-hide_banner', '-loglevel', 'error', '-nostats', ...(seek > 0 ? ['-ss', seek.toFixed(3)] : []), '-i', file, '-t', (span + 0.2).toFixed(3), '-an', '-vf', `vidstabdetect=shakiness=6:accuracy=12:fileformat=1:result=${filterPath(result)}`, '-f', 'null', '-'];

/**
 * Makes job `id`'s MP4 and moves it into the Videos folder. `request`:
 * { name, start, end, width, height, quality, captions: [{ file, duration }] | null, duck,
 * inserts: [{ file, start, end, from, speed?, freeze?, fadeIn?, fadeOut?, opacity?,
 * transform?: { zoom, x, y, rotation }, crop?: { left, right, top, bottom } }],
 * looks: [{ start, end, matrix, slope, intercept }] }:
 * one entry per picture layer (videoEdit.ts `insertLayers`), bottom track first.
 * The job's track_NN files are mixed in with the dub.
 * `onProgress` hears the share made (0..1), `onEncoder` the encoder used.
 * Tries the fastest encoder, then the next if one fails part way.
 * With `request.still` (seconds of the timeline, inside the stretch) it makes no
 * video: it answers with that one frame as the MP4 would show it, a JPEG in
 * base64, and leaves the job's files for the next one.
 */
export const renderVideoExport = async (id, request, { signal, onProgress, onEncoder, onEffects, root = ROOT, folder = videosFolder() } = {}) => {
  const dir = jobDir(id, root);
  if (!dir || !fs.existsSync(dir)) throw new ApiError('That export is not there any more: export again.', { status: 404, code: 'export_gone' });
  const names = await fs.promises.readdir(dir);
  let videoName = names.find((n) => /^video\./i.test(n));
  const dubName = names.find((n) => /^dub\./i.test(n));
  // Nothing under the clips: a black video of the size and length asked for, whose frames only keep the time.
  if (!videoName && request.nothingUnder && dubName) {
    const under = request.nothingUnder;
    const [w, h, rate] = [Number(request.width), Number(request.height), Number(under.fps)];
    const seconds = Number(request.end);
    if (![w, h, rate, seconds].every((n) => Number.isFinite(n) && n > 0) || w > 7680 || h > 4320 || rate > 120 || seconds > 6 * 3600) throw new ApiError('That is not a size and length a timeline can have.', { status: 400, code: 'bad_setting' });
    const tool = await ffmpegBinary();
    if (!tool) throw new ApiError('Making the MP4 needs ffmpeg.', { status: 503, code: 'ffmpeg_missing' });
    // Small: it is drawn over from edge to edge, at the size asked for.
    await runWithProgress(tool, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', `color=c=black:s=320x180:r=${exportFps(rate) ?? num(rate, 3)}`, '-t', (seconds + 0.2).toFixed(3), '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '50', '-pix_fmt', 'yuv420p', path.join(dir, 'video.mp4')], { signal });
    videoName = 'video.mp4';
  }
  if (!videoName || !dubName) throw new ApiError('The video or the dub did not arrive: export again.', { status: 400, code: 'export_missing_files' });
  let video = path.join(dir, videoName);
  const originalDub = path.join(dir, dubName);
  const tracks = names.filter((n) => /^track_\d{2,}\.(wav|mp3)$/i.test(n)).sort().map((n) => path.join(dir, n));
  // The video's own sound under the dub, when asked and when it has any.
  const original = Number.isFinite(Number(request.originalDb)) && request.originalDb !== null ? Number(request.originalDb) : null;
  const duckDb = Number.isFinite(Number(request.duckDb)) ? Number(request.duckDb) : -9;

  const binary = await ffmpegBinary();
  if (!binary) throw new ApiError('Making the MP4 needs ffmpeg.', { status: 503, code: 'ffmpeg_missing' });
  let videoReport = (await mediaReport(video)) || '';
  const still = Number.isFinite(request.still) ? request.still : null;
  if (still !== null) request = stillOnFrame(request, reportFps(videoReport));
  /** The second of the timeline `video` starts at: 0, but for a still's rearranged V1. */
  let videoFrom = 0;
  // V1's pieces rearranged: the video made as V1 plays it first, and everything below reads that.
  const runs = runSettings(request.runs);
  if (runs && runs.length === 0) throw new ApiError('V1 has nothing on it: put a piece of the video back before exporting.', { status: 400, code: 'export_all_cut' });
  if (runs) {
    const size = clipPictureSize(videoReport);
    if (!size.width || !size.height) throw new ApiError('This video has no picture to export.', { status: 422, code: 'no_video' });
    onEncoder?.('Putting V1 in order');
    const file = video;
    const place = {
      dir,
      fps: reportFps(videoReport),
      ...(still === null ? { start: Math.max(0, Number(request.start) || 0), end: Number(request.end) > 0 ? Math.max(Number(request.end), ...besideOf(request).map((t) => t + 0.2)) : undefined } : stillSpan(request, reportFps(videoReport))),
      run: (args, onTime) => runWithProgress(binary, args, { signal, onTime }),
      graph: (args) => graphInFile(args, dir),
    };
    video = await arrangeVideo(file, runs, {
      ...place,
      width: size.width,
      height: size.height,
      hasAudio: Boolean(readStreams(videoReport).audioCodec),
      ...pictureFormat(videoReport),
      onShare: (share) => onProgress?.(share),
    });
    // V1's sound cut apart from its picture (J and L cuts).
    const soundRuns = still === null ? runSettings(request.soundRuns) : null;
    videoFrom = place.skip ?? 0;
    if (soundRuns && readStreams(videoReport).audioCodec) video = await arrangeSound(file, video, soundRuns, place);
    onProgress?.(0);
    videoReport = (await mediaReport(video)) || '';
  }
  const streams = readStreams(videoReport);
  if (videoFrom > 0 && streams.duration) streams.duration += videoFrom;
  const shown = clipPictureSize(videoReport);
  const fps = reportFps(videoReport);
  if (!streams.width || !streams.height) throw new ApiError('This video has no picture to export.', { status: 422, code: 'no_video' });
  const originalDb = original !== null && streams.audioCodec ? original : null;
  const duck = Boolean(request.duck) && (tracks.length > 0 || originalDb !== null);

  const even = (n) => Math.max(2, Math.round(n / 2) * 2);
  const width = even(Number(request.width) || shown.width);
  const height = even(Number(request.height) || shown.height);
  if (width > 7680 || height > 4320) throw new ApiError('That size is larger than 8K.', { status: 400, code: 'too_large' });
  const quality = QUALITIES.includes(request.quality) ? request.quality : 'standard';
  const start = Math.max(0, Number(request.start) || 0);
  const end = Number(request.end) > start ? Number(request.end) : streams.duration || start + 1;
  const duration = Math.max(0.1, end - start);
  // V1 pieces cut away in Video edit (seconds on the dub's clock), as kept stretches on the MP4's clock.
  const removed = Array.isArray(request.cuts) ? request.cuts.slice(0, 20000).map((c) => ({ start: Number(c?.start) - start, end: Number(c?.end) - start })) : [];
  const keep = removed.length > 0 ? keptParts(duration, removed) : null;
  if (keep && keep.length === 0) throw new ApiError('Every piece of the video is cut away: put one back before exporting.', { status: 400, code: 'export_all_cut' });
  const keptSeconds = keep ? keep.reduce((sum, part) => sum + part.end - part.start, 0) : duration;
  // Seconds of black and silence before the video (the project's lead-in).
  const lead = Math.min(3600, Math.max(0, Number(request.leadIn) || 0));
  const inserts = [];
  if (Array.isArray(request.inserts)) {
    for (const clip of request.inserts) {
      if (!INSERT_FILE.test(String(clip?.file)) || !names.includes(clip.file) || !Number.isFinite(clip.start) || !Number.isFinite(clip.end) || clip.start < 0 || clip.end <= clip.start) {
        throw new ApiError('A video insert is missing or has invalid timing: export again.', { status: 400, code: 'export_missing_insert' });
      }
      const from = clip.from === undefined ? 0 : Number(clip.from);
      if (!Number.isFinite(from) || from < 0) throw new ApiError('A video insert has an invalid in point: export again.', { status: 400, code: 'export_missing_insert' });
      if (clip.end <= start || clip.start >= end) continue;
      const file = path.join(dir, clip.file);
      // A picture (PNG, JPEG, WebP, GIF, BMP) has one frame: never seek into it (a trimmed or split one has an in point past 0, and ffmpeg then reads no frame at all).
      const picture = await isPictureFile(file);
      // The clip before it, whose picture a transition of both holds still (services/joins.ts).
      const beside = clip.lead && INSERT_FILE.test(String(clip.lead.file)) && names.includes(clip.lead.file) && Number.isFinite(Number(clip.lead.at)) ? { path: path.join(dir, clip.lead.file), at: Math.max(0, Number(clip.lead.at)) } : null;
      inserts.push({ file, start: clip.start, end: clip.end, from: picture ? 0 : from, ...insertSettings(clip), ...(picture && { freeze: true, stabilise: undefined }), ...(beside && { lead: beside }) });
    }
  }
  // An HDR film (hdrRoom.js): its tables are written once all else is known.
  const roomKind = still === null ? hdrKind(exportCodec(request.codec)) : null;
  const roomCube = roomKind ? path.join(dir, 'ordinary.cube') : null;
  // An HDR video kept as it is (asked for) is not brought to BT.709, nor is anything laid on it.
  const keepsHdr = !roomKind && request.keepHdr === true && isHdr(videoReport);
  const matrix = keepsHdr ? null : matrixOf(videoReport, streams.height);
  const told = await tellsMatrix(binary);
  // Each clip file's own picture size, read once, for where its picture lands.
  const sizes = new Map();
  for (const clip of inserts) {
    if (!sizes.has(clip.file)) {
      const report = (await mediaReport(clip.file)) || '';
      const picture = clip.freeze && (await isPictureFile(clip.file));
      const size = clipPictureSize(report);
      sizes.set(clip.file, { ...size, hdr: isHdr(report) && (roomKind ? hdrIn(report) : true), clear: clearDecoder(report), matrix: matrixOf(report, size.height, picture) });
    }
    const size = sizes.get(clip.file);
    if ((roomKind || request.keepHdr !== true) && size.hdr) clip.hdr = size.hdr;
    if (!keepsHdr) clip.matrix = size.matrix;
    if (size.clear) clip.decoder = size.clear;
    if (!size.width || !size.height) throw new ApiError(`A video clip (${path.basename(clip.file)}) has no picture to export.`, { status: 422, code: 'no_video' });
    Object.assign(clip, { width: size.width, height: size.height, ...(size.square && { square: true }), ...(size.duration !== undefined && { duration: size.duration }) });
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
    if (!(cw > 0 && ch > 0 && cw <= shown.width && ch <= shown.height) || path.some((p) => !Number.isFinite(Number(p?.t)) || !Number.isFinite(Number(p?.x)) || !Number.isFinite(Number(p?.y)))) {
      throw new ApiError('The frame does not fit this video: set it again.', { status: 400, code: 'bad_crop' });
    }
    crop = {
      width: cw,
      height: ch,
      path: path.map((p) => ({ t: Number(p.t), x: Math.min(Math.max(Number(p.x), 0), shown.width - cw), y: Math.min(Math.max(Number(p.y), 0), shown.height - ch) })),
    };
  }
  const looks = lookSettings(request.looks, start, end);
  const noise = noiseSettings(request.noise, start, end);
  const cutFx = cutFxSettings(request.cutFx, start, end);
  const v1Fades = v1FadeSettings(request.v1Fades, start, end);
  // Looks on one side of the person, V1's and the clips' own, each with its cut-out.
  const persons = personLooks(request.persons, start, end);
  for (const [n, p] of [...persons, ...inserts.flatMap((c) => (c.person ? [c.person] : []))].entries()) {
    if (!names.includes(p.file)) throw new ApiError('A cut-out of the person is missing: export again.', { status: 400, code: 'export_missing_cut' });
    p.file = path.join(dir, p.file);
    if (p.grade) await writeLookFiles(p.grade, dir, `person_look_${n}`);
  }
  // Each look's LUT as a .cube file beside the job, for lut3d.
  for (const [n, look] of looks.entries()) {
    await writeLookFiles(look, dir, `look_${n}`);
  }
  if (request.transform !== undefined && request.transform !== null && typeof request.transform !== 'object') {
    throw new ApiError('The video’s size and place are invalid: export again.', { status: 400, code: 'export_bad_transform' });
  }
  const transformKeys = keySettings(request.transformKeys, ['zoom', 'x', 'y', 'rotation']);
  const mainBlur = Math.min(1, Math.max(0, Number(request.mainBlur) || 0));
  const mainFx = mainFxSettings(request.mainFx, start, end);
  // An HDR video would come out grey in an ordinary MP4: its colours are brought to normal ones unless asked not to.
  const hdr = (roomKind || request.keepHdr !== true) && isHdr(videoReport) && (roomKind ? hdrIn(videoReport) : true);
  let room = null;
  if (roomKind) {
    await fs.promises.writeFile(roomCube, ordinaryCube());
    const enters = Array.isArray(request.enter) ? lookSettings(request.enter, start, end).filter((e) => e.lut) : [];
    for (const [n, e] of enters.entries()) await writeLookFiles(e, dir, `enter_${n}`);
    for (const [n, clip] of inserts.entries()) {
      for (const [k, e] of (clip.enter ?? []).entries()) await writeLookFiles(e, dir, `clip_enter_${n}_${k}`);
      clip.roomCube = filterPath(roomCube);
      clip.roomEnters = (clip.enter ?? []).map((e) => ({ start: e.start, end: e.end, cube: filterPath(e.lutFile) }));
    }
    room = { kind: roomKind, cube: filterPath(roomCube), enters: enters.map((e) => ({ start: e.start, end: e.end, cube: filterPath(e.lutFile) })) };
  }
  for (const [n, fx] of mainFx.entries()) {
    if (!fx.image) continue;
    fx.imageFile = path.join(dir, `behind_${n}.jpg`);
    await fs.promises.writeFile(fx.imageFile, Buffer.from(fx.image, 'base64'));
  }
  for (const [n, clip] of inserts.entries()) {
    if (clip.grade) await writeLookFiles(clip.grade, dir, `clip_look_${n}`);
  }
  const transform = mainMoveFilters(request.transform, 2, 2, '', '', transformKeys) ? clipLook({ transform: request.transform ?? {} }).transform : null;
  const blank = request.pictureOff === true;
  // Smooth Cuts: the last frame before each cut and the first after it, and the frames between them made from the two.
  for (const [n, fx] of cutFx.entries()) {
    if (fx.kind !== 'smooth' || blank) continue;
    onEncoder?.('Smoothing the cuts');
    try {
      const side = smoothSides(fx.at, fx.seconds, Array.isArray(request.cuts) ? request.cuts.map((c) => ({ start: Number(c?.start), end: Number(c?.end) })) : []);
      const frame = 1 / fps;
      // On whole frames: `before` of them up to the cut, `after` from it on.
      const [left, right] = [Math.round(side.left * fps), Math.round(side.right * fps)];
      const count = smoothCount(side.half * 2, fps);
      const before = Math.min(left - 1, Math.floor(count / 2));
      const after = count - Math.floor(count / 2);
      if (before < 1) continue;
      const run = (args) => runWithProgress(binary, args, { signal });
      const still = async (number, name) => {
        const file = path.join(dir, name);
        await run(['-hide_banner', '-loglevel', 'error', '-y', '-ss', Math.max(0, (number + 0.5) * frame - videoFrom).toFixed(4), '-i', video, '-frames:v', '1', ...(hdr ? ['-vf', roomKind ? `${hdrRead(hdr)},scale=in_color_matrix=bt709,format=rgb24` : HDR_TO_NORMAL] : matrix ? ['-vf', `scale=in_color_matrix=${matrix},format=rgb24`] : []), file]);
        if (!fs.existsSync(file)) throw new Error('no picture there');
        return file;
      };
      const [first, second] = [await still(left - before - 1, `smooth_${n}_a.png`), await still(right + after, `smooth_${n}_b.png`)];
      const total = before + after;
      await smoothFrames(run, first, second, total, dir, `smooth_${n}`);
      const files = path.join(dir, `smooth_${n}_%02d.png`);
      fx.smooth = [
        { files, first: 1, count: before, at: (left - before) * frame },
        { files, first: before + 1, count: after, at: right * frame },
      ];
    } catch (err) {
      if (signal?.aborted) throw err;
      logger.warn(`Could not smooth the cut at ${fx.at.toFixed(2)} s (${String(err.message).slice(0, 200)}); it stays a plain cut.`);
    }
  }
  const { dub, report: autoDialogue } = !blank && request.autoDialogue !== false
    ? await fitExportDialogue(video, originalDub, { signal, pauseOnly: request.pauseOnly === true })
    : { dub: originalDub, report: { state: 'off' } };
  /** Motion's effects on V1's stretches and on the clips: each goes to the page and comes back drawn on (pageEffects.js). */
  const drawEffects = async () => {
    const rate = exactFps(fps);
    // Brought to normal colours, an HDR picture is BT.709.
    const normal = { colour: ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709'], matrix: 'bt709' };
    const colours = (report, size) => {
      const { colour } = pictureFormat(report);
      return { colour, matrix: passMatrix(colour, size.height) };
    };
    const pass = (name, size, { input, filters, from0, span, colour, matrix, clear, lead }) => {
      if (!onEffects) throw new ApiError('Effects on the video are drawn in the Dhvani window: export from there.', { status: 400, code: 'effects_need_page' });
      onEncoder?.('Drawing the effects');
      return throughPage({ binary, id, name, dir, input, filters, ...passSize(size), fps: rate, frames: Math.max(1, Math.ceil(span * rate - 1e-6)), at: from0, colour, matrix, clear, lead, signal, announce: onEffects });
    };
    for (const fx of mainFx) {
      const at = fx.effects && !blank ? mainFxSpan(fx, { start, end, sourceDuration: streams.duration }) : null;
      if (!at) continue;
      const seek = Math.max(0, at.seek - videoFrom);
      const size = clipPictureSize(videoReport);
      const beside = fx.lead && Math.max(0, fx.lead.at - videoFrom);
      const lead = fx.lead && { file: video, at: beside, filters: hdr ? [HDR_TO_NORMAL] : [], ...passSize(size), matrix: (hdr ? normal : colours(videoReport, size)).matrix };
      fx.madeFile = await pass(fx.effects, size, { lead, input: [...(seek > 0 ? ['-ss', seek.toFixed(3)] : []), '-i', video], filters: mainFxRead(fx, at, { fps, hdr: Boolean(hdr) }), from0: at.from0, span: at.span, ...(hdr ? normal : colours(videoReport, size)) });
    }
    for (const clip of inserts) {
      // Drawn on in ordinary colours, whatever the film's own are.
      const plan = clip.effects ? insertPlan({ ...clip, hdr: Boolean(clip.hdr), roomCube: undefined }, { start, end, frame: { width, height }, fps }) : null;
      if (!plan) continue;
      const input = [...(clip.decoder ? ['-c:v', clip.decoder] : []), ...(plan.seek > 0 ? ['-ss', plan.seek.toFixed(3)] : []), '-i', clip.file];
      let lead = null;
      if (clip.lead) {
        // The clip before it, as it was when the transition began.
        const report = (await mediaReport(clip.lead.path)) || '';
        const size = clipPictureSize(report);
        const picture = /Video: (mjpeg|webp|png|gif)/i.test(report);
        const bright = !picture && isHdr(report);
        if (size?.width) lead = { file: clip.lead.path, at: picture ? null : clip.lead.at, filters: bright ? [HDR_TO_NORMAL] : [], ...passSize(size), matrix: bright ? 'bt709' : picture ? 'bt601' : colours(report, size).matrix };
      }
      clip.madeFile = await pass(clip.effects, clip, { lead, input, ...plan.source, ...(clip.hdr ? normal : colours((await mediaReport(clip.file)) || '', clip)), clear: true });
    }
  };
  if (still !== null) {
    await drawEffects();
    const file = path.join(dir, STILL_FILE);
    // A file that does not say its colours is read as players read it: a large picture is BT.709.
    const draw = async (at) => {
      await fs.promises.rm(file, { force: true });
      await runWithProgress(binary, await graphInFile(buildExportArgs({ video, videoFrom, still: at, matrix, told, sourceDuration: streams.duration, dub: originalDub, inserts, looks, noise, cutFx, v1Fades, mainFx, persons, hdr, pictureSize: clipPictureSize(videoReport), mainBlur, transform, blank, transformKeys, fps, crop, concat, start, duration, width, height, encoder: { pix: 'yuv444p' }, output: file }), dir), { signal });
      return fs.promises.readFile(file).catch(() => null);
    };
    // A video with no frame of its own for a while (a screen recording) has none up to the moment: the next one then.
    const picture = (await draw(stillUntil(still, fps) - start)) ?? (await draw(duration));
    if (!picture) throw new ApiError('The video has no picture at that time.', { status: 422, code: 'no_video' });
    return { still: picture.toString('base64'), width, height };
  }
  // The format (pack 3): codec and its file type, frame rate, bitrate, sound.
  const codec = exportCodec(request.codec);
  const { ext, label: formatLabel } = EXPORT_CODECS[codec];
  const clear = request.clear === true && blank && (codec === 'vp9' || codec === 'prores');
  const outFps = exportFps(request.fps);
  const mbps = Number(request.bitrateMbps);
  const fixedRate = !isMaster(codec) && Number.isFinite(mbps) && mbps >= 0.5 && mbps <= 400;
  const immersive = request.master?.layout === '7.1.4';
  if (immersive && codec !== 'prores') throw badRequest('Choose ProRes MOV for 12-channel PCM.');
  const audioArgs = exportAudioArgs(codec, request.audioKbps, immersive ? 48000 : request.sampleRate);
  // Its key would have to be worked out on two pictures of it at once.
  if (roomKind && ((hdr && mainFx.some((fx) => fx.chroma && !fx.madeFile)) || inserts.some((clip) => clip.hdr && clip.chroma && !clip.madeFile))) {
    throw new ApiError('A green screen on a video filmed in HDR cannot go in an HDR film yet. Choose H.264 or H.265 for this one.', { status: 400, code: 'hdr_green_screen' });
  }
  const copyVideo = !runs && !(streams.duration && end > streams.duration) && !LOUDNESS_TARGETS[request.loudness] && codec === 'h264' && !outFps && !fixedRate && !blank && !keep && !concat && !crop && inserts.length === 0 && looks.length === 0 && noise.length === 0 && cutFx.length === 0 && v1Fades.length === 0 && mainFx.length === 0 && persons.length === 0 && !hdr && !transform && !(mainBlur > 0) && start === 0 && lead === 0 && width === even(streams.width) && height === even(streams.height);
  const output = path.join(dir, `out.${ext}`);
  const onTime = (seconds) => onProgress?.(Math.min(0.999, seconds / (keptSeconds + lead)));

  // Set by the loudness pass below; a picture copied as it is finishes before that pass, with none.
  let loudness = null;
  const finish = async (encoderLabel) => {
    // Rendered in place: it stays in the job, for the page to take.
    if (request.keepHere === true) {
      const target = path.join(dir, `made.${ext}`);
      await fs.promises.rm(target, { force: true });
      await fs.promises.rename(output, target);
      onProgress?.(1);
      return { path: '', bytes: (await fs.promises.stat(target)).size, encoder: encoderLabel, width, height, duration: keptSeconds + lead };
    }
    await fs.promises.mkdir(folder, { recursive: true });
    // A name the user picked in the Save dialog (and agreed to replace) is kept; otherwise a free one.
    const target = request.replace === true ? path.join(folder, `${safeFileName(request.name, 'Dhvani video')}.${ext}`) : freeName(folder, request.name, ext);
    if (request.replace === true) await fs.promises.rm(target, { force: true });
    await moveFile(output, target);
    const { size } = await fs.promises.stat(target);
    onProgress?.(1);
    return { path: target, bytes: size, autoDialogue, encoder: encoderLabel, format: formatLabel, fps: outFps, width, height, duration: keptSeconds + lead, ...(loudness && { loudness: { target: loudness.I, measured: loudness.measured.I } }) };
  };

  // Video edit's sound settings: the sound mixed first by the preview's own sums (soundRender.js), then put in as it is.
  let sound = { dub, master: request.master, tracks, duck, duckDb, original: originalDb };
  const strips = Array.isArray(request.strips) ? request.strips.slice(0, tracks.length).map((s) => ({ bus: typeof s?.bus === 'string' ? s.bus : undefined, sound: s?.sound })) : [];
  const soundMix = { sound: request.sound, strips, master: request.master, original: originalDb !== null, originalDb: originalDb ?? 0, tracks: tracks.length > 0, duck: Boolean(request.duck), duckDb };
  const past = streams.duration > 0 && start >= streams.duration;
  const withMono = async (file) => ({ file, mono: isMono((await mediaReport(file)) || '') });
  const trackFiles = await Promise.all(tracks.map(withMono));
  const voice = trackFiles.length || originalDb !== null ? await withMono(dub) : null;
  // A voice in one channel under stereo music: ffmpeg's own mix would fold the music to one channel with it.
  const wide = Boolean(voice?.mono) && (trackFiles.some((t) => !t.mono) || (originalDb !== null && !past && !isMono(videoReport)));
  if (soundNeeded(soundMix) || wide) {
    onEncoder?.('Mixing the sound');
    const mixed = path.join(dir, 'mixed_sound.wav');
    await renderSoundMix({
      binary,
      dub: voice ?? (await withMono(dub)),
      original: originalDb !== null && !past ? { file: video, mono: isMono(videoReport) } : null,
      tracks: trackFiles,
      mix: soundMix,
      start,
      duration,
      output: mixed,
      signal,
      onShare: (share) => onProgress?.(Math.min(0.999, share)),
    });
    onProgress?.(0);
    sound = { dub: mixed, dubReady: true };
  }

  if (copyVideo) {
    onEncoder?.('Copied');
    await runWithProgress(binary, buildExportArgs({ video, sourceDuration: streams.duration, ...sound, start, duration, width, height, copyVideo: true, audioArgs, output }), { signal, onTime });
    return finish('Copied');
  }

  // Stabilise (pack 5): one detect pass per steadied clip, on exactly the stretch of its file the MP4 reads.
  // Written as text (fileformat=1): Windows builds misread vid.stab's binary file and the render then never ends.
  for (const [n, clip] of inserts.entries()) {
    if (!clip.stabilise) continue;
    const plan = insertPlan(clip, { start, end, frame: { width, height }, fps });
    if (!plan || !(plan.fileSpan > 0)) continue;
    const trf = path.join(dir, `stab_${n}.trf`);
    try {
      await runWithProgress(binary, stabiliseArgs(clip.file, plan.seek, plan.fileSpan, trf), { signal });
      clip.stabFile = trf;
    } catch (err) {
      if (signal?.aborted) throw err;
      logger.warn(`Could not steady ${path.basename(clip.file)} (${String(err.message).slice(0, 200)}); it goes in as it is.`);
    }
  }

  // V1's own steadied stretches, the same way.
  for (const [n, fx] of mainFx.entries()) {
    const at = fx.stabilise && !blank ? mainFxSpan(fx, { start, end, sourceDuration: streams.duration }) : null;
    if (!at) continue;
    const trf = path.join(dir, `stab_v1_${n}.trf`);
    try {
      onEncoder?.('Steadying the video');
      await runWithProgress(binary, stabiliseArgs(video, at.seek, at.fileSpan, trf), { signal });
      fx.stabFile = trf;
    } catch (err) {
      if (signal?.aborted) throw err;
      logger.warn(`Could not steady V1 (${String(err.message).slice(0, 200)}); it goes in as it is.`);
    }
  }

  await drawEffects();

  // A loudness target (pack 6): the mix measured once (its sound alone), then brought to it in one straight gain with a true-peak guard.
  const target = LOUDNESS_TARGETS[request.loudness] ?? null;
  if (target) {
    onEncoder?.('Measuring loudness');
    const log = await runForLog(binary, buildExportArgs({ video, sourceDuration: streams.duration, ...sound, start, duration, width, height, copyVideo: true, audioArgs, loudness: target, measureOnly: true, output: '-' }), signal);
    const measured = loudnormReport(log);
    loudness = measured ? { ...target, measured } : null;
    if (!measured) logger.warn('Loudness could not be measured (silent?); the MP4 keeps its own level.');
  }

  // See-through: VP9 with its alpha, a keyframe a second so it scrubs in the preview.
  const encoders = clear ? [codec === 'prores' ? { name: 'prores_ks', label: 'Processor', pix: 'yuva444p10le' } : { name: 'libvpx-vp9', label: 'Processor', pix: 'yuva420p' }] : (await workingEncoders(roomKind ? 'h265x' : codec)).map((e) => (e.name === 'dnxhd' && quality !== 'high' ? { ...e, pix: 'yuv422p' } : e));
  if (encoders.length === 0) throw new ApiError(codec === 'h264' ? 'No video encoder works here.' : `This computer's ffmpeg cannot make ${formatLabel}: pick H.264.`, { status: 503, code: 'no_encoder' });
  // H.265 and VP9 need about 60 % of H.264's bits for the same picture, AV1 half.
  const rate = fixedRate ? Math.round(mbps * 1e6) : Math.round(videoBitrate(height, quality) * (codec === 'av1' ? 0.5 : roomKind || codec === 'h265' || codec === 'h265x' || codec === 'vp9' ? 0.6 : 1));
  let lastError = null;
  for (const encoder of encoders) {
    onEncoder?.(encoder.label);
    onProgress?.(0);
    try {
      await runWithProgress(
        binary,
        await graphInFile(buildExportArgs({ video, matrix, told, sourceDuration: streams.duration, ...sound, inserts, looks, noise, cutFx, v1Fades, mainFx, persons, hdr, pictureSize: clipPictureSize(videoReport), mainBlur, transform, blank, clear, transformKeys, fps, crop, concat, start, duration, keep, lead, width, height, encoder, encoderArgs: clear && codec === 'prores' ? ['-profile:v', '4444', '-alpha_bits', '16', '-vendor', 'apl0'] : clear ? ['-auto-alt-ref', '0', '-b:v', '0', '-crf', '16', '-deadline', 'realtime', '-cpu-used', '5', '-row-mt', '1', '-g', String(Math.max(1, Math.round(fps)))] : exportEncoderArgs(encoder, rate, quality, fixedRate, roomKind), room, outFps, audioArgs, noSound: clear && codec === 'prores', loudness, output }), dir),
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
