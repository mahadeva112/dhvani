import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { Router } from 'express';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { ApiError, badRequest } from '../errors.js';
import { dropJob, freeName, jobDir, jobFile, renderVideoExport, startJob, videosFolder } from '../lib/videoExport.js';
import { runWithProgress } from '../lib/smallerVideo.js';
import { ffmpegBinary, mediaReport } from '../lib/media.js';
import { renderedTimeline, parseMediaInfo, safeFileName } from '../lib/davinciExport.js';
import { clipsFolder, renderTransparentClip } from '../lib/transparentClip.js';
import { sendFrames, takeFrames } from '../lib/pageEffects.js';

/**
 * Video edit's MP4 export. The page starts a job, sends the video, the dub
 * and the caption pictures into it, then asks for the MP4, which lands in the
 * folder the user picked (Documents\DHVANI\Videos unless they pick another). Writing to the disk is for the machine running
 * Dhvani only, and never for a page from another site.
 */
export const videoExportRouter = Router();

const isLoopback = (req) => {
  const address = (req.socket?.remoteAddress || req.ip || '').replace(/^::ffff:/, '');
  return address === '127.0.0.1' || address === '::1' || address.startsWith('127.');
};
const localOnly = (req) => {
  if (!isLoopback(req)) throw new ApiError('Exporting a video works only on the machine running Dhvani.', { status: 403, code: 'remote_export_forbidden' });
  if (req.get('sec-fetch-site') === 'cross-site') throw new ApiError('Refused: the request came from another site.', { status: 403, code: 'cross_site' });
};

/** The folder asked for: a full path, made if it isn't there. Null means the Videos folder. */
const folderOf = async (raw) => {
  const folder = typeof raw === 'string' ? raw.trim() : '';
  if (!folder) return null;
  if (!path.isAbsolute(folder)) throw badRequest('Pick a full folder path, like D:\\Dubs\\Videos.');
  try {
    await fs.promises.mkdir(folder, { recursive: true });
  } catch (err) {
    throw badRequest(`Dhvani could not make or open that folder: ${err.code === 'EACCES' || err.code === 'EPERM' ? 'Windows does not allow writing there' : err.message}.`);
  }
  return path.resolve(folder);
};

/** MP4s made since Dhvani started: "Show in folder" opens only these. */
const madeHere = new Set();

/** GET /api/video-export/folder : where MP4s go unless the user picks another folder. */
videoExportRouter.get(
  '/video-export/folder',
  asyncHandler(async (req, res) => {
    localOnly(req);
    res.json({ folder: videosFolder() });
  })
);

/** What the Export window saves beside the videos: the dub's sound, the subtitles, the project, the script, the cut list. */
const SAVED_TYPES = new Set(['wav', 'mp3', 'flac', 'm4a', 'ogg', 'zip', 'srt', 'vtt', 'dhvani', 'json', 'txt', 'docx', 'csv', 'edl']);

/**
 * PUT /api/export/file?folder=…&name=… (the file as the body) : one file of an
 * export, into the folder the user picked. A name already there is left as it
 * is and this one gets a number. Written beside as .part and renamed, so a
 * stopped export leaves no half file. Replies { path, bytes }.
 */
videoExportRouter.put(
  '/export/file',
  asyncHandler(async (req, res) => {
    localOnly(req);
    const asked = String(req.query.name || '');
    const ext = path.extname(asked).slice(1).toLowerCase();
    if (!SAVED_TYPES.has(ext)) throw badRequest('That is not a file the Export window saves.');
    const folder = (await folderOf(req.query.folder)) || videosFolder();
    await fs.promises.mkdir(folder, { recursive: true });
    const name = path.basename(asked, path.extname(asked));
    const part = path.join(folder, `${safeFileName(name, 'Dhvani')}.${ext}.part-${randomUUID()}`);
    let file;
    try {
      await pipeline(req, fs.createWriteStream(part));
      // The free name is found once the file is whole, and taken in one step (a link fails when the name is there): two exports at once never share it.
      for (;;) {
        file = freeName(folder, name, ext);
        try {
          await fs.promises.link(part, file);
          break;
        } catch (err) {
          if (err.code === 'EEXIST') continue;
          // A drive without links (exFAT, some network folders).
          await fs.promises.rename(part, file);
          break;
        }
      }
    } catch (err) {
      if (err.code === 'ENOSPC') throw new ApiError('The disk is full: the file was not saved. Free some space and export again.', { status: 507, code: 'disk_full' });
      if (err.code === 'EACCES' || err.code === 'EPERM') throw badRequest('Windows does not allow writing in that folder: pick another one.');
      throw err;
    } finally {
      await fs.promises.rm(part, { force: true }).catch(() => {});
    }
    madeHere.add(path.resolve(file));
    res.json({ path: file, bytes: (await fs.promises.stat(file)).size });
  })
);

/** Runs the system's Save dialog on this machine; answers the path picked, or null. */
/** The Save dialog's file types, by the export's extension. */
const SAVE_TYPES = { mp4: 'MP4 video (*.mp4)|*.mp4', mov: 'QuickTime movie (*.mov)|*.mov', webm: 'WebM video (*.webm)|*.webm' };

const saveDialog = ({ folder, name, ext = 'mp4' }) =>
  new Promise((resolve, reject) => {
    const done = (err, stdout) => {
      if (err && !stdout) return err.code === 1 && process.platform === 'darwin' ? resolve(null) : reject(err);
      const picked = String(stdout || '').trim();
      resolve(picked || null);
    };
    if (process.platform === 'win32') {
      // Values go in through the environment, never into the script text.
      const script = [
        '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
        'Add-Type -AssemblyName System.Windows.Forms',
        '$d = New-Object System.Windows.Forms.SaveFileDialog',
        "$d.Title = 'Export video'",
        '$d.Filter = $env:DHVANI_SAVE_FILTER',
        '$d.DefaultExt = $env:DHVANI_SAVE_EXT',
        '$d.AddExtension = $true',
        '$d.OverwritePrompt = $true',
        '$d.InitialDirectory = $env:DHVANI_SAVE_DIR',
        '$d.FileName = $env:DHVANI_SAVE_NAME',
        '$owner = New-Object System.Windows.Forms.Form',
        '$owner.TopMost = $true',
        '$owner.ShowInTaskbar = $false',
        "if ($d.ShowDialog($owner) -eq 'OK') { [Console]::Out.Write($d.FileName) }",
      ].join('; ');
      execFile(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-Command', script],
        { env: { ...process.env, DHVANI_SAVE_DIR: folder, DHVANI_SAVE_NAME: name, DHVANI_SAVE_FILTER: SAVE_TYPES[ext] || SAVE_TYPES.mp4, DHVANI_SAVE_EXT: SAVE_TYPES[ext] ? ext : 'mp4' }, windowsHide: false, timeout: 30 * 60_000 },
        done
      );
    } else if (process.platform === 'darwin') {
      const script = [
        'on run argv',
        'set f to choose file name with prompt "Export video" default name (item 2 of argv) default location (POSIX file (item 1 of argv))',
        'return POSIX path of f',
        'end run',
      ];
      execFile('osascript', [...script.flatMap((line) => ['-e', line]), folder, name], { timeout: 30 * 60_000 }, done);
    } else {
      reject(new ApiError('Browse works on Windows and macOS: type the folder instead.', { status: 501, code: 'no_save_dialog' }));
    }
  });

/**
 * POST /api/video-export/pick { folder, name } : the system's Save dialog, for
 * pages that cannot open one themselves. Replies { path } or { path: null }.
 */
videoExportRouter.post(
  '/video-export/pick',
  asyncHandler(async (req, res) => {
    localOnly(req);
    const folder = (typeof req.body?.folder === 'string' && path.isAbsolute(req.body.folder) && fs.existsSync(req.body.folder) ? req.body.folder : null) || videosFolder();
    await fs.promises.mkdir(folder, { recursive: true }).catch(() => {});
    const ext = ['mp4', 'mov', 'webm'].includes(req.body?.ext) ? req.body.ext : 'mp4';
    const name = `${safeFileName(req.body?.name, 'Dhvani video')}.${ext}`;
    let picked = await saveDialog({ folder, name, ext });
    if (picked && !new RegExp(`\\.${ext}$`, 'i').test(picked)) picked += `.${ext}`;
    res.json({ path: picked });
  })
);

/** POST /api/video-export : a new job; replies { id }. */
videoExportRouter.post(
  '/video-export',
  asyncHandler(async (req, res) => {
    localOnly(req);
    res.json({ id: await startJob() });
  })
);

/** PUT /api/video-export/:id/files/:name : one file of the job (video.*, dub.*, c_00001.png…), its body the file. */
videoExportRouter.put(
  '/video-export/:id/files/:name',
  asyncHandler(async (req, res) => {
    localOnly(req);
    const dir = jobDir(req.params.id);
    const file = jobFile(req.params.id, req.params.name);
    if (!dir || !file) throw badRequest('That is not a file of a video export.');
    if (!fs.existsSync(dir)) throw new ApiError('That export is not there any more: export again.', { status: 404, code: 'export_gone' });
    const part = `${file}.part`;
    try {
      await pipeline(req, fs.createWriteStream(part));
      await fs.promises.rename(part, file);
    } catch (err) {
      await fs.promises.rm(part, { force: true });
      if (err.code === 'ENOSPC') throw new ApiError('The disk is full: the export stopped. Free some space and export again.', { status: 507, code: 'disk_full' });
      throw err;
    }
    res.json({ ok: true });
  })
);

/**
 * PUT /api/video-export/:id/render { name, start, end, width, height, quality, captions } :
 * makes the MP4. The reply is JSON lines: `{ encoder }`, `{ progress }` (0..1),
 * then `{ done: true, path, bytes, … }` or `{ error }`. Closing the request
 * stops ffmpeg. The job's files are cleared either way, but for a still
 * (`still`: one frame, answered as `{ done: true, still }` in base64): the page
 * asks for several of one job and drops it after.
 */
videoExportRouter.put(
  '/video-export/:id/render',
  asyncHandler(async (req, res) => {
    localOnly(req);
    const id = req.params.id;
    if (!jobDir(id)) throw badRequest('That is not a video export.');
    const controller = new AbortController();
    // Rendered in place: the file waits in the job until the page has taken it.
    const still = Number.isFinite(req.body?.still);
    let kept = still;
    res.on('close', () => {
      if (!res.writableFinished) controller.abort();
    });
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store, no-transform' });
    const send = (line) => {
      if (!res.writableEnded) res.write(`${JSON.stringify(line)}\n`);
    };
    let lastPct = -1;
    try {
      const folder = await folderOf(req.body?.folder);
      const made = await renderVideoExport(id, req.body || {}, {
        ...(folder ? { folder } : {}),
        signal: controller.signal,
        onEncoder: (encoder) => send({ encoder }),
        // Frames for the page to draw Motion's effects on, while this reply is open.
        onEffects: (effects) => send({ effects }),
        onProgress: (share) => {
          const pct = Math.floor(share * 100);
          if (pct === lastPct) return;
          lastPct = pct;
          send({ progress: share });
        },
      });
      kept = still || req.body?.keepHere === true;
      if (!kept) madeHere.add(path.resolve(made.path));
      send({ done: true, ...made });
    } catch (err) {
      if (!controller.signal.aborted) send({ error: { message: err.message, code: err.code || 'export_failed' } });
    } finally {
      if (!kept) await dropJob(id);
      if (!res.writableEnded) res.end();
    }
  })
);

/** GET /api/video-export/:id/effects/:name : the frames of a stretch the render asked the page to draw on, plain RGBA one after another. */
videoExportRouter.get('/video-export/:id/effects/:name', (req, res) => {
  localOnly(req);
  sendFrames(req.params.id, req.params.name, res);
});
/** PUT /api/video-export/:id/effects/:name : the next of them, drawn on. Replies { done } once all are back. */
videoExportRouter.put(
  '/video-export/:id/effects/:name',
  asyncHandler(async (req, res) => {
    localOnly(req);
    res.json(await takeFrames(req.params.id, req.params.name, req));
  })
);

/** GET /api/video-export/:id/made : the file a render in place left in its job; the page drops the job after. */
videoExportRouter.get(
  '/video-export/:id/made',
  asyncHandler(async (req, res) => {
    localOnly(req);
    const dir = jobDir(req.params.id);
    const file = dir && ['made.mp4', 'made.webm', 'made.mov'].map((n) => path.join(dir, n)).find((f) => fs.existsSync(f));
    if (!file) throw new ApiError('That render is not there any more.', { status: 404, code: 'export_gone' });
    res.sendFile(file, { headers: { 'Content-Type': file.endsWith('.webm') ? 'video/webm' : file.endsWith('.mov') ? 'video/quicktime' : 'video/mp4', 'Cache-Control': 'no-store' } });
  })
);

/**
 * PUT /api/video-export/:id/clip { name, fps, width, height, frames: [{ file, seconds }], folder? } :
 * the job's pictures as one clip with a clear background (ProRes 4444 .mov),
 * for laying over a video as B-roll. Replies { path, bytes, frames, seconds }.
 * The job's files are cleared either way.
 */
videoExportRouter.put(
  '/video-export/:id/clip',
  asyncHandler(async (req, res) => {
    localOnly(req);
    const id = req.params.id;
    if (!jobDir(id)) throw badRequest('That is not a clip being made.');
    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableFinished) controller.abort();
    });
    try {
      const folder = await folderOf(req.body?.folder);
      const made = await renderTransparentClip(id, { ...(req.body || {}), folder }, { signal: controller.signal });
      madeHere.add(path.resolve(made.path));
      res.json(made);
    } finally {
      await dropJob(id);
    }
  })
);

/** GET /api/video-export/clips-folder : where clips go unless another folder is picked. */
videoExportRouter.get(
  '/video-export/clips-folder',
  asyncHandler(async (req, res) => {
    localOnly(req);
    res.json({ folder: clipsFolder() });
  })
);

/** DELETE /api/video-export/:id : drops a job and its files (a stopped export). */
videoExportRouter.delete(
  '/video-export/:id',
  asyncHandler(async (req, res) => {
    localOnly(req);
    await dropJob(req.params.id);
    res.json({ ok: true });
  })
);

// Discrete PCM handoff for Fairlight and other channel-based mixers.
videoExportRouter.post(
  '/video-export/channel-wavs',
  asyncHandler(async (req, res) => {
    localOnly(req);
    const file = typeof req.body?.path === 'string' ? path.resolve(req.body.path) : '';
    if (!madeHere.has(file) || !fs.existsSync(file)) throw badRequest('Export the movie first.');
    const report = await mediaReport(file);
    const info = parseMediaInfo(report);
    const description = String(report).split(/\r?\n/).find(line => line.includes('Audio:')) || '';
    const channels = info.channels === 12 && /\b7\.1\.4\b/.test(description)
      ? ['FL','FR','FC','LFE','BL','BR','SL','SR','TFL','TFR','TBL','TBR']
      : info.channels === 6 && /\b5\.1\b/.test(description)
        ? ['FL','FR','FC','LFE',...(description.includes('5.1(side)') ? ['SL','SR'] : ['BL','BR'])]
        : info.channels === 2 ? ['L','R'] : info.channels === 1 ? ['Mono'] : null;
    if (!channels) throw badRequest('Choose mono, stereo, 5.1 or 7.1.4 for channel export.');
    const binary = await ffmpegBinary();
    if (!binary) throw badRequest('Channel export needs FFmpeg.');
    const folder = await fs.promises.mkdtemp(file + '.channels-');
    const files = channels.map((label, i) => path.join(folder, String(i + 1).padStart(2,'0') + '-' + label + '.wav'));
    const outputs = files.flatMap((target, i) => [
      '-map', '0:a:0', '-af', 'pan=mono|c0=c' + i, '-ar', '48000', '-c:a', 'pcm_s24le', '-rf64', 'auto', target,
    ]);
    const controller = new AbortController();
    res.on('close', () => { if (!res.writableFinished) controller.abort(); });
    try {
      await runWithProgress(binary, ['-hide_banner','-loglevel','error','-nostats','-progress','pipe:1','-n','-i',file,...outputs], {signal: controller.signal});
      madeHere.add(files[0]);
      res.json({folder, files});
    } catch (error) {
      await Promise.allSettled(files.map(target => fs.promises.unlink(target)));
      await fs.promises.rmdir(folder).catch(() => {});
      throw error;
    }
  })
);

videoExportRouter.post(
  '/video-export/resolve-master',
  asyncHandler(async (req, res) => {
    localOnly(req);
    const file = typeof req.body?.path === 'string' ? path.resolve(req.body.path) : '';
    if (!madeHere.has(file) || !fs.existsSync(file)) throw badRequest('Export the video first.');
    if (!/\.(mp4|mov)$/i.test(file)) throw badRequest('Choose an MP4 or MOV for Resolve.');
    const info = parseMediaInfo(await mediaReport(file));
    if (!info.rate || !info.hasVideo) throw badRequest('Export with a supported Resolve frame rate.');
    const text = renderedTimeline(file, info);
    for (let n = 1; n <= 1000; n++) {
      const timeline = file + (n === 1 ? '' : '.' + n) + '.fcpxml';
      try {
        await fs.promises.writeFile(timeline, text, { flag: 'wx' });
        madeHere.add(timeline);
        return res.json({ timeline, fps: info.rate });
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
      }
    }
    throw badRequest('Choose a new export name.');
  })
);

/** POST /api/video-export/reveal { path } : shows a finished MP4 in Explorer or Finder. */
videoExportRouter.post(
  '/video-export/reveal',
  asyncHandler(async (req, res) => {
    localOnly(req);
    const file = typeof req.body?.path === 'string' ? path.resolve(req.body.path) : '';
    const folder = path.resolve(videosFolder());
    const known = file && (file.startsWith(folder + path.sep) || madeHere.has(file));
    if (!known || !fs.existsSync(file)) throw badRequest('That video is not there any more.');
    if (process.platform === 'win32') execFile('explorer.exe', [`/select,"${file}"`], { windowsVerbatimArguments: true }, () => {});
    else if (process.platform === 'darwin') execFile('open', ['-R', file], () => {});
    else execFile('xdg-open', [path.dirname(file)], () => {});
    res.json({ ok: true });
  })
);
