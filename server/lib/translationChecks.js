import { lineSyllables } from './syllables.js';
import { PAUSE_SPLIT, withoutSplits } from './translationPauses.js';
import { examplesBlock } from './translationExamples.js';
import { speakerField, speakerGenderRule, speakerGenderReview } from './speakerGender.js';
import { bookishWordsIn, writtenForEnglish } from './spokenWords.js';
import { strayWords } from './scriptLetters.js';

/**
 * Checks on a fresh translation that code can make better than the model can:
 * the model is told each cue's syllable budget but can't count syllables, and
 * it sometimes ends a sentence in a different cue than the speaker did. Both
 * show up in the dub as a line that runs long or a pause in the wrong place,
 * so they are found here, counted the way Sync counts (syllables.js), and the
 * cues that miss are sent back to the model once with the exact numbers.
 *
 * Nothing here changes a translation by itself: a fix is only taken when it
 * leaves the cues closer to their budgets and sentence ends than before.
 */

/** A cue may run this much past its budget before it counts as long: a voice's rate varies about as much from line to line. */
export const LONG_SHARE = 0.15;
/** ...and by at least this many syllables, so short cues are not sent back over one syllable. */
export const LONG_MIN_SYLLABLES = 2;
/**
 * A cue this much under its budget counts as short: the voice falls silent
 * while the speaker is still talking. Only when it is also at least
 * SHORT_MIN_SYLLABLES under, and says fewer syllables than its own English,
 * which these languages almost never do unless part of the line moved to a
 * neighbouring cue or was left out. A short English line said slowly
 * ("Nowhere.") is not short: nothing is missing from it.
 */
export const SHORT_SHARE = 0.3;
export const SHORT_MIN_SYLLABLES = 4;
/**
 * Cues with less time than this many syllables are not judged on their own: a
 * one-word cue ("situation.") carries the end of its sentence, and squeezing
 * it only makes the model move that word away and fill the cue with a word
 * the speaker never said. Such a cue is judged together with the cue before
 * it in the same sentence (lengthUnits), the way Chunk sync joins them.
 */
export const MIN_JUDGED_SYLLABLES = 4;
/** A batch whose syllables past their budgets are more than this share of its whole budget is translated once more. */
export const OUTLIER_SHARE = 0.15;

/** Square-bracketed sound notes ([laughs]) are not said, so they are not counted. */
const spoken = (text) => String(text ?? '').replace(/\[[^\]]*\]/g, ' ');

/**
 * Numbers and symbols left in a line ("100%", "&"): the voice has to guess
 * how to say them, and syllables.js counts none of their syllables, so a
 * line holding one runs longer than it is measured.
 */
export const unsaidMarks = (text) => spoken(text).match(/\p{Nd}+(?:[.,:]\p{Nd}+)*|[%&@#+=/$€£₹]/gu) ?? [];

/**
 * About how many syllables a number or symbol takes to say, so a line
 * that still has one is not measured short: a number about two, plus two
 * for each further digit that is not a zero (100 "a hundred", 1947
 * "nineteen forty-seven"); "%" about three ("percent", "प्रतिशत"); other
 * symbols about two.
 */
const markSyllables = (mark) => {
  if (/\p{Nd}/u.test(mark)) {
    const digits = mark.replace(/\P{Nd}/gu, '');
    return 2 + 2 * [...digits.slice(1)].filter((d) => !/[0०০੦૦୦௦౦೦൦]/u.test(d)).length;
  }
  return mark === '%' ? 3 : 2;
};

/** Syllables the voice says for a translated line: its words (syllables.js) and an estimate for numbers and symbols left in it. */
export const dubSyllables = (text) => lineSyllables(spoken(text)) + unsaidMarks(text).reduce((sum, mark) => sum + markSyllables(mark), 0);

/** A sentence-ending mark, before any closing quotes or brackets. "..." and "…" trail off and don't count either way. */
const ENDS_SENTENCE = /(?<!\.)[.?!।॥|]["'”’»)\]]*$/u;
const TRAILS_OFF = /(\.\.\.|…)["'”’»)\]]*$/u;

/** 'end' when `text` ends a sentence, 'open' when it doesn't, null when it trails off (either reading is fine). */
export const sentenceEnding = (text) => {
  const line = String(text ?? '').trim();
  if (!line || TRAILS_OFF.test(line)) return null;
  return ENDS_SENTENCE.test(line) ? 'end' : 'open';
};

/**
 * The cues judged for length, as groups of ids with their budget: each cue
 * with a budget on its own, except that a cue under MIN_JUDGED_SYLLABLES
 * joins the cue before it when that cue's English sentence carries on into
 * it. A tiny cue that starts a sentence (or the batch) is not judged.
 *
 * @returns {{ids: string[], target: number}[]}
 */
export const lengthUnits = (cues) => {
  const units = [];
  let last = null;
  for (const [index, cue] of cues.entries()) {
    if (!cue.syllables) {
      last = null;
      continue;
    }
    const before = cues[index - 1];
    if (cue.syllables < MIN_JUDGED_SYLLABLES) {
      if (last && before && sentenceEnding(before.text) !== 'end') {
        last.ids.push(cue.id);
        last.target += cue.syllables;
      }
      continue;
    }
    last = { ids: [cue.id], target: cue.syllables };
    units.push(last);
  }
  return units;
};

const unitSyllables = (unit, translations) => unit.ids.reduce((sum, id) => sum + dubSyllables(translations.get(id)), 0);

/** Syllables in a unit's English, the most a line that kept all of it can fall below. */
const unitSourceSyllables = (unit, byId) => unit.ids.reduce((sum, id) => sum + lineSyllables(spoken(byId.get(id)?.text)), 0);

const isShort = (syllables, target, source) =>
  syllables < target * (1 - SHORT_SHARE) && target - syllables >= SHORT_MIN_SYLLABLES && syllables < source;

/**
 * What is off with each translated cue: `long` (with its syllables and
 * budget, and `ids` when a tiny cue is judged with the one before it), `short`
 * (the same, for a cue far under its budget that says less than its English), `end`
 * (the English ends a sentence here and the translation runs on), `open`
 * (the translation ends a sentence the English carries on), `unsaid` (a
 * number or symbol left as digits, with `marks`), or `empty`. Cues without a
 * budget are only checked for sentence ends and numbers.
 *
 * @param {{id: string, text: string, syllables?: number|null}[]} cues
 * @param {Map<string,string>} translations
 * @returns {{id: string, ids?: string[], kind: 'long'|'short'|'end'|'open'|'unsaid'|'empty', syllables?: number, target?: number, marks?: string[]}[]}
 */
export const cueIssues = (cues, translations) => {
  const issues = [];
  const units = new Map(lengthUnits(cues).map((unit) => [unit.ids[0], unit]));
  const byId = new Map(cues.map((cue) => [cue.id, cue]));
  for (const cue of cues) {
    const text = translations.get(cue.id);
    if (!text?.trim()) {
      issues.push({ id: cue.id, kind: 'empty' });
      continue;
    }
    const unit = units.get(cue.id);
    if (unit) {
      const syllables = unitSyllables(unit, translations);
      if (syllables > unit.target * (1 + LONG_SHARE) && syllables - unit.target >= LONG_MIN_SYLLABLES) {
        issues.push({ id: cue.id, ...(unit.ids.length > 1 && { ids: unit.ids }), kind: 'long', syllables, target: unit.target });
      } else if (isShort(syllables, unit.target, unitSourceSyllables(unit, byId))) {
        issues.push({ id: cue.id, ...(unit.ids.length > 1 && { ids: unit.ids }), kind: 'short', syllables, target: unit.target });
      }
    }
    const source = sentenceEnding(cue.text);
    const dub = sentenceEnding(text);
    if (source && dub && source !== dub) issues.push({ id: cue.id, kind: source === 'end' ? 'end' : 'open' });
    const marks = unsaidMarks(text);
    if (marks.length) issues.push({ id: cue.id, kind: 'unsaid', marks });
  }
  return issues;
};

/**
 * How far the cues are from right, to compare a fix against what it replaces:
 * the syllables past every budget, half the syllables missing from a short
 * cue (a silence is easier on the dub than a line running over the next),
 * plus a few for every misplaced sentence end, number left in digits or empty
 * cue. Lower is better.
 */
export const issueScore = (cues, translations) => {
  let score = 0;
  for (const issue of cueIssues(cues, translations)) {
    if (issue.kind === 'long') score += issue.syllables - issue.target;
    else if (issue.kind === 'short') score += (issue.target - issue.syllables) / 2;
    else if (issue.kind === 'empty') score += 20;
    else score += 3;
  }
  return score;
};

/**
 * True when a batch came back far too long to fix line by line: the
 * syllables past every judged budget add up to more than OUTLIER_SHARE of
 * the batch's whole budget. Such a batch is worth translating again.
 */
export const isOutlier = (cues, translations) => {
  const units = lengthUnits(cues);
  const budget = units.reduce((sum, unit) => sum + unit.target, 0);
  if (!budget) return false;
  const extra = units.reduce((sum, unit) => sum + Math.max(0, unitSyllables(unit, translations) - unit.target), 0);
  return extra > budget * OUTLIER_SHARE;
};

/** Just the cues that run long, for a second length pass. */
export const longIssues = (cues, translations) => cueIssues(cues, translations).filter((issue) => issue.kind === 'long');

/** A line sent back for its length a second time: what the first try did, so this one goes another way. */
const secondTry = (issue) => {
  if (!issue.again) return '';
  return issue.tried
    ? ` A shorter line was tried and lost meaning${issue.lost ? ` (${issue.lost})` : ''}: "${issue.tried}". Find another that loses nothing.`
    : ' It was shortened once and is still too long: say it in another sentence shape, not only with a word less.';
};

const describeIssue = (issue) => {
  if (issue.kind === 'long' && issue.ids) {
    return `- ids ${issue.ids.join(', ')} together (the last is only a word or two, spoken straight on): ${issue.syllables} syllables, the voice has time for about ${issue.target} across them. Say the same thing in fewer syllables; keep the last cue as the end of the sentence.`;
  }
  if (issue.kind === 'long') {
    return `- id ${issue.id}: ${issue.syllables} syllables, the voice has time for about ${issue.target}. Say the same thing in fewer syllables, or move a word to the next or previous cue of the same sentence if that cue has room.${secondTry(issue)}`;
  }
  if (issue.kind === 'short') {
    const which = issue.ids ? `ids ${issue.ids.join(', ')} together` : `id ${issue.id}`;
    return `- ${which}: only ${issue.syllables} syllables where the voice has time for about ${issue.target}, so it falls silent while the speaker is still talking. Say all of this cue's English here: if part of it moved to the cue before or after, bring it back, and use fuller natural wording. Never add an idea the speaker did not say.`;
  }
  if (issue.kind === 'unsaid') {
    return `- id ${issue.id}: ${issue.marks.map((mark) => `"${mark}"`).join(', ')} is written in digits or symbols; write it out in words, the way it is said aloud.`;
  }
  if (issue.kind === 'term') {
    return `- id ${issue.id}: the key term "${issue.english}" is said as "${issue.translated}" elsewhere in this talk; say it with that same word here, in a natural line.`;
  }
  if (issue.kind === 'bookish') {
    return `- id ${issue.id}: "${issue.said}" is a written, bookish word that people rarely say aloud. Say that part the way a ${issue.language} speaker says it (for example ${issue.say}), as a natural line with the same meaning and about the same length.`;
  }
  if (issue.kind === 'script') {
    return `- id ${issue.id}: ${issue.words.map((word) => `"${word}"`).join(', ')} is written in the letters of another language. Write it in ${issue.language} letters, as the ${issue.language} word people say, and change nothing else.`;
  }
  if (issue.kind === 'repetition') {
    return `- id ${issue.id}: remove this needless echo: ${issue.problem}. Use a shared word once across a list when natural. Keep every item, its owner, speaker emphasis, wordplay and all line and pause marks. Change only the redundant wording.`;
  }
  if (issue.kind === 'meaning') {
    return `- id ${issue.id}: a reviewer found: ${issue.problem}. Say exactly what the English says, no more and no less, in natural spoken words and the language's own sentence shape, never the English word order.`;
  }
  if (issue.kind === 'offline') {
    return `- id ${issue.id}: the pieces between the marks do not line up with the English: ${issue.problem}. Say the sentence again in a natural spoken order where each piece says what the same piece of the English says (speech allows an afterthought: "most people run every day, ${LINE_SPLIT} without knowing where they go"), with the same marks, the same meaning and everyday words. Only where the language cannot say it in that order, keep the order it needs.`;
  }
  if (issue.kind === 'pauses') {
    return `- id ${issue.id}: the English has ${issue.want} "${PAUSE_SPLIT}" (where the speaker stops) and the line has ${issue.have}. Put exactly ${issue.want} "${PAUSE_SPLIT}" in the line, each between the same ideas as in the English, as near as the language's word order allows.`;
  }
  if (issue.kind === 'end') return `- id ${issue.id}: the English sentence ends in this cue; end the sentence here too.`;
  if (issue.kind === 'open') return `- id ${issue.id}: the English sentence carries on into the next cue; do not end the sentence here.`;
  return `- id ${issue.id}: the translation is empty.`;
};

/**
 * Asks for the cues that missed, with the counts. The cues around them come
 * along with their syllable budgets, because a word may move to a
 * neighbouring cue of the same sentence; the model returns only the cues it
 * changes.
 */
/** The rule that keeps a fix from losing the speaker's pauses, when the cues have any. */
/** The target language's worked examples, so a fix rebuilds a line the way the translation was told to. */
const examplesSection = (targetLanguage) => {
  const examples = examplesBlock(targetLanguage);
  return examples ? `\n${examples}` : '';
};

const keepPausesRule = (cues) =>
  cues.some((cue) => cue.pausedText)
    ? `\n- A "${PAUSE_SPLIT}" is where the speaker paused, and the voice pauses there too. Keep every "${PAUSE_SPLIT}" a translation has, in the same place between the same ideas.`
    : '';

/** Natural translation's mark where one subtitle line ends and the next begins while the speaker runs on. */
const LINE_SPLIT = '¦';

const keepLineSplitsRule = (cues, translations) =>
  cues.some((cue) => String(translations.get(cue.id) ?? '').includes(LINE_SPLIT))
    ? `
- A "${LINE_SPLIT}" is where one subtitle line ends and the next begins; the English shows the same marks. Keep as many "${LINE_SPLIT}" as the line has, each at the matching place, between whole phrases: never between a word and its postposition, case ending or helper verb, and never inside a pair joined by "and" or "or" ("fear and resistance").`
    : '';

/** Natural translation's fix (`spoken`) also keeps each word's picture and every word of a short sentence. */
const spokenFixRules = () => `
- Never swap a word for one that gives another picture: a village temple is not a church, a mosque, a dargah or a mazar; a monk is not a priest.
- A short sentence keeps every noun and verb its English has: shortening "the book you gave me" never drops "gave" or turns it into "a gift book". If a sentence cannot be shorter without losing a word, leave it as long as it is.
- To shorten, first drop what only repeats or stresses what is already said (a pronoun said twice, "out" after "came", an "even" or "any" added for stress), then pick shorter everyday words. Never drop "all", "not", a number, a name, or a noun or verb the English has, and keep the joining words the language needs ("that", "who", "where").
- Never shorten by swapping an everyday word or phrase for a bookish, written or classical one: an everyday line a syllable or two long is better.`;

export const buildFixPrompt = ({ cues, translations, issues, targetLanguage, customPrompt = '', brief = null, spoken = false, options = false }) => {
  // `options`: a line that runs long comes back with up to three wordings, so code can take the
  // shortest one that keeps every idea instead of the model cutting meaning to reach one length.
  const offersOptions = options && issues.some((issue) => issue.kind === 'long');
  const rows = cues.map((cue) => ({
    id: cue.id,
    ...speakerField(cue),
    english: cue.markedText ?? cue.pausedText ?? cue.text,
    translation: translations.get(cue.id) ?? '',
    ...(cue.syllables && { syllables: cue.syllables, now: dubSyllables(translations.get(cue.id)) }),
  }));
  return `You are revising a ${targetLanguage} dubbing translation so it can be spoken in sync with the original video.
${customPrompt.trim() ? `\nTRANSLATION STYLE (keep following it):\n${customPrompt.trim()}\n` : ''}${briefBlock(brief)}${examplesSection(targetLanguage)}
"syllables" is about how many ${targetLanguage} syllables the voice says in the time the speaker took for that cue; "now" is what the translation has.

FIX THESE CUES
${issues.map(describeIssue).join('\n')}

RULES
- Keep every idea, emphasis, negation, number and name. Shorten by wording, never by leaving meaning out, and never by swapping a word for a shorter one that means something else ("beings" are not "people", "emperors" are not "kings"), never by folding a pair of words into one. A "not" stays on the part it denies: "this doesn't mean they are shy" never becomes "this means they are not shy". An English word the line already uses because people say it stays; never put a written word in its place because it is shorter.${spoken ? spokenFixRules() : ''}
- Change only the cues listed above and, when a word moves, its neighbour in the same sentence. Do not shorten cues that already fit.
- Keep the language's normal word order; never invert it or turn poetic to save syllables. If a line cannot fit without becoming unclear or unnatural, keep a clear natural line that runs a little long.
- Never fill a cue with a word the speaker did not say. Copy sound notes in square brackets ([laughs]) exactly as they are.
- Natural spoken ${targetLanguage}, never word for word from the English.
- A word may move only to the next or previous cue of the same sentence, and only into a cue that has room.${keepPausesRule(cues)}${keepLineSplitsRule(cues, translations)}
- Return only the cues you change, each with its id copied verbatim. Never return an empty cue.${offersOptions ? `
- For a cue listed as too long, also give "options": up to three other ways to say the same line, each keeping every idea, noun, verb, negation, number and name of the English, each in everyday spoken words and with the same marks. Say it differently (another sentence shape, shorter everyday words, a repeat or filler dropped), never by leaving meaning out. If the line cannot be said shorter without losing meaning, give no options and return the line as it is.` : ''}
${speakerGenderRule(cues, targetLanguage)}
CUES (JSON):
${JSON.stringify(rows, null, 2)}

Respond with ONLY this JSON:
{"translations":[{"id":"<the same id>","translatedText":"<revised ${targetLanguage} line>"${offersOptions ? ',"options":["<another wording with the same meaning>"]' : ''}}]}`;
};

/**
 * Asks a strict reviewer whether the translation, sentence by sentence, still
 * says what the English says. Only meaning is judged, never style or length.
 */
/**
 * Natural translation's own review asks for more (`spoken`): a word that paints another picture, a
 * kept "uh" or search-repeat, an unclear "it", and a sentence that follows the English clause by
 * clause. Full and Fast keep the review as it was.
 */
const spokenReviewRules = (targetLanguage) => `
Also report as a problem, because a listener hears the wrong thing:
- a word that gives a different picture than the English: another religion, kind of place, person or thing, even if a dictionary allows it (a village temple said as a church, a mosque, a dargah or a mazar, also inside an "X or Y"; a monk said as a priest);
- an "it", "that" or "this" left so the listener cannot tell what it means, where the English makes it clear;
- a hesitation sound ("uh", "um", "er" or the ${targetLanguage} sound for it) or a word the speaker repeated while searching ("a sort of a hall sort of place") kept in the translation;
- a short phrase that lost one of its words or who does what ("the book you gave me" said as "a gift book" or just "the book");
- an Indian-English turn of phrase said word for word so it means something else ("somewhere I felt it was wrong" said with "somewhere" as a place, where it means "deep down, in some way");
- a person spoken of with another respect form (pronoun or verb form, respectful or familiar) than earlier in these sentences, or the listener addressed with another form of "you".
`;

/**
 * Full translation's review also lists bookish words (`register`): the fixed
 * lists of spokenWords.js only know the plainest cases, so a written word
 * outside them (Bengali আবশ্যক, উপলব্ধি) is found by the reviewer and sent
 * back the same way (readRegisterIssues).
 */
const registerRules = (targetLanguage) => `

Separately, as "bookish", list every word of the translation that a ${targetLanguage} speaker would not say aloud in a talk or a film: a written, literary, officialese or classical (Sanskrit- or Persian-made) word where everyday speech has a common word or a short phrase for the same idea, a written verb form or ending where speech has its own, an abstract noun people would say as a short clause with a verb. Give each word exactly as the translation writes it, with what a speaker says instead. Leave out a spiritual term the speaker means as one (mukti, sadhana), a name, and a word careful speakers do say aloud. Leave it empty when every word is spoken ${targetLanguage}.`;

/**
 * Full translation's review also sees where each sentence breaks into lines
 * (`marked`): the English and the translation keep their "‖" and "¦", and the
 * reviewer reports a piece that says what another English piece says, so the
 * voice would say it at the wrong moment (readOfflineIssues).
 */
const markedRules = (targetLanguage) => `

The English and the translation show where the sentence breaks into lines: "${PAUSE_SPLIT}" where the speaker stops, "${LINE_SPLIT}" where a subtitle line ends while they talk on. The voice says each piece at the time of the same English piece. Ignore the marks when you judge the meaning. Separately, as "offLine", say where a piece of the translation says something that is in a different piece of the English (an idea moved across a mark), when a natural spoken ${targetLanguage} order exists that would keep it in its own piece: speech allows an afterthought ("most people run every day, ${LINE_SPLIT} without knowing where they go"). A verb or ending that ${targetLanguage} must put later in the same sentence is not off. Leave it empty when every piece says what its English piece says.`;

export const buildMeaningReviewPrompt = ({ cues, translations, targetLanguage, spoken = false, register = false, marked = false, compact = false }) => `You are a strict reviewer checking a ${targetLanguage} dubbing translation against the English it was translated from.

The translation is meant to be free, not word for word, and a word may sit one cue earlier or later than in the English. Judge each sentence as a whole, across its cues.

Report a problem only when the meaning changed:
- an idea, example, condition, comparison, number or name is missing, or one was added;
- a negation was lost or added, or now denies another part ("this doesn't mean they are shy" said as "this means they are not shy"), or certainty changed ("may" became "will", "some" became "all");
- a question became a statement or the other way round, or a quote has the wrong speaker;
- a key word was swapped for one that means something else, even if shorter: a narrower or broader word ("emperors" as "kings", "men" as "people", "civilization" as "culture", "revered" as "worshipped"), or a different kind of thing ("beings" as "people", "humans", "creatures" or "animals");
- a deliberate pair was folded into one word ("controlled and ruled" said only as "ruled");
- who does what to whom changed: the doer and the one it is done to swapped, or an action given to the wrong person;
- a describing word or phrase now describes something else;
- the tense or aspect changed (did, does, will do, has done, keeps doing), or how two clauses relate (because, if, although, but, so);
- the translation says something the English does not;${speakerGenderReview(cues)}
Do not report style, word choice, length or word order as a meaning problem, nor a small connective ("and", "so", "then") or a subject the language needs that the English left implicit.${spoken ? spokenReviewRules(targetLanguage) : ''}

Separately, as "englishShaped", say where a sentence keeps the English sentence shape where a native ${targetLanguage} speaker would build it differently: a "which / who / that" part left trailing after its word, "that"-clauses, tag questions or words like "just" and "only" placed as in English, an English idiom said word for word. Report it only when a native speaker would clearly not say it that way. Leave it empty when the sentence sounds the way ${targetLanguage} is spoken, even if its order is close to the English, and never for formality or word choice.${spoken ? ` Also report a sentence that follows the English clause by clause so it sounds translated ("I went there simply because somewhere, what they do, it pulled me" kept in that order), where a ${targetLanguage} speaker would first say what it is about and then the rest.` : ''}${register ? registerRules(targetLanguage) : ''}${marked ? markedRules(targetLanguage) : ''}

HOW TO CHECK
For every English sentence:
1. Put its cues' translations together and translate that back into English literally: what it actually says, not what it was meant to say.
2. List the key words of the English sentence: the nouns, main verbs and qualifiers its meaning rests on (not "is", "have", "that", "a", "you", "need" and the like). Give the literal English of how the translation carries each, or "" when it has nothing for it.
3. Mark "same" false only when the idea of that word is missing or became something else, by the rules above. A natural expression of the same idea is the same: "people think you need an investigation" said as "people think you should be investigated" keeps every word; "anyone on the spiritual path" said as "spiritual seekers" keeps it.

CUES (JSON):
${JSON.stringify(cues.map((cue) => ({ id: cue.id, ...speakerField(cue), english: marked ? cue.markedText ?? cue.text : cue.text, translation: marked ? String(translations.get(cue.id) ?? '').trim() : withoutSplits(translations.get(cue.id)) })), null, 2)}

${compact ? `Check every key word silently. Report only changed or missing words in "words" (empty array if none). A possessive shared across a list can be stated once. Flag lost wordplay when the speaker's point depends on repeating the same word.
Separately in "repetition", quote only avoidable echoes a native speaker would drop, including a possessive repeated before every item in a plain list. Ignore repeats required by grammar, ownership changes, contrast, deliberate rhythm, emphasis, punchlines and recurring key terms. Leave empty when uncertain.
Return a JSON object with a "sentences" array, one entry per sentence. For a correct sentence include only its "ids" field. Omit empty fields. For problems use the relevant fields below:
{"sentences":[{"ids":["<id>"],"words":[{"english":"<changed word>","translatedAs":"<literal sense or empty>","same":false}],"problem":"<other meaning change>","englishShaped":"<unnatural English structure>","repetition":"<needless echo or empty>"}]}` : `Respond with ONLY this JSON, one entry per English sentence, "problem" empty when the sentence keeps its meaning:
{"sentences":[{"ids":["<id>", "..."],"backTranslation":"<literal English of the translation>","words":[{"english":"<word>","translatedAs":"<literal English of the translation's word, or empty>","same":true}],"problem":"<anything else missing, added or changed, in English; empty if nothing>","englishShaped":"<what follows English instead of ${targetLanguage}, in English; empty if nothing>"${register ? `,"bookish":[{"word":"<the word as the translation writes it>","say":"<what a speaker says instead>"}]` : ''}${marked ? `,"offLine":"<which piece says what another English piece says, in English; empty if every piece is in its place>"` : ''}}]}`}`;

/** Asks for the cues the reviewer found, with what it found. */
export const buildMeaningFixPrompt = ({ cues, translations, problems, targetLanguage, customPrompt = '', brief = null }) => `You are correcting a ${targetLanguage} dubbing translation where a reviewer found the meaning changed or the sentence shaped like English.
${customPrompt.trim() ? `\nTRANSLATION STYLE (keep following it):\n${customPrompt.trim()}\n` : ''}${briefBlock(brief)}${examplesSection(targetLanguage)}
WHAT THE REVIEWER FOUND
${problems.map((p) => `- ids ${p.ids.join(', ')}: ${p.problem}`).join('\n')}

RULES
- Restore exactly what the English says, nothing more. Keep the rest of each line as it is.
- Restore the idea in natural spoken ${targetLanguage}, the way a native speaker says it: never copy the English wording, word order or sentence shape to restore it.
- Keep each line as spoken as it is now: the same everyday, colloquial forms and the English words it already uses. Never make a line bookish or formal.
- Add nothing the English does not say: no "only", "also" or "even", no verb of your own (gave, showed), no "like" or "as if" that turns what he states into a comparison.
- Where it "reads like English", build that sentence again the way ${targetLanguage} builds it, by whole phrases and clauses. Its meaning stays exactly the same: the same ideas, who does what to whom, tense, negation and certainty. A word moves only to the next or previous cue of the same sentence, and each sentence still ends in the cue it ended in.
- Stay within the time: "syllables" is about how many ${targetLanguage} syllables the voice has in that cue. Make room by tighter wording elsewhere in the line, not by running long.${keepPausesRule(cues)}
- Return only the cues you change, each with its id copied verbatim.
${speakerGenderRule(cues, targetLanguage)}
CUES (JSON):
${JSON.stringify(cues.map((cue) => ({ id: cue.id, ...speakerField(cue), english: cue.pausedText ?? cue.text, translation: translations.get(cue.id) ?? '', ...(cue.syllables && { syllables: cue.syllables }) })), null, 2)}

Respond with ONLY this JSON:
{"translations":[{"id":"<the same id>","translatedText":"<corrected ${targetLanguage} line>"}]}`;

/** A "problem" that says there is none. */
const NO_PROBLEM = /^(none|nothing|n\/a|no (problems?|issues?|changes?)( found)?)\.?$/i;

/** The words of a reviewed sentence the reviewer marked as missing or changed, as one line for the fix. */
const wordProblems = (words) =>
  (Array.isArray(words) ? words : [])
    .filter((w) => w && w.same === false && String(w.english ?? '').trim())
    .map((w) => {
      const english = String(w.english).trim();
      const as = String(w.translatedAs ?? '').trim();
      return as ? `"${english}" is said as "${as}"` : `"${english}" is missing`;
    })
    .join('; ');

/**
 * The reviewer's problems, keeping only those that name cues of this batch.
 * A sentence's problem is what the reviewer wrote plus every word it marked
 * as not the same, so a word flagged in the list is fixed even when the
 * reviewer's summary says nothing, plus where it reads like English, so the
 * fix rebuilds it in the language's own shape. Sentences with no problem are left out.
 * `shape: false` leaves out where it reads like English: only meaning counts.
 */
export const readMeaningIssues = (parsed, ids, { shape = true } = {}) => {
  const known = new Set(ids);
  const list = Array.isArray(parsed?.sentences) ? parsed.sentences : Array.isArray(parsed?.issues) ? parsed.issues : [];
  return list
    .map((issue) => {
      const said = String(issue?.problem ?? '').trim();
      const words = wordProblems(issue?.words);
      const shaped = String(issue?.englishShaped ?? '').trim();
      return {
        ids: (Array.isArray(issue?.ids) ? issue.ids : []).map(String).filter((id) => known.has(id)),
        problem: [said && !NO_PROBLEM.test(said) ? said : '', words, shape && shaped && !NO_PROBLEM.test(shaped) ? `reads like English: ${shaped}` : ''].filter(Boolean).join('; '),
      };
    })
    .filter((issue) => issue.ids.length > 0 && issue.problem);
};

/**
 * The bookish words a `register` review found (buildMeaningReviewPrompt), as
 * `bookish` issues like bookishIssues gives: only words the cue's line really
 * has, never one of the talk's key terms, and never a word the fixed list
 * already reports (`skip`: `${id}|${word}` keys).
 */
export const readRegisterIssues = (parsed, cues, translations, targetLanguage, { terms = [], skip = new Set() } = {}) => {
  const chosen = terms.map((term) => spoken(term.translated));
  const byId = new Map(cues.map((cue) => [cue.id, cue]));
  const issues = [];
  const seen = new Set();
  for (const sentence of Array.isArray(parsed?.sentences) ? parsed.sentences : []) {
    const ids = (Array.isArray(sentence?.ids) ? sentence.ids : []).map(String).filter((id) => byId.has(id));
    for (const item of Array.isArray(sentence?.bookish) ? sentence.bookish : []) {
      const said = String(item?.word ?? '').trim();
      const say = String(item?.say ?? '').trim();
      if (!said || !say || said === say) continue;
      if (chosen.some((term) => term.includes(said))) continue;
      const id = ids.find((cueId) => spoken(translations.get(cueId)).includes(said));
      if (!id || skip.has(`${id}|${said}`) || seen.has(`${id}|${said}`)) continue;
      seen.add(`${id}|${said}`);
      issues.push({ id, kind: 'bookish', word: said, said, say, language: targetLanguage });
    }
  }
  return issues;
};

/**
 * Asks a native dubbing editor to pick, for each sentence, the wording to
 * voice. `choices`: `{ id, english, versions: string[] }`. The editor is not
 * told which one is the line as it was, and first says what each version
 * means, so a smoother line that says something else is seen for what it is.
 */
export const buildPickPrompt = ({ choices, targetLanguage, customPrompt = '' }) => `You are a native ${targetLanguage} dubbing editor. For each sentence of a talk you get the English and a few ${targetLanguage} versions, numbered from 1. One of them goes to the voice.
${customPrompt.trim() ? `\nTHE STYLE THE TALK IS TRANSLATED IN:\n${customPrompt.trim()}\n` : ''}
For each version say:
- "says": literally, in English, what it says.
- "exact": true only when that is what the English says: nothing lost, added, softened, made stronger or turned into another picture. An everyday ${targetLanguage} expression for the same idea is exact.

Then "best": the number of the version to voice. Only an exact one can be best. Among those, the one that sounds most like a ${targetLanguage} speaker talking to people: everyday words, natural order, nothing stiff, bookish or translated. When two are equally good, the shorter one. When none is exact, 0.

SENTENCES (JSON):
${JSON.stringify(choices.map(({ id, english, versions }) => ({ id, english, versions: Object.fromEntries(versions.map((v, i) => [i + 1, v])) })), null, 1)}

Respond with ONLY this JSON:
{"picks":[{"id":"<id>","versions":[{"n":1,"says":"<literal English>","exact":true}],"best":1}]}`;

/** The picks, id → index into that sentence's `versions`; a sentence with no exact version, or an answer that contradicts itself, is left out. */
export const readPicks = (parsed, choices) => {
  const picks = new Map();
  for (const item of Array.isArray(parsed?.picks) ? parsed.picks : []) {
    const choice = choices.find((c) => c.id === String(item?.id ?? ''));
    const best = Number(item?.best);
    if (!choice || !Number.isInteger(best) || best < 1 || best > choice.versions.length) continue;
    const told = (Array.isArray(item.versions) ? item.versions : []).find((v) => Number(v?.n) === best);
    if (told?.exact === true) picks.set(choice.id, best - 1);
  }
  return picks;
};

/** The sentences a `marked` review found with an idea in the wrong piece, as `offline` issues (one per sentence, on its first id). */
export const readOfflineIssues = (parsed, ids) => {
  const known = new Set(ids);
  const issues = [];
  for (const sentence of Array.isArray(parsed?.sentences) ? parsed.sentences : []) {
    const problem = String(sentence?.offLine ?? '').trim();
    const id = (Array.isArray(sentence?.ids) ? sentence.ids : []).map(String).find((x) => known.has(x));
    if (id && problem && !NO_PROBLEM.test(problem)) issues.push({ id, kind: 'offline', problem });
  }
  return issues;
};

/** The changed cues of a fix answer, as a Map, keeping only ids of this batch and lines that aren't empty. */
export const readFix = (parsed, ids) => {
  const known = new Set(ids);
  const list = Array.isArray(parsed?.translations) ? parsed.translations : Array.isArray(parsed) ? parsed : [];
  const changes = new Map();
  for (const item of list) {
    const id = String(item?.id ?? '');
    const text = String(item?.translatedText ?? item?.text ?? '').trim();
    if (known.has(id) && text) changes.set(id, text);
  }
  return changes;
};

/** Key terms carried from batch to batch, at most this many, so a long talk's prompts stay short. */
export const MAX_TERMS = 30;

/**
 * Adds the key terms a batch reports (`terms: [{english, translated}]`) to
 * the running list of the talk. A term the list already has keeps its first
 * word, and a reported word the batch's final lines don't contain is
 * skipped: a fix may have changed it, and the list must only hold words the
 * talk really uses. Without `translations` (the glossary read before any
 * line is translated) every well-formed term is taken.
 *
 * @param {{english: string, translated: string}[]} known
 * @returns {{english: string, translated: string}[]}
 */
export const mergeTerms = (known, reported, translations = null) => {
  const said = translations ? [...translations.values()].join(' ').toLowerCase() : null;
  const list = [...known];
  const seen = new Set(list.map((term) => term.english.toLowerCase()));
  for (const item of Array.isArray(reported) ? reported : []) {
    if (list.length >= MAX_TERMS) break;
    const english = String(item?.english ?? '').trim();
    const translated = String(item?.translated ?? item?.translatedAs ?? '').trim();
    if (!english || !translated || english.length > 60 || translated.length > 60) continue;
    if (seen.has(english.toLowerCase()) || (said !== null && !said.includes(translated.toLowerCase()))) continue;
    seen.add(english.toLowerCase());
    list.push({ english, translated });
  }
  return list;
};

/** The longest a brief's field may be, so a rambling answer cannot bloat every prompt. */
const BRIEF_CHARS = 500;

/**
 * The talk's brief from the glossary answer ({about, tone, address}), each
 * field trimmed, or null when it has none. It is what every part is told
 * about the whole talk, so parts translated at the same time sound like one
 * speaker and say "you" the same way.
 *
 * @returns {{about: string, tone: string, address: string}|null}
 */
export const readBrief = (value) => {
  const field = (key) => String(value?.[key] ?? '').trim().slice(0, BRIEF_CHARS);
  const brief = { about: field('about'), tone: field('tone'), address: field('address') };
  return brief.about || brief.tone || brief.address ? brief : null;
};

/** The talk's brief as a prompt block, or '' without one. */
export const briefBlock = (brief) => {
  if (!brief) return '';
  const lines = [];
  if (brief.about) lines.push(`About: ${brief.about}`);
  if (brief.tone) lines.push(`Tone: ${brief.tone}`);
  if (brief.address) {
    lines.push(`Addressing the listener: ${brief.address}`);
    lines.push(`Every part of the talk uses this same form of "you" and of the speaker's "I", with its matching verb forms. Change it only where the speaker clearly turns to someone else.`);
  }
  return `\nTHE WHOLE TALK (read from the full transcript before any part was translated)\n${lines.join('\n')}\n`;
};

/**
 * Asks for a smoother join where two parts of a talk, translated by separate
 * calls, meet. `cues` are the last cues of one part and the first of the
 * next; `joinId` is the first cue of the next part.
 */
export const buildSeamPrompt = ({ cues, translations, joinId, targetLanguage, customPrompt = '', brief = null }) => `You are smoothing the join between two parts of a ${targetLanguage} dubbing translation of one talk. The cues below are consecutive lines; the cues before the one marked "join" and the cues from it on were translated separately, so the talk may not read as one voice across that point.
${customPrompt.trim() ? `\nTRANSLATION STYLE (keep following it):\n${customPrompt.trim()}\n` : ''}${briefBlock(brief)}
FIX ONLY WHAT READS WRONG ACROSS THE JOIN
- a sentence that runs across the join and is broken, said twice, or has a part missing;
- a word or idea said on both sides of the join where the English says it once;
- a connective ("so", "but", "and then") or reference ("this", "he", "that one") that no longer follows from what comes before it;
- a different form of "you", or of the speaker's "I", on the two sides; a key term said one way before the join and another way after it.

RULES
- Each cue still says what its English says: no idea added or left out, the same negation, tense, certainty and who does what to whom.
- Keep each changed line about as long as it is now: "syllables" is about how many ${targetLanguage} syllables the voice has in that cue.
- Keep the everyday spoken forms the lines use now; never make a line bookish, formal or word for word from the English.
- A word may move only to the next or previous cue of the same sentence. Copy sound notes in square brackets ([laughs]) exactly as they are.${keepPausesRule(cues)}
- Most joins already read well. Return only the cues you change, each with its id copied verbatim, or an empty list when the join reads well.
${speakerGenderRule(cues, targetLanguage)}
CUES (JSON):
${JSON.stringify(
  cues.map((cue) => ({
    id: cue.id,
    ...speakerField(cue),
    ...(cue.id === joinId && { join: true }),
    english: cue.pausedText ?? cue.text,
    translation: translations.get(cue.id) ?? '',
    ...(cue.syllables && { syllables: cue.syllables }),
  })),
  null,
  2
)}

Respond with ONLY this JSON:
{"translations":[{"id":"<the same id>","translatedText":"<smoothed ${targetLanguage} line>"}]}`;

/** The running term list as a prompt block, or '' when there is none yet. */
export const termsBlock = (terms) =>
  terms?.length
    ? `\nKEY TERMS SO FAR
Earlier parts of this talk said these key terms this way. When the same idea comes back, say it with the same word, so the talk uses one word for it throughout; still let the sentence around it be natural:
${terms.map((term) => `- ${term.english} → ${term.translated}`).join('\n')}\n`
    : '';

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The start of a term's word that every form of it keeps: languages add case
 * endings and postpositions to the end (জড়তা, জড়তাকে), so the first part is
 * what is looked for in a line.
 */
const termStem = (word) => {
  const chars = [...word];
  return chars.slice(0, Math.max(2, Math.ceil(chars.length * 0.6))).join('');
};

/**
 * Cues whose translation says a bookish word of `targetLanguage`
 * (spokenWords.js): `bookish` issues, one per word, to be said the spoken way.
 * A word the talk's key terms use is left alone: the talk chose it. A written
 * word where the English has one people say in English ("introvert") is found
 * too, key term or not, unless the translation style (`style`) uses it itself.
 *
 * @param {{english: string, translated: string}[]} terms
 * @returns {{id: string, kind: 'bookish', word: string, said: string, say: string, language: string}[]}
 */
export const bookishIssues = (cues, translations, targetLanguage, terms = [], style = '') => {
  const chosen = terms.map((term) => spoken(term.translated));
  const issues = [];
  for (const cue of cues) {
    for (const found of bookishWordsIn(spoken(translations.get(cue.id)), targetLanguage)) {
      if (chosen.some((term) => term.includes(found.said))) continue;
      issues.push({ id: cue.id, kind: 'bookish', ...found, language: targetLanguage });
    }
    for (const found of writtenForEnglish(cue.text, spoken(translations.get(cue.id)), targetLanguage, style)) {
      issues.push({ id: cue.id, kind: 'bookish', ...found, language: targetLanguage });
    }
  }
  return issues;
};

/** Cues with a word in another script's letters that code could not put right (scriptLetters.js): one `script` issue each. */
export const scriptIssues = (cues, translations, targetLanguage) =>
  cues.flatMap((cue) => {
    const words = strayWords(translations.get(cue.id), targetLanguage, cue.text);
    return words.length ? [{ id: cue.id, kind: 'script', words, language: targetLanguage }] : [];
  });

/**
 * Cues whose English has one of the talk's key terms but whose translation
 * says it with another word: `term` issues, to be fixed so one talk uses one
 * word throughout.
 *
 * @param {{english: string, translated: string}[]} terms
 * @returns {{id: string, kind: 'term', english: string, translated: string}[]}
 */
export const termIssues = (cues, translations, terms = []) => {
  const issues = [];
  for (const term of terms) {
    const english = new RegExp(`\\b${escapeRegExp(term.english)}\\b`, 'i');
    const stem = termStem(term.translated).toLowerCase();
    for (const cue of cues) {
      const text = spoken(translations.get(cue.id)).toLowerCase();
      if (english.test(cue.text) && text.trim() && !text.includes(stem)) {
        issues.push({ id: cue.id, kind: 'term', english: term.english, translated: term.translated });
      }
    }
  }
  return issues;
};

/*
 * Meaning checks code can make without asking a model (2026-12-13, "meaning
 * never gives way"): a "not" / "never" in the English that the line lost is
 * the commonest meaning slip a length fix makes, and the cheapest to see.
 */

/** English words that make a sentence negative. */
const ENGLISH_NEGATION = /\b(?:not|no|never|nothing|nobody|none|neither|nor|nowhere|cannot|no one|without)\b|n['’]t\b/iu;
/** English phrases whose "no" / "not" carries no negation into the translation. */
const NOT_A_NEGATION = /\b(?:nothing but|no matter|no wonder|no doubt|not only|not just|no sooner|cannot but|can['’]t help but|without doubt)\b|\b(?:is|are|was|were|do|does|did|has|have|had|can|could|will|would|should|is)n['’]t (?:it|he|she|they|we|you|that|there)\s*\?/iu;
/** Phrases that leave no negation in the English once the ones above are taken out. */
const englishNegates = (text) => ENGLISH_NEGATION.test(String(text ?? '').replace(new RegExp(NOT_A_NEGATION.source, 'giu'), ' '));

/**
 * How each dub language says "not", as whole words and as pieces a word may
 * contain or end with (Bengali যাইনি, Malayalam വരില്ല). Only languages where
 * these find every negation: a language left out is never checked, so the
 * check can miss a lost "not" but never flags a line that has one. The pieces
 * are broad on purpose for the same reason.
 */
const NEGATION_MARKERS = {
  hin: { words: ['नहीं', 'नही', 'न', 'ना', 'मत', 'बिना', 'बग़ैर', 'बगैर', 'कभी'], parts: ['नहीं'] },
  urd: { words: ['نہیں', 'نہ', 'مت', 'بغیر', 'بنا', 'کبھی'], parts: ['نہیں'] },
  ben: { words: ['না', 'নয়', 'নয়', 'নেই', 'নাই', 'নি', 'নহে', 'ছাড়া', 'ছাড়া', 'বিনা', 'কখনো', 'কখনও', 'কেউ'], parts: ['নি', 'না', 'নেই', 'নয়', 'নয়'] },
  asm: { words: ['নহয়', 'নহয়', 'নাই', 'নাছিল', 'বিনা', 'নহ'], parts: ['নাই', 'নহ'], prefixes: ['ন', 'না', 'নু', 'নো'] },
  mar: { words: ['नाही', 'न', 'नको', 'नये', 'नका', 'ना', 'विना', 'शिवाय', 'कधीच', 'कधी'], parts: ['नाही', 'नको', 'नये', 'नका'], prefixes: ['नस', 'नव्ह'] },
  guj: { words: ['નહીં', 'નહિ', 'ન', 'ના', 'નથી', 'મત', 'વગર', 'વિના', 'કદી', 'ક્યારેય'], parts: ['નથી', 'નહીં', 'નહોત'] },
  pan: { words: ['ਨਹੀਂ', 'ਨਹੀ', 'ਨਾ', 'ਨ', 'ਮਤ', 'ਬਿਨਾਂ', 'ਬਿਨਾ', 'ਬਗੈਰ', 'ਕਦੇ'], parts: ['ਨਹੀਂ'] },
  nep: { words: ['न', 'नै', 'छैन', 'होइन', 'थिएन', 'नत्र', 'बिना', 'कहिल्यै', 'नि'], parts: ['छैन', 'होइन', 'थिएन', 'दैन', 'एन', 'ैन', 'न्न', 'नँ'], prefixes: ['न'] },
  ori: { words: ['ନାହିଁ', 'ନା', 'ନୁହେଁ', 'ନ', 'ବିନା', 'କେବେ'], parts: ['ନାହିଁ', 'ନୁହ'], prefixes: ['ନ'] },
  tam: { words: ['இல்லை', 'அல்ல', 'வேண்டாம்', 'கூடாது', 'முடியாது', 'ஒருபோதும்', 'இல்லாமல்'], parts: ['ல்லை', 'ல்ல', 'மாட்ட', 'ாது', 'ாமல்', 'ாத', 'வேண்டாம்', 'கூடாது'] },
  mal: { words: ['ഇല്ല', 'അല്ല', 'വേണ്ട', 'ഒരിക്കലും'], parts: ['ല്ല', 'ാതെ', 'രുത്', 'വേണ്ട', 'ാത്ത'] },
};

const LANGUAGE_CODES = {
  hindi: 'hin', urdu: 'urd', bengali: 'ben', bangla: 'ben', assamese: 'asm', marathi: 'mar', gujarati: 'guj',
  punjabi: 'pan', nepali: 'nep', odia: 'ori', oriya: 'ori', tamil: 'tam', malayalam: 'mal',
};
const markersFor = (targetLanguage) => NEGATION_MARKERS[LANGUAGE_CODES[String(targetLanguage ?? '').trim().toLowerCase().split(/[\s(]/)[0]]] ?? null;

/** True when the line says "not" some way, by the language's markers; null for a language the check does not know. */
export const lineNegates = (line, targetLanguage) => {
  const markers = markersFor(targetLanguage);
  if (!markers) return null;
  const tokens = spoken(withoutSplits(line)).normalize('NFC').split(/[\s,.;:!?।॥"'“”‘’()\-–—…]+/u).filter(Boolean);
  return tokens.some(
    (token) =>
      markers.words.includes(token) ||
      (markers.parts || []).some((part) => token.includes(part)) ||
      (markers.prefixes || []).some((prefix) => token.startsWith(prefix) && token.length > prefix.length + 1)
  );
};

/** True when the English says "not" and the line, in a language the check knows, has no way of saying it. */
export const lostNegation = (english, line, targetLanguage) => englishNegates(english) && lineNegates(line, targetLanguage) === false;

/** True when a new line says "not" where the English does not and the old line did not either: a fix that flips the meaning. */
export const addsNegation = (english, line, was, targetLanguage) =>
  !englishNegates(english) && lineNegates(line, targetLanguage) === true && lineNegates(was, targetLanguage) === false;

/**
 * Lines that lost the English sentence's "not" / "never", as `meaning` issues
 * for the fix call. `units`: `{ id, text }` (the English), `lines`: id → line.
 */
export const negationIssues = (units, lines, targetLanguage) =>
  units
    .filter((unit) => lines.get(unit.id) && lostNegation(unit.text, lines.get(unit.id), targetLanguage))
    .map((unit) => ({ id: unit.id, kind: 'meaning', problem: 'the English says "not" / "never" / "no", and the translation lost it, so it now says the opposite' }));

/**
 * The English words a meaning review found missing or changed, by sentence
 * id: `id → Set` of lower-case words. Two reviews compare word by word, so a
 * fix that loses one word while it restores another is still seen.
 */
export const meaningLosses = (parsed, ids) => {
  const known = new Set(ids);
  const losses = new Map();
  for (const sentence of Array.isArray(parsed?.sentences) ? parsed.sentences : []) {
    const lost = (Array.isArray(sentence?.words) ? sentence.words : [])
      .filter((w) => w && w.same === false && String(w.english ?? '').trim())
      .map((w) => String(w.english).trim().toLowerCase());
    const problem = String(sentence?.problem ?? '').trim();
    for (const id of (Array.isArray(sentence?.ids) ? sentence.ids : []).map(String)) {
      if (!known.has(id)) continue;
      const set = losses.get(id) ?? new Set();
      for (const word of lost) set.add(word);
      if (problem && !NO_PROBLEM.test(problem) && !lost.length) set.add(`problem:${problem.toLowerCase()}`);
      losses.set(id, set);
    }
  }
  return losses;
};

/** True when the second review finds a word missing or changed that the first did not. */
export const losesMeaning = (before, after, id) => {
  const was = before.get(id) ?? new Set();
  const now = after.get(id) ?? new Set();
  return [...now].some((word) => !was.has(word) && !(word.startsWith('problem:') && [...was].some((w) => w.startsWith('problem:'))));
};

/** Other wordings a fix offered for a line that runs long (`options`), by id. */
export const readFixOptions = (parsed, ids) => {
  const known = new Set(ids);
  const list = Array.isArray(parsed?.translations) ? parsed.translations : [];
  const options = new Map();
  for (const item of list) {
    const id = String(item?.id ?? '');
    const more = (Array.isArray(item?.options) ? item.options : []).map((text) => String(text ?? '').trim()).filter(Boolean);
    if (known.has(id) && more.length) options.set(id, more.slice(0, 3));
  }
  return options;
};
