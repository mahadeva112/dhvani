import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
import { Router } from 'express';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { ApiError, badRequest } from '../errors.js';
import { mediaReport } from '../lib/media.js';
import { STUDIO_ERRORS, fcpxmlFormat, openInResolveStudio } from '../lib/resolveStudio.js';
import { openInResolveFree, readResolveFolders, resolveFolderParts } from '../lib/resolveFreeBridge.js';
import { clipLook } from '../lib/clipPlacement.js';
import { CONFIG_DIR } from '../env.js';
import {
  buildFcpxml,
  framesToSeconds,
  keepOneStartTimecode,
  parseMediaInfo,
  rateOf,
  safeFileName,
  timecodeFrames,
  wavDuration,
  wavLayout,
  withBextTimecode,
} from '../lib/davinciExport.js';

/**
 * Export for DaVinci Resolve: writes the dub's files and an FCPXML timeline
 * into a folder on this machine, so Resolve's free version imports them with
 * File › Import › Timeline. Writing to the disk is for the machine running
 * Dhvani only, and never for a page from another site.
 */
export const davinciRouter = Router();

const VIDEO = ['.mp4', '.mov', '.mkv', '.m4v', '.mxf', '.avi', '.webm', '.mts', '.m2ts', '.mpg', '.mpeg', '.ts', '.wmv', '.3gp', '.flv'];
const AUDIO = ['.wav', '.mp3', '.m4a', '.aac', '.flac', '.aif', '.aiff', '.ogg', '.opus', '.wma'];
const FILE_TYPES = {
  ...Object.fromEntries(VIDEO.map((e) => [e, 'video'])),
  ...Object.fromEntries(AUDIO.map((e) => [e, 'audio'])),
  '.srt': 'text',
  '.fcpxml': 'text',
  '.png': 'image',
  '.jpg': 'image',
  '.jpeg': 'image',
};

/** The request came from this machine. */
const isLoopback = (req) => {
  const address = (req.socket?.remoteAddress || req.ip || '').replace(/^::ffff:/, '');
  return address === '127.0.0.1' || address === '::1' || address.startsWith('127.');
};

const localOnly = (req) => {
  if (!isLoopback(req)) throw new ApiError('Exporting to a folder works only on the machine running Dhvani.', { status: 403, code: 'remote_export_forbidden' });
  // A page from another site can still send a plain POST to localhost; it never gets to write.
  if (req.get('sec-fetch-site') === 'cross-site') throw new ApiError('Refused: the request came from another site.', { status: 403, code: 'cross_site' });
};

/** The folder asked for: a full path, made if it isn't there. */
const folderOf = async (raw) => {
  const folder = typeof raw === 'string' ? raw.trim() : '';
  if (!folder || !path.isAbsolute(folder)) throw badRequest('Pick a full folder path, like D:\\Dubs\\For DaVinci.');
  try {
    await fs.promises.mkdir(folder, { recursive: true });
  } catch (err) {
    throw badRequest(`Dhvani could not make or open that folder: ${err.code === 'EACCES' || err.code === 'EPERM' ? 'Windows does not allow writing there' : err.message}.`);
  }
  return path.resolve(folder);
};

/** A file name in the folder: its own name only, of a type the export writes. */
const fileIn = (folder, rawName) => {
  const ext = path.extname(String(rawName || '')).toLowerCase();
  const base = safeFileName(path.basename(String(rawName || ''), ext), '');
  if (!base || !FILE_TYPES[ext]) throw badRequest('That file name or type is not part of a DaVinci export.');
  return path.join(folder, base + ext);
};

const kindOf = (file) => FILE_TYPES[path.extname(file).toLowerCase()];

/** GET /api/davinci/folder?name=… : where the export goes unless the user picks another folder. */
davinciRouter.get(
  '/davinci/folder',
  asyncHandler(async (req, res) => {
    localOnly(req);
    const docs = path.join(os.homedir(), 'Documents');
    const root = fs.existsSync(docs) ? docs : os.homedir();
    res.json({ folder: path.join(root, 'DHVANI', 'For DaVinci', safeFileName(req.query.name)) });
  })
);

/**
 * POST /api/davinci/fresh-folder { folder } : the folder itself when it is
 * new or empty, else the first of "folder 2", "folder 3"… that isn't there,
 * so an export can leave the files of the one before as they were.
 */
davinciRouter.post(
  '/davinci/fresh-folder',
  asyncHandler(async (req, res) => {
    localOnly(req);
    const raw = typeof req.body?.folder === 'string' ? req.body.folder.trim() : '';
    if (!raw || !path.isAbsolute(raw)) throw badRequest('Pick a full folder path, like D:\\Dubs\\For DaVinci.');
    const base = path.resolve(raw);
    const used = (dir) => fs.existsSync(dir) && (!fs.statSync(dir).isDirectory() || fs.readdirSync(dir).length > 0);
    if (!used(base)) return res.json({ folder: base });
    for (let n = 2; n < 1000; n++) {
      const next = `${base} ${n}`;
      if (!used(next)) return res.json({ folder: next });
    }
    throw badRequest('Too many exports in that folder: pick another one.');
  })
);

/** A PNG's width and height, from its IHDR chunk; null if it is not a PNG. */
const pngSize = async (file) => {
  const handle = await fs.promises.open(file, 'r');
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(24), 0, 24, 0);
    if (bytesRead < 24 || buffer.toString('ascii', 12, 16) !== 'IHDR') return null;
    return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
  } finally {
    await handle.close();
  }
};

/** A WAV in the folder: its rate, channels, length, and where its bext says it starts, read from its header. */
const readWav = async (file) => {
  const handle = await fs.promises.open(file, 'r');
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(1024 * 1024), 0, 1024 * 1024, 0);
    const layout = wavLayout(buffer.subarray(0, bytesRead));
    if (!layout.format) return null;
    return {
      sampleRate: layout.format.sampleRate,
      channels: layout.format.channels,
      duration: wavDuration(layout),
      startSeconds: layout.timeReference !== null && layout.timeReference !== undefined ? layout.timeReference / layout.format.sampleRate : 0,
    };
  } finally {
    await handle.close();
  }
};

/** What a media file in the folder holds: a WAV from its header, anything else from ffmpeg's report. */
const describe = async (file) => {
  // A picture has no length: it is a still, as long as its clip, its size from its own header (a PNG) or ffmpeg.
  if (kindOf(file) === 'image') {
    let size = await pngSize(file).catch(() => null);
    if (!size) {
      const report = await mediaReport(file);
      const info = report ? parseMediaInfo(report) : null;
      if (info?.width > 0 && info?.height > 0) size = { width: info.width, height: info.height };
      else if (!report) return null;
    }
    return { image: true, hasVideo: true, hasAudio: false, width: size?.width ?? null, height: size?.height ?? null, duration: null, fps: null, rate: null, timecode: null, startSeconds: 0 };
  }
  if (path.extname(file).toLowerCase() === '.wav') {
    const wav = await readWav(file);
    return wav && { ...wav, hasAudio: true, hasVideo: false, width: null, height: null, fps: null, rate: null, timecode: null };
  }
  const report = await mediaReport(file);
  if (!report) return null;
  const info = parseMediaInfo(report);
  return info.duration ? { ...info, startSeconds: null } : null;
};

/** Turns a failed write into words: a full disk, or a file Resolve (or another app) is holding. */
const writeError = (err, file) => {
  if (err.code === 'ENOSPC') return new ApiError('The disk is full: the export stopped. Free some space and export again.', { status: 507, code: 'disk_full' });
  if (err.code === 'EBUSY' || err.code === 'EPERM' || err.code === 'EACCES')
    return new ApiError(
      `${path.basename(file)} is open in another app, likely Resolve, so it can't be written over. Close the project in Resolve, or turn off "Export again writes over the same files", and export again.`,
      { status: 409, code: 'file_in_use' }
    );
  return err;
};

/**
 * PUT /api/davinci/file?folder=…&name=…&fps=…&tc=… : one media file, its body
 * the file itself. A WAV gets a `bext` chunk saying it starts at the
 * timeline's start timecode; its samples are written as they came. A video
 * or any other file is written exactly as sent. Written beside as .part and
 * renamed, so a stopped export leaves no half file. Replies with what the
 * file holds (for a video: its size, rate and length).
 */
davinciRouter.put(
  '/davinci/file',
  asyncHandler(async (req, res) => {
    localOnly(req);
    const folder = await folderOf(req.query.folder);
    const file = fileIn(folder, req.query.name);
    if (kindOf(file) !== 'audio' && kindOf(file) !== 'video' && kindOf(file) !== 'image') throw badRequest('Only media files are sent this way.');
    const fps = String(req.query.fps || '25');
    rateOf(fps);
    const startFrames = timecodeFrames(req.query.tc, fps);
    if (startFrames === null) throw badRequest(`"${req.query.tc}" is not a timecode at ${fps} fps. Use HH:MM:SS:FF, like 01:00:00:00.`);
    const part = `${file}.part`;
    let layout = null;
    try {
      await pipeline(
        req,
        withBextTimecode({
          timeReferenceSeconds: framesToSeconds(startFrames, fps),
          description: path.basename(file),
          onLayout: (l) => (layout = l),
        }),
        fs.createWriteStream(part)
      );
      // One start timecode only: a bext, iXML or XMP left in from another app (Adobe's sit after the audio) made Resolve show the clips offline.
      if (layout) await keepOneStartTimecode(part);
      await fs.promises.rename(part, file);
    } catch (err) {
      await fs.promises.rm(part, { force: true });
      throw writeError(err, file);
    }
    const media = layout || kindOf(file) === 'image' ? null : await describe(file);
    res.json({ path: file, wav: Boolean(layout), sampleRate: layout?.format?.sampleRate ?? null, duration: wavDuration(layout) ?? media?.duration ?? null, media });
  })
);

/**
 * GET /api/davinci/probe?folder=…&name=… : whether a media file is already in
 * the folder, its size, and what it holds; so an unchanged video is not
 * copied again.
 */
davinciRouter.get(
  '/davinci/probe',
  asyncHandler(async (req, res) => {
    localOnly(req);
    const folder = typeof req.query.folder === 'string' && path.isAbsolute(req.query.folder) ? path.resolve(req.query.folder) : null;
    if (!folder) throw badRequest('Pick a full folder path.');
    const file = fileIn(folder, req.query.name);
    if (!fs.existsSync(file)) return res.json({ exists: false });
    const size = fs.statSync(file).size;
    res.json({ exists: true, size, path: file, media: await describe(file) });
  })
);

/**
 * POST /api/davinci/timeline : the FCPXML (and the SRT, if sent) for files
 * already written. Body: { folder, title, fileName, fps, startTimecode,
 * tracks: [{ name, file, duration, lines: [{ start, end, name, note? }] }],
 * video?: { file }, guide?: { file }, srt?: { name, text },
 * inserts?: [{ file, track, start, from, length, enabled, speed?, freeze?, opacity?, transform?, crop?, fadeIn?, fadeOut?, dissolve? }],
 * insertSounds?: [{ file, lane, name, start, from, to, speed?, gainDb, enabled }],
 * stills?: [{ file (a PNG), name, start, length, fadeIn, fadeOut }] }. A WAV's own
 * header gives its length and rate; the duration sent is used only for an
 * MP3. The video and the guide are read with ffmpeg.
 */
davinciRouter.post(
  '/davinci/timeline',
  asyncHandler(async (req, res) => {
    localOnly(req);
    const { title, fileName, fps = '25', startTimecode = '01:00:00:00', tracks, srt } = req.body || {};
    const folder = await folderOf(req.body?.folder);
    rateOf(String(fps));
    if (!Array.isArray(tracks)) throw badRequest('The timeline has no tracks.');
    const startFrames = timecodeFrames(startTimecode, String(fps));
    if (startFrames === null) throw badRequest(`"${startTimecode}" is not a timecode at ${fps} fps.`);
    const written = [];
    const notes = [];
    let timelineFile = null;
    if (tracks.length > 0) {
      const placed = [];
      for (const track of tracks) {
        const file = fileIn(folder, track.file);
        if (!fs.existsSync(file)) throw badRequest(`${path.basename(file)} is not in the folder: export again.`);
        const wav = path.extname(file).toLowerCase() === '.wav' ? await readWav(file) : null;
        placed.push({
          name: String(track.name || ''),
          file,
          duration: wav?.duration ?? (Number(track.duration) || 0),
          sampleRate: wav?.sampleRate ?? 48000,
          channels: wav?.channels ?? 1,
          lines: Array.isArray(track.lines) ? track.lines : [],
        });
      }
      /** The original's file, as the timeline places it: its first frame in timeline frames. */
      const original = async (raw, what) => {
        if (!raw?.file) return null;
        const file = fileIn(folder, raw.file);
        if (!fs.existsSync(file)) throw badRequest(`${path.basename(file)} is not in the folder: export again.`);
        const info = await describe(file);
        if (!info) throw badRequest(`Dhvani could not read ${what} (${path.basename(file)}). Export without it, or check the file plays.`);
        // A file's own timecode is where Resolve puts its first frame; with none it starts at 00:00:00:00.
        let startSeconds = info.startSeconds ?? 0;
        if (info.timecode) {
          const rate = info.rate || String(fps);
          const tc = timecodeFrames(info.timecode, rate);
          if (tc !== null) startSeconds = framesToSeconds(tc, rate);
        }
        return { ...info, file, start: Math.round((startSeconds * rateOf(String(fps)).den) / rateOf(String(fps)).num) };
      };
      // A video with no picture, or an original with no sound, is left out of the timeline, and the window says so.
      let video = await original(req.body?.video, 'the video');
      if (video && !video.hasVideo) {
        notes.push(`${path.basename(video.file)} has no picture, so V1 is empty`);
        video = null;
      }
      // V1 turned off in Video edit: its clip goes in off, the clips over it on.
      if (video && req.body?.video?.off === true) video = { ...video, off: true };
      let guide = await original(req.body?.guide, 'the original audio');
      if (guide && !guide.hasAudio) {
        notes.push('The original has no sound, so there is no guide track');
        guide = null;
      }
      // Video edit's clips on V2 and up, and their sound: each file read once.
      const infos = new Map();
      const insertInfo = async (name) => {
        const file = fileIn(folder, name);
        if (!infos.has(file)) infos.set(file, await original({ file: name }, `the file ${path.basename(file)}`));
        return { file, info: infos.get(file) };
      };
      const num = (v, fallback = 0) => (Number.isFinite(Number(v)) ? Number(v) : fallback);
      /** Video edit's cut of the original, seconds: null when it keeps all of it. */
      const videoCut = (raw) => {
        const start = Math.max(0, num(raw?.start));
        const end = num(raw?.end, Infinity);
        // V1 pieces left out in between (Video edit's Blade + Delete): seconds of the original.
        const removed = Array.isArray(raw?.removed)
          ? raw.removed.slice(0, 20000).map((r) => ({ start: num(r?.start, NaN), end: num(r?.end, NaN) })).filter((r) => Number.isFinite(r.start) && Number.isFinite(r.end) && r.end > r.start)
          : [];
        if (!raw || !(end > start + 0.04) || (start < 0.0005 && end === Infinity && removed.length === 0)) return null;
        return removed.length > 0 ? { start, end, removed } : { start, end };
      };
      /** An object's finite numbers only, for the clip's look (clipLook fills in the rest). */
      const numbers = (raw) => (raw && typeof raw === 'object' ? Object.fromEntries(Object.entries(raw).filter(([, v]) => typeof v === 'number' && Number.isFinite(v))) : {});
      /** A clip's keyframes: finite numbers, in time order, at most 200 per setting. */
      const keys = (raw) => {
        if (!raw || typeof raw !== 'object') return null;
        const out = {};
        for (const p of ['zoom', 'x', 'y', 'rotation', 'opacity', 'cropLeft', 'cropRight', 'cropTop', 'cropBottom']) {
          const list = Array.isArray(raw[p])
            ? raw[p]
                .slice(0, 200)
                .filter((k) => Number.isFinite(Number(k?.t)) && Number.isFinite(Number(k?.v)))
                .map((k) => ({ t: Number(k.t), v: Number(k.v), ...(['in', 'out', 'inOut', 'hold'].includes(k.e) && { e: k.e }) }))
            : [];
          if (list.length > 0) out[p] = list.sort((a, b) => a.t - b.t);
        }
        return Object.keys(out).length > 0 ? out : null;
      };
      const inserts = [];
      /** 62.5 -> "1:02.5", for notes. */
      const at = (s) => `${Math.floor(num(s) / 60)}:${(num(s) % 60).toFixed(1).padStart(4, '0')}`;
      for (const clip of Array.isArray(req.body?.inserts) ? req.body.inserts : []) {
        // Pack 5: a blur box has no picture of its own; a blend mode and stabilise are set in Resolve.
        if (clip?.still === 'blur') {
          notes.push(`The blur box at ${at(clip.start)} on V${num(clip.track, 2)} is left out: blur that spot with Resolve's own Blur (Effects → ResolveFX Blur)`);
          continue;
        }
        if (['screen', 'multiply', 'overlay', 'add'].includes(clip?.blend)) notes.push(`The clip at ${at(clip.start)} on V${num(clip.track, 2)} uses ${clip.blend === 'add' ? 'Add' : clip.blend[0].toUpperCase() + clip.blend.slice(1)}: set its Composite Mode in Resolve's Inspector`);
        if (clip?.stabilise === true) notes.push(`The clip at ${at(clip.start)} on V${num(clip.track, 2)} is steadied in the MP4 only: use Resolve's Stabilizer on it`);
        const { file, info } = await insertInfo(clip?.file);
        if (!info.hasVideo) {
          notes.push(`${path.basename(file)} has no picture, so it is left off V${num(clip.track, 2)}`);
          continue;
        }
        inserts.push({
          file,
          info,
          track: Math.max(2, Math.round(num(clip.track, 2))),
          start: Math.max(0, num(clip.start)),
          // A picture has no in point, speed or freeze: the same frame all along.
          from: info.image ? 0 : Math.max(0, num(clip.from)),
          length: Math.max(0, num(clip.length)),
          enabled: clip.enabled !== false,
          speed: info.image ? 1 : Math.min(4, Math.max(0.25, num(clip.speed, 1))),
          freeze: info.image ? false : clip.freeze === true,
          ...clipLook({ transform: numbers(clip.transform), crop: numbers(clip.crop), opacity: num(clip.opacity, 1) }),
          fadeIn: Math.min(60, Math.max(0, num(clip.fadeIn))),
          fadeOut: Math.min(60, Math.max(0, num(clip.fadeOut))),
          dissolve: Math.min(60, Math.max(0, num(clip.dissolve))),
          ...((clip.dip === 'black' || clip.dip === 'white') && { dip: clip.dip }),
          // A text clip made at the Frame's window size: it sits on the window and doesn't move with the picture.
          ...(clip.onWindow === true && { onWindow: true }),
          ...(keys(clip.keys) && { keys: keys(clip.keys) }),
        });
      }
      const insertSounds = [];
      for (const part of Array.isArray(req.body?.insertSounds) ? req.body.insertSounds : []) {
        const { file, info } = await insertInfo(part?.file);
        if (!info.hasAudio) continue;
        // Its volume line (pack 6): points at seconds of its file, dB.
        const vol = Array.isArray(part.vol)
          ? part.vol
              .slice(0, 500)
              .map((k) => ({ t: num(k?.t, NaN), db: Math.min(12, Math.max(-60, num(k?.db, NaN))) }))
              .filter((k) => Number.isFinite(k.t) && Number.isFinite(k.db))
              .sort((a, b) => a.t - b.t)
          : [];
        insertSounds.push({ file, info, lane: Math.max(0, Math.round(num(part.lane))), name: String(part.name || ''), start: Math.max(0, num(part.start)), from: Math.max(0, num(part.from)), to: Math.max(0, num(part.to)), speed: Math.min(4, Math.max(0.25, num(part.speed, 1))), gainDb: num(part.gainDb), enabled: part.enabled !== false, ...(vol.length > 0 && { vol }) });
      }
      // The Screen page's replacements: PNGs, their size from their own header.
      const stills = [];
      for (const still of Array.isArray(req.body?.stills) ? req.body.stills.slice(0, 2000) : []) {
        const file = fileIn(folder, still?.file);
        if (kindOf(file) !== 'image' || !fs.existsSync(file)) throw badRequest(`${path.basename(file)} is not in the folder: export again.`);
        const size = await pngSize(file);
        stills.push({
          file,
          name: String(still.name || '').slice(0, 120),
          width: size?.width ?? null,
          height: size?.height ?? null,
          start: Math.max(0, num(still.start)),
          length: Math.max(0, num(still.length)),
          fadeIn: Math.min(10, Math.max(0, num(still.fadeIn))),
          fadeOut: Math.min(10, Math.max(0, num(still.fadeOut))),
          // Its track over the clips (0 = the first above them), so texts at the same time don't share one.
          track: Math.min(50, Math.max(0, Math.round(num(still.track)))),
        });
      }
      let xml;
      try {
        xml = buildFcpxml({ title: String(title || 'Dhvani dub'), fps: String(fps), startTimecode, tracks: placed, video, guide, inserts, insertSounds, stills, runs: req.body?.runs ?? null, soundRuns: req.body?.soundRuns ?? null, videoTransform: req.body?.videoTransform ?? null, frame: video ? req.body?.frame ?? null : null, lead: Math.min(3600, Math.max(0, Number(req.body?.leadIn) || 0)), cut: videoCut(req.body?.cut), onNote: (note) => { if (!notes.includes(note)) notes.push(note); } });
      } catch (err) {
        throw badRequest(err.message);
      }
      timelineFile = fileIn(folder, `${fileName || title || 'Dhvani dub'}.fcpxml`);
      await fs.promises.writeFile(timelineFile, xml, 'utf8').catch((err) => {
        throw writeError(err, timelineFile);
      });
      written.push(timelineFile);
    }
    if (srt?.text) {
      const srtFile = fileIn(folder, srt.name);
      // With a BOM, so Resolve and Windows read Hindi or Bangla subtitles as UTF-8.
      await fs.promises.writeFile(srtFile, `\uFEFF${String(srt.text).replace(/^\uFEFF/, '')}`, 'utf8').catch((err) => {
        throw writeError(err, srtFile);
      });
      written.push(srtFile);
    }
    res.json({ folder, timeline: timelineFile, written, notes });
  })
);

/** POST /api/davinci/reveal { folder } : opens the export folder in Explorer or Finder. */
davinciRouter.post(
  '/davinci/reveal',
  asyncHandler(async (req, res) => {
    localOnly(req);
    const folder = typeof req.body?.folder === 'string' ? path.resolve(req.body.folder) : '';
    if (!folder || !fs.existsSync(folder) || !fs.statSync(folder).isDirectory()) throw badRequest('That folder is not there any more.');
    const opener = process.platform === 'win32' ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open';
    // Explorer answers 1 even when it opened the folder; only a failure to start is an error.
    execFile(opener, [folder], () => {});
    res.json({ ok: true });
  })
);

/** Where Resolve is installed on this machine, if it is: its usual places only. */
const resolveApp = () => {
  if (process.platform === 'win32') {
    const roots = [process.env.ProgramFiles, process.env.ProgramW6432, 'C:\\Program Files'].filter(Boolean);
    for (const root of roots) {
      const exe = path.join(root, 'Blackmagic Design', 'DaVinci Resolve', 'Resolve.exe');
      if (fs.existsSync(exe)) return exe;
    }
    return null;
  }
  if (process.platform === 'darwin') {
    for (const app of ['/Applications/DaVinci Resolve/DaVinci Resolve.app', '/Applications/DaVinci Resolve Studio/DaVinci Resolve Studio.app', '/Applications/DaVinci Resolve.app']) {
      if (fs.existsSync(app)) return app;
    }
    return null;
  }
  return fs.existsSync('/opt/resolve/bin/resolve') ? '/opt/resolve/bin/resolve' : null;
};

const run = (cmd, args) =>
  new Promise((resolve) => {
    execFile(cmd, args, { windowsHide: true, timeout: 8000 }, (err, stdout) => resolve(err && !stdout ? null : String(stdout || '')));
  });

let studioSeen = { key: '', studio: null };
/** True for Resolve Studio, false for the free version, null when it can't be told. */
const isStudio = async (app) => {
  const key = `${app}:${fs.statSync(app).mtimeMs}`;
  if (studioSeen.key === key) return studioSeen.studio;
  let studio = null;
  if (process.platform === 'win32') {
    const name = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-Item -LiteralPath '${app.replace(/'/g, "''")}').VersionInfo.ProductName`]);
    if (name !== null && name.trim()) studio = /studio/i.test(name);
  } else if (/studio/i.test(app)) studio = true;
  studioSeen = { key, studio };
  return studio;
};

const isRunning = async () => {
  if (process.platform === 'win32') {
    const out = await run('tasklist', ['/FI', 'IMAGENAME eq Resolve.exe', '/NH', '/FO', 'CSV']);
    return Boolean(out && /"Resolve\.exe"/i.test(out));
  }
  const out = await run('pgrep', ['-x', process.platform === 'darwin' ? 'Resolve' : 'resolve']);
  return Boolean(out && out.trim());
};

/**
 * GET /api/davinci/resolve-folders : the folders of Resolve's Project Manager,
 * read from its project library on disk (Resolve may be closed); found false
 * when there is none here, such as a library on another drive or a network one.
 */
davinciRouter.get(
  '/davinci/resolve-folders',
  asyncHandler(async (req, res) => {
    localOnly(req);
    const read = await readResolveFolders();
    res.json(read ? { found: true, folders: read.folders } : { found: false, folders: [] });
  })
);

/** GET /api/davinci/resolve : whether Resolve is on this machine, which version, and whether it is open. */
davinciRouter.get(
  '/davinci/resolve',
  asyncHandler(async (req, res) => {
    localOnly(req);
    const app = resolveApp();
    if (!app) return res.json({ installed: false, studio: null, running: false });
    const [studio, running] = await Promise.all([isStudio(app), isRunning()]);
    res.json({ installed: true, studio, running });
  })
);

/** POST /api/davinci/open-resolve : starts Resolve, unless it is open already. */
davinciRouter.post(
  '/davinci/open-resolve',
  asyncHandler(async (req, res) => {
    localOnly(req);
    const app = resolveApp();
    if (!app) throw badRequest('DaVinci Resolve is not installed in its usual place on this computer.');
    if (await isRunning()) return res.json({ opened: false, running: true });
    const child =
      process.platform === 'darwin'
        ? spawn('open', ['-a', app], { detached: true, stdio: 'ignore' })
        : spawn(app, [], { detached: true, stdio: 'ignore', cwd: path.dirname(app), windowsHide: false });
    child.on('error', () => {});
    child.unref();
    res.json({ opened: true, running: false });
  })
);

/**
 * POST /api/davinci/open-in-studio { timeline, srt?, name, fps, folder? } : Open in
 * DaVinci, one click (beta). Starts Resolve if it is closed, then has it
 * make a new project at the timeline's rate and size, import the exported
 * timeline and subtitles, and open the Edit page. Resolve Studio only.
 */
davinciRouter.post(
  '/davinci/open-in-studio',
  asyncHandler(async (req, res) => {
    localOnly(req);
    const app = resolveApp();
    if (!app) throw badRequest('DaVinci Resolve is not installed in its usual place on this computer.');
    if ((await isStudio(app)) === false) throw new ApiError('This computer has the free version of Resolve, which takes no outside commands. Use File › Import › Timeline.', { status: 409, code: 'resolve_free' });
    const timeline = typeof req.body?.timeline === 'string' ? path.resolve(req.body.timeline) : '';
    if (!timeline || path.extname(timeline).toLowerCase() !== '.fcpxml' || !fs.existsSync(timeline)) throw badRequest('Export the timeline first.');
    const srtRaw = typeof req.body?.srt === 'string' ? path.resolve(req.body.srt) : '';
    const srt = srtRaw && path.extname(srtRaw).toLowerCase() === '.srt' && fs.existsSync(srtRaw) ? srtRaw : null;
    const fps = String(req.body?.fps || '25');
    rateOf(fps);
    const name = safeFileName(req.body?.name, 'Dhvani dub');
    const { width, height } = fcpxmlFormat(await fs.promises.readFile(timeline, 'utf8'));
    let wait = 30;
    if (!(await isRunning())) {
      const child =
        process.platform === 'darwin'
          ? spawn('open', ['-a', app], { detached: true, stdio: 'ignore' })
          : spawn(app, [], { detached: true, stdio: 'ignore', cwd: path.dirname(app) });
      child.on('error', () => {});
      child.unref();
      // Resolve takes a while to start and open its project library.
      wait = 150;
    }
    const result = await openInResolveStudio({ app, timeline, srt, name, timelineName: name, page: req.body?.page, fps, width, height, folder: resolveFolderParts(req.body?.folder), wait });
    if (!result.ok) {
      if (result.code === 'busy') throw new ApiError('Resolve is already being opened: wait for it to finish.', { status: 409, code: 'resolve_busy' });
      throw new ApiError(STUDIO_ERRORS[result.code] || STUDIO_ERRORS.failed, { status: 424, code: `resolve_${result.code || 'failed'}` });
    }
    res.json({ project: result.project, page: result.page, subtitles: result.subtitles, folder: result.folder || '', newFolder: result.newFolder || '' });
  })
);

/**
 * POST /davinci/open-in-free { timeline, srt?, name, fps, folder? }: Open in DaVinci,
 * one click, for the free Resolve. Puts the Dhvani script in Resolve's
 * Workspace › Scripts menu and its job beside Dhvani's settings, then on
 * Windows runs it there: a new project at the timeline's rate and size, the
 * timeline, its media and the subtitles (see resolveFreeBridge.js). Elsewhere,
 * or if the press doesn't reach Resolve, it answers 424 click_needed and the
 * person chooses Workspace › Scripts › Dhvani in Resolve.
 */
davinciRouter.post(
  '/davinci/open-in-free',
  asyncHandler(async (req, res) => {
    localOnly(req);
    const app = resolveApp();
    if (!app) throw badRequest('DaVinci Resolve is not installed in its usual place on this computer.');
    const timeline = typeof req.body?.timeline === 'string' ? path.resolve(req.body.timeline) : '';
    if (!timeline || path.extname(timeline).toLowerCase() !== '.fcpxml' || !fs.existsSync(timeline)) throw badRequest('Export the timeline first.');
    const srtRaw = typeof req.body?.srt === 'string' ? path.resolve(req.body.srt) : '';
    const srt = srtRaw && path.extname(srtRaw).toLowerCase() === '.srt' && fs.existsSync(srtRaw) ? srtRaw : null;
    const fps = String(req.body?.fps || '25');
    rateOf(fps);
    const name = safeFileName(req.body?.name, 'Dhvani dub');
    const { width, height } = fcpxmlFormat(await fs.promises.readFile(timeline, 'utf8'));
    let wait = 30;
    if (!(await isRunning())) {
      const child =
        process.platform === 'darwin'
          ? spawn('open', ['-a', app], { detached: true, stdio: 'ignore' })
          : spawn(app, [], { detached: true, stdio: 'ignore', cwd: path.dirname(app) });
      child.on('error', () => {});
      child.unref();
      // Resolve takes a while to start and open its project library.
      wait = 150;
    }
    const result = await openInResolveFree({ configDir: CONFIG_DIR, timeline, srt, name, timelineName: name, page: req.body?.page, fps, width, height, folder: resolveFolderParts(req.body?.folder), wait });
    if (!result.ok) {
      if (result.code === 'busy') throw new ApiError(result.message, { status: 409, code: 'resolve_busy' });
      throw new ApiError(result.message || 'The Dhvani script in Resolve stopped.', { status: 424, code: `resolve_free_${result.code || 'failed'}` });
    }
    res.json({ project: result.project, page: result.page, subtitles: result.subtitles, saved: result.saved, folder: result.folder, newFolder: result.newFolder });
  })
);
