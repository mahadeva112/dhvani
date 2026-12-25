import { Router } from 'express';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { badRequest } from '../errors.js';
import { generateText } from '../providers/textModel.js';
import { parseJsonResponse } from '../providers/gemini/client.js';
import { logger } from '../logger.js';
import { wishesBlock } from '../lib/memory.js';
import { readSay, sayPrompt, sayRequest } from '../lib/sayIt.js';

/** Video edit's Say it: an animation said in words, as the settings of a text. */
export const sayItRouter = Router();

/**
 * POST /api/say-it
 * { say, now?: the text as it is, before?: [what was said earlier], another?, aspect, playhead, length, options }
 * → { change: { …a text's settings }, note, ask }
 */
sayItRouter.post(
  '/say-it',
  asyncHandler(async (req, res) => {
    const asked = sayRequest(req.body);
    if (!asked) throw badRequest('Say what the text should do first.');
    const started = Date.now();
    const { response } = await generateText({
      contents: { role: 'user', parts: [{ text: `${wishesBlock('edit')}\n${sayPrompt(asked)}`.trim() }] },
      generationConfig: { responseMimeType: 'application/json', temperature: asked.another ? 0.9 : 0.4 },
      effort: 'low',
      apiKey: req.get('x-gemini-key') || undefined,
    });
    const answer = readSay(parseJsonResponse(response.text, 'Say it'));
    logger.info(`Say it: ${Object.keys(answer.change).length} setting(s) in ${((Date.now() - started) / 1000).toFixed(1)} s.`);
    res.json(answer);
  })
);
