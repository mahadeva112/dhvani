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
import { smoothFrames } from '../lib/smoothCut.js';
import { ffmpegBinary } from '../lib/media.js';
import { runWithProgress } from '../lib/smallerVideo.js';
import { findScenes, LIGHT_SIDES, makeProxyVideo, SCENE_THRESHOLDS } from '../lib/videoAnalyse.js';
import { diskSpace } from '../lib/diskSpace.js';
import { makeSequence } from '../lib/pictureSequence.js';

export const videoAnalyseRouter = Router();

const SCENE_DIR = path.join(os.tmpdir(), 'dhvani-scenes');

/**
 * Streams JSON lines back once work starts: each request below replies
 * `{ uploaded }`, `{ progress }` (0..1), then `{ done, … }` or `{ error }`.
 * Closing the request stops the work and deletes its files.
 */
export const lineReply = (req, res) => {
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
 * POST /api/media/smooth-cut { first, second, count } : two pictures of one
 * size (JPEG, base64), the sides of a cut on V1; replies { frames } with the
 * pictures between them, for the preview of a Smooth Cut.
 */
videoAnalyseRouter.post(
  '/media/smooth-cut',
  asyncHandler(async (req, res) => {
    const { first, second } = req.body ?? {};
    const count = Math.round(Number(req.body?.count));
    if (![first, second].every((p) => typeof p === 'string' && p.startsWith('/9j/') && p.length < 6e6) || !(count >= 2 && count <= 24)) throw new ApiError('Those are not the two sides of a cut.', { status: 400, code: 'bad_smooth_cut' });
    const binary = await ffmpegBinary();
    if (!binary) throw new ApiError('A Smooth Cut needs ffmpeg.', { status: 503, code: 'ffmpeg_missing' });
    const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'dhvani-smooth-'));
    try {
      const [a, b] = [path.join(dir, 'a.jpg'), path.join(dir, 'b.jpg')];
      await Promise.all([fs.promises.writeFile(a, Buffer.from(first, 'base64')), fs.promises.writeFile(b, Buffer.from(second, 'base64'))]);
      const files = await smoothFrames((args) => runWithProgress(binary, args), a, b, count, dir, 'between', 'jpg');
      res.json({ frames: await Promise.all(files.map(async (f) => (await fs.promises.readFile(f)).toString('base64'))) });
    } catch (err) {
      if (err instanceof ApiError) throw err;
      throw new ApiError('The frames between the two sides could not be made.', { status: 422, code: 'smooth_cut_failed' });
    } finally {
      await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
    }
  })
);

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
 * PUT /api/media/sequence?fps=25 — numbered pictures packed in one body
 * (pictureSequence.js) made into one video, or a single one into a PNG.
 * Replies with JSON lines, last `{ done: true, id, still, frames, … }`; it is
 * fetched like a smaller copy.
 */
videoAnalyseRouter.put(
  '/media/sequence',
  asyncHandler(async (req, res) => {
    const fps = Number(req.query.fps);
    if (!(fps >= 1 && fps <= 240)) throw new ApiError('Say how many pictures a second.', { status: 400, code: 'bad_fps' });
    // The pictures are here twice while the video is made, and it may be as large again.
    const disk = await diskSpace(os.tmpdir());
    const needs = Number(req.headers['content-length'] || 0) * 3 + 1024 ** 3;
    if (disk && disk.freeBytes < needs) throw new ApiError(`There is not enough room on ${disk.drive} to make a video of these pictures.`, { status: 507, code: 'no_room' });
    const reply = lineReply(req, res);
    try {
      const made = await storeSmallerCopy(req, {
        signal: reply.signal,
        make: (input, output, how) => makeSequence(input, output, { ...how, fps }),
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
 * PUT /api/media/proxy?side=720&quiet=1 — a video as the body: a light copy
 * of it with that many lines on its shorter side. `quiet`: made by itself, so
 * only where there is plenty of room, and after other work. Replies with JSON
 * lines, last `{ done: true, id, bytes, … }`; the proxy is then fetched
 * from GET /api/media/smaller/:id like a smaller copy.
 */
videoAnalyseRouter.put(
  '/media/proxy',
  asyncHandler(async (req, res) => {
    const side = Number(req.query.side);
    if (!(side >= LIGHT_SIDES.least && side <= LIGHT_SIDES.most)) throw new ApiError(`Pick ${LIGHT_SIDES.least} to ${LIGHT_SIDES.most} lines.`, { status: 400, code: 'bad_side' });
    const quiet = req.query.quiet === '1';
    const only = req.query.only === '1';
    // The video is written once more while its copy is made, and the copy is kept by the page.
    const disk = await diskSpace(os.tmpdir());
    const needs = Number(req.headers['content-length'] || 0) + (quiet ? 8 : 1) * 1024 ** 3;
    if (disk && disk.freeBytes < needs) throw new ApiError(`There is not enough room on ${disk.drive} to make a light copy.`, { status: 507, code: 'no_room' });
    const reply = lineReply(req, res);
    try {
      const made = await storeSmallerCopy(req, {
        signal: reply.signal,
        make: (input, output, how) => makeProxyVideo(input, output, { ...how, side, quiet, only }),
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
