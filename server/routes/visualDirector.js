import { Router } from 'express';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { badRequest } from '../errors.js';
import { generateText } from '../providers/textModel.js';
import { parseJsonResponse } from '../providers/gemini/client.js';
import { imageMime } from '../providers/mediaGateway.js';
import { logger } from '../logger.js';
import { wishesBlock } from '../lib/memory.js';
import {
  DENSITIES,
  describeRefsPrompt,
  planLines,
  planRefs,
  readRefNotes,
  readTitles,
  readVisualPlan,
  visualPlanPrompt,
} from '../lib/visualDirector.js';

/** Video edit's Visual Director: spots for pictures from what is said, and the reference board's notes. */
export const visualDirectorRouter = Router();

const apiKey = (req) => req.get('x-gemini-key') || undefined;
const MAX_REF_BYTES = 4 * 1024 * 1024;

/**
 * POST /api/visual-director/plan
 * { lines: [{ start, end, text }], language?, density?, aspect?, bible?, refs?: [{ id, role, note }], limit? }
 * want?: { pictures?, titles?, motion? } (each on unless false)
 * → { spots: [{ start, end, kind, placement, prompt, reason, ref?, motion? }], titles: [{ line, start, end, text, anim, out, reason }] }
 */
visualDirectorRouter.post(
  '/visual-director/plan',
  asyncHandler(async (req, res) => {
    const lines = planLines(req.body?.lines);
    if (!lines.length) throw badRequest('There is nothing said on the timeline to plan pictures for: add captions or a dub first.');
    const refs = planRefs(req.body?.refs);
    const density = DENSITIES.includes(req.body?.density) ? req.body.density : 'medium';
    const aspect = typeof req.body?.aspect === 'string' && /^\d{1,2}:\d{1,2}$/.test(req.body.aspect) ? req.body.aspect : '16:9';
    const language = typeof req.body?.language === 'string' ? req.body.language.trim().slice(0, 40) : '';
    const bible = typeof req.body?.bible === 'string' ? req.body.bible.trim().slice(0, 800) : '';
    const limit = Number(req.body?.limit);
    const want = { pictures: req.body?.want?.pictures !== false, titles: req.body?.want?.titles !== false, motion: req.body?.want?.motion !== false };
    if (!want.pictures && !want.titles) throw badRequest('Pick pictures, titles or both to suggest.');
    const started = Date.now();
    const { response } = await generateText({
      contents: { role: 'user', parts: [{ text: `${wishesBlock('edit', language)}\n${visualPlanPrompt({ lines, language, density, aspect, bible, refs, want })}`.trim() }] },
      generationConfig: { responseMimeType: 'application/json', temperature: 0.4 },
      apiKey: apiKey(req),
    });
    const answer = parseJsonResponse(response.text, 'Planning visuals');
    const until = Number.isFinite(limit) && limit > 0 ? limit : Infinity;
    const spots = want.pictures ? readVisualPlan(answer, { lines, refs, limit: until }) : [];
    const titles = want.titles ? readTitles(answer, { lines, limit: until }) : [];
    logger.info(`Visual Director: ${spots.length} spot(s), ${titles.length} title(s) for ${lines.length} line(s) in ${((Date.now() - started) / 1000).toFixed(1)} s.`);
    res.json({ spots, titles });
  })
);

/**
 * POST /api/visual-director/describe
 * { refs: [{ id, role, image: base64 PNG/JPEG/WebP }] } → { refs: [{ id, note }], bible, palette }
 */
visualDirectorRouter.post(
  '/visual-director/describe',
  asyncHandler(async (req, res) => {
    const given = Array.isArray(req.body?.refs) ? req.body.refs.slice(0, 12) : [];
    const refs = planRefs(given);
    if (!refs.length || refs.length !== given.length) throw badRequest('Send at least one reference picture with an id.');
    const parts = given.map((r) => {
      const bytes = typeof r?.image === 'string' ? Buffer.from(r.image, 'base64') : Buffer.alloc(0);
      const mimeType = imageMime(bytes);
      if (!mimeType || bytes.length > MAX_REF_BYTES) throw badRequest('Use PNG, JPEG, or WebP reference pictures up to 4 MB each.');
      return { inlineData: { data: r.image, mimeType } };
    });
    const { response } = await generateText({
      contents: { role: 'user', parts: [...parts, { text: describeRefsPrompt(refs) }] },
      generationConfig: { responseMimeType: 'application/json', temperature: 0.2 },
      effort: 'low',
      apiKey: apiKey(req),
    });
    res.json(readRefNotes(parseJsonResponse(response.text, 'Reading reference pictures'), refs));
  })
);
