import { logger } from '../../logger.js';
import { parseJsonResponse } from './client.js';
import { generateText } from '../textModel.js';
import { cutsPhrase, endsPhrase } from '../../lib/phraseBreaks.js';
import { dubSyllables } from '../../lib/translationChecks.js';
import { PAUSE_SPLIT } from '../../lib/translationPauses.js';
import { normalizePauses } from '../../lib/linePauses.js';

/**
 * Pauses placed in a finished translation (the Flow translation).
 *
 * Natural, Fast and Full write a sentence already knowing where its speaker
 * stopped, so the wording leans on the stops. Flow writes the sentence first,
 * as it would be said with no video under it, and only then are the speaker's
 * stops fitted into it here. No word of the sentence changes for them:
 *
 * 1. The model marks every place in the finished line where a speaker could
 *    fall silent with the thought whole, and which of them says what the
 *    speaker had said at each stop (buildPlacesPrompt).
 * 2. Code gives each stop one of those places (choosePlaces): the one that
 *    says the same, unless the voice would be there at quite another moment.
 *    A stop inside a cue with no such place is left out, and so is one where
 *    the speaker was only searching for a word. Where a cue ends the sentence
 *    has to be cut anyway, so that stop always gets the best place there is.
 * 3. A second read, which has not seen the first, listens to the line with
 *    its silences and names those that tear a thought (buildTornPrompt). They
 *    move to another place, or go.
 *
 * The model never sees a time: stops are numbers, and how far through the
 * sentence each one falls is worked out in code.
 */

/** Lines sent in one call. */
const PLACE_BATCH = 10;
/** Seconds a place that says what the speaker had said may be further off than one that doesn't. */
const SAME_THOUGHT_PULL = 0.8;
/** The furthest, in seconds of speech, a stop goes from its own moment to a place that only keeps a thought whole. */
export const MAX_DRIFT_SECONDS = 1.2;
/** What leaving a stop out costs, against seconds off its moment: further than this from it, the silence is better left out. */
const LEAVE_OUT_COST = 2;
/** What a cue's end costs at the end of a phrase nobody named, at a place found to tear a thought, at any other word, and inside a phrase. */
const PHRASE_END_COST = 1;
const REFUSED_COST = 2;
const ANY_WORD_COST = 3;
const TORN_COST = 6;

/** Sounds made while looking for the next word. */
const FILLERS = new Set(['uh', 'uhh', 'uhm', 'um', 'umm', 'er', 'erm', 'eh', 'hmm', 'hm', 'mm']);

const wordsOf = (text) => String(text ?? '').trim().split(/\s+/).filter(Boolean);
const bare = (text) => String(text ?? '').normalize('NFC').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
const said = (text) => wordsOf(text).filter((word) => bare(word));

/**
 * A unit's breaks, in order: `n` (from 1), `hard` (the speaker stops there),
 * `must` (a cue ends there, so the line has to be cut), `share` of the
 * sentence's speech said by then, `seconds` of silence, and `searching` when
 * the words around it show the speaker was looking for the next one ("uh", or
 * the same word said again).
 */
export const stopsOf = (unit) => {
  const total = unit.segments.reduce((sum, seg) => sum + seg.talk, 0) || 1;
  let done = 0;
  let pause = 0;
  return unit.breaks.map((mark, i) => {
    done += unit.segments[i].talk;
    const hard = mark === PAUSE_SPLIT;
    const before = bare(said(unit.segments[i].text).at(-1));
    const after = bare(said(unit.segments[i + 1].text)[0]);
    return {
      n: i + 1,
      hard,
      must: unit.segments[i].index !== unit.segments[i + 1].index,
      share: done / total,
      seconds: hard ? unit.pauses[pause++] : 0,
      searching: hard && (FILLERS.has(before) || FILLERS.has(after) || (Boolean(before) && before === after)),
    };
  });
};

/** The English with its breaks numbered: "‖1" where the speaker stops, "¦2" where only a cue ends. */
const numbered = (unit) => unit.segments.map((seg, i) => (i ? `${unit.breaks[i - 1]}${i} ${seg.text}` : seg.text)).join(' ');

export const buildPlacesPrompt = (items, targetLanguage) => `A voice will say each finished ${targetLanguage || 'dub'} line over a video. Find where in it the voice can fall silent without breaking a thought.

"english" is what the speaker said, with a numbered mark at each stop: "${PAUSE_SPLIT}1" where they fall silent, "¦2" where a subtitle line ends while they talk on. "line" is the finished translation. It was written as a whole sentence, in ${targetLanguage || 'its language'}'s own word order, and it is final: copy every word, letter and punctuation mark exactly, in the same order. You only add marks between words.

1. Put "|" at every place in the line where a speaker could be silent for a second and the listener still holds something whole: a finished idea, a clause, a "when", "if" or "because" part, the person or thing the sentence is about, or one word said by itself for weight. Never inside a phrase that is said in one breath: a word and its postposition, case ending or helping verb; a possessive and its noun; a describing word and what it describes; a number and what it counts; a name; a fixed expression; a pair joined by "and" or "or"; a negation and what it denies.
2. Then give each numbered stop one of those places: write its mark with its number there instead of "|", where what comes before it says what the speaker had said before that stop. Keep the numbers rising, each at most once. The line has an order of its own, so a stop may have no such place: then leave its number out. Never force one.
3. "stress": the numbers of the "${PAUSE_SPLIT}" stops the speaker makes on purpose after a word or two said for weight ("Life ${PAUSE_SPLIT}1 is just this"). "search": the numbers of the "${PAUSE_SPLIT}" stops where the speaker is only looking for the next word: after "uh", "the", "a sort of", or before a word they say again. When you are not sure, name it in neither.

LINES (JSON):
${JSON.stringify(items.map(({ unit, line }) => ({ id: unit.id, english: numbered(unit), line })), null, 2)}

Respond with ONLY this JSON:
{"lines":[{"id":"<the same id>","marked":"<the line with its marks>","stress":[],"search":[]}]}`;

export const buildTornPrompt = (items, targetLanguage) => `You hear a ${targetLanguage || 'dub'} talk line by line. At every numbered "${PAUSE_SPLIT}" the voice falls silent for a moment. For each one: while it is silent, does the listener hold something whole, or was a thought torn in the middle?

Torn: what was just said can't stand until the voice goes on, because a word waits for its postposition, case ending or helping verb, a possessive or describing word for its noun, a negation for what it denies, half of a name, pair or fixed expression for the other half; or because it says something else than the whole sentence does.
Whole: a finished idea, a clause, a "when", "if" or "because" part, the person or thing the sentence is about, or one word said for weight where "english" shows the speaker stopping after that word too. A listener who wants to hear more is not a torn thought. Judge only the silences, never the wording.

LINES (JSON):
${JSON.stringify(items, null, 2)}

Respond with ONLY this JSON, with the numbers of the torn ones, or none:
{"lines":[{"id":"<the same id>","torn":[]}]}`;

/**
 * The model's marked line read back: `places` (after how many words of the
 * line a silence is possible), `same` (stop number → the place that says what
 * the speaker had said), and the stops named as `stress` or `search`. Null
 * when it isn't the same line: then nothing in it can be used.
 */
export const readPlaces = (unit, line, item) => {
  const words = wordsOf(line);
  // How many words are said once so many letters are: a dash standing alone stays with the words before it.
  const wordAt = new Map();
  let letters = 0;
  words.forEach((word, i) => {
    letters += bare(word).length;
    wordAt.set(letters, i + 1);
  });
  const places = new Set();
  const same = new Map();
  let read = '';
  for (const token of String(item?.marked ?? '').split(/([‖¦]\s?\d+(?=\s|$)|[‖¦|]+)/u)) {
    const mark = token.match(/^[‖¦|]+\s?(\d*)$/u);
    if (!mark) {
      read += bare(token);
      continue;
    }
    const at = read ? wordAt.get(read.length) : 0;
    if (!at || at >= words.length) continue;
    places.add(at);
    const n = Number(mark[1]);
    if (mark[1] && n >= 1 && n <= unit.breaks.length && !same.has(n)) same.set(n, at);
  }
  if (!read || read !== bare(line)) return null;
  const numbers = (list) => new Set((Array.isArray(list) ? list : []).map(Number).filter((n) => n >= 1 && n <= unit.breaks.length));
  return { places, same, stress: numbers(item.stress), search: numbers(item.search) };
};

/**
 * A place in the line for each of the unit's stops, in order: `{ at, left }`,
 * `at` stop number → after how many words, `left` the stops left out
 * (`{ n, searching }`). `read` is the model's answer (readPlaces) or null,
 * `refused` places a thought was torn at. Null when the line has too few words
 * for its cues.
 */
export const choosePlaces = (unit, line, read, { language, refused = new Set() } = {}) => {
  const words = wordsOf(line);
  const stops = stopsOf(unit);
  const talk = unit.segments.reduce((sum, seg) => sum + seg.talk, 0);
  const weights = words.map((word) => Math.max(1, dubSyllables(word)));
  const total = weights.reduce((sum, w) => sum + w, 0) || 1;
  let sum = 0;
  const share = weights.map((w) => (sum += w) / total);

  const cuts = words.map((_, i) => i > 0 && cutsPhrase(words.slice(0, i).join(' '), words.slice(i).join(' '), language));
  const good = (p) => Boolean(read?.places.has(p)) && !refused.has(p) && !cuts[p];
  const searching = (stop) => stop.searching || Boolean(read?.search.has(stop.n) && !read.stress.has(stop.n));

  // No piece of the line is only a dash.
  const first = words.findIndex((word) => bare(word));
  const parts = (p) => p > first && Boolean(bare(words[p]));
  const cost = (stop, p) => {
    if (!parts(p)) return Infinity;
    const off = Math.abs(share[p - 1] - stop.share) * talk;
    const sameThought = read?.same.get(stop.n) === p;
    if (good(p)) {
      if (sameThought) return Math.max(0, off - SAME_THOUGHT_PULL);
      // Said for weight: the silence belongs after that word, or nowhere.
      if (!stop.must && (read.stress.has(stop.n) || off > MAX_DRIFT_SECONDS)) return Infinity;
      return off;
    }
    if (!stop.must) return Infinity;
    if (cuts[p]) return off + TORN_COST;
    if (refused.has(p)) return off + REFUSED_COST;
    return off + (endsPhrase(words.slice(0, p).join(' '), words.slice(p).join(' '), language) ? PHRASE_END_COST : ANY_WORD_COST);
  };

  // The cheapest way through every stop in order: `row[p]`, the last silence so far being after word `p`.
  let row = new Map([[0, { cost: 0, picks: [] }]]);
  for (const stop of stops) {
    const next = new Map();
    const keep = (p, entry) => {
      if (!next.has(p) || entry.cost < next.get(p).cost - 1e-9) next.set(p, entry);
    };
    for (const [last, was] of row) {
      if (!stop.must) keep(last, { cost: was.cost + (searching(stop) ? 0 : LEAVE_OUT_COST), picks: was.picks });
      if (!stop.must && searching(stop)) continue;
      for (let p = last + 1; p < words.length; p++) {
        const c = cost(stop, p);
        if (c < Infinity) keep(p, { cost: was.cost + c, picks: [...was.picks, [stop.n, p]] });
      }
    }
    row = next;
  }
  const best = [...row.values()].reduce((a, b) => (a && a.cost <= b.cost ? a : b), null);
  if (!best) return null;
  const at = new Map(best.picks);
  return { at, left: stops.filter((stop) => !at.has(stop.n)).map((stop) => ({ n: stop.n, searching: searching(stop) })) };
};

/**
 * A finished line cut onto its cues at the places chosen: `{ lines, paused }`
 * as cutUnit gives them, one per cue, a stop inside a cue as a pause mark in
 * its `paused` line.
 */
export const cutAtPlaces = (unit, line, at) => {
  const words = wordsOf(line);
  const byCue = unit.cues.map(() => []);
  let from = 0;
  let index = unit.segments[0].index;
  let pause = null;
  for (const stop of [...stopsOf(unit), null]) {
    if (stop && !at.has(stop.n)) continue;
    const to = stop ? at.get(stop.n) : words.length;
    byCue[index].push({ text: words.slice(from, to).join(' '), pause });
    if (!stop) break;
    from = to;
    index = unit.segments[stop.n].index;
    pause = stop.must ? null : stop.seconds;
  }
  return {
    lines: byCue.map((list) => list.map((piece) => piece.text).join(' ').trim()),
    paused: byCue.map((list) =>
      list.some((piece) => piece.pause) ? normalizePauses(list.map((piece) => (piece.pause ? `[pause ${piece.pause.toFixed(1)}s] ${piece.text}` : piece.text)).join(' ')) : null
    ),
  };
};

/** The line with "‖n" where its voice falls silent, and the English beside it, for the second read. */
const heard = (unit, line, at) => {
  const words = wordsOf(line);
  const hard = new Map(stopsOf(unit).filter((stop) => stop.hard && at.has(stop.n)).map((stop) => [at.get(stop.n), stop.n]));
  if (!hard.size) return null;
  return {
    id: unit.id,
    english: unit.segments.map((seg, i) => (i && unit.breaks[i - 1] === PAUSE_SPLIT ? `${PAUSE_SPLIT} ${seg.text}` : seg.text)).join(' '),
    line: words.map((word, i) => (hard.has(i + 1) ? `${word} ${PAUSE_SPLIT}${hard.get(i + 1)}` : word)).join(' '),
  };
};

/**
 * Places the pauses of finished sentences. `items` are `{ unit, line }`, the
 * unit with its `segments`, `breaks` and `pauses` (buildNaturalUnits) and its
 * translation without marks. Returns, by unit id, `{ at, left, torn }`: `torn`
 * are the silences still in the middle of a thought because a cue ends there
 * and the line has no better place. A line the model could not be asked about
 * is cut by code alone (`unread`), with only its cues' ends placed: the pauses
 * inside its cues are left for Mark pauses. Never fails for a failed call.
 */
export const placePauses = async (items, { targetLanguage = '', apiKey, models, generate = generateText, fatal = () => false, parallel = 4, onProgress } = {}) => {
  const todo = items.filter(({ unit, line }) => unit.breaks?.length && wordsOf(line).length > 1);
  const out = new Map();
  const ask = async (prompt, what) => {
    try {
      const { response } = await generate({
        contents: { role: 'user', parts: [{ text: prompt }] },
        generationConfig: { responseMimeType: 'application/json', temperature: 0.1 },
        effort: 'low',
        models,
        apiKey,
      });
      const parsed = parseJsonResponse(response.text, 'Pause places');
      return new Map((Array.isArray(parsed?.lines) ? parsed.lines : []).map((item) => [String(item?.id ?? ''), item]));
    } catch (err) {
      if (fatal(err)) throw err;
      logger.warn(`${what} skipped: ${err?.message || err}`);
      return null;
    }
  };

  const placeBatch = async (batch) => {
    const answers = await ask(buildPlacesPrompt(batch, targetLanguage), 'Pause places');
    const states = batch.map(({ unit, line }) => {
      const read = answers?.has(unit.id) ? readPlaces(unit, line, answers.get(unit.id)) : null;
      return { unit, line, read, refused: new Set(), chosen: choosePlaces(unit, line, read, { language: targetLanguage }), torn: [] };
    });
    // Read again with its silences: a torn thought moves its silence, and what moved is read once more.
    let open = states.filter((s) => s.read && s.chosen);
    for (let round = 0; round < 2 && open.length; round++) {
      const lines = open.map((s) => heard(s.unit, s.line, s.chosen.at)).filter(Boolean);
      if (!lines.length) break;
      const verdicts = await ask(buildTornPrompt(lines, targetLanguage), 'Pause check');
      if (!verdicts) break;
      const moved = [];
      for (const state of open) {
        const { unit, line, chosen, refused } = state;
        const stops = new Map(stopsOf(unit).map((stop) => [stop.n, stop]));
        const listed = verdicts.get(unit.id)?.torn;
        const torn = (Array.isArray(listed) ? listed : []).map(Number).filter((n) => chosen.at.has(n) && stops.get(n)?.hard);
        state.torn = torn.filter((n) => stops.get(n).must);
        if (!torn.length) continue;
        if (round === 0) {
          torn.forEach((n) => refused.add(chosen.at.get(n)));
          state.chosen = choosePlaces(unit, line, state.read, { language: targetLanguage, refused }) ?? chosen;
          // Still where it was: the cue ends there and the line has no better place.
          state.torn = state.torn.filter((n) => refused.has(state.chosen.at.get(n)));
          if (torn.some((n) => state.chosen.at.get(n) !== chosen.at.get(n))) moved.push(state);
          continue;
        }
        // Nothing reads it a third time: a silence that still tears a thought goes, where the line need not be cut.
        for (const n of torn.filter((k) => !stops.get(k).must)) {
          chosen.at.delete(n);
          chosen.left.push({ n, searching: false });
        }
      }
      open = moved;
    }
    for (const { unit, read, chosen, torn } of states) if (chosen) out.set(unit.id, { ...chosen, torn, ...(!read && { unread: true }) });
  };

  const queue = [];
  for (let i = 0; i < todo.length; i += PLACE_BATCH) queue.push(todo.slice(i, i + PLACE_BATCH));
  let done = 0;
  const worker = async () => {
    while (queue.length) {
      const batch = queue.shift();
      await placeBatch(batch);
      done += batch.length;
      onProgress?.(done, todo.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(Math.max(1, parallel), queue.length) }, worker));
  return out;
};
