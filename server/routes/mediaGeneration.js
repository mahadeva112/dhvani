import { randomUUID } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { Router } from 'express';
import { z } from 'zod';
import { config } from '../env.js';
import { ApiError, badRequest } from '../errors.js';
import { ffmpegBinary, stillToMp4 } from '../lib/media.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import {
  checkMediaGatewayModels,
  createGatewayVideo,
  downloadGatewayVideo,
  generateGatewayImage,
  getGatewayVideo,
  imageMime,
  mediaGatewayUrl,
  videoGatewayUrl,
} from '../providers/mediaGateway.js';

export const mediaGenerationRouter = Router();

const prompt = z.string().trim().min(1).max(8000);
// A model picked for this one generation; the saved one in API settings when left out.
const model = z.string().trim().min(1).max(200).regex(/^[\w./:@-]+$/).optional();
const side = z.number().int().min(16).max(4096);
const imageRequest = z.object({
  prompt,
  model,
  clipSeconds: z.number().min(0.5).max(30).optional(),
  // The timeline's picture size: the still is cropped to fill it (with clipSeconds only).
  width: side.optional(),
  height: side.optional(),
});
const videoRequest = z.object({
  kind: z.enum(['video', 'animation']),
  prompt,
  model,
  reference: z.string().max(4 * Math.ceil(8 * 1024 * 1024 / 3)).optional(),
});

const stillRequest = z.object({
  image: z.string().min(100).max(4 * Math.ceil(8 * 1024 * 1024 / 3)),
  clipSeconds: z.number().min(0.5).max(30),
  width: side.optional(),
  height: side.optional(),
});

const requestBody = (req, schema) => {
  if (!req.is('application/json')) {
    throw new ApiError('Send the generation request as JSON.', { status: 415, code: 'unsupported_media_type' });
  }
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) throw badRequest('Enter a prompt of up to 8,000 characters and a valid generation type.');
  return parsed.data;
};

export const generationConfig = (kind, picked) => {
  const image = kind === 'image';
  const { url, apiKey, imageModel, videoModel, animationModel } = image ? config.mediaGeneration : config.videoGeneration;
  const section = image ? 'Image generation' : 'Video generation';
  if (!url) throw badRequest(`Set a gateway address in API settings → ${section}.`);
  const model = picked || { image: imageModel, video: videoModel, animation: animationModel || videoModel }[kind];
  if (!model) throw badRequest(`Set a model for ${kind} in API settings → ${section}.`);
  return { gateway: { url: image ? mediaGatewayUrl(url) : videoGatewayUrl(url), apiKey }, model };
};

export const referenceImage = (reference) => {
  if (!reference) return undefined;
  const bytes = Buffer.from(reference, 'base64');
  const type = imageMime(bytes);
  if (!type || bytes.length > 8 * 1024 * 1024) {
    throw badRequest('Use a PNG, JPEG, or WebP reference image up to 8 MB.');
  }
  return { bytes, type };
};

// Keep the gateway used at submission, so settings edits cannot send in-flight jobs to a different upstream.
const videoJobs = new Map();
const findVideoJob = (id) => {
  const job = videoJobs.get(id);
  if (!job) throw new ApiError('This video job has expired or the Dhvani server was restarted.', { status: 404, code: 'media_job_missing' });
  return job;
};

/**
 * The models the saved gateway offers, for the model picker beside a prompt:
 * profile image (Image generation's gateway) or video. `saved` is the model
 * API settings uses when none is picked.
 */
const modelsQuery = z.object({ profile: z.enum(['image', 'video']).default('image') });
mediaGenerationRouter.get('/media-generation/models', asyncHandler(async (req, res) => {
  const parsed = modelsQuery.safeParse(req.query);
  if (!parsed.success) throw badRequest('Ask for the image or video models.');
  const image = parsed.data.profile === 'image';
  const { url, apiKey, imageModel, videoModel, animationModel } = image ? config.mediaGeneration : config.videoGeneration;
  if (!url) throw badRequest(`Set a gateway address in API settings → ${image ? 'Image' : 'Video'} generation.`);
  const { models } = await checkMediaGatewayModels({ url: image ? mediaGatewayUrl(url) : videoGatewayUrl(url), apiKey });
  res.set('Cache-Control', 'no-store').json({
    models,
    saved: image ? { image: imageModel || null } : { video: videoModel || null, animation: animationModel || videoModel || null },
  });
}));

mediaGenerationRouter.post('/media-generation/image', asyncHandler(async (req, res) => {
  const { prompt, clipSeconds, width, height, model: picked } = requestBody(req, imageRequest);
  const { gateway, model } = generationConfig('image', picked);
  const binary = clipSeconds === undefined ? null : await ffmpegBinary();
  if (clipSeconds !== undefined && !binary) {
    throw new ApiError('Making a timeline clip from an image needs ffmpeg.', { status: 503, code: 'ffmpeg_missing' });
  }
  const controller = new AbortController();
  res.on('close', () => { if (!res.writableFinished) controller.abort(); });
  const image = await generateGatewayImage(gateway, model, prompt, controller.signal);
  if (controller.signal.aborted) return;
  if (binary) {
    const size = width && height ? { width, height } : undefined;
    const clip = await stillToMp4(image, clipSeconds, { binary, signal: controller.signal, size });
    res.set('Cache-Control', 'no-store').type('video/mp4').send(clip);
  } else {
    res.set('Cache-Control', 'no-store').type(image.type).send(image.bytes);
  }
}));

mediaGenerationRouter.post('/media-generation/video', asyncHandler(async (req, res) => {
  const { kind, prompt, reference, model: picked } = requestBody(req, videoRequest);
  const { gateway, model } = generationConfig(kind, picked);
  const { id: upstreamId, ...status } = await createGatewayVideo(gateway, model, prompt, referenceImage(reference));
  const id = randomUUID();
  videoJobs.set(id, { gateway, upstreamId });
  setTimeout(() => videoJobs.delete(id), 60 * 60_000).unref();
  res.status(202).set('Cache-Control', 'no-store').json({ ...status, id });
}));

mediaGenerationRouter.get('/media-generation/video/:id', asyncHandler(async (req, res) => {
  const { gateway, upstreamId } = findVideoJob(req.params.id);
  const status = await getGatewayVideo(gateway, upstreamId);
  res.set('Cache-Control', 'no-store').json({ ...status, id: req.params.id });
}));

mediaGenerationRouter.get('/media-generation/video/:id/content', asyncHandler(async (req, res) => {
  const { gateway, upstreamId } = findVideoJob(req.params.id);
  const { body, type } = await downloadGatewayVideo(gateway, upstreamId);
  res.set('Cache-Control', 'no-store').type(type);
  await pipeline(body, res);
}));

/** The user's own picture as a still clip (Visual Director's "Use as is"): no gateway, only ffmpeg. */
mediaGenerationRouter.post('/media-generation/still', asyncHandler(async (req, res) => {
  if (!req.is('application/json')) throw new ApiError('Send the picture as JSON.', { status: 415, code: 'unsupported_media_type' });
  const parsed = stillRequest.safeParse(req.body);
  if (!parsed.success) throw badRequest('Send a PNG, JPEG, or WebP picture up to 8 MB and a length of 0.5 to 30 seconds.');
  const { image, clipSeconds, width, height } = parsed.data;
  const picture = referenceImage(image);
  const binary = await ffmpegBinary();
  if (!binary) throw new ApiError('Making a timeline clip from a picture needs ffmpeg.', { status: 503, code: 'ffmpeg_missing' });
  const controller = new AbortController();
  res.on('close', () => { if (!res.writableFinished) controller.abort(); });
  const clip = await stillToMp4(picture, clipSeconds, { binary, signal: controller.signal, size: width && height ? { width, height } : undefined, contain: true });
  res.set('Cache-Control', 'no-store').type('video/mp4').send(clip);
}));
