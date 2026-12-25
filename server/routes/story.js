import { Router } from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { ApiError, badRequest } from '../errors.js';
import { generateText } from '../providers/textModel.js';
import { parseJsonResponse } from '../providers/gemini/client.js';
import { logger } from '../logger.js';
import { seeFootage } from '../lib/storyFootage.js';
import { MAX_LOOKS, MAX_SHEETS, SHEET_CELLS, describePrompt, readLooks, readStory, storyLines, storyPrompt, storyRequest } from '../lib/story.js';
import { wishesBlock } from '../lib/memory.js';
import { lineReply } from './videoAnalyse.js';

/** Video edit's Story: raw footage looked at, and a film planned from it. */
export const storyRouter = Router();

const apiKey = (req) => req.get('x-gemini-key') || undefined;

/**
 * PUT /api/story/see?max=24 — a video as the body. Replies with JSON lines,
 * last `{ done: true, duration, width, height, sound, looks: [{ from, to, light, shake, still }] }`.
 * No AI: ffmpeg on this computer.
 */
storyRouter.put(
  '/story/see',
  asyncHandler(async (req, res) => {
    const max = Math.min(MAX_LOOKS, Math.max(1, Math.round(Number(req.query.max)) || 24));
    const reply = lineReply(req, res);
    const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'dhvani-story-'));
    try {
      const input = path.join(dir, 'footage.in');
      await pipeline(req, fs.createWriteStream(input), { signal: reply.signal });
      reply.send({ uploaded: true });
      reply.send({ done: true, ...(await seeFootage(input, dir, { max, signal: reply.signal, onProgress: reply.progress })) });
      res.end();
    } catch (err) {
      reply.fail(err);
    } finally {
      await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
    }
  })
);

/**
 * POST /api/story/describe
 * { sheets: [{ image: base64 JPEG, ids: [names on it] }], looks: [{ id, seconds, light, shake, said? }] }
 * → { looks: [{ id, what, x, y, speaker, use, why }] }
 */
storyRouter.post(
  '/story/describe',
  asyncHandler(async (req, res) => {
    const sheets = (Array.isArray(req.body?.sheets) ? req.body.sheets : [])
      .map((s) => ({ image: s?.image, ids: (Array.isArray(s?.ids) ? s.ids : []).filter((id) => /^[A-Z]\d{1,3}$/.test(id)) }))
      .filter((s) => typeof s.image === 'string' && s.image.startsWith('/9j/') && s.ids.length > 0 && s.ids.length <= SHEET_CELLS);
    if (!sheets.length || sheets.length > MAX_SHEETS) throw badRequest('Send one to six sheets of stills to look at.');
    const ids = sheets.flatMap((s) => s.ids);
    const known = new Map((Array.isArray(req.body?.looks) ? req.body.looks : []).map((l) => [l?.id, l]));
    const number = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
    const looks = ids.map((id) => {
      const l = known.get(id);
      return { id, seconds: number(l?.seconds), light: number(l?.light), shake: number(l?.shake), said: typeof l?.said === 'string' ? l.said.replace(/\s+/g, ' ').trim().slice(0, 160) : '' };
    });
    const { response } = await generateText({
      contents: { role: 'user', parts: [...sheets.map((s) => ({ inlineData: { data: s.image, mimeType: 'image/jpeg' } })), { text: describePrompt(sheets, looks) }] },
      generationConfig: { responseMimeType: 'application/json', temperature: 0.2 },
      effort: 'low',
      apiKey: apiKey(req),
    });
    res.json({ looks: readLooks(parseJsonResponse(response.text, 'Looking at the footage'), ids) });
  })
);

/** POST /api/story/plan (storyRequest) → { title, parts } (readStory). */
storyRouter.post(
  '/story/plan',
  asyncHandler(async (req, res) => {
    const asked = storyRequest(req.body);
    if (!asked) throw badRequest('None of this footage can be used: every shot was left out.');
    const lines = storyLines(asked.files);
    const started = Date.now();
    const { response } = await generateText({
      contents: { role: 'user', parts: [{ text: `${wishesBlock('edit', asked.textLanguage || asked.language)}\n${storyPrompt(asked, lines)}`.trim() }] },
      generationConfig: { responseMimeType: 'application/json', temperature: asked.before.length ? 0.9 : 0.6 },
      apiKey: apiKey(req),
    });
    const story = readStory(parseJsonResponse(response.text, 'Planning the story'), asked, lines);
    if (!story.parts.length) throw new ApiError('No story came of this footage. Try again, or say what it is about.', { status: 502, code: 'no_story' });
    logger.info(`Story: ${story.parts.length} part(s) from ${asked.files.length} file(s) in ${((Date.now() - started) / 1000).toFixed(1)} s.`);
    res.json(story);
  })
);
