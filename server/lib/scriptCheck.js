/**
 * Check meaning & flow: a dub script read against its original, whoever wrote
 * it. Dhvani's own translation reads its lines again while it writes them; a
 * script that was pasted, typed over or written by an AI app never was, and QA
 * only counts letters and seconds. This is that read, asked for by the user.
 *
 * Three things are looked for, in any dub language:
 *   meaning  something the original says is lost, added or changed
 *   flow     the sentence follows the original's word order, not the dub language's
 *   pause    the speaker's stop between two cues falls inside a phrase
 *
 * Every sentence must come back with what its dub line literally says, so a
 * line the model passed over counts as not read, never as right. A fix is
 * offered only after code found nothing wrong with it (`fixProblem`) and a
 * second read, which is not told who wrote what, found that it says exactly
 * what the original says and sounds right. Otherwise the problem is shown
 * without a fix. Nothing here changes the script.
 */
import { logger } from '../logger.js';
import { generateText } from '../providers/textModel.js';
import { parseJsonResponse } from '../providers/gemini/client.js';
import { reviewEffort } from '../providers/gemini/translation.js';
import { BREAK_PAUSE_SECONDS, phraseBreak } from './phraseBreaks.js';
import { SPEAKER_GENDERS } from './speakerGender.js';
import { staysInHouse } from './hindiWriting.js';
import { addsNegation, dubSyllables, lostNegation } from './translationChecks.js';

/** The most lines one request may check; the app sends a long script part by part. */
export const MAX_CHECK_LINES = 60;
const MAX_LINE_CHARS = 1000;
const MAX_WHAT_CHARS = 260;
export const CHECK_KINDS = ['meaning', 'flow', 'pause'];

/** A fix may make its sentence this much longer to say: a lost idea needs room, but not a second line. */
const MAX_LONGER_SHARE = 1.35;
const MAX_LONGER_SYLLABLES = 4;

const squash = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();
const tagsOf = (text) => (String(text).match(/\[[^\]]*\]|‖/gu) ?? []).join(' ');
const numbersOf = (text) => (String(text).match(/\p{Nd}+/gu) ?? []).sort().join(' ');
const latinOf = (text) => (String(text).match(/[A-Za-z][A-Za-z'’-]+/g) ?? []).map((w) => w.toLowerCase());

/**
 * True when the original says "not" and the dub row shows no way of saying it.
 * Often right all the same ("was not lost on them" → "they noticed it too"),
 * so it is something for the model to look at, never a finding by itself.
 */
const looksUnnegated = (line, language, sourceLanguage) => sourceLanguage === 'English' && !line.context && lostNegation(line.sourceText, line.text, language);

const rowOf = (line, language, sourceLanguage) => ({
  id: line.id,
  ...(line.context && { context: true }),
  ...(line.speaker && { speaker: line.speaker }),
  original: line.sourceText,
  dub: line.text,
  ...(line.pauseAfter >= BREAK_PAUSE_SECONDS && { pauseAfter: Number(line.pauseAfter.toFixed(1)) }),
  ...(looksUnnegated(line, language, sourceLanguage) && { look: 'not' }),
});

export const buildScriptCheckPrompt = ({ lines, language, sourceLanguage = '', keep = [] }) => {
  const lang = language || 'the dub language';
  const from = sourceLanguage && sourceLanguage !== language ? sourceLanguage : 'the original language';
  return `You are a senior ${lang} dubbing editor who also knows ${from} perfectly. Below is a talk cut into subtitle rows, each with the original words and the ${lang} dub line a voice will say. One sentence often runs over several rows. "pauseAfter" is how many seconds the speaker is silent after a row; the dub is heard to stop there too. "look": "not" marks a row whose original has a negation that is not plainly in the dub: make sure the sentence still means the same, said another way or in the next row; if it does, it is right. Rows with "context": true are only there so you understand; never report them.

Read sentence by sentence: put the dub rows of the sentence together, translate them literally into English (what they actually say, not what they were meant to say), and compare that with the original. Then read the ${lang} on its own, aloud, as a native speaker.

Report only these:

"meaning": the listener would understand something else than the original says.
- an idea, example, condition, comparison, number, name or emphasis is missing, or one was added;
- a negation was lost or added, or certainty changed ("may" as "will", "some" as "all");
- a key word became a different, narrower or broader one ("revered" as "worshipped", "beings" as "people");
- who does what to whom, the tense, how two clauses relate, or a question became something else.
The dub is free, not word for word: a natural ${lang} expression of the same idea, a word one row earlier or later, a subject the verb already shows or a small "so" / "and" is not a problem.

"flow": a native ${lang} speaker would clearly not say it this way, because the sentence is built like the original: its word order, a relative clause left trailing, a verb in the wrong place, an idiom said word for word, a wrong case or agreement. Taste, register, a bookish word or a wording you would merely prefer is not a problem.

"pause": a row with "pauseAfter" ends inside a phrase that ${lang} says together, so the voice stops in the wrong place: between a word and its postposition or ending, a possessor and what it has, a number and what it counts, a day and its month, an adjective and its noun, the parts of a name or of one verb. ${lang} need not stop where the original's words stop; only a stop inside a phrase is a problem.

If you are not sure, it is not a problem. Most sentences have none.
${keep.length ? `\nThese are the team's own chosen words; they are always right, and a fix keeps them: ${keep.map((t) => `"${t}"`).join(', ')}.\n` : ''}
For a sentence with a problem, also give "lines": the rows of that sentence that change, each with its id and its whole new dub text.
- Change as little as you can, and keep it as spoken as it is.
- Say exactly what the original says: nothing lost, nothing added.
- Keep it about as short as it is: the voice has only that time. Never drop meaning to save time.
- For a "pause" alone, change no word: only move words over to the row before or after, so the stop falls between two phrases.
- Every row keeps some words. Keep [tags], ‖ marks, names and numbers as they are.

ROWS (JSON):
${lines.map((line) => JSON.stringify(rowOf(line, language, sourceLanguage))).join('\n')}

Respond with ONLY this JSON, one entry for EVERY sentence that is not context, with the ids of all its rows, "problems" empty when it has none:
{"sentences":[{"ids":["<id>"],"says":"<literal English of the dub>","problems":[{"kind":"meaning"|"flow"|"pause","what":"<what is wrong, in one plain English sentence>"}],"lines":[{"id":"<id>","text":"<the whole new dub line>"}]}]}`;
};

/**
 * Why a sentence's fix may not be offered, or null. `rows` are its lines,
 * `next` id → new text for those that change, `kinds` the problems it fixes.
 */
export const fixProblem = ({ rows, next, kinds, language, sourceLanguage = '', keep = [] }) => {
  const now = (row) => next.get(row.id) ?? row.text;
  if (!rows.some((row) => squash(now(row)) !== squash(row.text))) return 'unchanged';
  for (const row of rows) {
    if (row.text.trim() && !/[\p{L}\p{N}]/u.test(now(row))) return 'empty line';
    if ((now(row).match(/\n/g) || []).length > (row.text.match(/\n/g) || []).length) return 'line breaks';
  }
  const was = rows.map((row) => row.text).join(' ');
  const is = rows.map(now).join(' ');
  if (tagsOf(was) !== tagsOf(is)) return 'tags';
  if (keep.some((term) => was.includes(term) && !is.includes(term))) return 'a chosen word';
  const onlyPause = kinds.every((kind) => kind === 'pause');
  if (onlyPause && squash(was) !== squash(is)) return 'words changed';
  if (!onlyPause) {
    // A number or a name in Latin letters goes only when the problem was the meaning.
    if (!kinds.includes('meaning') && numbersOf(was) !== numbersOf(is)) return 'numbers';
    const kept = new Set(latinOf(is));
    if (!kinds.includes('meaning') && latinOf(was).some((word) => !kept.has(word))) return 'names';
    const syllables = dubSyllables(was);
    if (dubSyllables(is) > Math.max(syllables * MAX_LONGER_SHARE, syllables + MAX_LONGER_SYLLABLES)) return 'too long';
  }
  const source = rows.map((row) => row.sourceText).join(' ');
  if (sourceLanguage === 'English' && ((lostNegation(source, is, language) && !lostNegation(source, was, language)) || addsNegation(source, is, was, language))) return 'negation';
  for (let i = 1; i < rows.length; i += 1) {
    if (!(rows[i - 1].pauseAfter >= BREAK_PAUSE_SECONDS)) continue;
    if (phraseBreak(now(rows[i - 1]), now(rows[i]), language) && !phraseBreak(rows[i - 1].text, rows[i].text, language)) return 'a phrase cut in two';
  }
  return null;
};

export const buildFixCheckPrompt = ({ items, language, sourceLanguage = '' }) => {
  const lang = language || 'the dub language';
  return `You are the last reader of a ${lang} dubbing script before it is voiced. For each item you get the original${sourceLanguage ? ` (${sourceLanguage})` : ''} and a ${lang} line for it, with "/" where the voice makes a stop.

For each item answer:
- "says": the ${lang} line translated literally into English, as if you had never seen the original.
- "exact": true only when that is what the original says: nothing lost, added, softened, made stronger or changed. A natural ${lang} way of saying the same idea is exact. When you are not sure, false.
- "natural": true only when a native ${lang} speaker would say it this way, with correct grammar and word order, and no "/" falls inside a phrase that is said together.

ITEMS (JSON):
${items.map((item) => JSON.stringify(item)).join('\n')}

Respond with ONLY this JSON, one entry per item:
{"items":[{"id":"<the same id>","says":"<literal English>","exact":true|false,"natural":true|false}]}`;
};

const cleanLines = (lines) =>
  (Array.isArray(lines) ? lines : [])
    .filter((l) => l && l.id != null && typeof l.text === 'string' && l.text.trim())
    .slice(0, MAX_CHECK_LINES)
    .map((l) => ({
      id: String(l.id),
      text: l.text.slice(0, MAX_LINE_CHARS),
      sourceText: typeof l.sourceText === 'string' ? l.sourceText.slice(0, MAX_LINE_CHARS) : '',
      pauseAfter: Number(l.pauseAfter) > 0 ? Number(l.pauseAfter) : 0,
      ...(l.context === true && { context: true }),
      ...(SPEAKER_GENDERS.includes(l.speaker) && { speaker: l.speaker }),
    }));

/** The model's answer as `{ read, found }`: ids of the lines it read, and each sentence with a problem. */
export const readScriptCheck = (parsed, lines) => {
  const byId = new Map(lines.filter((l) => !l.context).map((l) => [l.id, l]));
  const order = new Map(lines.map((l, n) => [l.id, n]));
  const read = new Set();
  const found = [];
  for (const sentence of Array.isArray(parsed?.sentences) ? parsed.sentences : []) {
    const ids = [...new Set((Array.isArray(sentence?.ids) ? sentence.ids : []).map(String))].filter((id) => byId.has(id)).sort((a, b) => order.get(a) - order.get(b));
    // With no reading of its own, the sentence was passed over.
    if (!ids.length || !squash(sentence?.says)) continue;
    for (const id of ids) read.add(id);
    const problems = (Array.isArray(sentence.problems) ? sentence.problems : [])
      .filter((p) => CHECK_KINDS.includes(p?.kind) && squash(p.what))
      .map((p) => ({ kind: p.kind, what: squash(p.what).slice(0, MAX_WHAT_CHARS) }))
      .sort((a, b) => CHECK_KINDS.indexOf(a.kind) - CHECK_KINDS.indexOf(b.kind));
    if (!problems.length) continue;
    const next = new Map(
      (Array.isArray(sentence.lines) ? sentence.lines : [])
        .filter((l) => ids.includes(String(l?.id)) && typeof l.text === 'string')
        .map((l) => [String(l.id), l.text.trim()])
    );
    found.push({ ids, says: squash(sentence.says).slice(0, 400), problems, next });
  }
  return { read, found };
};

/**
 * Reads `lines` (`{ id, text, sourceText, pauseAfter, speaker, context }`, in
 * order) once. Returns `{ checked, findings, unread }`: the ids that were
 * really read, the sentences with a problem (`{ ids, says, problems, lines }`,
 * `lines` the fix as `[{ id, text }]`, or null when no safe one was found), and
 * how many lines got no answer. Throws when the text model can't be reached.
 */
export const checkScript = async ({ lines, language = '', sourceLanguage = '', keep = [] }, { apiKey, generate = generateText, effort = reviewEffort() } = {}) => {
  const clean = cleanLines(lines);
  generate = staysInHouse(generate, clean.map((l) => l.text), language);
  const asked = clean.filter((l) => !l.context);
  if (!asked.length) return { checked: [], findings: [], unread: 0 };
  // Only the chosen words these lines have.
  const words = (Array.isArray(keep) ? keep : []).filter((t) => typeof t === 'string' && t.trim() && asked.some((l) => l.text.includes(t.trim()))).map((t) => t.trim()).slice(0, 60);
  const started = Date.now();
  const ask = async (prompt, name) => {
    const { response } = await generate({
      contents: { role: 'user', parts: [{ text: prompt }] },
      generationConfig: { responseMimeType: 'application/json', temperature: 0 },
      ...(effort && { effort }),
      apiKey,
    });
    try {
      return parseJsonResponse(response?.text, name);
    } catch {
      return null;
    }
  };
  const { read, found } = readScriptCheck(await ask(buildScriptCheckPrompt({ lines: clean, language, sourceLanguage, keep: words }), 'Script check'), clean);
  const byId = new Map(asked.map((l) => [l.id, l]));

  const candidates = [];
  for (const [n, item] of found.entries()) {
    const rows = item.ids.map((id) => byId.get(id));
    const why = item.next.size ? fixProblem({ rows, next: item.next, kinds: item.problems.map((p) => p.kind), language, sourceLanguage, keep: words }) : 'no fix given';
    item.fix = null;
    if (!why) candidates.push({ n, rows });
  }
  if (candidates.length) {
    const items = candidates.map(({ n, rows }) => ({
      id: String(n + 1),
      original: rows.map((row) => row.sourceText).join(' '),
      line: rows.map((row, i) => (found[n].next.get(row.id) ?? row.text) + (i < rows.length - 1 && row.pauseAfter >= BREAK_PAUSE_SECONDS ? ' /' : '')).join(' '),
    }));
    let verdicts = null;
    try {
      verdicts = await ask(buildFixCheckPrompt({ items, language, sourceLanguage }), 'Script check, second read');
    } catch (err) {
      // The problems found stand; only their fixes are not offered.
      logger.warn(`Script check: the fixes could not be read again: ${err?.message || err}`);
    }
    for (const verdict of Array.isArray(verdicts?.items) ? verdicts.items : []) {
      const candidate = candidates.find(({ n }) => String(n + 1) === String(verdict?.id));
      if (!candidate || verdict.exact !== true || verdict.natural !== true) continue;
      const item = found[candidate.n];
      item.fix = candidate.rows.filter((row) => item.next.has(row.id) && squash(item.next.get(row.id)) !== squash(row.text)).map((row) => ({ id: row.id, text: item.next.get(row.id) }));
    }
  }
  const order = new Map(asked.map((l, n) => [l.id, n]));
  const findings = found.map(({ ids, says, problems, fix }) => ({ ids, says, problems, lines: fix })).sort((a, b) => order.get(a.ids[0]) - order.get(b.ids[0]));
  const checked = asked.filter((l) => read.has(l.id)).map((l) => l.id);
  logger.info(
    `Script check of ${asked.length} ${language} line(s) in ${((Date.now() - started) / 1000).toFixed(1)} s: ${findings.length} problem(s), ${findings.filter((f) => f.lines).length} with a fix${checked.length < asked.length ? `, ${asked.length - checked.length} not read` : ''}.`
  );
  return { checked, findings, unread: asked.length - checked.length };
};
