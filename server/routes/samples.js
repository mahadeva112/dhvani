import { Router } from 'express';
import { ApiError } from '../errors.js';
import { addSample, chooseSample, removeSample, samplesFor } from '../lib/sampleScripts.js';

/**
 * The scripts translations are written like (sampleScripts.js), for the Sample
 * script window and the Translate card. Nothing here calls a model or costs
 * anything. Every answer is the language as it is after the call.
 */
export const samplesRouter = Router();

const languageOf = (value) => {
  const language = typeof value === 'string' ? value.trim() : '';
  if (!language || language.length > 60) throw new ApiError('No language was given.', { status: 400, code: 'missing_target_language' });
  return language;
};

/** GET /api/translation/samples?language=Hindi: `{ language, chosen, samples: [{ id, name, text, at }] }`. */
samplesRouter.get('/translation/samples', (req, res) => {
  res.json(samplesFor(languageOf(req.query.language)));
});

/** POST /api/translation/samples: keeps `text` under `name` and puts it in use. */
samplesRouter.post('/translation/samples', (req, res) => {
  const language = languageOf(req.body?.language);
  const { name, text } = req.body;
  addSample(language, { name: typeof name === 'string' ? name : '', text: typeof text === 'string' ? text : '' });
  res.json(samplesFor(language));
});

/** POST /api/translation/samples/use: `id` is the one in use from now on; null for none. */
samplesRouter.post('/translation/samples/use', (req, res) => {
  const language = languageOf(req.body?.language);
  const id = typeof req.body.id === 'string' ? req.body.id : null;
  if (!chooseSample(language, id)) throw new ApiError('That sample is not there any more.', { status: 404, code: 'sample_gone' });
  res.json(samplesFor(language));
});

/** POST /api/translation/samples/remove: takes one out (`id`). */
samplesRouter.post('/translation/samples/remove', (req, res) => {
  const language = languageOf(req.body?.language);
  removeSample(language, String(req.body.id ?? ''));
  res.json(samplesFor(language));
});
