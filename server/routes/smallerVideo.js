import { Router } from 'express';
import fs from 'node:fs';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { ApiError } from '../errors.js';
import {
  fastestEncoderLabel,
  smallerPath,
  stopSmallerJob,
  storeSmallerCopy,
  SMALLER_HEIGHTS,
  watchSmallerJob,
} from '../lib/smallerVideo.js';

export const smallerVideoRouter = Router();

/** GET /api/media/smaller/encoder — which encoder a copy would use here ("NVIDIA", "Processor"), or null. */
smallerVideoRouter.get(
  '/media/smaller/encoder',
  asyncHandler(async (_req, res) => {
    res.json({ encoder: await fastestEncoderLabel() });
  })
);

/**
 * PUT /api/media/smaller?height=480 — a video as the request body (streamed
 * to disk, never held whole). Once it is in, the reply is a stream of JSON
 * lines: `{ encoder }`, then `{ progress }` (0..1) as the copy is made, and
 * last `{ done: true, id, bytes, encoder, width, height }`, or `{ error }`.
 * The copy is fetched from GET /api/media/smaller/:id. Closing the request
 * stops the work and deletes both files.
 */
smallerVideoRouter.put(
  '/media/smaller',
  asyncHandler(async (req, res) => {
    const height = Number(req.query.height);
    if (!SMALLER_HEIGHTS.includes(height)) throw new ApiError('Pick 720p, 480p or 360p.', { status: 400, code: 'bad_height' });

    const controller = new AbortController();
    req.on('aborted', () => controller.abort());
    // The page stopping (Stop, a closed window) closes the reply before it ends.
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

    try {
      const made = await storeSmallerCopy(req, {
        height,
        signal: controller.signal,
        onUploaded: () => send({ uploaded: true }),
        onEncoder: (encoder) => send({ encoder }),
        onProgress: (share) => {
          // A line a percent is plenty.
          const pct = Math.floor(share * 100);
          if (pct === lastShare) return;
          lastShare = pct;
          send({ progress: share });
        },
      });
      send({ done: true, ...made });
      res.end();
    } catch (err) {
      if (controller.signal.aborted) {
        if (!res.writableEnded) res.end();
        return;
      }
      if (!streaming) throw err;
      send({ error: { message: err.message, code: err.code || 'smaller_failed' } });
      res.end();
    }
  })
);

/**
 * GET /api/media/smaller/jobs/:id/events — follows a copy started with
 * PUT /api/media/originals?smaller=…, as JSON lines: where it is now, each
 * change, and last `{ done, id, bytes, … }`, `{ error }` or `{ stopped }`.
 * A copy nobody follows for a minute is stopped.
 */
smallerVideoRouter.get('/media/smaller/jobs/:id/events', (req, res) => {
  let unwatch = null;
  const send = (line) => {
    res.write(`${JSON.stringify(line)}\n`);
    if (line.done || line.error || line.stopped) {
      res.end();
      unwatch?.();
    }
  };
  res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store, no-transform' });
  unwatch = watchSmallerJob(req.params.id, send);
  if (!unwatch) {
    send({ error: { message: 'That smaller copy is not here any more.', code: 'smaller_missing' } });
    return;
  }
  req.on('close', () => unwatch?.());
});

/** DELETE /api/media/smaller/jobs/:id — stops a copy; its upload and any part made are deleted. */
smallerVideoRouter.delete('/media/smaller/jobs/:id', (req, res) => {
  res.json({ stopped: stopSmallerJob(req.params.id) });
});

/** GET /api/media/smaller/:id — the finished copy; deleted once it has been sent. */
smallerVideoRouter.get('/media/smaller/:id', (req, res, next) => {
  const file = smallerPath(req.params.id);
  if (!file || !fs.existsSync(file)) throw new ApiError('That smaller copy is not here any more.', { status: 404, code: 'smaller_missing' });
  res.sendFile(file, { headers: { 'Content-Type': 'video/mp4', 'Cache-Control': 'no-store' } }, (err) => {
    if (err && !res.headersSent) return next(err);
    if (!err) void fs.promises.rm(file, { force: true }).catch(() => {});
  });
});
