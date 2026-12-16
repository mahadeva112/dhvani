import { Router } from 'express';
import { installVideoTools, videoToolsStatus } from '../lib/videoTools.js';

export const videoToolsRouter = Router();

/**
 * GET /api/video-tools — whether lip sync and the video tools are downloaded.
 * state: unmanaged (source or Docker run: system Python), missing, downloading,
 * installing, ready or failed; size in bytes, progress 0..1 while downloading.
 */
videoToolsRouter.get('/video-tools', (_req, res) => res.json(videoToolsStatus()));

/** POST /api/video-tools/install — starts the one-time download, or reports the one running. */
videoToolsRouter.post('/video-tools/install', (_req, res) => res.json(installVideoTools()));
