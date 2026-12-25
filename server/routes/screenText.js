import { Router } from 'express';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { badRequest } from '../errors.js';
import { generateText } from '../providers/textModel.js';
import { parseJsonResponse } from '../providers/gemini/client.js';
import { wishesBlock } from '../lib/memory.js';
import { readScreenText, readScreenTranslations, screenSpotPrompt, screenTextPrompt, screenTranslatePrompt } from '../lib/screenText.js';

/** Video edit's Screen page: read the text in a sheet of frames, and translate found texts when asked. */
export const screenTextRouter = Router();

const apiKey = (req) => req.get('x-gemini-key') || undefined;
const int = (v, lo, hi) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= lo && n <= hi ? n : null;
};

/** POST /api/screen-text/read  { image: base64 JPEG, cols, rows, count, spot? } → { frames: [[{ text, kind, box }]] }. `spot`: one spot the user drew round (1 × 1). */
screenTextRouter.post(
  '/screen-text/read',
  asyncHandler(async (req, res) => {
    const { image } = req.body || {};
    const cols = int(req.body?.cols, 1, 8);
    const rows = int(req.body?.rows, 1, 8);
    const count = int(req.body?.count, 1, 64);
    if (typeof image !== 'string' || image.length < 100 || !cols || !rows || !count || count > cols * rows) throw badRequest('Send a sheet of frames to read.');
    const spot = req.body?.spot === true && cols === 1 && rows === 1 && count === 1;
    const { response } = await generateText({
      contents: { role: 'user', parts: [{ inlineData: { data: image, mimeType: 'image/jpeg' } }, { text: spot ? screenSpotPrompt() : screenTextPrompt(cols, rows, count) }] },
      generationConfig: { responseMimeType: 'application/json', temperature: 0 },
      effort: 'low',
      apiKey: apiKey(req),
    });
    res.json({ frames: readScreenText(parseJsonResponse(response.text, 'Reading screen text'), { cols, rows, count }) });
  })
);

/** POST /api/screen-text/translate  { texts: string[], language } → { texts: string[] }. Only ever on the user's Translate. */
screenTextRouter.post(
  '/screen-text/translate',
  asyncHandler(async (req, res) => {
    const texts = Array.isArray(req.body?.texts) ? req.body.texts.filter((t) => typeof t === 'string').slice(0, 200) : [];
    const language = typeof req.body?.language === 'string' && req.body.language.trim() ? req.body.language.trim().slice(0, 40) : '';
    if (!texts.length || !language) throw badRequest('Send the texts and the language to translate them into.');
    const { response } = await generateText({
      contents: { role: 'user', parts: [{ text: `${wishesBlock('tr', language)}\n${screenTranslatePrompt(texts, language)}`.trim() }] },
      generationConfig: { responseMimeType: 'application/json', temperature: 0.2 },
      // Short titles: little thinking (without this one text took over half a minute).
      effort: 'low',
      apiKey: apiKey(req),
    });
    res.json({ texts: readScreenTranslations(parseJsonResponse(response.text, 'Translating screen text'), texts.length) });
  })
);
