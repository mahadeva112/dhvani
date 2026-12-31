import { Router } from 'express';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { upload, cleanupUploads } from '../middleware/upload.js';
import { assertSupportedMedia, cleanupFiles } from '../lib/media.js';
import { borrowOriginal } from '../lib/originals.js';
import { runSubtitlePipeline } from '../lib/pipeline.js';
import { ApiError } from '../errors.js';
import { logger } from '../logger.js';
import { alsoPeople } from '../lib/memory.js';
import {
  startTranslationJob,
  updateTranslationJob,
  finishTranslationJob,
  getTranslationJob,
  cancelTranslationJob,
  isTranslationCancelled,
  translationFingerprint,
  saveCheckpoint,
  loadCheckpoint,
  pruneCheckpoints,
} from '../lib/translationJobs.js';
import { sampleKey } from '../lib/sampleScripts.js';

export const pipelineRouter = Router();

const parseJsonField = (value, fallback) => {
  if (!value) return fallback;
  try {
    return typeof value === 'string' ? JSON.parse(value) : value;
  } catch {
    return fallback;
  }
};

const keys = (req) => ({
  elevenLabsKey: req.get('x-elevenlabs-key') || undefined,
  geminiKey: req.get('x-gemini-key') || undefined,
});

/**
 * POST /api/pipeline/subtitles
 *
 * Runs the full workflow and streams newline-delimited JSON so the UI can show
 * real stage-by-stage progress on a long file instead of a spinner. The final
 * line is `{"type":"result",...}` or `{"type":"error",...}`.
 *
 * A streaming response cannot change its status code after the first byte, so
 * errors are reported inside the stream and the client checks the last event.
 */
pipelineRouter.post(
  '/pipeline/subtitles',
  cleanupUploads,
  upload.single('file'),
  asyncHandler(async (req, res) => {
    // `originalId` (no file): a video whose sound this server already keeps as the project's
    // original, so a big video is not uploaded again; it is transcribed as before, from that sound.
    let file = req.file;
    if (!file && req.body?.originalId) {
      const lent = await borrowOriginal(String(req.body.originalId));
      res.on('close', () => void cleanupFiles(lent.path));
      file = {
        path: lent.path,
        size: lent.size,
        originalname: String(req.body.fileName || 'original.mp4'),
        mimetype: String(req.body.fileType || 'video/mp4'),
      };
    }
    assertSupportedMedia(file);

    const {
      sourceLanguage = '',
      targetLanguage = '',
      customPrompt = '',
      translate = 'true',
      diarize = 'false',
      numSpeakers = '',
      diarizationThreshold = '',
    } = req.body || {};

    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const send = (event) => {
      if (!res.writableEnded) res.write(`${JSON.stringify(event)}\n`);
    };

    send({ type: 'progress', stage: 'queued', progress: 0.01, message: 'Upload received.' });

    // The app cancels a transcription by closing this request: everything after it stops.
    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableFinished) controller.abort();
    });

    try {
      const result = await runSubtitlePipeline(file, {
        sourceLanguage,
        targetLanguage,
        customPrompt,
        translate: translate !== 'false',
        diarize: diarize === 'true',
        numSpeakers: Number(numSpeakers) || undefined,
        diarizationThreshold: Number(diarizationThreshold) || undefined,
        cueOptions: parseJsonField(req.body?.cueOptions, {}),
        ...keys(req),
        onProgress: (event) => send({ type: 'progress', ...event }),
        signal: controller.signal,
      });

      send({ type: 'result', ...result });
    } catch (err) {
      if (controller.signal.aborted) {
        logger.info(`Transcription of "${file.originalname}" cancelled.`);
        return;
      }
      const error =
        err instanceof ApiError
          ? err
          : new ApiError(err?.message || 'The subtitle pipeline failed.', { status: 500 });
      logger.error(`Pipeline failed: ${error.message}`);
      send({ type: 'error', ...error.toJSON().error });
    } finally {
      res.end();
    }
  })
);

/**
 * POST /api/pipeline/retranslate
 *
 * Re-runs translation over cues that were already transcribed, so a failed or
 * unsatisfying translation never costs another transcription. Timestamps come
 * from the caller's existing cues and are returned unchanged. `voiceRate`,
 * the dub voice's speaking rate in syllables a second, sizes each cue for it;
 * `speakerRates` does the same for the speakers who have a voice of their own.
 * `speakerGenders` (`{ name: 'woman' | 'man' }`) says who speaks each cue, so
 * a speaker's words about themself agree with them. `savedTerms` (`{ terms,
 * brief }`, from the project's last translation into this language with this
 * style) keeps the same words and skips the glossary call; the result sends
 * the term list back, and `doubts`: lines a meaning check still doubts.
 * `natural` with `pausesAfter` is Flow: the pauses are placed after the
 * sentences are written, and `leftOut` names the cues that kept none.
 */
pipelineRouter.post(
  '/pipeline/retranslate',
  asyncHandler(async (req, res) => {
    const { cues, sourceLanguage = '', targetLanguage, customPrompt = '', voiceRate = null, speakerRates = null, speakerGenders = null, fast = false, natural = false, pausesAfter = false, threeStep = false, languageNotes = null, stepModels = null, threeStepPrompts = null, jobId, savedTerms = null, partial = false } = req.body || {};

    if (!Array.isArray(cues) || cues.length === 0) {
      throw new ApiError('No cues were supplied to translate.', { status: 400, code: 'no_cues' });
    }
    if (!targetLanguage) {
      throw new ApiError('No target language was selected.', {
        status: 400,
        code: 'missing_target_language',
      });
    }

    const { translateNatural } = await import('../providers/gemini/naturalTranslation.js');
    const quick = natural !== true && fast === true;
    // 3-Step Script: the team's own three prompts (threeStepTranslation.js), apart from the other three modes.
    const scripted = threeStep === true && natural !== true && fast !== true;
    const full = natural !== true && !quick && !scripted;
    // Flow: Natural with the pauses placed only once the sentence is finished (pausePlaces.js).
    const flow = natural === true && pausesAfter === true;
    const { generateText } = await import('../providers/textModel.js');
    const { serializeSrt, retextCues, assertTimingsPreserved } = await import('../lib/srt.js');

    const sourceCues = cues.map((cue, index) => ({
      id: String(cue.id ?? `cue-${index + 1}`),
      index: index + 1,
      startTime: Number(cue.startTime) || 0,
      endTime: Number(cue.endTime) || 0,
      speaker: cue.speaker || 'Speaker',
      text: String(cue.text ?? cue.textSource ?? '').trim(),
      words: Array.isArray(cue.words) ? cue.words : [],
    }));
    alsoPeople([...sourceCues.map((cue) => cue.speaker), ...(Array.isArray(req.body.people) ? req.body.people : [])]);
    const previousById = quick
      ? new Map(sourceCues.map((cue, index) => [cue.id, cues[index]]))
      : new Map();

    // Streams like /pipeline/subtitles so the UI can show real batch progress.
    // Validation above still fails fast with a normal JSON error status.
    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    // With a jobId the translation outlives this request: a dropped connection
    // no longer loses it, and GET /pipeline/retranslate/:jobId hands it over.
    const job = startTranslationJob(jobId);

    const send = (event) => {
      if (job && event.type === 'progress') updateTranslationJob(jobId, event);
      if (!res.writableEnded && !res.destroyed) res.write(`${JSON.stringify(event)}
`);
    };

    const cueCount = sourceCues.filter((cue) => cue.text).length;
    send({ type: 'progress', stage: 'translating', batch: 0, batchCount: 0, cueCount, message: 'Preparing the cues...' });

    // The same translation sent again under the same id, after a backend
    // restart, carries on from the batches it had finished.
    // The script it is written like (sampleScripts.js): another one is another translation.
    const sample = sampleKey(targetLanguage);
    const fingerprint = job
      ? translationFingerprint({ cues: sourceCues.map(({ id, text, startTime, endTime, speaker }) => ({ id, text, startTime, endTime, speaker })), sourceLanguage, targetLanguage, customPrompt, ...(sample && { sample }), voiceRate, speakerRates, ...(speakerGenders && { speakerGenders }), fast: fast === true, ...(natural === true && { natural: true }), ...(flow && { pausesAfter: true }), ...(full && { sentenceFirst: 2 }), priority: 'both', ...(partial === true && { partial: true }), ...(scripted && { threeStep: 1, ...(threeStepPrompts && { threeStepPrompts }), ...(languageNotes && { languageNotes }), ...(stepModels && { stepModels }) }) })
      : null;
    if (job) pruneCheckpoints();
    // All three write whole sentences first (naturalTranslation.js). Full
    // (neither flag) checks the most and keeps a checkpoint of its sentences,
    // so it carries on after a restart; Natural and Fast start over.
    const resumeFrom = job && full ? loadCheckpoint(jobId, fingerprint) : null;
    if (resumeFrom) {
      const kept = Object.keys(resumeFrom.translations || {}).length;
      logger.info(`Resuming translation ${jobId}: ${kept} sentence(s) were done before the restart.`);
    }

    try {
      // Whole sentences first, cut onto the cues after (naturalTranslation.js).
      // Full ran cue by cue until 2026-11-23 (translateCueTexts), which kept the
      // English order and bookish words; it now writes like Natural, checked
      // at the app's full effort (`thorough`).
      const generate = job
        ? (request) => {
            if (isTranslationCancelled(jobId)) throw cancelledError();
            return generateText(request);
          }
        : undefined;
      const outcome = scripted
        ? await (await import('../providers/gemini/threeStepTranslation.js')).translateThreeStep(sourceCues, {
            targetLanguage,
            languageNotes,
            stepModels,
            prompts: threeStepPrompts,
            apiKey: req.get('x-gemini-key') || undefined,
            onProgress: (event) => send({ type: 'progress', cueCount, ...event }),
            ...(generate && { generate }),
          })
        : await translateNatural(sourceCues, {
        sourceLanguage,
        targetLanguage,
        customPrompt,
        voiceRate,
        speakerRates,
        // Who is a woman and who a man, as the user set it in the Cast (speakerGender.js).
        speakerGenders,
        savedTerms,
        partial: partial === true,
        quick,
        pausesAfter: flow,
        // Full translate: glossary, review and fix at full effort, bookish words outside the lists found too.
        thorough: full,
        apiKey: req.get('x-gemini-key') || undefined,
        onProgress: (event) => send({ type: 'progress', cueCount, ...event }),
        resumeFrom,
        onBatchDone: job ? (progress) => saveCheckpoint(jobId, fingerprint, progress) : undefined,
        // Stopped by the user (DELETE below): no further call goes to the model.
        generate: job
          ? (request) => {
              if (isTranslationCancelled(jobId)) throw cancelledError();
              return generateText(request);
            }
          : undefined,
      });
      if (job && isTranslationCancelled(jobId)) throw cancelledError();

      // `pausedText` is the line as the voice says it, with the speaker's pauses kept (translationPauses.js).
      const translatedCues = retextCues(sourceCues, outcome.translations, 'translatedText').map((cue) => {
        const previous = cue.translatedText ? null : previousById.get(cue.id);
        const previousText = typeof previous?.translatedText === 'string' ? previous.translatedText.trim() : '';
        const pausedText = outcome.pausedTexts?.get(cue.id) || (previousText && typeof previous?.pausedText === 'string' ? previous.pausedText : '');
        return {
          ...cue,
          translatedText: cue.translatedText || previousText || cue.text,
          ...(pausedText && { pausedText }),
        };
      });

      assertTimingsPreserved(sourceCues, translatedCues);

      const result = {
        type: 'result',
        cues: translatedCues,
        translatedSrt: serializeSrt(translatedCues, { field: 'translatedText' }),
        originalSrt: serializeSrt(sourceCues, { field: 'text' }),
        translationModel: outcome.modelUsed,
        untranslatedCueIds: outcome.missingIds,
        targetLanguage,
        ...((outcome.terms?.length || outcome.brief) && { terms: { terms: outcome.terms || [], brief: outcome.brief || null, ...(sample && { sample }) } }),
        doubts: outcome.doubts || [],
        ...(outcome.leftOut?.length && { leftOut: outcome.leftOut }),
        // 3-Step Script: each part's Step 1, 2 and 3, for the Steps window.
        ...(scripted && { threeStep: { steps: outcome.steps || [], talkRate: outcome.talkRate ?? null } }),
      };
      if (job) finishTranslationJob(jobId, { result });
      send(result);
    } catch (err) {
      const error =
        err instanceof ApiError
          ? err
          : new ApiError(err?.message || 'The translation failed.', { status: 500 });
      logger.error(`Retranslation failed: ${error.message}`);
      if (job) finishTranslationJob(jobId, { error: error.toJSON().error });
      send({ type: 'error', ...error.toJSON().error });
    } finally {
      res.end();
    }
  })
);

/** The error a translation stopped by the user ends with. */
const cancelledError = () => new ApiError('The translation was stopped.', { status: 499, code: 'translation_cancelled' });

/**
 * DELETE /api/pipeline/retranslate/:jobId
 *
 * Stops a running translation: the batch the model is writing finishes, no
 * other is sent, and the job ends as cancelled. Nothing is applied anywhere.
 */
pipelineRouter.delete('/pipeline/retranslate/:jobId', (req, res) => {
  res.json({ stopped: cancelTranslationJob(req.params.jobId) });
});

/**
 * GET /api/pipeline/retranslate/:jobId
 *
 * Where a translation started with a jobId has got: `running` with its last
 * progress, `done` with the same result the stream would have ended on, or
 * `failed` with its error. 404 means this backend never ran it (it restarted).
 */
pipelineRouter.get('/pipeline/retranslate/:jobId', (req, res) => {
  const job = getTranslationJob(req.params.jobId);
  if (!job) {
    throw new ApiError('This backend has no translation with that id - it may have restarted.', {
      status: 404,
      code: 'job_not_found',
    });
  }
  res.json(job);
});
