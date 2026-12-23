import { Router } from 'express';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { ApiError } from '../errors.js';
import { downloadedFile, downloadState, dropDownload, readLink, resumeDownload, startDownload } from '../lib/linkImport.js';
import { findYtDlp } from '../lib/ytDlp.js';

/** A dub started from a YouTube or Google Drive link: see lib/linkImport.js. */
export const linkImportRouter = Router();

// Downloads land on the machine running Dhvani, so only that machine may start one, and only from the app's own page.
linkImportRouter.use('/link', (req, _res, next) => {
  const address = (req.socket?.remoteAddress || '').replace(/^::ffff:/, '');
  if (!(address === '::1' || address.startsWith('127.')))
    return next(new ApiError('Links work only on the machine running Dhvani.', { status: 403, code: 'remote_link_forbidden' }));
  if (req.get('sec-fetch-site') === 'cross-site') return next(new ApiError('Refused: the request came from another site.', { status: 403, code: 'cross_site' }));
  next();
});

/** GET /api/link/tool: whether YouTube can be read at once, or its part is downloaded first. */
linkImportRouter.get('/link/tool', asyncHandler(async (_req, res) => res.json({ ready: Boolean(await findYtDlp()) })));

/** POST /api/link/info {url}: what the link holds. */
linkImportRouter.post('/link/info', asyncHandler(async (req, res) => res.json(await readLink(req.body?.url))));

/** POST /api/link/jobs {url, format, bytes, title, ext}: starts the download. */
linkImportRouter.post('/link/jobs', asyncHandler(async (req, res) => res.json({ id: await startDownload(req.body || {}) })));

/** GET /api/link/jobs/:id: how far it is. */
linkImportRouter.get('/link/jobs/:id', asyncHandler(async (req, res) => res.json(downloadState(req.params.id))));

/** POST /api/link/jobs/:id/resume: goes on from where it was cut short. */
linkImportRouter.post(
  '/link/jobs/:id/resume',
  asyncHandler(async (req, res) => {
    resumeDownload(req.params.id);
    res.json({ ok: true });
  })
);

/** GET /api/link/jobs/:id/file: the finished file. It stays until the page says it has it (DELETE). */
linkImportRouter.get(
  '/link/jobs/:id/file',
  asyncHandler(async (req, res, next) => {
    const { file, type } = downloadedFile(req.params.id);
    res.setHeader('Content-Type', type);
    res.sendFile(file, { dotfiles: 'allow' }, (err) => {
      if (err && !res.headersSent) next(err);
    });
  })
);

/** DELETE /api/link/jobs/:id: stops it, or tidies up after it. */
linkImportRouter.delete(
  '/link/jobs/:id',
  asyncHandler(async (req, res) => {
    await dropDownload(req.params.id);
    res.json({ ok: true });
  })
);
