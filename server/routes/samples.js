import { Router } from 'express';
import { ApiError } from '../errors.js';
import { addSample, chooseSample, removeSample, samplesFor } from '../lib/sampleScripts.js';
import { bookOf } from './learned.js';

/**
 * The scripts translations are written like (sampleScripts.js), for the Sample
 * script window and the Translate card. Nothing here calls a model or costs
 * anything. Every answer is the language as it is after the call. With `book`,
 * the id of an own translation style, it is about that style's samples.
 */
export const samplesRouter = Router();

const languageOf = (value) => {
  const language = typeof value === 'string' ? value.trim() : '';
  if (!language || language.length > 60) throw new ApiError('No language was given.', { status: 400, code: 'missing_target_language' });
  return language;
};

const shown = (language, book) => ({ ...samplesFor(book), language, book });

/** GET /api/translation/samples?language=Hindi: `{ language, chosen, samples: [{ id, name, text, at }] }`. */
samplesRouter.get('/translation/samples', (req, res) => {
  const language = languageOf(req.query.language);
  res.json(shown(language, bookOf(language, req.query.book)));
});

/** POST /api/translation/samples: keeps `text` under `name` and puts it in use. */
samplesRouter.post('/translation/samples', (req, res) => {
  const language = languageOf(req.body?.language);
  const book = bookOf(language, req.body.book);
  const { name, text } = req.body;
  addSample(language, { name: typeof name === 'string' ? name : '', text: typeof text === 'string' ? text : '', book });
  res.json(shown(language, book));
});

/** POST /api/translation/samples/use: `id` is the one in use from now on; null for none. */
samplesRouter.post('/translation/samples/use', (req, res) => {
  const language = languageOf(req.body?.language);
  const book = bookOf(language, req.body.book);
  const id = typeof req.body.id === 'string' ? req.body.id : null;
  if (!chooseSample(book, id)) throw new ApiError('That sample is not there any more.', { status: 404, code: 'sample_gone' });
  res.json(shown(language, book));
});

/** POST /api/translation/samples/remove: takes one out (`id`). */
samplesRouter.post('/translation/samples/remove', (req, res) => {
  const language = languageOf(req.body?.language);
  const book = bookOf(language, req.body.book);
  removeSample(book, String(req.body.id ?? ''));
  res.json(shown(language, book));
});
