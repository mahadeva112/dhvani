import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
import { Router } from 'express';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { ApiError } from '../errors.js';
import { config, CONFIG_DIR } from '../env.js';
import { loopback } from '../lib/agentDub.js';
import { createBatchQueue } from '../lib/batchDub.js';
import { isSupportedMedia } from '../lib/media.js';
import { freeName } from '../lib/transparentClip.js';
import { downloadedFile, dropDownload } from '../lib/linkImport.js';

/** "Dub many": several files into several languages, see lib/batchDub.js. */
export const batchRouter = Router();

// Files are read and written by path on this computer, and credits are spent: only the app's own page here may ask.
batchRouter.use('/batch', (req, _res, next) => {
  const address = (req.socket?.remoteAddress || '').replace(/^::ffff:/, '');
  if (!(address === '::1' || address.startsWith('127.'))) return next(new ApiError('Dub many works only on the computer Dhvani runs on.', { status: 403, code: 'batch_local_only' }));
  if (req.get('sec-fetch-site') === 'cross-site') return next(new ApiError('Refused: the request came from another site.', { status: 403, code: 'cross_site' }));
  next();
});

let queue = null;
/** The one queue. Its folder is by port: the installed app and a server started by hand share the settings folder, never a batch. */
const batch = () => (queue ??= createBatchQueue({ dir: path.join(CONFIG_DIR, 'dub-many', String(config.port)), api: loopback(config.port), defaults: { modelId: config.elevenlabs.ttsModel } }));

/** What was left from before goes on once the server answers. */
export const openBatch = () => batch().open();

const wrap = (handler) =>
  asyncHandler(async (req, res) => {
    try {
      await batch().open();
      await handler(req, res);
    } catch (err) {
      if (err instanceof ApiError || !err?.status) throw err;
      throw new ApiError(err.message, { status: err.status, code: err.code || 'batch_error' });
    }
  });
const answer = (work) => wrap(async (req, res) => res.json({ batch: await work(req) }));

batchRouter.get('/batch', answer(() => batch().state()));

/** POST /api/batch/files { path }: a file on this computer, read enough to list it. */
batchRouter.post('/batch/files', wrap(async (req, res) => res.json(await batch().describe(req.body?.path))));

/** Where a file goes that the page could not give a path for (a browser): its dubs go beside it. */
const uploadFolder = () => {
  const docs = path.join(os.homedir(), 'Documents');
  return path.join(fs.existsSync(docs) ? docs : os.homedir(), 'DHVANI', 'Dub many');
};

/** Copies made here since the start: the only files that may be asked to be deleted. */
const copies = new Set();

/** PUT /api/batch/upload?name=: the file itself, streamed to disk. */
batchRouter.put(
  '/batch/upload',
  wrap(async (req, res) => {
    const name = path.basename(String(req.query.name || ''));
    if (!isSupportedMedia(name)) throw new ApiError(`${name || 'That'} is not a video or audio file Dhvani reads.`, { status: 400, code: 'bad_file' });
    const folder = uploadFolder();
    await fs.promises.mkdir(folder, { recursive: true });
    const ext = path.extname(name);
    const target = freeName(folder, path.basename(name, ext), ext);
    try {
      await pipeline(req, fs.createWriteStream(target, { flags: 'wx' }));
    } catch (err) {
      await fs.promises.rm(target, { force: true });
      throw err;
    }
    copies.add(target);
    res.json(await batch().describe(target));
  })
);

/** POST /api/batch/upload/drop { path }: a copy the user took off the list before the start. */
batchRouter.post(
  '/batch/upload/drop',
  wrap(async (req, res) => {
    const file = path.resolve(String(req.body?.path || ''));
    // One a batch was started with stays: its dubs are made from it.
    if (copies.has(file) && !batch().uses(file)) {
      copies.delete(file);
      await fs.promises.rm(file, { force: true });
    }
    res.json({ ok: true });
  })
);

/** POST /api/batch/link { id }: a finished download (POST /api/link/jobs), kept where uploads go. */
batchRouter.post(
  '/batch/link',
  wrap(async (req, res) => {
    const id = String(req.body?.id || '');
    const { file } = downloadedFile(id);
    const folder = uploadFolder();
    await fs.promises.mkdir(folder, { recursive: true });
    const ext = path.extname(file);
    const target = freeName(folder, path.basename(file, ext), ext);
    await fs.promises.copyFile(file, target, fs.constants.COPYFILE_EXCL);
    copies.add(target);
    await dropDownload(id).catch(() => {});
    res.json(await batch().describe(target));
  })
);

/** POST /api/batch/start { files: [{ path, languages }], options } */
batchRouter.post('/batch/start', answer((req) => batch().start(req.body || {})));
/** POST /api/batch/estimate { files: [{ path, languages }], options }: what it would take; nothing is spent. */
batchRouter.post('/batch/estimate', wrap(async (req, res) => res.json(await batch().estimate(req.body || {}))));
batchRouter.post('/batch/orders/:id/stop', answer((req) => batch().stopOrder(req.params.id)));
batchRouter.post('/batch/pause', answer(() => batch().pause()));
batchRouter.post('/batch/resume', answer(() => batch().resume()));
batchRouter.post('/batch/allow', answer((req) => batch().allow(Array.isArray(req.body?.ids) ? req.body.ids : null)));
batchRouter.post('/batch/limit', answer((req) => batch().setLimit(String(req.body?.order ?? ''), req.body?.limit)));
batchRouter.delete('/batch', answer(() => batch().clear()));

batchRouter.post('/batch/dubs/:id/skip', answer((req) => batch().skip(req.params.id)));
batchRouter.post('/batch/dubs/:id/retry', answer((req) => batch().retry(req.params.id, req.body?.voices)));
batchRouter.post('/batch/dubs/:id/right', answer((req) => batch().soundsRight(req.params.id, String(req.body?.key ?? ''))));
batchRouter.post('/batch/dubs/:id/read', answer((req) => batch().readFlagged(req.params.id, String(req.body?.key ?? ''))));

batchRouter.get('/batch/dubs/:id/words', wrap(async (req, res) => res.json(await batch().wordsOf(req.params.id))));
batchRouter.put('/batch/dubs/:id/words', wrap(async (req, res) => res.json(await batch().setWords(req.params.id, req.body?.words))));

/** GET /api/batch/dubs/:id/clip?of=original|dub&from=&to=: a line to hear. */
batchRouter.get(
  '/batch/dubs/:id/clip',
  wrap(async (req, res) => {
    const wav = await batch().clip(req.params.id, req.query.of === 'original' ? 'original' : 'dub', req.query.from, req.query.to);
    res.set('Cache-Control', 'no-store').type('audio/wav').send(wav);
  })
);

/** POST /api/batch/dubs/:id/reveal: the dub's folder in Explorer or Finder. */
batchRouter.post(
  '/batch/dubs/:id/reveal',
  wrap(async (req, res) => {
    const opener = process.platform === 'win32' ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open';
    execFile(opener, [batch().folderOf(req.params.id)], () => {});
    res.json({ ok: true });
  })
);

/* The window's side of a finished dub: its data and files, and the project made of them. */
batchRouter.get('/batch/dubs/:id/import', wrap(async (req, res) => res.json(await batch().importData(req.params.id))));
batchRouter.get(
  '/batch/dubs/:id/file/:kind',
  wrap(async (req, res) => {
    const { file, contentType } = await batch().fileFor(req.params.id, req.params.kind);
    if (!fs.existsSync(file)) throw new ApiError('That file is not there any more.', { status: 410, code: 'batch_file_gone' });
    if (contentType) res.type(contentType);
    res.sendFile(file, { dotfiles: 'allow' });
  })
);
batchRouter.put(
  '/batch/dubs/:id/project',
  wrap(async (req, res) => res.json({ file: await batch().keepProject(req.params.id, (to) => pipeline(req, fs.createWriteStream(to, { flags: 'wx' }))) }))
);
batchRouter.post('/batch/dubs/:id/opened', answer((req) => batch().setProject(req.params.id, req.body?.projectId)));
