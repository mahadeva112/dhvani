/**
 * Where the transcript's lines are cut.
 *
 * Every pause, speaker change and finished sentence still ends a line, as
 * before. What lies between two of those was filled word by word until the
 * line was full, so it could end anywhere: "In two dimensions: Kala and /
 * Mahakala." Here the whole stretch is looked at first, and of all the ways to
 * cut it within the same limits the one that ends its lines at commas and
 * phrases is taken. No word is changed and every time stays as measured.
 */
import { cutsPhrase, endsPhrase } from './phraseBreaks.js';

const SENTENCE_END = /[.!?。！？।॥؟…]["'”’)\]]*$/;
const CLAUSE_END = /[,;:،、，—–]["'”’)\]]*$/;

const set = (list) => new Set(list.split(/\s+/).filter(Boolean));
/** English words that wait for the next one: a line never ends on one by choice. */
const WAITS = set(
  'a an the of to in on at by for from with into upon onto about between through during without within and or but nor that which who whose is are was were be been am isn\'t aren\'t wasn\'t weren\'t not do does did don\'t doesn\'t didn\'t has have had will would can could should shall may might must ' +
    'my your our their his her its this these those every each some any no as if because than so very more most too i you we they he she it'
);
/** English words a new phrase starts with. */
const STARTS = set(
  'and but or nor so because if when while where which who whose that as than though although unless until since before after in on at by for from with without within into through during between about of to is are was were does do did has have had will would can could should not'
);
const bare = (text) => String(text).toLowerCase().replace(/’/g, "'").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
const isEnglish = (text) => /^[\p{Script=Latin}\p{N}'’-]+$/u.test(text);
const isName = (text) => /^["'“‘(]*\p{Lu}/u.test(text);

/** A line may run this much past a limit when that ends it at a sentence or a comma. */
const STRETCH = 1.1;
/** A line under this many seconds goes by before it can be read. */
const SHORT_SECONDS = 1.2;
const TINY_SECONDS = 0.7;

/** What ending a line between words `a` and `b` costs: less is better. */
const placeCost = (a, b, language) => {
  if (SENTENCE_END.test(a.text)) return -5;
  if (CLAUSE_END.test(a.text)) return -3;
  const last = bare(a.text);
  const next = bare(b.text);
  let cost = 3;
  if (isEnglish(last) && isEnglish(next)) {
    if (WAITS.has(last)) cost += 12;
    else if (STARTS.has(next)) cost -= 2.5;
    // Two capitals in a row are most often one name: "Bhagavad Gita".
    if (isName(a.text) && isName(b.text) && !STARTS.has(next) && last !== 'i') cost += 4;
  } else if (cutsPhrase(a.text, b.text, language)) cost += 12;
  else if (endsPhrase(a.text, b.text, language)) cost -= 2.5;
  // A breath, too short to end the line by itself, is a good place too.
  return cost - Math.min(2, Math.max(0, b.start - a.end) * 4);
};

/** The best cuts of `words`, one stretch without a pause: the index each line ends before. */
const cutStretch = (words, config, language) => {
  const n = words.length;
  const chars = [0];
  for (const word of words) chars.push(chars[chars.length - 1] + word.text.length + 1);
  const ends = [0];
  for (const word of words) ends.push(ends[ends.length - 1] + (SENTENCE_END.test(word.text) ? 1 : 0));
  const most = Math.ceil(config.maxWordsPerCue * STRETCH);
  const best = [{ cost: 0, from: -1 }];
  for (let to = 1; to <= n; to += 1) {
    const last = words[to - 1];
    const clean = SENTENCE_END.test(last.text) || CLAUSE_END.test(last.text);
    const allowed = clean ? STRETCH : 1;
    const place = to < n ? placeCost(last, words[to], language) : 0;
    let found = null;
    for (let from = to - 1; from >= Math.max(0, to - most); from -= 1) {
      const seconds = last.end - words[from].start;
      const length = chars[to] - chars[from] - 1;
      const fits = to - from <= config.maxWordsPerCue * allowed && length <= config.maxCharsPerCue * allowed && seconds <= config.maxDurationSeconds * allowed;
      if (!fits && to - from > 1) break;
      const inside = ends[to - 1] - ends[from];
      const cost =
        best[from].cost +
        place +
        6 +
        (seconds < TINY_SECONDS ? 9 : seconds < SHORT_SECONDS ? 5 : 0) +
        // A sentence that ends inside a line, with the next one cut off after it.
        inside * (SENTENCE_END.test(last.text) ? 1 : 5);
      if (!found || cost < found.cost) found = { cost, from };
    }
    best.push(found);
  }
  const cuts = [];
  for (let at = n; at > 0; at = best[at].from) cuts.push(at);
  return cuts.reverse();
};

/**
 * `words` (`{ text, start, end, speaker }`, in order) in lines: a list of lists.
 * `config`: DEFAULT_CUE_OPTIONS in srt.js. `language`: what is spoken, by name.
 */
export const cutIntoLines = (words, config, language = '') => {
  const lines = [];
  let stretch = [];
  let sentenceChars = 0;
  const close = () => {
    let from = 0;
    if (stretch.length) {
      for (const to of cutStretch(stretch, config, language)) {
        lines.push(stretch.slice(from, to));
        from = to;
      }
    }
    stretch = [];
    sentenceChars = 0;
  };
  let speaker = null;
  words.forEach((word, i) => {
    const previous = stretch[stretch.length - 1];
    if (previous) {
      const turned = Boolean(word.speaker) && Boolean(speaker) && word.speaker !== speaker;
      const closed = SENTENCE_END.test(previous.text) && sentenceChars >= config.minCharsBeforeSentenceBreak;
      if (turned || closed || word.start - previous.end >= config.gapThresholdSeconds) close();
      else if (SENTENCE_END.test(previous.text)) sentenceChars = 0;
    }
    if (!stretch.length) speaker = word.speaker;
    sentenceChars += word.text.length + (sentenceChars ? 1 : 0);
    stretch.push(words[i]);
  });
  close();
  return lines;
};
