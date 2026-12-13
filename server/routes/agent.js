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
    next(new ApiError('Dubs for AI apps run only on the computer DHVANI runs on.', { status: 403, code: 'agent_local_only' }));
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
