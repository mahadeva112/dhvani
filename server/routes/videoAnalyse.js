import { Router } from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { ApiError } from '../errors.js';
import { soundOutline } from '../lib/soundOutline.js';
import { makeReversed } from '../lib/clipReverse.js';
import { storeSmallerCopy } from '../lib/smallerVideo.js';
import { findScenes, makeProxyVideo, PROXY_HEIGHTS, SCENE_THRESHOLDS } from '../lib/videoAnalyse.js';

export const videoAnalyseRouter = Router();

const SCENE_DIR = path.join(os.tmpdir(), 'dhvani-scenes');

/**
 * Streams JSON lines back once work starts: each request below replies
 * `{ uploaded }`, `{ progress }` (0..1), then `{ done, … }` or `{ error }`.
 * Closing the request stops the work and deletes its files.
 */
const lineReply = (req, res) => {
  const controller = new AbortController();
  req.on('aborted', () => controller.abort());
  res.on('close', () => {
    if (!res.writableFinished) controller.abort();
  });
  let streaming = false;
  let lastShare = -1;
  const send = (line) => {
    if (!streaming) {
      res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store, no-transform' });
      streaming = true;
    }
    res.write(`${JSON.stringify(line)}\n`);
  };
  const progress = (share) => {
    const pct = Math.floor(share * 100);
    if (pct === lastShare) return;
    lastShare = pct;
    send({ progress: share });
  };
  const fail = (err) => {
    if (controller.signal.aborted) {
      if (!res.writableEnded) res.end();
      return;
    }
    if (!streaming) throw err;
    send({ error: { message: err.message, code: err.code || 'analyse_failed' } });
    res.end();
  };
  return { signal: controller.signal, send, progress, fail };
};

/**
 * PUT /api/media/scenes?level=normal — a video as the body. Replies with
 * JSON lines, last `{ done: true, cuts: [seconds…], duration }`: where the
 * shots change, for Video edit to cut V1 there.
 */
videoAnalyseRouter.put(
  '/media/scenes',
  asyncHandler(async (req, res) => {
    const level = String(req.query.level || 'normal');
    const threshold = SCENE_THRESHOLDS[level];
    if (threshold === undefined) throw new ApiError('Pick few, normal or many.', { status: 400, code: 'bad_level' });
    const reply = lineReply(req, res);
    await fs.promises.mkdir(SCENE_DIR, { recursive: true });
    const input = path.join(SCENE_DIR, `${randomUUID()}.in`);
    try {
      await pipeline(req, fs.createWriteStream(input), { signal: reply.signal });
      reply.send({ uploaded: true });
      const found = await findScenes(input, { threshold, signal: reply.signal, onProgress: reply.progress });
      reply.send({ done: true, ...found });
      res.end();
    } catch (err) {
      reply.fail(err);
    } finally {
      await fs.promises.rm(input, { force: true }).catch(() => {});
    }
  })
);

/** PUT /api/media/sound-outline — a file as the body; its loudness every 5 ms (base64, a byte each), or null without sound. */
videoAnalyseRouter.put(
  '/media/sound-outline',
  asyncHandler(async (req, res) => {
    const reply = lineReply(req, res);
    await fs.promises.mkdir(SCENE_DIR, { recursive: true });
    const input = path.join(SCENE_DIR, `${randomUUID()}.in`);
    try {
      await pipeline(req, fs.createWriteStream(input), { signal: reply.signal });
      reply.send({ uploaded: true });
      const outline = await soundOutline(input, { signal: reply.signal });
      reply.send({ done: true, outline: outline?.toString('base64') ?? null });
      res.end();
    } catch (err) {
      reply.fail(err);
    } finally {
      await fs.promises.rm(input, { force: true }).catch(() => {});
    }
  })
);

/**
 * PUT /api/media/reverse?from=1.5&to=8 — a video as the body: that stretch of
 * it backwards. Replies as the proxy does, with the stretch it took.
 */
videoAnalyseRouter.put(
  '/media/reverse',
  asyncHandler(async (req, res) => {
    const from = Math.max(0, Number(req.query.from) || 0);
    const to = Number(req.query.to) > from ? Number(req.query.to) : Infinity;
    const reply = lineReply(req, res);
    try {
      const made = await storeSmallerCopy(req, {
        signal: reply.signal,
        make: (input, output, { signal, onProgress }) => makeReversed(input, output, { from, to, signal, onProgress }),
        onUploaded: () => reply.send({ uploaded: true }),
        onProgress: reply.progress,
      });
      reply.send({ done: true, ...made });
      res.end();
    } catch (err) {
      reply.fail(err);
    }
  })
);

/**
 * PUT /api/media/proxy?height=540 — a video as the body. Replies with JSON
 * lines, last `{ done: true, id, bytes, … }`; the proxy is then fetched
 * from GET /api/media/smaller/:id like a smaller copy.
 */
videoAnalyseRouter.put(
  '/media/proxy',
  asyncHandler(async (req, res) => {
    const height = Number(req.query.height);
    if (!PROXY_HEIGHTS.includes(height)) throw new ApiError('Pick 720p, 540p or 360p.', { status: 400, code: 'bad_height' });
    const reply = lineReply(req, res);
    try {
      const made = await storeSmallerCopy(req, {
        height,
        signal: reply.signal,
        make: makeProxyVideo,
        onUploaded: () => reply.send({ uploaded: true }),
        onEncoder: (encoder) => reply.send({ encoder }),
        onProgress: reply.progress,
      });
      reply.send({ done: true, ...made });
      res.end();
    } catch (err) {
      reply.fail(err);
    }
  })
);
