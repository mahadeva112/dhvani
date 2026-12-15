import { Router } from 'express';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { badRequest } from '../errors.js';
import { generateText } from '../providers/textModel.js';
import { parseJsonResponse } from '../providers/gemini/client.js';
import { imageMime } from '../providers/mediaGateway.js';
import { logger } from '../logger.js';
import { MAX_SHOTS, readRegenShots, regenReadPrompt, regenShots } from '../lib/regenerate.js';

/** Video edit's Regenerate in the dub language: what each shot of a clip shows, and its words in that language. */
export const regenerateRouter = Router();

const apiKey = (req) => req.get('x-gemini-key') || undefined;
const MAX_FRAME_BYTES = 1.5 * 1024 * 1024;

/**
 * POST /api/regenerate/read
 * { language, aspect?, note?, shots: [{ start, end, first: base64 JPEG, last: base64 JPEG }] }
 * → { shots: [{ description, motion, texts: [{ text, translation, box, color, background }] }] }
 */
regenerateRouter.post(
  '/regenerate/read',
  asyncHandler(async (req, res) => {
    const given = Array.isArray(req.body?.shots) ? req.body.shots.slice(0, MAX_SHOTS) : [];
    const shots = regenShots(given);
    if (!shots.length || shots.length !== given.length) throw badRequest('Send the clip’s shots, each with its first and last frame.');
    const language = typeof req.body?.language === 'string' ? req.body.language.trim().slice(0, 40) : '';
    if (!language) throw badRequest('Say which language to make the clip in.');
    const aspect = typeof req.body?.aspect === 'string' && /^\d{1,2}:\d{1,2}$/.test(req.body.aspect) ? req.body.aspect : '16:9';
    const note = typeof req.body?.note === 'string' ? req.body.note.replace(/\s+/g, ' ').trim().slice(0, 500) : '';
    const parts = given.flatMap((s) =>
      [s?.first, s?.last].map((image) => {
        const bytes = typeof image === 'string' ? Buffer.from(image, 'base64') : Buffer.alloc(0);
        const mimeType = imageMime(bytes);
        if (!mimeType || bytes.length > MAX_FRAME_BYTES) throw badRequest('Each shot needs its first and last frame as a JPEG, PNG or WebP picture up to 1.5 MB.');
        return { inlineData: { data: image, mimeType } };
      })
    );
    const started = Date.now();
    const { response } = await generateText({
      contents: { role: 'user', parts: [...parts, { text: regenReadPrompt({ count: shots.length, language, aspect, note }) }] },
      generationConfig: { responseMimeType: 'application/json', temperature: 0.2 },
      effort: 'low',
      apiKey: apiKey(req),
    });
    const read = readRegenShots(parseJsonResponse(response.text, 'Reading the clip'), shots.length);
    logger.info(`Regenerate: read ${shots.length} shot(s) in ${((Date.now() - started) / 1000).toFixed(1)} s.`);
    res.json({ shots: read });
  })
);
