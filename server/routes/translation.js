import { Router } from 'express';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { ApiError } from '../errors.js';
import { translateCueTexts, alignScriptToCuesDetailed, polishIndicText } from '../providers/gemini/translation.js';
import { translateNatural } from '../providers/gemini/naturalTranslation.js';
import { logger } from '../logger.js';
import { markPauses } from '../providers/gemini/pauseMarks.js';
import { checkScript, MAX_CHECK_LINES } from '../lib/scriptCheck.js';
import { parseSrt, serializeSrt, retextCues, assertTimingsPreserved, withoutTags } from '../lib/srt.js';

export const translationRouter = Router();

const geminiKey = (req) => req.get('x-gemini-key') || undefined;

/**
 * POST /api/translation/segments
 *
 * Translates cue text for an existing cue list. The request carries timings so
 * the response can be merged back by id, but timings are never sent to the
 * model and never modified here.
 */
translationRouter.post(
  '/translation/segments',
  asyncHandler(async (req, res) => {
    const { segments, sourceLanguage = '', targetLanguage, customPrompt = '' } = req.body || {};

    if (!Array.isArray(segments) || segments.length === 0) {
      throw new ApiError('No segments were supplied to translate.', { status: 400, code: 'no_segments' });
    }

    const cues = segments.map((segment, index) => ({
      id: String(segment.id ?? `cue-${index + 1}`),
      text: String(segment.sourceText ?? segment.text ?? segment.textSource ?? '').trim(),
      // Each cue's time sizes its translation for the dub voice (syllableTarget).
      startTime: Number(segment.startTime) || 0,
      endTime: Number(segment.endTime) || 0,
    }));

    const outcome = await translateCueTexts(cues, {
      sourceLanguage,
      targetLanguage,
      customPrompt,
      apiKey: geminiKey(req),
    });

    res.json({
      translations: cues.map((cue) => ({
        id: cue.id,
        translatedText: outcome.translations.get(cue.id) || '',
      })),
      translationModel: outcome.modelUsed,
      untranslatedCueIds: outcome.missingIds,
    });
  })
);

/**
 * POST /api/translation/srt
 *
 * Translates a complete `.srt` document. The incoming timestamps are parsed and
 * written straight back out; only the text between them changes. As in the app,
 * whole sentences are written first and cut onto the subtitles after
 * (naturalTranslation.js); this ran subtitle by subtitle until 2026-12-27.
 */
translationRouter.post(
  '/translation/srt',
  asyncHandler(async (req, res) => {
    const { srt, sourceLanguage = '', targetLanguage, customPrompt = '' } = req.body || {};

    if (!srt?.trim()) {
      throw new ApiError('No SRT content was supplied.', { status: 400, code: 'no_srt' });
    }

    const sourceCues = parseSrt(srt);
    if (sourceCues.length === 0) {
      throw new ApiError('That SRT file could not be parsed — no cues were found.', {
        status: 400,
        code: 'bad_srt',
      });
    }

    const plain = new Map(sourceCues.map((cue) => [cue.id, withoutTags(cue.text)]));
    const outcome = await translateNatural(
      sourceCues.map((cue) => ({ ...cue, text: plain.get(cue.id).text })),
      { sourceLanguage, targetLanguage, customPrompt, apiKey: geminiKey(req) }
    );

    const translatedCues = retextCues(sourceCues, outcome.translations, 'translatedText').map((cue) => ({
      ...cue,
      translatedText: cue.translatedText ? plain.get(cue.id).wrap(cue.translatedText) : cue.text,
    }));

    assertTimingsPreserved(sourceCues, translatedCues);

    res.json({
      srt: serializeSrt(translatedCues, { field: 'translatedText' }),
      cueCount: translatedCues.length,
      translationModel: outcome.modelUsed,
      untranslatedCueIds: outcome.missingIds,
    });
  })
);

/**
 * POST /api/translation/align
 *
 * Places a pasted target-language script onto the cues by meaning, word for
 * word. Streams newline-delimited JSON: `progress` events while windows of
 * cues are matched, then one `result` (or `error`) line. Closing the request
 * stops the run before its next model call.
 */
translationRouter.post(
  '/translation/align',
  asyncHandler(async (req, res) => {
    const { segments, pastedScript, targetLanguage, coverage } = req.body || {};

    if (!Array.isArray(segments) || segments.length === 0) {
      throw new ApiError('No segments were supplied to align against.', {
        status: 400,
        code: 'no_segments',
      });
    }
    if (!pastedScript?.trim()) {
      throw new ApiError('No script text was pasted.', { status: 400, code: 'no_script' });
    }

    const cues = segments.map((segment, index) => ({
      id: String(segment.id ?? `cue-${index + 1}`),
      text: String(segment.sourceText ?? segment.textSource ?? segment.text ?? '').trim(),
    }));

    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    let closed = false;
    res.on('close', () => {
      if (!res.writableEnded) closed = true;
    });
    const send = (event) => {
      if (!res.writableEnded && !closed) res.write(`${JSON.stringify(event)}\n`);
    };

    try {
      const outcome = await alignScriptToCuesDetailed(cues, {
        pastedScript,
        targetLanguage,
        coverage,
        apiKey: geminiKey(req),
        onProgress: (progress) => send({ type: 'progress', ...progress }),
        isCancelled: () => closed,
      });
      send({
        type: 'result',
        alignedCues: outcome.cues.map((cue) => ({
          id: cue.id,
          targetText: cue.text,
          fit: cue.fit,
          estimated: cue.estimated,
          flag: cue.flag,
        })),
        wordCount: outcome.wordCount,
        failedWindows: outcome.failedWindows,
        windows: outcome.windows,
        modelUsed: outcome.modelUsed,
        coverage: outcome.coverage,
        unresolved: outcome.unresolved,
        collapsed: outcome.collapsed,
        integrity: outcome.integrity,
      });
    } catch (err) {
      const error =
        err instanceof ApiError ? err : new ApiError(err?.message || 'The script could not be aligned.', { status: 500 });
      if (error.code !== 'cancelled') logger.error(`Script alignment failed: ${error.message}`);
      send({ type: 'error', ...error.toJSON().error });
    } finally {
      res.end();
    }
  })
);

/** POST /api/translation/polish — Indic spelling/matra/conjunct repair. */
translationRouter.post(
  '/translation/polish',
  asyncHandler(async (req, res) => {
    const { text, targetLanguage, context } = req.body || {};
    res.json(await polishIndicText({ text, targetLanguage, context, apiKey: geminiKey(req) }));
  })
);

/**
 * POST /api/translation/pause-marks
 *
 * Puts the original's pauses into dub lines that have no marks for them
 * (pauseMarks.js), without changing a word. Takes `cues` (`{ id, text, words,
 * line }`: the original with its word timings, and the dub line as it is now)
 * and answers `marked` (`{ id, pausedTarget }` for each cue that took its
 * marks), `missed` (ids that kept none) and `failed` (those of them the model
 * could not be asked about).
 */
translationRouter.post(
  '/translation/pause-marks',
  asyncHandler(async (req, res) => {
    const { cues, targetLanguage = '' } = req.body || {};
    if (!Array.isArray(cues) || cues.length === 0) {
      throw new ApiError('No lines were sent to mark.', { status: 400, code: 'no_segments' });
    }
    const clean = cues.map((cue, index) => ({
      id: String(cue?.id ?? `cue-${index + 1}`),
      text: String(cue?.text ?? ''),
      line: String(cue?.line ?? ''),
      words: Array.isArray(cue?.words) ? cue.words : [],
    }));
    const outcome = await markPauses(clean, { targetLanguage: String(targetLanguage || ''), apiKey: geminiKey(req) });
    res.json({
      marked: [...outcome.marked].map(([id, pausedTarget]) => ({ id, pausedTarget })),
      missed: outcome.missed,
      failed: outcome.failed,
      asked: outcome.asked,
      model: outcome.modelUsed,
    });
  })
);

/**
 * POST /api/translation/check-script
 *
 * Review's Check meaning & flow: reads one part of a dub script against its
 * original (scriptCheck.js). Takes `lines` (`{ id, text, sourceText,
 * pauseAfter, speaker?, context? }`, in order; `context` ones are only read
 * along), the two languages and `keep`, the glossary's own dub words. Answers
 * `checked` (ids really read), `findings` (`{ ids, says, problems, lines }`)
 * and `unread`. The script is never changed here.
 */
translationRouter.post(
  '/translation/check-script',
  asyncHandler(async (req, res) => {
    const { lines, language, sourceLanguage, keep } = req.body || {};
    if (!Array.isArray(lines) || lines.length === 0) throw new ApiError('There are no lines to check.', { status: 400, code: 'no_text' });
    if (lines.length > MAX_CHECK_LINES) throw new ApiError(`At most ${MAX_CHECK_LINES} lines can be checked at once.`, { status: 400, code: 'too_many_lines' });
    const name = (value) => (typeof value === 'string' ? value.slice(0, 60) : '');
    res.json(await checkScript({ lines, language: name(language), sourceLanguage: name(sourceLanguage), keep }, { apiKey: geminiKey(req) }));
  })
);
