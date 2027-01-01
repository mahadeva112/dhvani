/**
 * 3-Step Script (2026-12-14): the team's own three dubbing prompts, run the
 * way they run them by hand in Gemini, as a fourth translation mode beside
 * Fast, Natural and Full (which this file does not touch).
 *
 *   Step 1  translate        STEP1_PROMPT + the timed English table
 *   Step 2  review           STEP2_PROMPT + Step 1's whole reply
 *   Step 3  proof + shorten  STEP3_PROMPT + Step 2's whole reply
 *
 * The prompts are word for word (threeStepPrompts.js); only their
 * "TARGET LANGUAGE:" line is set and their examples, Telugu as the team wrote
 * them, are put in that language (threeStepExamples.js). The English table is the one the team
 * builds by hand (Step1_Input_Timed_English.txt), made here from the cues.
 * Step 3 answers with paragraphs; one more call cuts that script onto the
 * cues with the same words, checked letter for letter, else it is cut by
 * time share. Nothing in the script is changed after Step 3, but in Hindi for
 * the house writing (hindiWriting.js), before it is cut. A Step 3 the user wrote
 * themself is placed as it is.
 */
import { ApiError } from '../../errors.js';
import { logger } from '../../logger.js';
import { lineSyllables } from '../../lib/syllables.js';
import { lostNegation } from '../../lib/translationChecks.js';
import { memoryWords, wishesBlock } from '../../lib/memory.js';
import { inHouseWriting, writingRule } from '../../lib/hindiWriting.js';
import { sampleBlock } from '../../lib/sampleScripts.js';
import { styleBlock } from '../../lib/ownStyles.js';
import { ownLetters } from '../../lib/scriptLetters.js';
import { generateText } from '../textModel.js';
import { parseJsonResponse } from './client.js';
import { writeEffort } from './translation.js';
import { STEP1_PROMPT, STEP2_PROMPT, STEP3_PROMPT } from './threeStepPrompts.js';
import { teamPromptIn, withExamples } from './threeStepExamples.js';

/** The header line of the team's input file, as it is. */
export const TABLE_HEADER =
  '[Segment duration][Gap after segment][Gap after segment in percentage wrt segment length][Total duration available for dubbing segment] [Number of syllables in the segment] [Number of syllables per second] [Relative number of syllables per second] [Number of words] Actual text of segment';

/** Most cues sent in one go: about 3-4 minutes of talk, well inside one reply. */
export const BATCH_MAX_CUES = 40;
/** A batch ends at a sentence end once it has this many cues. */
export const BATCH_MIN_CUES = 25;
/** Batches run side by side; each one runs its three steps in order. */
const PARALLEL = 3;

/** The prompt with its first "TARGET LANGUAGE:" line set to this language. */
export const withLanguage = (prompt, targetLanguage) => prompt.replace(/^TARGET LANGUAGE:.*$/m, `TARGET LANGUAGE: ${targetLanguage}`);

/**
 * The lists of each prompt's LANGUAGE NOTES section, by the kind of note the
 * app keeps per language (Steps window → Language notes). A prompt without a
 * list for a kind does not get those notes.
 */
export const NOTE_LISTS = {
  terms: ["Sadhguru's terms (English term - sense - TARGET LANGUAGE rendering):", "Sadhguru's terms (English term - sense - TARGET LANGUAGE rendering - never use):"],
  spoken: ['Written form -> spoken form for dubbing:', 'Spoken short forms (written -> spoken):'],
  heavy: ['Heavy word -> lighter everyday word or phrase:'],
  wrongSense: ['Words in the wrong sense your reviewers often fix (English - wrong - right):'],
};

const noteLines = (text) =>
  String(text ?? '')
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*[-•*]\s*/, '').trim())
    .filter(Boolean);

/**
 * The prompt with the team's notes for this language written into its
 * LANGUAGE NOTES lists, in place of the two empty "-" lines under each.
 * `notes` is `{ terms, spoken, heavy, wrongSense }`, one entry a line.
 */
export const withNotes = (prompt, notes) => {
  if (!notes) return prompt;
  let out = prompt;
  for (const [kind, headings] of Object.entries(NOTE_LISTS)) {
    const lines = noteLines(notes[kind]);
    if (!lines.length) continue;
    for (const heading of headings) {
      out = out.replace(`${heading}\n-\n-\n`, `${heading}\n${lines.map((line) => `- ${line}`).join('\n')}\n`);
    }
  }
  return out;
};

/** The team's three prompts as they ship, for the Prompts tab to show and go back to. */
export const TEAM_PROMPTS = { step1: STEP1_PROMPT, step2: STEP2_PROMPT, step3: STEP3_PROMPT };

/** The longest prompt a step takes (the team's are about 10 000 letters). */
export const PROMPT_MAX = 60000;

/**
 * A step's prompt: the user's own (Prompts tab) when they wrote one, else the
 * team's. `prompts` is `{ step1, step2, step3 }`; an empty one means the team's.
 */
export const stepPrompt = (prompts, step) => {
  const own = prompts && typeof prompts[step] === 'string' ? prompts[step].trim() : '';
  return own ? own.slice(0, PROMPT_MAX) : TEAM_PROMPTS[step];
};

/**
 * A step's prompt ready to send: its language set, its examples in that
 * language, and the team's notes for it in. The user's own prompt keeps every
 * example they edited, and gets none added.
 */
export const promptFor = (prompts, step, targetLanguage, notes) => {
  const prompt = stepPrompt(prompts, step);
  const inLanguage = prompt === TEAM_PROMPTS[step] ? teamPromptIn(prompt, step, targetLanguage) : withExamples(prompt, targetLanguage);
  return withNotes(withLanguage(inLanguage, targetLanguage), notes);
};

/** What goes over the team's prompt: what this user told the app to always do (lib/memory.js: their wishes, and the words they say one way), the sample script they want it written like, and Hindi's rules of writing. */
const standing = (targetLanguage) => {
  const words = memoryWords(targetLanguage).map(({ word, say }) => `- ${word} → ${say}`);
  const rule = writingRule(targetLanguage);
  const block = `${wishesBlock('tr', targetLanguage)}${words.length ? `\nWORDS THIS USER ALWAYS SAYS THE SECOND WAY:\n${words.join('\n')}\n` : ''}${styleBlock(targetLanguage)}${sampleBlock(targetLanguage)}${rule && `\n${rule}\n`}`;
  return block && `${block.trim()}\n\n`;
};

const wordsOf = (text) => String(text ?? '').trim().split(/\s+/).filter(Boolean);

/**
 * The timed English table for these cues, one line a cue, as the team makes
 * it: duration, gap after, gap %, time available, syllables, syllables a
 * second, speed against the talk's average, words, text. `gapAfter` gives
 * the gap after the last cue (the next cue may be in the next batch). A
 * speaker's name goes before their text where the speaker changes, so the
 * script can put its speaker headings.
 */
export const segmentTable = (cues, { gapAfter = 0, average } = {}) => {
  const sized = cues.map((cue) => {
    const seconds = Math.max(0.01, (Number(cue.endTime) || 0) - (Number(cue.startTime) || 0));
    const syllables = lineSyllables(cue.text);
    return { cue, seconds, syllables };
  });
  const talkRate = average || sized.reduce((s, x) => s + x.syllables, 0) / Math.max(0.01, sized.reduce((s, x) => s + x.seconds, 0));
  const speakers = new Set(cues.map((c) => c.speaker || ''));
  const lines = sized.map(({ cue, seconds, syllables }, i) => {
    const next = cues[i + 1];
    const gap = next ? (Number(next.startTime) || 0) - (Number(cue.endTime) || 0) : gapAfter;
    const rate = syllables / seconds;
    const turn = speakers.size > 1 && (i === 0 || cues[i - 1].speaker !== cue.speaker) && cue.speaker ? `${cue.speaker}: ` : '';
    return `[${seconds.toFixed(2)}s][${gap.toFixed(2)}s][${Math.round((gap / seconds) * 100)}%][${(seconds + Math.max(0, gap)).toFixed(2)}s] [${syllables}] [${rate.toFixed(2)}] [${(rate / (talkRate || 1)).toFixed(2)}] [${wordsOf(cue.text).length}] ${turn}${cue.text}`;
  });
  return [TABLE_HEADER, ...lines].join('\n');
};

/** The talk's average speed in syllables a second, for the "relative" column. */
export const talkRateOf = (cues) => {
  const syllables = cues.reduce((s, c) => s + lineSyllables(c.text), 0);
  const seconds = cues.reduce((s, c) => s + Math.max(0.01, (Number(c.endTime) || 0) - (Number(c.startTime) || 0)), 0);
  return seconds > 0 ? syllables / seconds : 0;
};

/**
 * Cues in batches of at most `max`, each ending where a sentence ends once it
 * has `min` cues (else at the longest gap), so no thought is cut in two.
 */
export const scriptBatches = (cues, { max = BATCH_MAX_CUES, min = BATCH_MIN_CUES } = {}) => {
  const batches = [];
  let at = 0;
  while (at < cues.length) {
    if (cues.length - at <= max) {
      batches.push(cues.slice(at));
      break;
    }
    let end = -1;
    for (let i = at + min - 1; i < at + max; i += 1) {
      if (/[.?!।]["”’']?$/.test(String(cues[i].text).trim())) end = i;
    }
    if (end < 0) {
      let widest = -Infinity;
      for (let i = at + min - 1; i < at + max; i += 1) {
        const gap = (cues[i + 1]?.startTime ?? Infinity) - cues[i].endTime;
        if (gap > widest) {
          widest = gap;
          end = i;
        }
      }
    }
    batches.push(cues.slice(at, end + 1));
    at = end + 1;
  }
  return batches;
};

const SPEAKER_WORDS = ['Sadhguru', 'Questioner', 'Participant', 'Interviewer', 'Speaker \\d+'];
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Step 3's script as plain paragraphs: no fences, no "=== ... ===" headings,
 * no speaker headings (the cues already say who speaks).
 */
export const cleanScript = (reply, speakers = []) => {
  const names = [...SPEAKER_WORDS, ...speakers.filter(Boolean).map(escape)].join('|');
  const heading = new RegExp(`^\\s*(?:${names})\\s*:\\s*`, 'i');
  return String(reply ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/^```[a-z]*\s*$/gim, '')
    .split('\n')
    .filter((line) => !/^\s*===.*===\s*$/.test(line))
    .map((line) => line.replace(heading, '').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
};

/** The script's text with every space and line break taken out, to compare words. */
const squash = (text) => String(text ?? '').replace(/\s+/g, '');

export const buildSplitPrompt = (cues, script, targetLanguage) => `You place a finished ${targetLanguage} dubbing script onto the English segments it was written for. You never change the script.

Each English segment below is a stretch of speech in the video, in order. The ${targetLanguage} script says the same talk. Cut the script into one piece per segment: the piece is the part of the script spoken while that segment plays.

Rules:
- Use every word and every mark of the script exactly once, in the same order, letter for letter. Do not add, drop, fix, translate or move anything.
- Every segment gets at least one word.
- Where the script has "..." it marks the silence between two segments: cut right after it.
- A cut never splits a word.

ENGLISH SEGMENTS (JSON):
${JSON.stringify(cues.map((c) => ({ id: c.id, english: c.text, seconds: Number((c.endTime - c.startTime).toFixed(2)) })), null, 1)}

${targetLanguage.toUpperCase()} SCRIPT:
${script}

Respond with ONLY this JSON:
{"pieces":[{"id":"<the segment id>","text":"<that segment's part of the script>"}]}`;

/** The model's pieces when they use the script's words exactly, every cue has one and nothing is left. */
export const readPieces = (parsed, cues, script) => {
  const list = Array.isArray(parsed?.pieces) ? parsed.pieces : Array.isArray(parsed) ? parsed : [];
  const byId = new Map(list.map((p) => [String(p?.id ?? ''), String(p?.text ?? '').trim()]));
  const pieces = cues.map((c) => byId.get(String(c.id)) ?? '');
  if (pieces.some((p) => !p)) return null;
  if (squash(pieces.join(' ')) !== squash(script.replace(/\n+/g, ' '))) return null;
  return pieces;
};

/**
 * The script cut by time share when the model's cut does not hold: each cue
 * gets the words whose syllables fall in its share of the speaking time, a cut
 * moved to a nearby "...", "," or ";" when there is one.
 */
export const cutByTime = (cues, script) => {
  const words = wordsOf(script.replace(/\n+/g, ' '));
  if (!cues.length) return [];
  if (words.length < cues.length) return cues.map((_, i) => words[i] ?? '');
  const seconds = cues.map((c) => Math.max(0.01, c.endTime - c.startTime));
  const total = seconds.reduce((a, b) => a + b, 0);
  const sylls = words.map((w) => Math.max(1, lineSyllables(w)));
  const all = sylls.reduce((a, b) => a + b, 0);
  const cumulative = [];
  sylls.reduce((sum, s, i) => (cumulative[i] = sum + s), 0);
  const cuts = [];
  let shareSoFar = 0;
  let last = -1;
  for (let c = 0; c < cues.length - 1; c += 1) {
    shareSoFar += seconds[c] / total;
    const target = shareSoFar * all;
    let best = cumulative.findIndex((v) => v >= target);
    if (best < 0) best = words.length - 1;
    for (let d = 0; d <= 3; d += 1) {
      const found = [best - d, best + d].find((i) => i > last && i < words.length - (cues.length - 1 - c) && /(\.\.\.|…|[,;।])$/.test(words[i]));
      if (found !== undefined) {
        best = found;
        break;
      }
    }
    best = Math.min(Math.max(best, last + 1), words.length - (cues.length - c));
    cuts.push(best);
    last = best;
  }
  const pieces = [];
  let from = 0;
  for (const cut of [...cuts, words.length - 1]) {
    pieces.push(words.slice(from, cut + 1).join(' '));
    from = cut + 1;
  }
  return pieces;
};

/** Lines where the English says "not" near a cue and the script around it never does. */
export const negationDoubts = (cues, lines, targetLanguage) => {
  const doubts = [];
  cues.forEach((cue, i) => {
    const near = cues.slice(Math.max(0, i - 1), i + 2);
    const english = cue.text;
    const script = near.map((c) => lines.get(c.id) || '').join(' ');
    if (lostNegation(english, script, targetLanguage)) {
      doubts.push({ cueIds: [cue.id], english, problem: 'The English says "not" here; the script around this line does not seem to.' });
    }
  });
  return doubts;
};

/**
 * The models for one call: the user's pick for that step (Steps window →
 * Models) when there is one, else the app's own translation models.
 */
const modelsFor = (options, step) => {
  const picked = String(options.stepModels?.[step] ?? '').trim();
  return picked ? [picked] : options.models;
};

const ask = async (generate, text, { apiKey, models, json = false, temperature = 0.3 } = {}) => {
  const { response, modelUsed } = await generate({
    contents: { role: 'user', parts: [{ text }] },
    generationConfig: { temperature, ...(json && { responseMimeType: 'application/json' }) },
    effort: writeEffort(),
    models,
    apiKey,
  });
  return { text: String(response?.text ?? '').trim(), modelUsed };
};

const truncated = (reply) => /\[TRUNCATED\b/i.test(reply);

/**
 * The three steps over one batch, then its cut onto the cues. A batch whose
 * reply was cut short runs again as two halves.
 */
const runBatch = async (batch, context) => {
  const { generate, targetLanguage, gapAfter, average, say, number, options, notes, prompts = null, from = 1, given = {} } = context;
  const table = segmentTable(batch, { gapAfter, average });
  // Run again from a step (Steps window): the steps before it are the user's text, as given.
  let one = { text: given.step1 ?? '' };
  if (from <= 1) {
    say(`Batch ${number}: Step 1 of 3, translating...`);
    one = await ask(generate, `${standing(targetLanguage)}${promptFor(prompts, 'step1', targetLanguage, notes)}\n${table}`, { ...options, models: modelsFor(options, 'step1') });
    if (truncated(one.text) && batch.length > 8) return splitAndRun(batch, context);
  }
  let two = { text: given.step2 ?? '' };
  if (from <= 2) {
    say(`Batch ${number}: Step 2 of 3, reviewing...`);
    two = await ask(generate, `${standing(targetLanguage)}${promptFor(prompts, 'step2', targetLanguage, notes)}\n${one.text}`, { ...options, models: modelsFor(options, 'step2') });
  }
  let three = { text: given.step3 ?? '' };
  if (from <= 3) {
    say(`Batch ${number}: Step 3 of 3, proofing and shortening...`);
    three = await ask(generate, `${standing(targetLanguage)}${promptFor(prompts, 'step3', targetLanguage, notes)}\n${two.text}`, { ...options, models: modelsFor(options, 'step3') });
    if (truncated(three.text) && batch.length > 8 && from <= 1) return splitAndRun(batch, context);
  }
  const written = cleanScript(three.text, [...new Set(batch.map((c) => c.speaker))]);
  const script = from <= 3 ? inHouseWriting(ownLetters(written, targetLanguage), targetLanguage) : written;
  if (!script) throw new ApiError('Step 3 came back without a script.', { status: 502, code: 'bad_model_output', retryable: true });

  say(`Batch ${number}: placing the script on the lines...`);
  let pieces = null;
  for (let attempt = 0; attempt < 2 && !pieces; attempt += 1) {
    try {
      const cut = await ask(generate, buildSplitPrompt(batch, script, targetLanguage), { ...options, models: modelsFor(options, 'place'), json: true, temperature: 0 });
      pieces = readPieces(parseJsonResponse(cut.text, '3-Step Script placing'), batch, script);
    } catch (err) {
      logger.warn(`3-Step Script: placing batch ${number} failed (${err?.message}).`);
    }
  }
  const byTime = !pieces;
  if (byTime) pieces = cutByTime(batch, script);
  return {
    pieces: batch.map((c, i) => [c.id, pieces[i]]),
    steps: [
      {
        cueIds: batch.map((c) => c.id),
        gapAfter: Number(gapAfter.toFixed(2)),
        step1: one.text,
        step2: two.text,
        step3: script,
        // Which model wrote each step (a step given by the user keeps what it had).
        models: { step1: one.modelUsed ?? given.models?.step1 ?? null, step2: two.modelUsed ?? given.models?.step2 ?? null, step3: three.modelUsed ?? given.models?.step3 ?? null },
        ...(byTime && { placedByTime: true }),
      },
    ],
    modelUsed: three.modelUsed ?? two.modelUsed ?? one.modelUsed,
    byTime: byTime ? 1 : 0,
  };
};

const splitAndRun = async (batch, context) => {
  const half = Math.ceil(batch.length / 2);
  const first = await runBatch(batch.slice(0, half), { ...context, gapAfter: batch[half].startTime - batch[half - 1].endTime, number: `${context.number}a` });
  const second = await runBatch(batch.slice(half), { ...context, number: `${context.number}b` });
  return { pieces: [...first.pieces, ...second.pieces], steps: [...first.steps, ...second.steps], modelUsed: second.modelUsed ?? first.modelUsed, byTime: first.byTime + second.byTime };
};

/**
 * Translates `cues` with the team's three prompts. Returns the shape
 * /pipeline/retranslate expects: `translations` (cue id → line),
 * `pausedTexts` (none: the script's own "..." stay in the lines),
 * `modelUsed`, `missingIds`, `doubts`, plus `steps` (each batch's Step 1, 2
 * and 3 text).
 */
const usableCues = (cues) =>
  cues
    .map((cue) => ({ ...cue, id: String(cue.id), text: String(cue.text ?? '').trim() }))
    .filter((cue) => cue.text)
    .sort((a, b) => a.startTime - b.startTime);

export const translateThreeStep = async (cues, { targetLanguage, apiKey, models, stepModels = null, onProgress, languageNotes = null, prompts = null, generate = generateText } = {}) => {
  const sorted = usableCues(cues);
  if (!sorted.length) return { translations: new Map(), pausedTexts: new Map(), modelUsed: null, translatedCount: 0, missingIds: [], doubts: [], steps: [] };

  const average = talkRateOf(sorted);
  const batches = scriptBatches(sorted);
  let done = 0;
  const say = (message) => onProgress?.({ stage: 'translating', step: 'translate', batch: done + 1, batchCount: batches.length, message });

  const results = new Array(batches.length);
  let next = 0;
  const worker = async () => {
    while (next < batches.length) {
      const index = next;
      next += 1;
      const batch = batches[index];
      const after = batches[index + 1]?.[0];
      results[index] = await runBatch(batch, {
        generate,
        targetLanguage,
        gapAfter: after ? after.startTime - batch[batch.length - 1].endTime : 0,
        average,
        say,
        number: index + 1,
        options: { apiKey, models, stepModels },
        notes: languageNotes,
        prompts,
      });
      done += 1;
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, batches.length) }, worker));

  const translations = new Map(results.flatMap((r) => r.pieces).filter(([, text]) => text));
  const missingIds = sorted.filter((c) => !translations.get(c.id)).map((c) => c.id);
  const byTime = results.reduce((s, r) => s + r.byTime, 0);
  logger.info(`3-Step Script: ${sorted.length} cues in ${batches.length} batch(es); ${byTime} batch(es) placed by time share.`);
  return {
    translations,
    pausedTexts: new Map(),
    modelUsed: results.find((r) => r.modelUsed)?.modelUsed ?? null,
    translatedCount: translations.size,
    missingIds,
    doubts: negationDoubts(sorted, translations, targetLanguage),
    steps: results.flatMap((r) => r.steps),
    talkRate: Number(average.toFixed(3)),
  };
};

/**
 * One part run again from a step, as the Steps window asks: `from` 2 sends
 * `step1` (the user's text) to Step 2 and on; 3 sends `step2` to Step 3; 4
 * only places `step3` on the lines. `cues` are that part's cues with
 * `gapAfter` the silence after its last one. Returns its lines and steps.
 */
export const continueThreeStep = async (cues, { targetLanguage, from, step1 = '', step2 = '', step3 = '', stepModelsUsed = null, gapAfter = 0, average, languageNotes = null, prompts = null, apiKey, models, stepModels = null, generate = generateText } = {}) => {
  const batch = usableCues(cues);
  const start = Number(from);
  if (!batch.length) throw new ApiError('This part has no lines.', { status: 400, code: 'no_cues' });
  if (![2, 3, 4].includes(start)) throw new ApiError('Say which step to run from: 2, 3 or 4.', { status: 400, code: 'bad_step' });
  const given = { step1, step2, step3, models: stepModelsUsed || {} };
  const needed = { 2: 'step1', 3: 'step2', 4: 'step3' }[start];
  if (!String(given[needed]).trim()) throw new ApiError(`The text of ${needed.replace('step', 'Step ')} is empty.`, { status: 400, code: 'empty_step' });
  const out = await runBatch(batch, {
    generate,
    targetLanguage,
    gapAfter,
    average: average || talkRateOf(batch),
    say: () => {},
    number: 1,
    options: { apiKey, models, stepModels },
    notes: languageNotes,
    prompts,
    from: start,
    given,
  });
  return {
    translations: Object.fromEntries(out.pieces.filter(([, text]) => text)),
    steps: out.steps[0],
    modelUsed: out.modelUsed ?? null,
    doubts: negationDoubts(batch, new Map(out.pieces), targetLanguage),
  };
};
