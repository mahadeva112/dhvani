import { Router } from 'express';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { ApiError } from '../errors.js';
import { BOOKISH_WORDS } from '../lib/spokenWords.js';
import { countNew, forgetPair, learnPairs, learnedFor, setLearnedUse, settleWord, teachingPairs } from '../lib/learnedLines.js';
import { memoryWords } from '../lib/memory.js';
import { sentenceEnding } from '../lib/translationChecks.js';
import { buildNaturalUnits } from '../providers/gemini/naturalTranslation.js';

/**
 * What the app learned from the user's corrected scripts (learnedLines.js),
 * for the window that shows it. Nothing here calls a model or costs anything.
 * Every answer but the script check is the language as it is after the call.
 */
export const learnedRouter = Router();

const languageOf = (value) => {
  const language = typeof value === 'string' ? value.trim() : '';
  if (!language || language.length > 60) throw new ApiError('No language was given.', { status: 400, code: 'missing_target_language' });
  return language;
};

/** A language as the window shows it; the app's own list is left out of the words it offers. */
const shown = (language) =>
  learnedFor(language, { known: [...(BOOKISH_WORDS[language] || []).flatMap(({ word, forms = [] }) => [word, ...forms]), ...memoryWords(language).map(({ word }) => word)] });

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

/** GET /api/translation/learned?language=Hindi — `{ language, on, pairs, words, proposals }`. */
learnedRouter.get('/translation/learned', (req, res) => {
  res.json(shown(languageOf(req.query.language)));
});

/**
 * POST /api/translation/learned
 *
 * Learns from a script the user says is right. `cues` are its lines now
 * (`{ id, text, line, startTime, endTime, speaker }`), `written` the same
 * script as the app first wrote it, `all` true for the user's own pasted
 * script. With `check`, nothing is kept: `{ ready, fresh }` says how many
 * sentences it could teach and how many of those are not known yet.
 */
learnedRouter.post(
  '/translation/learned',
  asyncHandler(async (req, res) => {
    const { cues, written = [], all = false, check = false, project = '' } = req.body || {};
    const language = languageOf(req.body?.language);
    const pairs = teachingPairs(sentencesOf(cues), sentencesOf(written), { all: all === true });
    if (check === true) return res.json({ ready: pairs.length, fresh: countNew(language, pairs) });
    const added = learnPairs(language, pairs, { project });
    return res.json({ added, ...shown(language) });
  })
);

/** POST /api/translation/learned/forget — takes one sentence out (`id`) and answers it as `removed`. */
learnedRouter.post('/translation/learned/forget', (req, res) => {
  const language = languageOf(req.body?.language);
  const removed = forgetPair(language, String(req.body?.id ?? ''));
  res.json({ removed, ...shown(language) });
});

/** POST /api/translation/learned/restore — puts back a sentence taken out (`pair`, as /forget answered it). */
learnedRouter.post('/translation/learned/restore', (req, res) => {
  const language = languageOf(req.body?.language);
  const { english = '', line = '', was = '', project = '' } = req.body?.pair || {};
  const pairs = teachingPairs([{ text: english, line, end: 1 }], [{ text: english, line: was, end: 1 }], { all: !was });
  learnPairs(language, pairs, { project });
  res.json(shown(language));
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
  settleWord(language, { word, say, accept });
  res.json(shown(language));
});

/** POST /api/translation/learned/use — `on` false: kept, but translations do not look at it. */
learnedRouter.post('/translation/learned/use', (req, res) => {
  const language = languageOf(req.body?.language);
  setLearnedUse(language, req.body?.on !== false);
  res.json(shown(language));
});
