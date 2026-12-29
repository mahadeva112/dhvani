import fs from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { Router } from 'express';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { ApiError } from '../errors.js';
import { config } from '../env.js';
import {
  planDub,
  getPlan,
  startDub,
  cancelDub,
  listJobs,
  jobStatus,
  importData,
  claimImport,
  markImported,
  jobFile,
  projectFileTarget,
  setProjectFile,
  loopback,
} from '../lib/agentDub.js';
import { makeBlankVideo } from '../lib/blankVideo.js';
import { callWindow, nextCommand, windowGone, windowUsed, replyTo, offerMedia, mediaFile, windowOpen, projectFileTarget as appProjectTarget } from '../lib/appBridge.js';

/**
 * Whole dubs for AI apps (the dhvani MCP server) and the window that picks
 * them up. These routes read and write files on this computer by path, so
 * they answer only to this computer, never through a proxy.
 */
export const agentRouter = Router();

const isLoopback = (req) => {
  const address = (req.socket?.remoteAddress || req.ip || '').replace(/^::ffff:/, '');
  return address === '127.0.0.1' || address === '::1' || address.startsWith('127.');
};

agentRouter.use('/agent', (req, _res, next) => {
  if (!isLoopback(req)) {
    next(new ApiError('Dubs for AI apps run only on the computer Dhvani runs on.', { status: 403, code: 'agent_local_only' }));
    return;
  }
  next();
});

const api = () => loopback(config.port);

/** Turns the lib's plain errors into API errors with their status. */
const wrap = (handler) =>
  asyncHandler(async (req, res) => {
    try {
      await handler(req, res);
    } catch (err) {
      if (err instanceof ApiError || !err?.status) throw err;
      throw new ApiError(err.message, { status: err.status, code: err.code || 'agent_error' });
    }
  });

/** POST /api/agent/dub/plan { filePath, targetLanguage, sourceLanguage? } */
agentRouter.post(
  '/agent/dub/plan',
  wrap(async (req, res) => {
    res.json(await planDub(req.body || {}, { api: api() }));
  })
);

agentRouter.get(
  '/agent/plans/:id',
  wrap(async (req, res) => {
    res.json(getPlan(req.params.id));
  })
);

/** POST /api/agent/dub/start { planId, voices: { speaker: voiceId }, modelId?, client? } */
agentRouter.post(
  '/agent/dub/start',
  wrap(async (req, res) => {
    res.json(startDub(req.body || {}, { api: api(), defaults: { modelId: config.elevenlabs.ttsModel } }));
  })
);

agentRouter.get('/agent/jobs', (_req, res) => res.json({ jobs: listJobs() }));

agentRouter.get(
  '/agent/jobs/:id',
  wrap(async (req, res) => {
    res.json(jobStatus(req.params.id));
  })
);

agentRouter.post(
  '/agent/jobs/:id/cancel',
  wrap(async (req, res) => {
    res.json(await cancelDub(req.params.id, { api: api() }));
  })
);

agentRouter.get(
  '/agent/jobs/:id/import',
  wrap(async (req, res) => {
    res.json(importData(req.params.id));
  })
);

agentRouter.post(
  '/agent/jobs/:id/claim',
  wrap(async (req, res) => {
    res.json({ claimed: claimImport(req.params.id) });
  })
);

agentRouter.post(
  '/agent/jobs/:id/imported',
  wrap(async (req, res) => {
    res.json(markImported(req.params.id, req.body?.projectId));
  })
);

agentRouter.get(
  '/agent/jobs/:id/file/:kind',
  wrap(async (req, res) => {
    const { file, contentType } = jobFile(req.params.id, req.params.kind);
    if (!fs.existsSync(file)) throw new ApiError('That file is not there any more.', { status: 410, code: 'agent_file_gone' });
    if (contentType) res.type(contentType);
    res.sendFile(file);
  })
);

/** PUT /api/agent/jobs/:id/project: the .dhvani the window made, streamed into the dub's folder. */
agentRouter.put(
  '/agent/jobs/:id/project',
  wrap(async (req, res) => {
    const target = projectFileTarget(req.params.id);
    if (!target) {
      req.resume();
      res.json({ saved: false });
      return;
    }
    const part = `${target}.part`;
    try {
      await pipeline(req, fs.createWriteStream(part, { flags: 'wx' }));
      await fs.promises.rename(part, target);
    } catch (err) {
      await fs.promises.rm(part, { force: true });
      throw err;
    }
    setProjectFile(req.params.id, target);
    res.json({ saved: true, file: target });
  })
);

/*
 * AI apps working inside the open window (server/lib/appBridge.js): the MCP
 * server calls, the window takes each call as a command and answers.
 */

/** GET /api/agent/app: whether a Dhvani window is there to take calls. */
agentRouter.get('/agent/app', (_req, res) => res.json({ windowOpen: windowOpen() }));

/** POST /api/agent/app/call { tool, args, client }: waits for the window's answer. */
agentRouter.post(
  '/agent/app/call',
  wrap(async (req, res) => {
    const { tool, args = {}, client } = req.body || {};
    if (typeof tool !== 'string' || !tool) throw new ApiError('Name the tool to run.', { status: 400, code: 'app_tool' });
    let given = args && typeof args === 'object' ? { ...args } : {};
    // A file to open is checked here and handed to the window by token, never by path.
    if (tool === 'import_media') {
      given = {
        ...given,
        media: offerMedia(given.filePath),
        ...(given.videoPath ? { video: offerMedia(given.videoPath) } : {}),
        ...(given.musicPath ? { music: offerMedia(given.musicPath) } : {}),
      };
    }
    // A project from nothing: an empty video is made here, opened as any file is, and let go once the window has it.
    let blank = null;
    if (tool === 'new_project') {
      blank = await makeBlankVideo(given);
      given = { ...given, ...blank.is, media: offerMedia(blank.file) };
    }
    if (tool === 'add_music' && given.filePath) given = { ...given, music: offerMedia(given.filePath) };
    if (tool === 'add_video' && given.filePath) given = { ...given, video: offerMedia(given.filePath) };
    // Video edit's Media bin and clips take pictures too (a logo, a still).
    if (['add_media', 'add_clip', 'fill_clip', 'clip_takes', 'formats', 'comp_picture'].includes(tool) && given.filePath) given = { ...given, file: offerMedia(given.filePath, { images: true, models: tool === 'comp_picture' }) };
    // Many sounds for one track: a file cut into several clips is handed over once.
    if (tool === 'track_clips' && Array.isArray(given.add)) {
      const offered = new Map();
      given.add = given.add.map(({ filePath, ...clip }) => {
        if (!offered.has(filePath)) offered.set(filePath, offerMedia(filePath));
        return { ...clip, file: offered.get(filePath) };
      });
    }
    if (tool === 'formats' && given.cardPath) given = { ...given, card: offerMedia(given.cardPath, { images: true }) };
    try {
      res.json({ result: await callWindow(tool, given, { client }) });
    } finally {
      await blank?.remove();
    }
  })
);

/** GET /api/agent/app/next?wait=ms: the window's next command, or null when none came. */
agentRouter.get(
  '/agent/app/next',
  wrap(async (req, res) => {
    const wait = Number(req.query.wait);
    const command = await nextCommand(Number.isFinite(wait) ? wait : undefined, (stop) => res.on('close', stop), String(req.query.window || '').slice(0, 64), {
      used: req.query.used === '1',
    });
    if (res.headersSent || req.destroyed) return;
    res.json(command);
  })
);

/** POST /api/agent/app/used?window=id: the user brought this window to the front, so AI apps work in it. */
agentRouter.post(
  '/agent/app/used',
  wrap(async (req, res) => {
    windowUsed(String(req.query.window || '').slice(0, 64));
    res.json({ ok: true });
  })
);

/** POST /api/agent/app/gone?window=id: this window was reloaded or closed, so no command waits for it. */
agentRouter.post(
  '/agent/app/gone',
  wrap(async (req, res) => {
    windowGone(String(req.query.window || '').slice(0, 64));
    res.json({ ok: true });
  })
);

/** POST /api/agent/app/reply/:id { ok, result?, error? } */
agentRouter.post(
  '/agent/app/reply/:id',
  wrap(async (req, res) => {
    res.json({ taken: replyTo(req.params.id, req.body || {}) });
  })
);

/** GET /api/agent/app/media/:token: a file an import_media call offered. */
agentRouter.get(
  '/agent/app/media/:token',
  wrap(async (req, res) => {
    res.sendFile(mediaFile(req.params.token));
  })
);

/** PUT /api/agent/app/subtitles?folder=&name=&kind=srt|vtt|txt: subtitles or a transcript the window made for an AI app, under a name not taken. */
agentRouter.put(
  '/agent/app/subtitles',
  wrap(async (req, res) => {
    const target = appProjectTarget(req.query.folder, req.query.name, req.query.kind === 'vtt' ? '.vtt' : req.query.kind === 'txt' ? '.txt' : '.srt');
    await fs.promises.writeFile(target, await new Promise((resolve, reject) => {
      const parts = [];
      req.on('data', (chunk) => parts.push(chunk));
      req.on('end', () => resolve(Buffer.concat(parts)));
      req.on('error', reject);
    }), { flag: 'wx' });
    res.json({ path: target, bytes: (await fs.promises.stat(target)).size });
  })
);

/** PUT /api/agent/app/project?folder=&name=: a .dhvani the window made for an AI app, under a name not taken. */
agentRouter.put(
  '/agent/app/project',
  wrap(async (req, res) => {
    const target = appProjectTarget(req.query.folder, req.query.name);
    const part = `${target}.part`;
    try {
      await pipeline(req, fs.createWriteStream(part, { flags: 'wx' }));
      await fs.promises.rename(part, target);
    } catch (err) {
      await fs.promises.rm(part, { force: true });
      throw err;
    }
    res.json({ path: target, bytes: (await fs.promises.stat(target)).size });
  })
);
