import { Router } from 'express';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { ApiError } from '../errors.js';
import { learnPairs, learnedCount, learnedFrom, learnedProjects, readBook, removeBook, writeBook } from '../lib/learnedLines.js';
import { addStyle, changeStyle, checkStyleText, chooseStyle, cleanRules, composeStyle, isStyleId, removeStyle, styleById, stylesFor } from '../lib/ownStyles.js';
import { addSample, readSamples, removeSamples, sampleOf, writeSamples } from '../lib/sampleScripts.js';
import { readRules, rulesMaterial, rulesPrompt } from '../lib/styleRules.js';
import { parseJsonResponse } from '../providers/gemini/client.js';
import { generateText } from '../providers/textModel.js';
import { learnedShown, scriptPairs } from './learned.js';

/**
 * The user's own translation styles (ownStyles.js), for the Translation style
 * window. Only /rules asks a model; the rest costs nothing. Every answer is
 * the language as it is after the call.
 */
export const stylesRouter = Router();

const languageOf = (value) => {
  const language = typeof value === 'string' ? value.trim() : '';
  // A style's id is no language: its sentences are kept under it in the same files.
  if (!language || language.length > 60 || isStyleId(language)) throw new ApiError('No language was given.', { status: 400, code: 'missing_target_language' });
  return language;
};
const styleOf = (language, id) => {
  const style = styleById(language, String(id ?? ''));
  if (!style) throw new ApiError('That style is not there any more.', { status: 404, code: 'style_gone' });
  return style;
};
const list = (value) => (Array.isArray(value) ? value : []);
const string = (value) => (typeof value === 'string' ? value : '');

/** `waiting`: words the user keeps changing, offered and not answered yet. */
const counted = (language, book = language) => ({ ...learnedCount(book), sample: sampleOf(book)?.name ?? null, waiting: learnedShown(language, book).proposals.length });
const shown = (language) => {
  const { chosen, styles } = stylesFor(language);
  return {
    language,
    chosen,
    styles: styles.map((style) => ({ ...style, composed: composeStyle(language, style), ...counted(language, style.id), corrected: learnedFrom(style.id).filter((p) => p.was).length })),
    /** What the styles that come with the app use in this language, and which projects taught it. */
    common: { ...counted(language), projects: learnedProjects(language) },
  };
};

/** A style whole, as a file. One taken out keeps more, to be put back as it was: every sample it had, and the words answered "No". */
const whole = (language, style) => {
  const { pairs, words, off } = readBook(style.id);
  const sample = sampleOf(style.id);
  return { language, ...style, sentences: pairs, words, off, sample: sample && { name: sample.name, text: sample.text } };
};

const takeOut = (language, id) => {
  removeStyle(language, id);
  removeBook(id);
  removeSamples(id);
};

/** GET /api/translation/styles?language=Hindi */
stylesRouter.get('/translation/styles', (req, res) => {
  res.json(shown(languageOf(req.query.language)));
});

/**
 * POST /api/translation/styles/make: a new style from the user's scripts.
 * `scripts` are `{ project, cues, written, all }` as POST /translation/learned
 * takes one, `learned` names projects whose sentences the language has
 * already, `sample` is the script new ones are written like (`{ name, text }`).
 * Answers `made`, the new style's id. Its rules are read by /rules after.
 */
stylesRouter.post('/translation/styles/make', (req, res) => {
  const language = languageOf(req.body?.language);
  const scripts = list(req.body.scripts).slice(0, 20);
  const learned = list(req.body.learned).filter((p) => typeof p === 'string');
  const copied = learned.length ? learnedFrom(language, learned) : [];
  const taught = scripts.map((script) => ({ project: string(script?.project), pairs: scriptPairs(script) })).filter(({ pairs }) => pairs.length);
  const name = string(req.body.name);
  const sample = req.body.sample?.text ? { name: string(req.body.sample.name), text: string(req.body.sample.text) } : copied.length ? { name: learned[0], text: copied.map((p) => p.line).join('\n') } : null;
  if (!taught.length && !copied.length && !sample) throw new ApiError('These scripts have no sentences to learn from.', { status: 400, code: 'nothing_to_learn' });

  const made = addStyle(language, { name, from: string(req.body.from) || [...scripts.map((s) => string(s?.project)), ...learned].filter(Boolean).join(', ') });
  // The words always said one way in the language are the user's in every style of it.
  try {
    writeBook(made, { pairs: copied, words: readBook(language).words });
    for (const { project, pairs } of taught) learnPairs(made, pairs, { project });
    if (sample) addSample(language, { ...sample, book: made });
  } catch (err) {
    // No half-made style is left behind.
    takeOut(language, made);
    throw err;
  }
  res.json({ made, ...shown(language) });
});

/**
 * POST /api/translation/styles/rules: reads the rules out of a style's
 * sentences with the translation engine. Rules the user wrote, changed or
 * switched off stay as they are; the others are replaced.
 */
stylesRouter.post(
  '/translation/styles/rules',
  asyncHandler(async (req, res) => {
    const language = languageOf(req.body?.language);
    const style = styleOf(language, req.body.id);
    const pairs = learnedFrom(style.id);
    const material = rulesMaterial(pairs);
    if (!material.corrections.length && !material.lines.length) throw new ApiError('This style has no sentences to read rules from yet.', { status: 400, code: 'nothing_to_read' });
    const stay = (rules) => rules.filter((rule) => rule.mine || !rule.on);
    const { response } = await generateText({
      contents: { role: 'user', parts: [{ text: rulesPrompt(language, material, stay(style.rules)) }] },
      generationConfig: { responseMimeType: 'application/json', temperature: 0.2 },
      effort: 'medium',
      apiKey: req.get('x-gemini-key') || undefined,
    });
    const found = readRules(parseJsonResponse(response.text, 'Style rules'), material);
    // Read again: the user may have changed a rule while the model read.
    const now = styleOf(language, style.id);
    // An answer with no rule in it takes none away.
    if (found.length) changeStyle(language, style.id, { rules: [...stay(now.rules), ...found], read: pairs.filter((p) => p.was).length });
    res.json({ found: found.length, ...shown(language) });
  })
);

/** POST /api/translation/styles/change: `name`, `rules` or `text` (null: the rules again) of the style `id`. */
stylesRouter.post('/translation/styles/change', (req, res) => {
  const language = languageOf(req.body?.language);
  const { id, name, rules, text } = req.body;
  styleOf(language, id);
  checkStyleText(text);
  changeStyle(language, id, { name, ...(Array.isArray(rules) && { rules: cleanRules(rules) }), ...((typeof text === 'string' || text === null) && { text }) });
  res.json(shown(language));
});

/** POST /api/translation/styles/use: work with no project open (Dub many, AI apps) is written in `id` from now on; null for a style that comes with the app. */
stylesRouter.post('/translation/styles/use', (req, res) => {
  const language = languageOf(req.body?.language);
  if (!chooseStyle(language, typeof req.body.id === 'string' && req.body.id ? req.body.id : null)) throw new ApiError('That style is not there any more.', { status: 404, code: 'style_gone' });
  res.json(shown(language));
});

/** POST /api/translation/styles/remove: takes one out, and answers it whole as `removed`, so it can be put back. */
stylesRouter.post('/translation/styles/remove', (req, res) => {
  const language = languageOf(req.body?.language);
  const style = styleOf(language, req.body.id);
  const removed = { ...whole(language, style), samples: readSamples(style.id), refused: readBook(style.id).refused, chosen: stylesFor(language).chosen === style.id };
  takeOut(language, style.id);
  res.json({ removed, ...shown(language) });
});

/** GET /api/translation/styles/whole?language=Hindi&id=…: the style with its sample, sentences and words, to share. */
stylesRouter.get('/translation/styles/whole', (req, res) => {
  const language = languageOf(req.query.language);
  const { id: _id, at: _at, read: _read, ...style } = whole(language, styleOf(language, req.query.id));
  res.json({ ...style, sentences: style.sentences.map(({ english, line, was, project }) => ({ english, line, ...(was && { was }), ...(project && { project }) })) });
});

/** POST /api/translation/styles/add: a style from a colleague's file, or one just taken out (`style`, with its id). Answers `made`. */
stylesRouter.post('/translation/styles/add', (req, res) => {
  const style = req.body?.style ?? {};
  const language = languageOf(style.language);
  checkStyleText(style.text);
  const sentences = list(style.sentences).filter((p) => p && typeof p.english === 'string' && typeof p.line === 'string' && p.line.trim());
  const made = addStyle(language, { id: string(style.id) || null, name: string(style.name), from: string(style.from), rules: list(style.rules), text: typeof style.text === 'string' ? style.text : null, // One that comes with its rules has nothing left to read in the sentences that come with it.
    read: Number(style.read) || (list(style.rules).length ? sentences.filter((p) => typeof p.was === 'string' && p.was).length : 0) });
  writeBook(made, { pairs: sentences, words: list(style.words), refused: list(style.refused), off: style.off === true });
  try {
    if (style.samples && typeof style.samples === 'object') writeSamples(made, style.samples);
    else if (style.sample?.text) addSample(language, { name: string(style.sample.name), text: string(style.sample.text), book: made });
  } catch {
    // A sample that cannot be kept (another language, far too long) takes nothing else with it.
  }
  if (style.chosen === true) chooseStyle(language, made);
  res.json({ made, ...shown(language) });
});
