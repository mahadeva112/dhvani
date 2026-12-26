/**
 * A shorter wording of a dub line that says exactly the same, or nothing.
 *
 * Asked for before a dub, when a line would run past its place (the Fit lines
 * window). The user's rule is that the meaning must not change at all, so this
 * is stricter than the wordings Review offers (syncRewrite.js):
 *
 * - repetition and emphasis count as meaning; only shorter ways of saying the
 *   same thing are allowed;
 * - names, numbers, glossary terms, a "not" and a question are held in code;
 * - two separate checks must both pass: one sets the wording's literal English
 *   against the original, the other lists each thing the current dub line says
 *   and looks for it in the new one;
 * - a wording that fails is never sent back, not even marked. The model may
 *   also answer that no shorter wording keeps everything, and that is a good answer.
 *
 * Nothing is changed here: the user reads the wording before it is used.
 */
import { logger } from '../logger.js';
import { generateText } from '../providers/textModel.js';
import { writeEffort, reviewEffort } from '../providers/gemini/translation.js';
import { parseJsonResponse } from '../providers/gemini/client.js';
import { checkMeaning, contextNote, keptTerms, lengthNote, linesOf, missingTerms, targetSyllables, tooDeepCut } from './syncRewrite.js';
import { lineSyllables } from './syllables.js';
import { staysInHouse } from './hindiWriting.js';
import { addsNegation, lineNegates, lostNegation } from './translationChecks.js';

/** Tries at one line: the first, and one that is told what was wrong. */
const MAX_TRIES = 2;
/** Wordings asked for in one try, and checked side by side: quicker than one after another. */
const MAX_WORDINGS = 3;
/** A wording may run this much past the syllables asked for; reading it a little faster takes that up (services/fitLines.ts). */
const LENGTH_SLACK = 1.09;

const cleanLine = (text) =>
  String(text || '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^["'“”‘’«»]+(?=.*["'“”‘’«»]$)|(?<=^["'“”‘’«»].*)["'“”‘’«»]+$/gu, '')
    .trim();

const asks = (text) => /[?？؟]/u.test(String(text));

export const buildStrictPrompt = ({ text, sourceText, language, targetChars, context = null, keep = [], fix = null, miss = null }) => {
  const terms = keptTerms(text, keep);
  const target = Math.round(targetSyllables(text, targetChars));
  return `You are adapting a ${language || 'dubbing'} dub script. The line below takes a little too long to say. Say EXACTLY the same thing in fewer syllables: at most about ${target} syllables (it is now ${lineSyllables(text)}).

The meaning comes before the length. Nothing the line says may be lost, softened, made stronger or added.

You may only:
- use a shorter everyday word that means the same as a longer one;
- use tighter grammar, or leave out a word the grammar already says (a pronoun the verb shows, a needless helper verb).

You may not:
- leave out any idea, detail, condition, time, amount, example or emphasis;
- leave out a repetition: the speaker repeats on purpose;
- change who does what, a "not", the tense, the respect form, or a question into a statement;
- use a word that is more general or more bookish than the one there.
${terms.length > 0 ? `\nKeep these exactly as they are: ${terms.map((t) => `"${t}"`).join(', ')}.\n` : ''}
Give up to ${MAX_WORDINGS} different wordings, the one closest to the line as it is first. Leave out any that loses something. If no shorter wording says everything, give an empty list: that is a good answer.
${sourceText ? `\nOriginal line (the authority on meaning):\n${sourceText}\n` : ''}${contextNote(context)}${
    fix ? `\nYour earlier wording was rejected:\n${fix.line}\nWhat was wrong:\n${fix.issues.slice(0, 5).map((issue) => `- ${issue}`).join('\n')}\n` : ''
  }${miss ? lengthNote(miss, targetChars) : ''}
Dub line:
${text}

Respond with ONLY this JSON:
{"wordings":["<the whole new line>"]}`;
};

/** The second check: each thing the line says now, looked for in the new wording. */
export const buildInventoryPrompt = ({ text, candidate, language }) => `Two versions of one ${language || 'dub'} line follow. List every separate thing the FIRST version says: who, what, to whom, when, how much, each condition, each "not", each example, each emphasis or repetition, and whether it asks, orders or states. A bare sound such as "hmm" is not a thing it says.

For each, say whether the SECOND version says it too: "yes" when it says the same, "changed" when it says it differently in meaning, strength or tone, "no" when it is gone. Then list anything the second version says that the first does not.

A shorter word with the same meaning, a different word order, and a pronoun the grammar already shows are "yes". If you are not sure, it is not "yes".

FIRST version:
${text}

SECOND version:
${candidate}

Respond with ONLY this JSON:
{"things":[{"thing":"<in a few English words>","kept":"yes"|"changed"|"no"}],"added":["<in a few English words>"]}`;

/** Reads the inventory's answer: passed only when it listed things and every one was kept, with nothing added. */
export const readInventory = (parsed) => {
  const things = Array.isArray(parsed?.things) ? parsed.things.filter((t) => t && typeof t.thing === 'string') : [];
  const added = Array.isArray(parsed?.added) ? parsed.added.filter((a) => typeof a === 'string' && a.trim()) : null;
  if (things.length === 0 || added === null) return { ok: false, issues: ['The second meaning check gave no readable answer.'] };
  const issues = [
    ...things.filter((t) => t.kept !== 'yes').map((t) => `${t.kept === 'no' ? 'leaves out' : 'changes'}: ${t.thing.trim()}`),
    ...added.map((a) => `adds: ${a.trim()}`),
  ];
  return { ok: issues.length === 0, issues };
};

/** What code can see changed without asking a model. */
export const codeIssues = ({ text, sourceText, candidate, language, keep = [] }) => {
  const issues = missingTerms(text, candidate, keep).map((term) => `leaves out "${term}"`);
  if (asks(text) !== asks(candidate)) issues.push(asks(text) ? 'the question became a statement' : 'the statement became a question');
  const was = lineNegates(text, language);
  const now = lineNegates(candidate, language);
  if ((was === true && now === false) || (sourceText && was !== false && lostNegation(sourceText, candidate, language))) issues.push('loses the "not"');
  if (was === false && now === true && (!sourceText || addsNegation(sourceText, candidate, text, language))) issues.push('adds a "not"');
  return issues;
};

/**
 * Returns `{ line, backTranslation, reason }`: the wording and its literal
 * English once every check passed, else `line` null with `reason` 'deep' (it
 * would lose over a third of itself), 'none' (the model found no wording that
 * says it all), 'length' or 'meaning'. Throws when the text model can't be reached.
 */
export const strictShorter = async (
  { text: asked, sourceText = '', language, targetChars, context = null, keep = [] },
  { apiKey, generate = generateText } = {}
) => {
  generate = staysInHouse(generate, linesOf(asked, context), language);
  const text = String(asked || '').replace(/\s+/g, ' ').trim();
  const refuse = (reason) => ({ line: null, backTranslation: null, reason });
  if (tooDeepCut(text, targetChars)) return refuse('deep');
  const started = Date.now();
  const target = targetSyllables(text, targetChars);
  /** Everything found changed in one wording: in code first, then by the two checks side by side. */
  const check = async (candidate) => {
    const issues = codeIssues({ text, sourceText, candidate, language, keep });
    if (issues.length > 0) return { line: candidate, issues, backTranslation: null };
    const [meaning, inventory] = await Promise.all([
      // 'same': judged as a rewording, so a dropped repetition counts as a change too.
      checkMeaning({ text, sourceText, candidate, language, direction: 'same' }, { apiKey, generate }),
      generate({
        contents: { role: 'user', parts: [{ text: buildInventoryPrompt({ text, candidate, language }) }] },
        generationConfig: { responseMimeType: 'application/json', temperature: 0 },
        ...(reviewEffort() && { effort: reviewEffort() }),
        apiKey,
      }).then(({ response }) => {
        try {
          return readInventory(parseJsonResponse(response?.text, 'Second meaning check'));
        } catch {
          return readInventory(null);
        }
      }),
    ]);
    if (!meaning.ok) issues.push(...(meaning.issues.length > 0 ? meaning.issues : ['the meaning is not the same as the original line']));
    if (!inventory.ok) issues.push(...inventory.issues);
    return { line: candidate, issues, backTranslation: meaning.backTranslation };
  };
  let fix = null;
  let miss = null;
  let reason = 'length';
  for (let attempt = 0; attempt < MAX_TRIES; attempt++) {
    const { response } = await generate({
      contents: { role: 'user', parts: [{ text: buildStrictPrompt({ text, sourceText, language, targetChars, context, keep, fix, miss }) }] },
      generationConfig: { responseMimeType: 'application/json', temperature: attempt > 0 ? 0.6 : 0.3 },
      ...(writeEffort() && { effort: writeEffort() }),
      apiKey,
    });
    let wordings;
    try {
      wordings = parseJsonResponse(response?.text, 'Same-meaning wordings')?.wordings;
    } catch {
      wordings = null;
    }
    // An answer that can't be read is worth another try; an empty list is the answer that nothing says it all.
    if (!Array.isArray(wordings)) continue;
    const lines = [...new Set(wordings.filter((w) => typeof w === 'string').map(cleanLine))].filter((line) => line && line !== text);
    if (lines.length === 0) {
      reason = 'none';
      break;
    }
    fix = null;
    miss = null;
    const fitting = lines.filter((line) => lineSyllables(line) <= target * LENGTH_SLACK).slice(0, MAX_WORDINGS);
    if (fitting.length === 0) {
      reason = 'length';
      const [line] = [...lines].sort((a, b) => lineSyllables(a) - lineSyllables(b));
      miss = { line, chars: line.length, syllables: lineSyllables(line), target: Math.round(target), long: true };
      continue;
    }
    const checked = await Promise.all(fitting.map((candidate) => check(candidate)));
    const passed = checked.find((c) => c.issues.length === 0);
    if (passed) {
      logger.info(`A same-meaning shorter wording passed both checks in ${((Date.now() - started) / 1000).toFixed(1)} s (try ${attempt + 1}).`);
      return { line: passed.line, backTranslation: passed.backTranslation, reason: null };
    }
    reason = 'meaning';
    fix = checked[0];
  }
  logger.info(`No same-meaning shorter wording of a dub line (${reason}, ${((Date.now() - started) / 1000).toFixed(1)} s); its words stay.`);
  return refuse(reason);
};
