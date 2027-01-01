import { Router } from 'express';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { ApiError } from '../errors.js';
import { BOOKISH_WORDS } from '../lib/spokenWords.js';
import crypto from 'node:crypto';
import { forgetPair, learnPairs, learnedFor, newPairs, readBook, setLearnedUse, settleWord, teachingPairs, writeBook } from '../lib/learnedLines.js';
import { isStyleId, styleById } from '../lib/ownStyles.js';
import { memoryWords } from '../lib/memory.js';
import { sentenceEnding } from '../lib/translationChecks.js';
import { buildNaturalUnits } from '../providers/gemini/naturalTranslation.js';

/**
 * What the app learned from the user's corrected scripts (learnedLines.js),
 * for the window that shows it. Nothing here calls a model or costs anything.
 * Every answer but the script check is the language as it is after the call.
 * With `book`, the id of an own translation style (ownStyles.js), all of it is
 * about the sentences and words of that style.
 */
export const learnedRouter = Router();

const languageOf = (value) => {
  const language = typeof value === 'string' ? value.trim() : '';
  if (!language || language.length > 60) throw new ApiError('No language was given.', { status: 400, code: 'missing_target_language' });
  return language;
};

/** Where the sentences of a request are kept: an own style of the language, or the language itself. */
export const bookOf = (language, book) => {
  if (typeof book !== 'string' || !book || book === language) return language;
  if (!isStyleId(book) || !styleById(language, book)) throw new ApiError('That style is not there any more.', { status: 404, code: 'style_gone' });
  return book;
};

/** A language (or one of its own styles) as the window shows it; the app's own list is left out of the words it offers. */
export const learnedShown = (language, book = language) => ({
  ...learnedFor(book, { known: [...(BOOKISH_WORDS[language] || []).flatMap(({ word, forms = [] }) => [word, ...forms]), ...memoryWords(language).map(({ word }) => word)] }),
  language,
  book,
});

/**
 * Sentences whose dub line runs on past the original's full stop, joined with
 * what follows: the translation read them as one (falseStops.js), so half of
 * one says nothing about the other. Only in a script that ends its lines.
 */
const joinRunOns = (sentences) => {
  const open = ({ line }) => sentenceEnding(line) === 'open';
  if (sentences.filter(open).length * 2 > sentences.length) return sentences;
  const runsOn = (sentence) => sentenceEnding(sentence.text) !== 'open' && open(sentence);
  const out = [];
  for (const sentence of sentences) {
    const last = out.at(-1);
    if (last && last.speaker === sentence.speaker && runsOn(last)) {
      out[out.length - 1] = { ...sentence, text: `${last.text} ${sentence.text}`, line: `${last.line} ${sentence.line}`.trim() };
    } else out.push(sentence);
  }
  return out;
};

/** Cues as sentences, the way a translation writes them: `{ text, line, end }`. */
const sentencesOf = (cues) => {
  const clean = (Array.isArray(cues) ? cues : [])
    .map((cue, index) => ({
      id: String(cue?.id ?? index),
      text: String(cue?.text ?? '').trim(),
      line: String(cue?.line ?? '').trim(),
      startTime: Number(cue?.startTime) || 0,
      endTime: Number(cue?.endTime) || 0,
      speaker: cue?.speaker || 'Speaker',
    }))
    .filter((cue) => cue.text)
    .sort((a, b) => a.startTime - b.startTime);
  return joinRunOns(
    buildNaturalUnits(clean).map((unit) => ({
      text: unit.cues.map((cue) => cue.text).join(' '),
      line: unit.cues.map((cue) => cue.line).filter(Boolean).join(' '),
      end: unit.cues.at(-1).endTime,
      speaker: unit.cues[0].speaker,
    }))
  );
};

/** What a script sent from the page has to teach: `{ cues, written, all }`, as scriptToTeach (services/learnedLines.ts) makes it. */
export const scriptPairs = ({ cues, written = [], all = false } = {}) => teachingPairs(sentencesOf(cues), sentencesOf(written), { all: all === true });

/** GET /api/translation/learned?language=Hindi — `{ language, book, on, pairs, words, proposals }`. */
learnedRouter.get('/translation/learned', (req, res) => {
  const language = languageOf(req.query.language);
  res.json(learnedShown(language, bookOf(language, req.query.book)));
});

/** The last script learned, to take it back: `{ token, book, before, after }`. */
let lastLearned = null;

/**
 * POST /api/translation/learned
 *
 * Learns from a script the user says is right. `cues` are its lines now
 * (`{ id, text, line, startTime, endTime, speaker }`), `written` the same
 * script as the app first wrote it, `all` true for the user's own pasted
 * script. With `check`, nothing is kept: `{ ready, fresh, corrected }` says
 * how many sentences it could teach, how many of those are not known yet, and
 * how many of them the user changed. `undo` in the answer takes it back.
 */
learnedRouter.post(
  '/translation/learned',
  asyncHandler(async (req, res) => {
    const { check = false, project = '' } = req.body || {};
    const language = languageOf(req.body?.language);
    const book = bookOf(language, req.body.book);
    const pairs = scriptPairs(req.body);
    if (check === true) {
      const fresh = newPairs(book, pairs);
      return res.json({ ready: pairs.length, fresh: fresh.length, corrected: fresh.filter((p) => p.was).length });
    }
    const before = readBook(book);
    const added = learnPairs(book, pairs, { project });
    lastLearned = added ? { token: crypto.randomUUID(), book, before, after: JSON.stringify(readBook(book)) } : null;
    return res.json({ added, ...(lastLearned && { undo: lastLearned.token }), ...learnedShown(language, book) });
  })
);

/** POST /api/translation/learned/undo — takes back the script learned last (`token`), when nothing changed since. */
learnedRouter.post('/translation/learned/undo', (req, res) => {
  const language = languageOf(req.body?.language);
  const last = lastLearned;
  if (!last || last.token !== req.body?.token || JSON.stringify(readBook(last.book)) !== last.after) {
    throw new ApiError('The sentences changed since. Take out the ones you do not want in Translation style.', { status: 409, code: 'learned_changed' });
  }
  writeBook(last.book, last.before);
  lastLearned = null;
  res.json(learnedShown(language, last.book));
});

/** POST /api/translation/learned/forget — takes one sentence out (`id`) and answers it as `removed`. */
learnedRouter.post('/translation/learned/forget', (req, res) => {
  const language = languageOf(req.body?.language);
  const book = bookOf(language, req.body.book);
  const removed = forgetPair(book, String(req.body?.id ?? ''));
  res.json({ removed, ...learnedShown(language, book) });
});

/** POST /api/translation/learned/restore — puts back a sentence taken out (`pair`, as /forget answered it). */
learnedRouter.post('/translation/learned/restore', (req, res) => {
  const language = languageOf(req.body?.language);
  const { english = '', line = '', was = '', project = '' } = req.body?.pair || {};
  // `all`: a sentence where only the punctuation was changed is one too.
  const pairs = teachingPairs([{ text: english, line, end: 1 }], [{ text: english, line: was, end: 1 }], { all: true });
  const book = bookOf(language, req.body.book);
  learnPairs(book, pairs, { project });
  res.json(learnedShown(language, book));
});

/** POST /api/translation/learned/words — `word` is always said as `say` (`accept`), or not offered again. */
learnedRouter.post('/translation/learned/words', (req, res) => {
  const language = languageOf(req.body?.language);
  const word = String(req.body?.word ?? '').trim();
  const say = String(req.body?.say ?? '').trim();
  const accept = req.body?.accept === true;
  if (!word || /\s/u.test(word) || word.length > 60 || say.length > 120 || (accept && !say)) {
    throw new ApiError('That word could not be kept.', { status: 400, code: 'bad_word' });
  }
  const book = bookOf(language, req.body.book);
  settleWord(book, { word, say, accept });
  res.json(learnedShown(language, book));
});

/** POST /api/translation/learned/use — `on` false: kept, but translations do not look at it. */
learnedRouter.post('/translation/learned/use', (req, res) => {
  const language = languageOf(req.body?.language);
  const book = bookOf(language, req.body.book);
  setLearnedUse(book, req.body?.on !== false);
  res.json(learnedShown(language, book));
});
