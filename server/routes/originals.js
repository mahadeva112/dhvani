import { Router } from 'express';
import fs from 'node:fs';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { ApiError } from '../errors.js';
import { holds, originalPath, storeOriginal, storeOriginalFromPath } from '../lib/originals.js';
import { SMALLER_HEIGHTS, startSmallerJob } from '../lib/smallerVideo.js';

export const originalsRouter = Router();

/**
 * PUT /api/media/originals — the original media of a project being opened,
 * as the request body (streamed to disk, never held whole). Replies
 * `{ id, bytes }`: a WAV the app reads a stretch at a time from
 * GET /api/media/originals/:id (with a Range), holds open with
 * GET /api/media/originals/:id/hold, and deletes when it closes. Not held
 * within HOLD_GRACE_MS, it is deleted.
 */
originalsRouter.put(
  '/media/originals',
  asyncHandler(async (req, res) => {
    const controller = new AbortController();
    // Only an upload cut short stops the work: 'close' also fires once a body is read in full.
    req.on('aborted', () => controller.abort());
    res.on('close', () => {
      if (!res.writableFinished) controller.abort();
    });
    // ?smaller=480: a video being added as a smaller copy. Its copy is made from this same upload,
    // alongside the sound, so a big video goes up once; the reply names the copy to follow.
    const height = Number(req.query.smaller);
    const clipDuration = req.query.clipDuration === undefined ? undefined : Number(req.query.clipDuration);
    if (clipDuration !== undefined && (!(clipDuration > 0) || !Number.isFinite(clipDuration))) {
      throw new ApiError('The video clip duration is invalid.', { status: 400, code: 'bad_clip_duration' });
    }
    let smallerJob = null;
    const stored = await storeOriginal(req, {
      signal: controller.signal,
      clipDuration,
      takeUpload: clipDuration === undefined && SMALLER_HEIGHTS.includes(height)
        ? (input, read) => {
            smallerJob = startSmallerJob(input, { height, inputFree: read });
            return true;
          }
        : undefined,
    });
    holds.dropLater(stored.id);
    res.json(smallerJob ? { ...stored, smallerJob } : stored);
  })
);

/**
 * POST /api/media/originals/from-path {path, size, lastModified} — the same
 * as the PUT above, but the file is read where it is on this computer (the
 * desktop app knows its path) instead of uploaded, so a big video is not
 * copied first. Only the file of that size and modified time is read. Any
 * refusal leaves the page to upload it as before.
 */
originalsRouter.post(
  '/media/originals/from-path',
  asyncHandler(async (req, res) => {
    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableFinished) controller.abort();
    });
    const { path: sourcePath, size, lastModified } = req.body || {};
    const stored = await storeOriginalFromPath(sourcePath, { size, lastModified, signal: controller.signal });
    holds.dropLater(stored.id);
    res.json(stored);
  })
);

/**
 * GET /api/media/originals/:id/hold — kept open by the page while its project
 * is open, and opened again if the server restarts (services/originalAudio.ts
 * holdOpen). When it closes, however the page went, the original is deleted
 * HOLD_GRACE_MS later unless it is held again.
 */
originalsRouter.get('/media/originals/:id/hold', (req, res) => {
  const file = originalPath(req.params.id);
  if (!file || !fs.existsSync(file)) throw new ApiError('That original is not open here any more.', { status: 404, code: 'original_missing' });
  // no-transform: compression would hold the beats back.
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store, no-transform', Connection: 'keep-alive' });
  res.write('retry: 2000\n\n');
  const release = holds.hold(req.params.id);
  // A beat every 10 s: nothing between closes the request as idle, and the page takes 25 s of silence for a server gone.
  const beat = setInterval(() => res.write(': held\n\n'), 10_000);
  req.on('close', () => {
    clearInterval(beat);
    release();
  });
});

originalsRouter.get('/media/originals/:id', (req, res, next) => {
  const file = originalPath(req.params.id);
  if (!file || !fs.existsSync(file)) throw new ApiError('That original is not open here any more.', { status: 404, code: 'original_missing' });
  holds.touch(req.params.id);
  res.sendFile(file, { headers: { 'Content-Type': 'audio/wav', 'Cache-Control': 'no-store' }, acceptRanges: true }, (err) => {
    if (err && !res.headersSent) next(err);
  });
});

originalsRouter.delete(
  '/media/originals/:id',
  asyncHandler(async (req, res) => {
    if (originalPath(req.params.id)) await holds.dropNow(req.params.id);
    res.json({ ok: true });
  })
);
