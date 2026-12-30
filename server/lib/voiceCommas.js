/**
 * Commas for the voice alone: where a dub line will be read in much less time
 * than the original takes, a comma the script doesn't have makes the voice
 * stop, so the line lasts longer and Sync has a pause to cut it at
 * (sourceCuts.js) and spread it over the original's time (spreadPauses).
 *
 * They are put in before anything is voiced, so they cost no second read.
 * Only the text sent to the voice has them: the script, the subtitles and the
 * exports never do, and no word changes.
 *
 * Where: first at the original speaker's own pauses the dub line has a place
 * for; then, while the line would still end early, at the end of a phrase
 * (canStopAt in phraseBreaks.js, known for the twelve Indian languages; none
 * in a language it doesn't know). Never more than the line has time for.
 *
 * A comma's place is the letters said before it, as Sync counts its cuts.
 */

import { sourcePauseCuts } from './sourceCuts.js';
import { canStopAt, noStopAt } from './phraseBreaks.js';
import { isEarlyLine } from './lineEnds.js';
import { DEFAULT_JOIN_SETTINGS } from './syncSettings.js';
import { buildSyncUnits } from './syncUnits.js';

/** About how much longer a voice takes over a line for each comma put in: 0.3 to 0.4 s on 160 Eleven v4 retakes. */
export const COMMA_SECONDS = 0.32;
/** The most commas put at phrase ends in one line, over those at the original's pauses. */
export const MAX_PHRASE_COMMAS = 2;
/** A phrase end this close (seconds) to another stop, or to the line's ends, is left alone: the read would sound chopped. */
const MIN_STRETCH_SECONDS = 0.7;
/** Words left before and after a comma put at a phrase end: more after, so the verb that closes a line isn't left alone. */
const MIN_WORDS_BEFORE = 2;
const MIN_WORDS_AFTER = 3;

const finite = (value) => typeof value === 'number' && Number.isFinite(value);
const lettersIn = (text) => String(text || '').normalize('NFC').replace(/[^\p{L}\p{N}]/gu, '').length;
/** A tag or pause mark, whole; else a word, up to a space or a tag. */
const TOKEN = /\[[^\]\n]*\]|[^\s[]+/gu;
/** A mark the voice stops at by itself, ending a word. */
const STOPS = /[,;:.!?।॥|…،؛؟—–-]["'”’»)\]]*$/u;

const cueText = (cue) => String(cue?.textTarget || cue?.targetText || '').trim();

/** The gaps between a line's words, in order: the letters said before each, and whether the script has a mark there. */
const gapsOf = (text) => {
  const line = String(text || '').trim();
  const words = [...line.matchAll(TOKEN)].filter((m) => !m[0].startsWith('['));
  let letters = 0;
  return words.map((m, k) => {
    letters += lettersIn(m[0]);
    const end = m.index + m[0].length;
    return { word: k, letters, marked: STOPS.test(m[0]), before: line.slice(0, end), after: line.slice(end) };
  });
};

/**
 * `text` as the voice reads it: a comma after the word each of `at` (letters
 * said before it) falls on. Tags and pause marks are stepped over, a word with
 * a mark of its own keeps that alone, and a place that isn't a word's end is
 * left out.
 */
export const withVoiceCommas = (text, at) => {
  if (!at?.length) return text;
  const places = new Set(at);
  let letters = 0;
  return String(text ?? '').replace(TOKEN, (token) => {
    if (token.startsWith('[')) return token;
    const n = lettersIn(token);
    letters += n;
    return n > 0 && places.has(letters) && !STOPS.test(token) ? `${token},` : token;
  });
};

/** Letters kept only while they are places in `text`: whole numbers past its start, up to its end, in order, once each. */
export const cleanCommas = (at, text) => {
  const total = lettersIn(text);
  return [...new Set((Array.isArray(at) ? at : []).filter((n) => Number.isInteger(n) && n > 0 && n <= total))].sort((a, b) => a - b);
};

/** The commas of a line put together from `cues` (each with its own `voiceCommas`), counted through the line; one after its last word is left out. */
export const lineCommas = (cues) => {
  const out = [];
  let before = 0;
  for (const cue of cues || []) {
    const text = cueText(cue);
    for (const at of cleanCommas(cue?.voiceCommas, text)) out.push(before + at);
    before += lettersIn(text);
  }
  return out.filter((n) => n < before);
};

/** A line's commas given back to its cues, as `[[id, letters]]`: one between two cues belongs to the first. */
export const commasByCue = (cues, at) => {
  const out = [];
  let before = 0;
  for (const cue of cues || []) {
    const letters = lettersIn(cueText(cue));
    const own = at.filter((n) => n > before && n <= before + letters).map((n) => n - before);
    if (own.length) out.push([cue.id, own]);
    before += letters;
  }
  return out;
};

/**
 * Where a line read with commas at `at` would end, in seconds from its start:
 * each comma as long as a voice makes it, and the part after one at a pause of
 * the original starting where the speaker starts again, no pause opened by
 * more than `maxInsert`.
 */
const endWith = (at, { read, total, start, resumeOf, maxInsert }) => {
  let end = 0;
  let from = 0;
  for (const letters of [...at].sort((a, b) => a - b)) {
    end += (read * (letters - from)) / total + COMMA_SECONDS;
    from = letters;
    const resume = resumeOf.get(letters);
    if (finite(resume)) end = Math.max(end, Math.min(resume - start, end + maxInsert));
  }
  return end + (read * (total - from)) / total;
};

/**
 * The commas to put in a line of `cues` saying `text`, as letters said before
 * each: none unless it would be read in under `fillUnder` of the original's
 * time (as Sync judges a line that ends early). `read` is about how long the
 * voice takes over it as written, `spoken` how long the original takes. `skip`
 * are the pauses the user said not to cut at.
 */
export const planVoiceCommas = ({ cues, text, read, spoken, language = '', skip = [], join = DEFAULT_JOIN_SETTINGS }) => {
  const { fillUnder = DEFAULT_JOIN_SETTINGS.fillUnder, spreadMax = DEFAULT_JOIN_SETTINGS.spreadMax, sourceCutMinPause: minPause = DEFAULT_JOIN_SETTINGS.sourceCutMinPause } = join || {};
  if (!finite(read) || !finite(spoken) || !isEarlyLine(read, spoken, { spreadPauses: true, fillUnder })) return [];
  const all = gapsOf(text);
  const total = all.at(-1)?.letters ?? 0;
  const gaps = all.slice(0, -1).filter((gap) => gap.letters > 0 && gap.letters < total);
  if (!gaps.length) return [];
  const pauses = sourcePauseCuts(cues, text, { minPause, skip });
  const resumeOf = new Map(pauses.map((pause) => [pause.letters, pause.resume]));
  // The pauses the script has a mark at stretch the line too: they count, though nothing is put there.
  const markedPauses = gaps.filter((gap) => gap.marked && resumeOf.has(gap.letters)).map((gap) => gap.letters);
  const start = Math.min(...(cues || []).map((cue) => cue?.startTime).filter(finite));
  const setup = { read: Math.max(0.1, read - COMMA_SECONDS * markedPauses.length), total, start: finite(start) ? start : 0, resumeOf, maxInsert: spreadMax };
  const at = [];
  const roomFor = (n) => read + n * COMMA_SECONDS <= spoken;
  const endsAt = (more = []) => endWith([...markedPauses, ...at, ...more], setup);

  // 1. The original's own pauses, the longest first.
  const free = new Map(gaps.filter((gap) => !gap.marked).map((gap) => [gap.letters, gap]));
  for (const pause of [...pauses].sort((a, b) => b.seconds - a.seconds)) {
    const gap = free.get(pause.letters);
    if (!gap || !roomFor(at.length + 1) || noStopAt(gap.before, gap.after, language)) continue;
    at.push(gap.letters);
  }

  // 2. Phrase ends, while the line would still end early: each time the one that parts its longest stretch most evenly.
  const seconds = (letters) => (read * letters) / total;
  const wordOf = new Map(all.map((gap) => [gap.letters, gap.word]));
  for (let n = 0; n < MAX_PHRASE_COMMAS && endsAt() < spoken * fillUnder && roomFor(at.length + 1); n++) {
    const stops = [0, ...all.filter((gap) => gap.marked).map((gap) => gap.letters), ...at, total].sort((a, b) => a - b);
    let best = null;
    for (const gap of free.values()) {
      if (at.includes(gap.letters)) continue;
      const from = stops.findLast((s) => s < gap.letters);
      const to = stops.find((s) => s > gap.letters);
      if (from === undefined || to === undefined) continue;
      const least = Math.min(gap.letters - from, to - gap.letters);
      if (seconds(least) < MIN_STRETCH_SECONDS) continue;
      const wordsBefore = gap.word - (from === 0 ? -1 : wordOf.get(from) ?? -1);
      const wordsAfter = (wordOf.get(to) ?? all.length - 1) - gap.word;
      if (wordsBefore < MIN_WORDS_BEFORE || wordsAfter < MIN_WORDS_AFTER) continue;
      if (!canStopAt(gap.before, gap.after, language)) continue;
      if (!best || least > best.least) best = { least, letters: gap.letters };
    }
    if (!best) break;
    at.push(best.letters);
  }
  return at.sort((a, b) => a - b);
};

/**
 * Whether a cue is still said as one continuous read of the script (`read`:
 * `[{ id, text, commas? }]`) said it: the same words, and the same commas for
 * the voice. One that isn't is voiced again on its own.
 */
export const stillAsRead = (read, segments) => {
  const sign = (text, commas) => JSON.stringify([String(text || '').trim(), cleanCommas(commas, text)]);
  const said = new Map((read || []).map((cue) => [String(cue.id), sign(cue.text, cue.commas)]));
  const now = new Map((segments || []).map((cue) => [String(cue?.id), sign(cue?.textTarget || cue?.targetText, cue?.voiceCommas)]));
  return (id) => said.has(String(id)) && said.get(String(id)) === now.get(String(id));
};

/**
 * The commas of every line Sync would make of `segments` with `join`, by cue
 * id. `readOf(unit)` is about how many seconds the voice takes over a line as
 * written (null when that isn't known: it gets none); `keep(unit)` the commas
 * a line has already, as letters of the line, or undefined to work them out.
 */
export const planCueCommas = ({ segments, join, language = '', readOf, keep = () => undefined }) => {
  const settings = { ...DEFAULT_JOIN_SETTINGS, ...join };
  const byId = new Map((segments || []).map((cue) => [cue?.id, cue]));
  const out = new Map();
  for (const unit of buildSyncUnits(segments, settings)) {
    if (!lettersIn(unit.text)) continue;
    const cues = unit.cueIds.map((id) => byId.get(id)).filter(Boolean);
    let at = keep(unit, cues);
    if (at === undefined) {
      const place = cues[0]?.dubPlace;
      const read = readOf(unit);
      at = finite(read)
        ? planVoiceCommas({ cues, text: unit.text, read, spoken: unit.srcEnd - unit.srcStart, language, skip: place?.text === unit.text ? place.skip : [], join: settings })
        : [];
    }
    for (const [id, letters] of commasByCue(cues, at)) out.set(String(id), letters);
  }
  return out;
};
