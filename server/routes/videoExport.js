import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
import { Router } from 'express';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { ApiError, badRequest } from '../errors.js';
import { dropJob, jobDir, jobFile, renderVideoExport, startJob, videosFolder } from '../lib/videoExport.js';

/**
 * Video edit's MP4 export. The page starts a job, sends the video, the dub
 * and the caption pictures into it, then asks for the MP4, which lands in
 * Documents\DHVANI\Videos. Writing to the disk is for the machine running
 * DHVANI only, and never for a page from another site.
 */
export const videoExportRouter = Router();

const isLoopback = (req) => {
  const address = (req.socket?.remoteAddress || req.ip || '').replace(/^::ffff:/, '');
  return address === '127.0.0.1' || address === '::1' || address.startsWith('127.');
};
const localOnly = (req) => {
  if (!isLoopback(req)) throw new ApiError('Exporting a video works only on the machine running DHVANI.', { status: 403, code: 'remote_export_forbidden' });
  if (req.get('sec-fetch-site') === 'cross-site') throw new ApiError('Refused: the request came from another site.', { status: 403, code: 'cross_site' });
};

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
 * stops ffmpeg. The job's files are cleared either way.
 */
videoExportRouter.put(
  '/video-export/:id/render',
  asyncHandler(async (req, res) => {
    localOnly(req);
    const id = req.params.id;
    if (!jobDir(id)) throw badRequest('That is not a video export.');
    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableFinished) controller.abort();
    });
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store, no-transform' });
    const send = (line) => {
      if (!res.writableEnded) res.write(`${JSON.stringify(line)}\n`);
    };
    let lastPct = -1;
    try {
      const made = await renderVideoExport(id, req.body || {}, {
        signal: controller.signal,
        onEncoder: (encoder) => send({ encoder }),
        onProgress: (share) => {
          const pct = Math.floor(share * 100);
          if (pct === lastPct) return;
          lastPct = pct;
          send({ progress: share });
        },
      });
      send({ done: true, ...made });
    } catch (err) {
      if (!controller.signal.aborted) send({ error: { message: err.message, code: err.code || 'export_failed' } });
    } finally {
      await dropJob(id);
      if (!res.writableEnded) res.end();
    }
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

/** POST /api/video-export/reveal { path } : shows a finished MP4 in Explorer or Finder. */
videoExportRouter.post(
  '/video-export/reveal',
  asyncHandler(async (req, res) => {
    localOnly(req);
    const file = typeof req.body?.path === 'string' ? path.resolve(req.body.path) : '';
    const folder = path.resolve(videosFolder());
    if (!file || !file.startsWith(folder + path.sep) || !fs.existsSync(file)) throw badRequest('That video is not there any more.');
    if (process.platform === 'win32') execFile('explorer.exe', [`/select,${file}`], () => {});
    else if (process.platform === 'darwin') execFile('open', ['-R', file], () => {});
    else execFile('xdg-open', [folder], () => {});
    res.json({ ok: true });
  })
);
