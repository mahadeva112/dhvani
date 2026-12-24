/**
 * What the app learned from the user's own hand (2026-12-24).
 *
 * When the user says a script is right, its corrected sentences are kept here
 * by dub language: the original, what the app had written, and what the user
 * made of it. A new translation is shown the few closest to the sentences it
 * is writing, so it says them the user's way. A word the user keeps changing
 * to the same other word is offered as a word to always say so; only when the
 * user agrees does it join the spoken-word list (spokenWords.js).
 *
 * All of it is one file in the config folder, shared by every translation
 * this backend makes (Review, Dub many, AI apps). Until `openLearnedLines`
 * names the file (server/index.js does), nothing is learned or used, so tests
 * and benches never see the user's lines.
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { logger } from '../logger.js';

/** Sentences kept per language; the oldest go first. */
const MAX_PAIRS = 3000;
/** Examples one writing call is shown, and the room they may take. */
const MAX_EXAMPLES = 8;
const MAX_EXAMPLE_CHARS = 3000;
/** Recent corrections shown for their manner when few are close to the sentences being written. */
const MIN_EXAMPLES = 4;
/** How much of its meaning-bearing words a sentence shares with a kept one to count as close. */
const CLOSE = 0.2;
/** Different sentences in which the same word was changed before it is offered. */
const PROPOSE_AFTER = 3;

let file = null;
let cache = { mtime: null, data: null };

const empty = () => ({ version: 1, languages: {} });
const languageKey = (language) => String(language || '').trim();

/** Names the file the lines are kept in; `null` turns learning off. */
export const openLearnedLines = (target) => {
  file = target;
  cache = { mtime: null, data: null };
};

/** The file as it is now. Another Dhvani on this computer may have written it, so its time is checked. */
const read = () => {
  if (!file) return empty();
  let mtime;
  try {
    mtime = fs.statSync(file).mtimeMs;
  } catch {
    return empty();
  }
  if (cache.data && cache.mtime === mtime) return cache.data;
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!data || typeof data.languages !== 'object' || !data.languages) throw new Error('not a learned-lines file');
    cache = { mtime, data };
    return data;
  } catch (err) {
    // Put aside, never written over: it is the user's own work.
    const aside = `${file}.broken-${Date.now()}`;
    logger.warn(`The learned lines could not be read (${err?.message || err}); the file is kept as ${path.basename(aside)}.`);
    try {
      fs.renameSync(file, aside);
    } catch {
      // Still there: the next read says so again.
    }
    return empty();
  }
};

/** Written aside and renamed, so a stop halfway never leaves half a file. */
const write = (data) => {
  if (!file) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(data));
  fs.renameSync(temporary, file);
  cache = { mtime: null, data: null };
};

const clean = (entry = {}) => ({
  pairs: Array.isArray(entry.pairs) ? entry.pairs.filter((p) => p && typeof p.english === 'string' && typeof p.line === 'string') : [],
  words: Array.isArray(entry.words) ? entry.words.filter((w) => w && typeof w.word === 'string' && typeof w.say === 'string') : [],
  refused: Array.isArray(entry.refused) ? entry.refused.map(String) : [],
  off: entry.off === true,
});

const ofLanguage = (language) => clean(read().languages[languageKey(language)]);

const change = (language, edit) => {
  const data = structuredClone(read());
  const key = languageKey(language);
  data.languages[key] = edit(clean(data.languages[key]));
  write(data);
};

/** Tags such as [laughs] and pause marks are how a line is said, not its words. */
const plain = (text) =>
  String(text ?? '')
    .normalize('NFC')
    .replace(/\[[^\]]*\]/gu, ' ')
    .replace(/[‖¦]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();

/** The text by its letters and signs alone, so a comma or a space is no difference. */
const bare = (text) => plain(text).toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');

const pairId = (english) => crypto.createHash('sha1').update(bare(english)).digest('hex').slice(0, 16);

/** Two sentences ending this close together end at the same moment. */
const SAME_END = 0.06;
/** A piece longer than this lost its place (a retimed script): too long to be an example. */
const MAX_SENTENCE_CHARS = 420;

/**
 * The script beside how it was first written, over the same stretches of time.
 * Splitting or joining lines in Review moves the sentence borders, so both
 * sides are gathered until they end at the same moment.
 */
const sideBySide = (sentences, written) => {
  const rows = [];
  let [i, j] = [0, 0];
  while (i < sentences.length && j < written.length) {
    const [now, then] = [[sentences[i++]], [written[j++]]];
    while (Math.abs(now.at(-1).end - then.at(-1).end) > SAME_END) {
      const nowIsBehind = now.at(-1).end < then.at(-1).end;
      if (nowIsBehind ? i >= sentences.length : j >= written.length) return rows;
      if (nowIsBehind) now.push(sentences[i++]);
      else then.push(written[j++]);
    }
    const join = (list, field) => list.map((s) => plain(s[field])).filter(Boolean).join(' ');
    rows.push({ text: join(now, 'text'), line: join(now, 'line'), was: join(then, 'line') });
  }
  return rows;
};

/**
 * What a script has to teach. `sentences` are its sentences in order
 * (`{ text, line, end }`), `written` the same script as the app first wrote
 * it: a sentence teaches when the user changed its words. `all` (the user's
 * own pasted script) takes every sentence. A line still in the original's
 * words was never translated.
 */
export const teachingPairs = (sentences, written = [], { all = false } = {}) => {
  const pairs = new Map();
  for (const row of all ? sentences : sideBySide(sentences, written)) {
    const [english, line, was] = [plain(row.text), plain(row.line), plain(row.was)];
    const key = bare(english);
    if (!key || !bare(line) || bare(line) === key || english.length > MAX_SENTENCE_CHARS) continue;
    if (!all && (!bare(was) || bare(was) === key || bare(was) === bare(line))) continue;
    pairs.set(key, { id: pairId(english), english, line, ...(!all && { was }) });
  }
  return [...pairs.values()];
};

/** How many of `pairs` are not kept yet, or are kept in other words. */
export const countNew = (language, pairs) => {
  const kept = new Map(ofLanguage(language).pairs.map((p) => [p.id, p.line]));
  return pairs.filter((p) => kept.get(p.id) !== p.line).length;
};

/** Keeps `pairs` for `language`: a sentence kept before takes its newest wording. Returns how many were new or changed. */
export const learnPairs = (language, pairs, { project = '', now = Date.now() } = {}) => {
  const added = countNew(language, pairs);
  if (!added) return 0;
  change(language, (entry) => {
    const byId = new Map(entry.pairs.map((p) => [p.id, p]));
    for (const pair of pairs) {
      const old = byId.get(pair.id);
      if (old?.line === pair.line) continue;
      byId.delete(pair.id);
      const was = pair.was ?? old?.was;
      byId.set(pair.id, { id: pair.id, english: pair.english, line: pair.line, ...(was && { was }), at: now, ...(project && { project: String(project).slice(0, 200) }) });
    }
    return { ...entry, pairs: [...byId.values()].slice(-MAX_PAIRS) };
  });
  return added;
};

/** Takes one kept sentence out; returns it, so it can be put back. */
export const forgetPair = (language, id) => {
  const pair = ofLanguage(language).pairs.find((p) => p.id === id);
  if (!pair) return null;
  change(language, (entry) => ({ ...entry, pairs: entry.pairs.filter((p) => p.id !== id) }));
  return pair;
};

/** Whether translations into `language` use what was learned. */
export const setLearnedUse = (language, on) => change(language, (entry) => ({ ...entry, off: !on }));

/** Says yes to a word (`say` is what to say instead), or no, after which it is not offered again. */
export const settleWord = (language, { word, say = '', accept }) =>
  change(language, (entry) => ({
    ...entry,
    words: [...entry.words.filter((w) => w.word !== word), ...(accept ? [{ word, say, at: Date.now() }] : [])],
    refused: [...entry.refused.filter((w) => w !== word), ...(accept ? [] : [word])],
  }));

/** The words the user agreed to, for spokenWords.js; none while learning is off for the language. */
export const learnedWords = (language) => {
  const { words, off } = ofLanguage(language);
  return off ? [] : words.map(({ word, say }) => ({ word, say }));
};

const lineWords = (text) => plain(text).split(/[\s.,;:!?।॥"'“”‘’()[\]{}…—–-]+/u).filter(Boolean);

/** The swaps from `was` to `line`: short runs of words taken out where others came in. */
const swaps = (was, line) => {
  const [a, b] = [lineWords(was), lineWords(line)];
  const common = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) common[i][j] = a[i] === b[j] ? common[i + 1][j + 1] + 1 : Math.max(common[i + 1][j], common[i][j + 1]);
  }
  const found = [];
  let [i, j] = [0, 0];
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      i += 1;
      j += 1;
      continue;
    }
    const [out, into] = [[], []];
    while ((i < a.length || j < b.length) && !(i < a.length && j < b.length && a[i] === b[j])) {
      if (j >= b.length || (i < a.length && common[i + 1][j] >= common[i][j + 1])) out.push(a[i++]);
      else into.push(b[j++]);
    }
    if (out.length === 1 && into.length >= 1 && into.length <= 3) found.push({ word: out[0], say: into.join(' ') });
  }
  return found;
};

/**
 * Words the user keeps changing to the same other word, in different
 * sentences, and never leaves standing in a line they corrected: a word they
 * do use somewhere is right in its place, not a word to avoid (this also keeps
 * grammar words such as Hindi है → हैं out). `known` are words the app's own
 * list already has.
 */
export const wordProposals = (language, { known = [] } = {}) => {
  const { pairs, words, refused } = ofLanguage(language);
  const settled = new Set([...known, ...refused, ...words.map((w) => w.word)]);
  const used = new Set(pairs.flatMap((p) => lineWords(p.line)));
  const changes = new Map();
  for (const pair of pairs) {
    if (!pair.was) continue;
    const seen = new Set();
    for (const { word, say } of swaps(pair.was, pair.line)) {
      if (seen.has(word) || settled.has(word) || used.has(word) || !/\p{L}/u.test(word)) continue;
      seen.add(word);
      const says = changes.get(word) ?? new Map();
      says.set(say, (says.get(say) ?? 0) + 1);
      changes.set(word, says);
    }
  }
  return [...changes]
    .map(([word, says]) => {
      const [say, times] = [...says].sort((x, y) => y[1] - x[1])[0];
      return { word, say, times };
    })
    .filter(({ times }) => times >= PROPOSE_AFTER)
    .sort((x, y) => y.times - x.times);
};

/** Everything kept for `language`, newest first, for the window. */
export const learnedFor = (language, options) => {
  const { pairs, words, off } = ofLanguage(language);
  return {
    language: languageKey(language),
    on: !off,
    pairs: [...pairs].reverse(),
    words: [...words].reverse(),
    proposals: wordProposals(language, options),
  };
};

/** English words that say nothing about what a sentence is about. */
const COMMON = new Set(
  ('a an the and or but if then so because as of in on at to for from with by into out up down over about is am are was were be been being do does did done have has had ' +
    'will would can could should may might must not no yes i you he she it we they me him her us them my your his its our their this that these those there here what which who whom ' +
    'when where why how all any some just only even also very too more most much many one than now get got go going it’s don’t').split(' ')
);

const topicWords = (text) =>
  new Set(
    (plain(text).toLowerCase().match(/[\p{L}\p{M}\p{N}’']+/gu) || [])
      .map((w) => w.replace(/'/gu, '’'))
      .filter((w) => w.length > 1 && !COMMON.has(w))
      .map((w) => (w.length > 5 ? w.replace(/(?:ing|ed|es|s)$/u, '') : w.length > 3 ? w.replace(/s$/u, '') : w))
  );

/**
 * The kept sentences to show with `texts` (the sentences about to be
 * written): the closest first, by the rarer words they share, then the
 * newest corrections for their manner.
 */
export const pickLearned = (language, texts) => {
  const { pairs, off } = ofLanguage(language);
  if (off || !pairs.length) return [];
  const topics = pairs.map((p) => topicWords(p.english));
  const inPairs = new Map();
  for (const words of topics) for (const w of words) inPairs.set(w, (inPairs.get(w) ?? 0) + 1);
  const weight = (w) => Math.log(1 + pairs.length / (1 + (inPairs.get(w) ?? 0))) + 0.1;
  const size = (words) => Math.sqrt([...words].reduce((sum, w) => sum + weight(w) ** 2, 0));
  const sizes = topics.map(size);

  const best = new Map();
  for (const text of texts) {
    const words = topicWords(text);
    const own = size(words);
    const same = bare(text);
    pairs
      .map((pair, i) => {
        if (same && bare(pair.english) === same) return { i, score: 2 };
        const shared = [...words].reduce((sum, w) => (topics[i].has(w) ? sum + weight(w) ** 2 : sum), 0);
        return { i, score: shared ? shared / (own * sizes[i]) : 0 };
      })
      .filter(({ score }) => score >= CLOSE)
      .sort((x, y) => y.score - x.score || y.i - x.i)
      .slice(0, 2)
      .forEach(({ i, score }) => best.set(i, Math.max(score, best.get(i) ?? 0)));
  }
  const order = [...best].sort((x, y) => y[1] - x[1]).map(([i]) => i);
  for (let i = pairs.length - 1; i >= 0 && order.length < MIN_EXAMPLES; i -= 1) {
    if (pairs[i].was && !best.has(i)) order.push(i);
  }

  const picked = [];
  let room = MAX_EXAMPLE_CHARS;
  for (const i of order) {
    if (picked.length >= MAX_EXAMPLES) break;
    const pair = pairs[i];
    const length = pair.english.length + pair.line.length + (pair.was?.length ?? 0);
    if (length > room) continue;
    room -= length;
    picked.push(pair);
  }
  return picked;
};

/** The block a writing prompt gets: the user's own corrections closest to `texts`, or '' when there are none. */
export const learnedBlock = (language, texts) => {
  const picked = pickLearned(language, texts);
  if (!picked.length) return '';
  const examples = picked.map(({ english, was, line }) => ({ original: english, ...(was && { firstWritten: was }), approved: line }));
  return `
THIS USER'S OWN ${languageKey(language).toUpperCase()} (from earlier scripts, JSON)
"approved" is how this user wants the original said; "firstWritten", where given, is the translation they rejected. See what they changed: the words, the register, the shape of the sentence. Where a sentence you write says the same thing as one of these, say it the approved way. Everywhere else learn only the manner: never bring in an idea, a name or a detail that is not in the sentence you are translating. The meaning of that sentence, its marks and its length still come first.
${JSON.stringify(examples, null, 1)}
`;
};
