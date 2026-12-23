import { Router } from 'express';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { ApiError } from '../errors.js';
import { continueThreeStep, NOTE_LISTS, TEAM_PROMPTS } from '../providers/gemini/threeStepTranslation.js';
import { teamPromptIn } from '../providers/gemini/threeStepExamples.js';
import { activeTextBackend } from '../providers/textModel.js';
import { listGatewayModels } from '../providers/llmGateway/client.js';
import { translationSetup } from '../env.js';

export const threeStepRouter = Router();

/**
 * POST /api/translation/three-step/continue
 *
 * One part of a 3-Step Script translation run again from a step, after the
 * user edited the step before it in the Steps window. Body: `cues` (that
 * part's cues), `targetLanguage`, `from` (2, 3, or 4 = only place the
 * script), `step1` / `step2` / `step3` (the texts so far), `gapAfter`,
 * `talkRate`, `languageNotes`, `stepModels`, `prompts` (the user's own
 * prompts, Prompts tab; an empty step uses the team's). Answers `{ translations: { cueId: line },
 * steps: { cueIds, step1, step2, step3 }, modelUsed, doubts }`. Nothing is
 * applied here: the app puts the lines in, so Undo takes them out.
 */
threeStepRouter.post(
  '/translation/three-step/continue',
  asyncHandler(async (req, res) => {
    const { cues, targetLanguage, from, step1, step2, step3, stepModelsUsed = null, gapAfter = 0, talkRate, languageNotes = null, stepModels = null, prompts = null } = req.body || {};
    if (!Array.isArray(cues) || !cues.length) throw new ApiError('No lines were sent.', { status: 400, code: 'no_cues' });
    if (!targetLanguage) throw new ApiError('No target language was given.', { status: 400, code: 'missing_target_language' });
    const result = await continueThreeStep(
      cues.map((cue, index) => ({
        id: String(cue.id ?? `cue-${index + 1}`),
        startTime: Number(cue.startTime) || 0,
        endTime: Number(cue.endTime) || 0,
        speaker: cue.speaker || 'Speaker',
        text: String(cue.text ?? cue.textSource ?? '').trim(),
      })),
      {
        targetLanguage,
        from,
        step1,
        step2,
        step3,
        stepModelsUsed,
        stepModels,
        gapAfter: Number(gapAfter) || 0,
        average: Number(talkRate) || undefined,
        languageNotes,
        prompts,
        apiKey: req.get('x-gemini-key') || undefined,
      }
    );
    res.json(result);
  })
);

/** Gateway models that cannot write a script (pictures, video, speech, robots, embeddings). */
const NOT_FOR_TEXT = /(banana|imagen|image|veo|video|tts|audio|speech|embed|robotics|computer-use|omni|live|whisper|dall|sora)/i;

/**
 * GET /api/translation/three-step/models
 *
 * The models a step of 3-Step Script can use: `defaults` (the app's own
 * translation models, used when a step has no pick) and `available` (what the
 * gateway lists, text models only; empty when translation goes straight to
 * Google or Vertex, where only the defaults apply).
 */
threeStepRouter.get(
  '/translation/three-step/models',
  asyncHandler(async (_req, res) => {
    const defaults = translationSetup().models || [];
    let available = [];
    if (activeTextBackend() === 'gateway') {
      try {
        available = (await listGatewayModels()).filter((name) => !NOT_FOR_TEXT.test(name));
      } catch {
        available = [];
      }
    }
    res.json({ backend: activeTextBackend(), defaults, available });
  })
);

/**
 * GET /api/translation/three-step/prompts?targetLanguage=Hindi
 *
 * The team's three prompts as the app ships them (`step1`, `step2`, `step3`),
 * their examples in the dub language asked for (as the team wrote them, in
 * Telugu, when none is named or it has no examples),
 * and the LANGUAGE NOTES headings the app writes notes under (`noteHeadings`),
 * so the Prompts tab can show them, go back to them and warn when an edit
 * takes out a line the app needs.
 */
threeStepRouter.get(
  '/translation/three-step/prompts',
  asyncHandler(async (req, res) => {
    const language = String(req.query.targetLanguage || '');
    const inLanguage = Object.fromEntries(Object.entries(TEAM_PROMPTS).map(([step, prompt]) => [step, teamPromptIn(prompt, step, language)]));
    res.json({ ...inLanguage, noteHeadings: NOTE_LISTS });
  })
);
