import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { ApiError } from '../errors.js';
import { logger } from '../logger.js';
import { ffmpegBinary, mediaReport } from './media.js';
import { readStreams, runWithProgress, workingEncoders } from './smallerVideo.js';
import { safeFileName } from './davinciExport.js';
import { clipLook, layerPlacement, visiblePart } from './clipPlacement.js';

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

/**
 * A clip file's picture as it plays (ffmpeg turns a phone video by its
 * rotation, so its width and height swap), and its length; from its `-i` report.
 */
export const clipPictureSize = (report = '') => {
  const { width, height, duration } = readStreams(report);
  const turn = /rotation of (-?\d+(?:\.\d+)?) degrees/.exec(report) || /\brotate\s*:\s*(-?\d+(?:\.\d+)?)/.exec(report);
  const sideways = turn && Math.abs(Math.round(Number(turn[1]))) % 180 === 90;
  return { width: sideways ? height : width, height: sideways ? width : height, duration };
};

/** A clip's look and timing settings from the request: checked to be numbers, held in range; anything unset is as an old clip has it. */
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
  const look = clipLook({ transform: group(clip.transform, ['zoom', 'x', 'y', 'rotation']), crop: group(clip.crop, ['left', 'right', 'top', 'bottom']), opacity: value(clip.opacity, 1) });
  // A dip to black or white at either end (services/videoEdit.ts insertLayers).
  const dip = (raw) => {
    if (raw === undefined || raw === null) return undefined;
    const seconds = value(raw?.seconds, 0);
    if (typeof raw !== 'object' || seconds < 0 || (raw.color !== 'black' && raw.color !== 'white')) throw bad();
    return seconds > 0 ? { seconds, color: raw.color } : undefined;
  };
  const dipIn = dip(clip.dipIn);
  const dipOut = dip(clip.dipOut);
  return { speed: Math.min(4, Math.max(0.25, speed)), freeze: clip.freeze === true, fadeIn, fadeOut, ...(dipIn && { dipIn }), ...(dipOut && { dipOut }), ...look };
};

const num = (v, places = 3) => {
  const s = Number(v).toFixed(places).replace(/\.?0+$/, '');
  return s === '-0' ? '0' : s;
};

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
export const insertPlan = (clip, { start = 0, end, frame }) => {
  const length = clip.end - clip.start;
  const lead = Math.max(0, start - clip.start);
  const until = Math.min(length, end - clip.start);
  if (!(until > lead + 0.0005)) return null;
  const look = clipLook(clip);
  if (look.opacity <= 0) return null;
  const size = clip.width > 0 && clip.height > 0 ? { width: clip.width, height: clip.height } : frame;
  const place = layerPlacement(look, size, frame);
  const part = visiblePart(place, look.transform.rotation, frame);
  if (!part) return null;
  const freeze = Boolean(clip.freeze);
  const speed = freeze ? 1 : Math.min(4, Math.max(0.25, Number(clip.speed) || 1));
  const fadeIn = Math.min(length, Math.max(0, Number(clip.fadeIn) || 0));
  const fadeOut = Math.min(length, Math.max(0, Number(clip.fadeOut) || 0));
  const dipIn = clip.dipIn ? Math.min(length, Math.max(0, Number(clip.dipIn.seconds) || 0)) : 0;
  const dipOut = clip.dipOut ? Math.min(length, Math.max(0, Number(clip.dipOut.seconds) || 0)) : 0;
  const tail = Math.max(fadeOut, dipOut);
  // Where its own filters start, seconds after the layer's start: at the trim when no fade is cut by it, else early enough to draw the fade whole.
  let from0 = Math.min(lead, tail > 0 ? length - tail : Infinity);
  if (from0 < Math.max(fadeIn, dipIn)) from0 = 0;
  from0 = Math.max(0, from0);
  const inPoint = Math.max(0, Number(clip.from) || 0);
  let seek = freeze ? inPoint : inPoint + from0 * speed;
  // A still from the very end of its file: a little before it, so there is a frame to hold.
  if (freeze && clip.duration > 0) seek = Math.min(seek, Math.max(0, clip.duration - 0.1));
  const span = until - from0;

  const filters = [];
  if (freeze) filters.push('trim=end_frame=1', 'setpts=PTS-STARTPTS');
  else filters.push(Math.abs(speed - 1) < 0.0005 ? 'setpts=PTS-STARTPTS' : `setpts=(PTS-STARTPTS)/${num(speed, 4)}`);
  filters.push(`tpad=stop_mode=clone:stop_duration=${span.toFixed(3)}`, `trim=duration=${span.toFixed(3)}`);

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
  if (look.opacity < 0.9995) filters.push(`colorchannelmixer=aa=${num(look.opacity, 4)}`);
  // Dips: the colour channels to black or white, the see-through edges kept (plain "black" would fade those too).
  const dipColor = (c) => (c === 'white' ? 'white' : 'black@0.99');
  if (dipIn > 0 && from0 === 0) filters.push(`fade=t=in:st=0:d=${dipIn.toFixed(3)}:c=${dipColor(clip.dipIn.color)}`);
  if (dipOut > 0) filters.push(`fade=t=out:st=${(length - dipOut - from0).toFixed(3)}:d=${dipOut.toFixed(3)}:c=${dipColor(clip.dipOut.color)}`);
  if (fadeIn > 0 && from0 === 0) filters.push(`fade=t=in:st=0:d=${fadeIn.toFixed(3)}:alpha=1`);
  if (fadeOut > 0) filters.push(`fade=t=out:st=${(length - fadeOut - from0).toFixed(3)}:d=${fadeOut.toFixed(3)}:alpha=1`);
  if (lead - from0 > 0.0005) filters.push(`trim=start=${(lead - from0).toFixed(3)}`);
  const shown = Math.max(0, clip.start + lead - start);
  const hidden = clip.start + until - start;
  filters.push(`setpts=PTS-STARTPTS+${shown.toFixed(3)}/TB`);

  // The piece's middle, turned with the picture about the kept part's middle.
  const r = (look.transform.rotation * Math.PI) / 180;
  const uc = (part.u0 + part.u1) / 2;
  const vc = (part.v0 + part.v1) / 2;
  const x = place.centerX + uc * Math.cos(r) - vc * Math.sin(r);
  const y = place.centerY + uc * Math.sin(r) + vc * Math.cos(r);
  return {
    seek,
    filters,
    overlay: `overlay=x=${num(x, 2)}-w/2:y=${num(y, 2)}-h/2:format=auto:enable='gte(t,${shown.toFixed(3)})*lt(t,${hidden.toFixed(3)})'`,
  };
};

/**
 * Looks (services/videoLooks.ts): a colour grade over a stretch, as one 3 × 3
 * channel mix then a straight line per channel, the same sums the preview's
 * SVG filter runs. `look` is { start, end, matrix[9], slope[3], intercept[3] }
 * on the dub's clock; `start` is the export's trim start.
 */
export const lookFilter = (look, start = 0) => {
  const on = `enable='between(t,${Math.max(0, look.start - start).toFixed(3)},${(look.end - start).toFixed(3)})'`;
  const m = look.matrix;
  const names = ['rr', 'rg', 'rb', 'gr', 'gg', 'gb', 'br', 'bg', 'bb'];
  const mix = `colorchannelmixer=${names.map((n, i) => `${n}=${num(m[i], 4)}`).join(':')}:${on}`;
  const line = (c) => {
    const add = look.intercept[c] * 255;
    return `clip(val*${num(look.slope[c], 4)}${add < 0 ? '-' : '+'}${num(Math.abs(add), 2)},0,255)`;
  };
  return `${mix},lutrgb=r='${line(0)}':g='${line(1)}':b='${line(2)}':${on}`;
};

/**
 * V1 Transform: the main picture (already the MP4's size) zoomed about its
 * middle, turned, and moved by shares of the frame, on black. Statements
 * taking `input` to `output`; null when the transform changes nothing.
 */
export const mainMoveFilters = (transform, width, height, input, output) => {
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
    if (e > start && s < end) out.push({ start: Math.max(s, start), end: Math.min(e, end), matrix, slope, intercept });
  }
  return out;
};

export const buildExportArgs = ({ video, dub, tracks = [], inserts = [], looks = [], transform = null, duck = false, duckDb = -9, original = null, crop = null, concat = null, start = 0, duration, width, height, copyVideo = false, encoder = null, encoderArgs = [], output }) => {
  const seek = start > 0 ? ['-ss', start.toFixed(3)] : [];
  const args = ['-hide_banner', '-loglevel', 'error', '-nostats', '-progress', 'pipe:1', ...seek, '-i', video, ...seek, '-i', dub];
  for (const track of tracks) args.push(...seek, '-i', track);
  const captionsAt = 2 + tracks.length;
  if (concat) args.push('-f', 'concat', '-safe', '0', '-i', concat);
  // Each clip from its in point (`from`, seconds into its file), and further in when the trim starts after it.
  const plans = copyVideo ? [] : inserts.map((clip) => ({ clip, plan: insertPlan(clip, { start, end: start + duration, frame: { width, height } }) })).filter((p) => p.plan);
  for (const { clip, plan } of plans) {
    if (plan.seek > 0) args.push('-ss', plan.seek.toFixed(3));
    args.push('-i', clip.file);
  }
  const pix = encoder?.pix || 'yuv420p';
  const filters = [];
  let videoOut = '0:v:0';
  // A window of the picture first (Frame), then the size of the MP4.
  const cut = crop ? `${cropFilter(crop)},` : '';
  if (!copyVideo) {
    const scaled = `[0:v]${cut}scale=${width}:${height}:flags=lanczos,setsar=1`;
    // V1 Transform: the main picture moved on black, before the clips go over it.
    const moved = mainMoveFilters(transform, width, height, '[main]', '[base]');
    const labelled = Boolean(moved) || Boolean(concat) || plans.length > 0;
    if (moved) filters.push(`${scaled}[main]`, ...moved);
    else if (labelled) filters.push(`${scaled}[base]`);
    let picture = '[base]';
    for (const [index, { plan }] of plans.entries()) {
      const input = captionsAt + (concat ? 1 : 0) + index;
      const layer = `[insert${index}]`;
      const composite = `[picture${index}]`;
      filters.push(`[${input}:v]${plan.filters.join(',')}${layer}`, `${picture}${layer}${plan.overlay}${composite}`);
      picture = composite;
    }
    // Looks over the whole picture (clips included), under the captions.
    const graded = looks.map((look) => lookFilter(look, start)).join(',');
    if (graded && labelled) {
      filters.push(`${picture}${graded}[graded]`);
      picture = '[graded]';
    }
    if (concat) {
      filters.push(
        `[${captionsAt}:v]scale=${width}:${height},format=rgba[cap]`,
        `${picture}[cap]overlay=0:0:eof_action=pass:format=auto,format=${pix}[v]`
      );
    } else {
      filters.push(`${labelled ? picture : `${scaled},${graded ? `${graded},` : ''}`}format=${pix}[v]`);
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
 * { name, start, end, width, height, quality, captions: [{ file, duration }] | null, duck,
 * inserts: [{ file, start, end, from, speed?, freeze?, fadeIn?, fadeOut?, opacity?,
 * transform?: { zoom, x, y, rotation }, crop?: { left, right, top, bottom } }],
 * looks: [{ start, end, matrix, slope, intercept }] }:
 * one entry per picture layer (videoEdit.ts `insertLayers`), bottom track first.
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
      if (clip.end > start && clip.start < end) inserts.push({ file: path.join(dir, clip.file), start: clip.start, end: clip.end, from, ...insertSettings(clip) });
    }
  }
  // Each clip file's own picture size, read once, for where its picture lands.
  const sizes = new Map();
  for (const clip of inserts) {
    if (!sizes.has(clip.file)) sizes.set(clip.file, clipPictureSize((await mediaReport(clip.file)) || ''));
    const size = sizes.get(clip.file);
    if (!size.width || !size.height) throw new ApiError(`A video clip (${path.basename(clip.file)}) has no picture to export.`, { status: 422, code: 'no_video' });
    Object.assign(clip, size);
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
  const looks = lookSettings(request.looks, start, end);
  if (request.transform !== undefined && request.transform !== null && typeof request.transform !== 'object') {
    throw new ApiError('The video’s size and place are invalid: export again.', { status: 400, code: 'export_bad_transform' });
  }
  const transform = mainMoveFilters(request.transform, 2, 2, '', '') ? clipLook({ transform: request.transform }).transform : null;
  const copyVideo = !concat && !crop && inserts.length === 0 && looks.length === 0 && !transform && start === 0 && width === even(streams.width) && height === even(streams.height);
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
        buildExportArgs({ video, dub, tracks, inserts, looks, transform, duck, duckDb, original: originalDb, crop, concat, start, duration, width, height, encoder, encoderArgs: exportEncoderArgs(encoder, rate, quality), output }),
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
