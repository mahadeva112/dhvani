import express, { Router } from 'express';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { ApiError, badRequest } from '../errors.js';
import { generateText } from '../providers/textModel.js';
import { parseJsonResponse } from '../providers/gemini/client.js';
import { cardPath, keepCard, readFormats, readSaid, sayPrompt, sayRequest, writeFormats } from '../lib/formats.js';

/** The formats the user keeps (server/lib/formats.js). */
export const formatsRouter = Router();

/** GET /api/formats → `{ rev, formats }`. */
formatsRouter.get('/formats', (_req, res) => res.json(readFormats()));

/** PUT /api/formats `{ rev, formats }` → as kept; 409 when they were changed since `rev`. */
formatsRouter.put('/formats', (req, res) => {
  const kept = writeFormats(req.body, Number(req.body?.rev));
  if (!kept) throw new ApiError('The formats were changed in another window.', { status: 409, code: 'formats_changed' });
  res.json(kept);
});

/** PUT /api/formats/cards?name=… (an end card's picture or video) → `{ id }`, for a format's card. */
formatsRouter.put('/formats/cards', express.raw({ type: () => true, limit: '101mb' }), (req, res) => {
  const id = keepCard(String(req.query.name ?? ''), Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0));
  if (!id) throw badRequest('An end card is a PNG, JPG or WebP picture, or an MP4, MOV or WebM video.');
  res.json({ id });
});

/** GET /api/formats/cards/:id → its file. */
formatsRouter.get('/formats/cards/:id', (req, res) => {
  const target = cardPath(req.params.id);
  if (!target) throw new ApiError('That end card is not on this computer any more.', { status: 404, code: 'no_card' });
  res.sendFile(target, { dotfiles: 'allow' });
});

/** POST /api/formats/understand (sayRequest) → `{ name, spec, rules, ask }`. Keeps nothing: the user looks at it and saves it. */
formatsRouter.post(
  '/formats/understand',
  asyncHandler(async (req, res) => {
    const asked = sayRequest(req.body);
    if (!asked) throw badRequest('Say how the video is edited first.');
    const { response } = await generateText({
      contents: { role: 'user', parts: [{ text: sayPrompt(asked) }] },
      generationConfig: { responseMimeType: 'application/json', temperature: 0.1 },
      effort: 'low',
      apiKey: req.get('x-gemini-key') || undefined,
    });
    res.json(readSaid(parseJsonResponse(response.text, 'Formats')));
  })
);
