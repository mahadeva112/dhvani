import { Router } from 'express';
import { badRequest } from '../errors.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { generateText } from '../providers/textModel.js';
import { fetchModels, modelFile, modelState, removeModels, stopModels } from '../lib/aiModels.js';

export const aiModelsRouter = Router();

/** Only the app itself asks for these: a page of another site cannot send JSON here without being asked who it is first, which it does not pass. */
const fromApp = (req) => {
  if (!req.is('application/json')) throw badRequest('Send this as JSON.');
};

/** GET /api/ai-models/:set : what it needs, how much is here, whether it is coming. */
aiModelsRouter.get('/ai-models/:set', asyncHandler(async (req, res) => res.json(await modelState(req.params.set))));

/** POST /api/ai-models/:set : the user pressed its button; it comes by itself from here. */
aiModelsRouter.post(
  '/ai-models/:set',
  asyncHandler(async (req, res) => {
    fromApp(req);
    void fetchModels(req.params.set);
    res.json(await modelState(req.params.set));
  })
);

/** POST /api/ai-models/:set/stop : stops the download. */
aiModelsRouter.post(
  '/ai-models/:set/stop',
  asyncHandler(async (req, res) => {
    fromApp(req);
    await stopModels(req.params.set);
    res.json(await modelState(req.params.set));
  })
);

/** DELETE /api/ai-models/:set : off the disk. */
aiModelsRouter.delete(
  '/ai-models/:set',
  asyncHandler(async (req, res) => {
    await removeModels(req.params.set);
    res.json(await modelState(req.params.set));
  })
);

/**
 * POST /api/ai-models/find/words { query } -> { english }: what is looked for,
 * in the only language the model knows. Asked for when the user has typed it
 * in another one and pressed Enter; the text model of the app's settings answers.
 */
aiModelsRouter.post(
  '/ai-models/find/words',
  asyncHandler(async (req, res) => {
    const query = String(req.body?.query ?? '').trim().slice(0, 200);
    if (!query) throw badRequest('Say what to look for.');
    const { response } = await generateText({
      contents: { role: 'user', parts: [{ text: `Somebody looks for a moment in a video by what is seen in it. Say what they look for in plain English, as a photo's caption of a few words, and nothing else: no quotes, no explanation.\n\n${query}` }] },
      generationConfig: { temperature: 0 },
      effort: 'low',
      apiKey: req.get('x-gemini-key') || undefined,
    });
    res.json({ english: String(response.text ?? '').trim().split('\n')[0].replace(/^["'\s]+|["'.\s]+$/g, '').slice(0, 200) });
  })
);

/** GET /api/ai-models/:set/:file : one file of it, for the page to run. */
aiModelsRouter.get(
  '/ai-models/:set/:file',
  asyncHandler(async (req, res) => {
    const file = await modelFile(req.params.set, req.params.file);
    res.sendFile(file, { headers: { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'private, max-age=0, must-revalidate' }, dotfiles: 'allow' });
  })
);
