/**
 * Subtitle cue builder — Srutilekha's splitter, ported.
 *
 * Takes the ElevenLabs word stream and decides where each subtitle starts and
 * stops. Boundaries are scored on what the language and the audio say about
 * them rather than on where a character budget happened to run out:
 *   • punctuation (Latin, the danda ।/॥, Urdu ۔/؟) and, for the verb-final
 *     Dravidian languages, finite-verb endings;
 *   • silence, measured against this speaker's own rhythm (pauseProfile);
 *   • grammar — a cue never opens with a phrase-completing word (है, ছিল, में,
 *     থেকে …) and avoids closing on a clause-opening one (और, কিন্তু, and …).
 *
 * Word order and word timings are never altered here: every input word lands
 * in exactly one cue, and a cue's start/end are its first and last word's.
 * sanitizeCues then makes the list screen-ready (no overlaps, a readable
 * minimum, short silences bridged so captions do not flicker).
 */
import { BIND_BACK, BIND_FWD, VERB_END } from './subtitleGrammarData.ts';
import {
  EXTRA_BIND_BACK,
  EXTRA_BIND_FWD,
  EXTRA_VERB_END,
  FINITE_ENDINGS,
  FINITE_VERBS,
  NOT_BIND_BACK,
  NOT_BIND_FWD,
  NOT_FINITE,
  SOFT_VERB_END,
} from './subtitlePhrases.ts';

export interface TimedWord {
  /** Text as it will be displayed (casing / punctuation options applied). */
  text: string;
  /** The word with its punctuation, for boundary decisions. */
  raw: string;
  start: number;
  end: number;
  speaker?: string | null;
  /** The last word of a dub line: no cue runs past it into the next line. */
  lineEnd?: boolean;
}

export interface CueBudget {
  maxCharsPerLine: number;
  maxLines: number;
  /** 0 = no per-line word limit. */
  maxWordsPerLine: number;
  maxSecs: number;
  /** Reading-speed cap in characters per second; 0 = off. */
  cps?: number;
  /**
   * True: a subtitle is set on as many of its lines as it has words for (each
   * line at least MIN_LINE_CHARS), so two or three lines show as two or three.
   * False: a new line only when the one before is full.
   */
  fillLines?: boolean;
}

export interface TimedCue {
  start: number;
  end: number;
  text: string;
}

/* ------------------------------------------------------------------ */
/* Text measurement                                                    */
/* ------------------------------------------------------------------ */

// Devanagari, Bengali and Gujarati mostly join a conjunct side by side
// (क्या is wide); Kannada and Telugu stack it (ತ್ತ is one akshara wide), as do
// Gurmukhi and Odia (ਪ੍ਰ, ପ୍ର: the second letter sits below) and Malayalam,
// which draws its conjuncts as one ligature (ക്ക, ന്ന). Bengali's own
// ligatures (ক্ষ) stay counted as two, as every Bengali dub so far was made.
// Tamil's pulli joins nothing: each letter keeps its own width.
const JOINING_VIRAMA = new Set([0x094d, 0x09cd, 0x0acd]);
const STACKING_VIRAMA = new Set([0x0a4d, 0x0b4d, 0x0c4d, 0x0ccd, 0x0d4d]);
const MARK = /[\p{Mn}\p{Mc}\p{Cf}]/u;
const LETTER = /\p{L}/u;

/** Visual length in aksharas / grapheme clusters, not code points. */
export const vlen = (text: string): number => {
  let n = 0;
  let link = 0; // pending virama: 0 none, 1 horizontal join, 2 vertical stack
  for (const ch of text) {
    if (MARK.test(ch)) {
      const cp = ch.codePointAt(0)!;
      if (JOINING_VIRAMA.has(cp)) link = 1;
      else if (STACKING_VIRAMA.has(cp)) link = 2;
      continue;
    }
    if (link && LETTER.test(ch)) {
      if (link === 1) n += 1;
      link = 0;
      continue;
    }
    link = 0;
    n += 1;
  }
  return n;
};

/* ------------------------------------------------------------------ */
/* Scripts and punctuation                                             */
/* ------------------------------------------------------------------ */

const NEUTRAL_CPS = new Set([0x0964, 0x0965, 0x0951, 0x0952]);

/** The nine Indian scripts the app dubs into, by Unicode block. */
const INDIC_BLOCKS: [string, number][] = [
  ['dev', 0x0900], ['beng', 0x0980], ['guru', 0x0a00], ['gujr', 0x0a80], ['orya', 0x0b00],
  ['taml', 0x0b80], ['telu', 0x0c00], ['knda', 0x0c80], ['mlym', 0x0d00],
];

/**
 * Font script of a word: 'dev', 'beng', 'taml' … or null (Latin, numbers).
 * A cue never mixes two. Devanagari wins inside a word, as before.
 */
const wordScript = (token: string): string | null => {
  let found: string | null = null;
  for (const ch of token) {
    const cp = ch.codePointAt(0)!;
    if (NEUTRAL_CPS.has(cp)) continue;
    if (cp >= 0x0900 && cp <= 0x097f) return 'dev';
    if (!found) for (const [name, lo] of INDIC_BLOCKS) if (cp >= lo && cp <= lo + 0x7f) found = name;
  }
  return found;
};

/**
 * The scripts whose clause-end word list is sure enough to close a whole cue
 * on it: their verb lists and endings are verb-only (Kannada ತ್ತದೆ, Telugu
 * తుంది, Tamil கிறது, Odia ୁଛି), and the few nouns that share an ending are
 * in NOT_FINITE (Telugu మంది, Odia ଶାନ୍ତି). Malayalam is left out: its future
 * -ും is also "also, and" (പലരും), so there a verb only places the line break.
 */
const CUE_CLOSING_SCRIPTS = new Set(['dev', 'beng', 'gujr', 'guru', 'orya', 'taml', 'knda', 'telu']);

const bufScript = (buf: TimedWord[]) => {
  for (const word of buf) {
    const script = wordScript(word.text);
    if (script) return script;
  }
  return null;
};

const VERB_FINAL_RANGES: [string, number, number][] = [
  ['taml', 0x0b80, 0x0bff],
  ['telu', 0x0c00, 0x0c7f],
  ['knda', 0x0c80, 0x0cff],
  ['mlym', 0x0d00, 0x0d7f],
];

const verbFinalScript = (token: string): string | null => {
  for (const ch of token) {
    const cp = ch.codePointAt(0)!;
    for (const [name, lo, hi] of VERB_FINAL_RANGES) if (cp >= lo && cp <= hi) return name;
  }
  return null;
};

const STRONG_END = ['।', '॥', '.', '?', '!', '？', '！', '۔', '؟', '…'];
const WEAK_END = [',', ';', ':', '—', '–', '،', '؛', '，', '、'];
const END_TRIM = /["'”’»)\]}]+$/u;

const endsWith = (token: string, suffixes: string[]) => {
  const t = token.replace(END_TRIM, '');
  return suffixes.some((suffix) => t.endsWith(suffix));
};

/* ------------------------------------------------------------------ */
/* Function words                                                      */
/* ------------------------------------------------------------------ */

const FW_STRIP = /^["“”‘’'()[\]{}«»\-।॥.?!,;:—–…،؛؟۔]+|["“”‘’'()[\]{}«»\-।॥.?!,;:—–…،؛؟۔]+$/gu;
// Zero-width joiners, bidi marks, tatweel, Arabic vowel points and every
// script's nukta: transcripts are inconsistent about all of them.
const FW_IGNORE = /[​-‏؜ـًٰ-़়਼઼଼಼ْ]/gu;

const normFw = (token: string) =>
  token.trim().normalize('NFC').replace(FW_STRIP, '').replace(FW_IGNORE, '').toLowerCase();

// English joins the Indic tables: Scribe transcribes plenty of it, and a cue
// ending on "and" or "the" reads as wrong as one ending on "और".
const ENGLISH_BIND_FWD = [
  'and', 'but', 'or', 'nor', 'so', 'because', 'that', 'which', 'who', 'whose', 'if', 'when',
  'while', 'although', 'though', 'unless', 'until', 'the', 'a', 'an', 'of', 'to', 'in', 'on',
  'at', 'for', 'with', 'from', 'into', 'by', 'my', 'your', 'our', 'their', 'his', 'her', 'its',
];

const without = (words: readonly string[], drop: readonly string[]) => {
  const gone = new Set(drop.map(normFw));
  return new Set(words.map(normFw).filter((word) => !gone.has(word)));
};
const BIND_BACK_SET = without([...BIND_BACK, ...EXTRA_BIND_BACK], NOT_BIND_BACK);
const BIND_FWD_SET = without([...BIND_FWD, ...ENGLISH_BIND_FWD, ...EXTRA_BIND_FWD], NOT_BIND_FWD);
const FINITE_SET = new Set(FINITE_VERBS.map(normFw));
const FINITE_ENDINGS_NFC = FINITE_ENDINGS.map((ending) => ending.normalize('NFC'));
const VERB_END_NFC: Record<string, string[]> = Object.fromEntries(
  Object.entries(VERB_END).map(([script, suffixes]) => [script, [...suffixes, ...(EXTRA_VERB_END[script] ?? [])].map((s) => s.normalize('NFC'))])
);

/** Completes the word before it (auxiliary, postposition, clitic). */
export const bindsBack = (token: string) => {
  const t = normFw(token);
  return Boolean(t) && BIND_BACK_SET.has(t);
};

/** Opens the clause after it (conjunction, subordinator, article), or counts the noun after it (10 लोग). */
export const bindsFwd = (token: string) => {
  const t = normFw(token);
  return Boolean(t) && (BIND_FWD_SET.has(t) || /^\p{N}+$/u.test(t));
};

const NOT_FINITE_SET = new Set(NOT_FINITE.map(normFw));
const SOFT_END_NFC: Record<string, string[]> = Object.fromEntries(
  Object.entries(SOFT_VERB_END).map(([script, suffixes]) => [script, suffixes.map((s) => s.normalize('NFC'))])
);

/**
 * A finite verb form closing its clause, in the verb-final languages. `firm`
 * leaves out the "if/when" endings: those place a cut, never force one.
 */
const endsClause = (token: string, firm = false) => {
  const t = normFw(token);
  if (!t || NOT_FINITE_SET.has(t)) return false;
  if (FINITE_SET.has(t)) return true;
  if (wordScript(t) && !bindsFwd(t) && FINITE_ENDINGS_NFC.some((ending) => t.length > ending.length && t.endsWith(ending))) {
    return true;
  }
  const script = verbFinalScript(t);
  const suffixes = script ? VERB_END_NFC[script] : null;
  if (!suffixes || bindsFwd(t)) return false;
  if (suffixes.some((suffix) => t.endsWith(suffix))) return true;
  return !firm && (SOFT_END_NFC[script!] ?? []).some((suffix) => t.length > suffix.length && t.endsWith(suffix));
};

/* ------------------------------------------------------------------ */
/* Pauses                                                              */
/* ------------------------------------------------------------------ */

const PAUSE_SPLIT = 0.35;
const PAUSE_MIN = 0.12;
const PAUSE_FLOOR = 0.16;
const PAUSE_CEIL = 0.8;
const PAUSE_MIN_N = 8;
/** A phrase-completing word may lag its head by this much and still belong to it. */
const GLUE_MAX_GAP = 1.2;

interface Pauses {
  /** A gap this wide closes the cue: real silence. */
  split: number;
  /** A gap this wide is worth preferring when a budget forces a cut anyway. */
  hint: number;
}

const percentile = (sorted: number[], q: number) => {
  if (sorted.length === 0) return 0;
  const k = q * (sorted.length - 1);
  const lo = Math.floor(k);
  const hi = Math.min(lo + 1, sorted.length - 1);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (k - lo);
};

/**
 * What a pause means for THIS speaker. The 85th-percentile gap adapts to
 * delivery speed; twice the median guards continuous speech, where every gap
 * is alike and splitting at p85 would be arbitrary.
 */
const pauseProfile = (words: TimedWord[]): Pauses => {
  const gaps: number[] = [];
  for (let i = 1; i < words.length; i += 1) {
    gaps.push(Math.max(0, words[i].start - words[i - 1].end));
  }
  if (gaps.length < PAUSE_MIN_N) return { split: PAUSE_SPLIT, hint: PAUSE_MIN };
  gaps.sort((a, b) => a - b);
  const split = Math.min(
    Math.max(Math.max(percentile(gaps, 0.85), 2 * percentile(gaps, 0.5)), PAUSE_FLOOR),
    PAUSE_CEIL
  );
  return { split, hint: Math.min(Math.max(0.35 * split, 0.04), split) };
};

/* ------------------------------------------------------------------ */
/* Boundary scoring                                                    */
/* ------------------------------------------------------------------ */

const W_SENTENCE = 6;
const W_CLAUSE = 3;
const W_PAUSE = 4;
const W_FILL = 2;
const P_BIND_BACK = 2.5;
const P_BIND_FWD = 1.5;
const P_ARBITRARY = 4;

/** Does punctuation, a clause-ending verb, or an audible gap justify cutting here? */
const cutSupported = (buf: TimedWord[], cut: number, nextStart: number, pauses: Pauses) => {
  const prev = buf[cut - 1];
  const after = cut < buf.length ? buf[cut].start : nextStart;
  return (
    endsWith(prev.raw, STRONG_END) ||
    endsWith(prev.raw, WEAK_END) ||
    endsClause(prev.raw) ||
    after - prev.end >= pauses.hint
  );
};

/**
 * Index of the content word heading the phrase the incoming word completes
 * ("समझा" of "समझा रहा हूँ"), so the phrase can move as one. buf.length when
 * the incoming word does not bind back; 0 when the whole buffer is the chain.
 */
const cliticChainStart = (buf: TimedWord[], nextRaw: string) => {
  if (!bindsBack(nextRaw)) return buf.length;
  let j = buf.length;
  while (j > 0 && bindsBack(buf[j - 1].raw)) j -= 1;
  let at = Math.max(j - 1, 0);
  // "किसी होटल में": the words leading into the head move with it.
  while (at > 0 && bindsFwd(buf[at - 1].raw)) at -= 1;
  return at;
};

/** Where to close the cue in `buf`: 1..buf.length. Ties go to the later cut. */
const bestCut = (buf: TimedWord[], nextRaw: string, nextStart: number, cap: number, pauses: Pauses) => {
  let bestJ = buf.length;
  let bestScore: number | null = null;
  let chars = 0;
  for (let j = 1; j <= buf.length; j += 1) {
    const prev = buf[j - 1];
    chars += vlen(prev.text) + (chars ? 1 : 0);
    const [nxtRaw, nxtStart] = j < buf.length ? [buf[j].raw, buf[j].start] : [nextRaw, nextStart];
    const gap = Math.max(0, nxtStart - prev.end);

    const strong = endsWith(prev.raw, STRONG_END);
    const weak = endsWith(prev.raw, WEAK_END) || endsClause(prev.raw);
    let score = strong ? W_SENTENCE : weak ? W_CLAUSE : 0;
    score += W_PAUSE * Math.min(gap / pauses.split, 1.5);
    if (!cutSupported(buf, j, nextStart, pauses)) score -= P_ARBITRARY;
    if (bindsBack(nxtRaw)) score -= P_BIND_BACK;
    if (bindsFwd(prev.raw)) score -= P_BIND_FWD;
    if (cap > 0) score += W_FILL * Math.min(chars / cap, 1);

    if (bestScore === null || score >= bestScore) {
      bestScore = score;
      bestJ = j;
    }
  }
  return bestJ;
};

/* ------------------------------------------------------------------ */
/* Line wrapping                                                       */
/* ------------------------------------------------------------------ */

const joinText = (words: TimedWord[]) => words.map((word) => word.text).join(' ');

/**
 * Words as a word limit counts them: a word that only completes the one before
 * it (है, में, की, দিয়ে) is not counted. Hindi writes those apart where
 * Bengali joins them on, so "होटल में जाते हैं" is two words, like "হোটেলে যান".
 * The character limit still holds every word.
 */
const countWords = (words: TimedWord[]) => words.reduce((n, word) => n + (bindsBack(word.raw) ? 0 : 1), 0);

const lineFits = (line: TimedWord[], budget: CueBudget) =>
  vlen(joinText(line)) <= budget.maxCharsPerLine &&
  (budget.maxWordsPerLine <= 0 || countWords(line) <= budget.maxWordsPerLine);

/** The fewest lines these words take within the budget's per-line limits, however many that is. */
const linesNeeded = (words: TimedWord[], budget: CueBudget) => {
  let lines = 0;
  let current: TimedWord[] = [];
  for (const word of words) {
    const candidate = [...current, word];
    if (current.length && (lineFits(candidate, budget) || bindsBack(word.raw))) current = candidate;
    else {
      lines += 1;
      current = [word];
    }
  }
  return lines;
};

/**
 * A cue's text on its lines. Each clause the cue holds (`breaks`: where one
 * starts) opens a line of its own; within a clause the words are set evenly
 * over its lines (wrapBalanced), not by filling the first line.
 */
const layoutLines = (words: TimedWord[], breaks: number[], budget: CueBudget): string => {
  const fill = budget.fillLines !== false;
  const opts = { fill, maxWords: budget.maxWordsPerLine };
  const cuts = [0, ...breaks, words.length];
  const pieces = cuts.slice(0, -1).map((at, k) => words.slice(at, cuts[k + 1]));
  if (pieces.length === 1) return wrapBalanced(joinText(words), budget.maxCharsPerLine, budget.maxLines, opts);
  const allot = pieces.map((piece) => linesNeeded(piece, budget));
  // Lines to spare go to the clause whose lines run longest, while each keeps MIN_LINE_CHARS.
  let spare = fill ? budget.maxLines - allot.reduce((a, b) => a + b, 0) : 0;
  while (spare > 0) {
    let pick = -1;
    let widest = 0;
    pieces.forEach((piece, k) => {
      const chars = vlen(joinText(piece));
      if (allot[k] >= piece.length || chars / (allot[k] + 1) < MIN_LINE_CHARS) return;
      if (chars / allot[k] > widest) {
        widest = chars / allot[k];
        pick = k;
      }
    });
    if (pick < 0) break;
    allot[pick] += 1;
    spare -= 1;
  }
  return pieces.map((piece, k) => wrapBalanced(joinText(piece), budget.maxCharsPerLine, allot[k], opts)).join('\n');
};

/*
 * Balanced wrapping, a port of Srutilekha's transcribe.wrap: the text is set
 * in the number of lines asked for, as evenly as the words allow, instead of
 * filling the first line. Used when a subtitle is split, merged or wrapped
 * again by hand. A cue too short to give each line about MIN_LINE_CHARS stays
 * on fewer lines; a line runs long only when the words can't fit otherwise.
 */
const MIN_LINE_CHARS = 8;
const LW_OVER = 1000; // per character a multi-word line runs past maxChars
const LW_BIND_BACK = 100; // a line opens with a phrase-completing word
const LW_BIND_FWD = 100; // a line closes on a word that leads into the next (एक, किसी, 10, और)
const LW_FEWER = 60; // per line short of the number asked for
const LW_PUNCT = 15; // bonus: the line ends at punctuation
const LW_CLAUSE = 12; // bonus: the next line opens a clause
const LW_CLAUSE_END = 15; // bonus: the line ends on a finite verb (a clause end, in every Indian script)
const LW_PHRASE = 15; // bonus: the line ends on a phrase-completing word
// When two lines can't be equal, the shorter goes on top.
const LINE_TILT = 0.15;

export interface WrapOptions {
  /**
   * True (the default): use up to `maxLines`, as many as give each line about
   * MIN_LINE_CHARS. False: the fewest lines that keep within `maxChars`.
   */
  fill?: boolean;
  /** Words a line may hold (phrase-completing words not counted); 0 = no limit. */
  maxWords?: number;
}

export const wrapBalanced = (text: string, maxChars: number, maxLines: number, { fill = true, maxWords = 0 }: WrapOptions = {}): string => {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return '';
  const lens = words.map(vlen);
  const total = lens.reduce((a, b) => a + b, 0) + words.length - 1;
  const needed = Math.ceil(total / Math.max(1, maxChars));
  const n = fill
    ? Math.min(Math.max(1, maxLines), words.length, Math.max(needed, Math.floor(total / MIN_LINE_CHARS), 1))
    : Math.min(Math.max(1, maxLines), words.length);
  if (n <= 1) return words.join(' ');

  const nw = words.length;
  const starts = [0];
  for (const len of lens) starts.push(starts[starts.length - 1] + len);
  const counted = [0];
  for (const word of words) counted.push(counted[counted.length - 1] + (bindsBack(word) ? 0 : 1));
  const width = (i: number, j: number) => starts[j] - starts[i] + (j - i - 1);
  const overBy = (i: number, j: number) =>
    j - i > 1 ? Math.max(0, width(i, j) - maxChars) + (maxWords > 0 ? Math.max(0, counted[j] - counted[i] - maxWords) * 4 : 0) : 0;
  const lineCost = (i: number, j: number, target: number) => {
    const w = width(i, j);
    let cost = (w - target) ** 2 + LW_OVER * overBy(i, j);
    if (i > 0 && bindsBack(words[i])) cost += LW_BIND_BACK;
    if (j < nw) {
      if (bindsFwd(words[j - 1])) cost += LW_BIND_FWD;
      if (endsWith(words[j - 1], STRONG_END) || endsWith(words[j - 1], WEAK_END)) cost -= LW_PUNCT;
      else if (endsClause(words[j - 1]) && wordScript(words[j - 1]) && !bindsBack(words[j])) cost -= LW_CLAUSE_END;
      if (bindsFwd(words[j])) cost -= LW_CLAUSE;
      if (bindsBack(words[j - 1])) cost -= LW_PHRASE;
    }
    return cost;
  };

  // Fewest-cost split into exactly k lines, for each k up to n. Without fill,
  // the first k whose lines all keep within the limits wins.
  let best: [number, number][] = [[0, nw]];
  let bestCost = Infinity;
  for (let k = 1; k <= n; k++) {
    const avg = total / k;
    const tilt = k > 1 ? LINE_TILT / (k - 1) : 0;
    const targets = Array.from({ length: k }, (_, m) => avg * (1 + tilt * (2 * (m + 1) - k - 1)));
    const dp = Array.from({ length: nw + 1 }, () => new Array<number>(k + 1).fill(Infinity));
    const back = Array.from({ length: nw + 1 }, () => new Array<number>(k + 1).fill(0));
    dp[0][0] = 0;
    for (let m = 1; m <= k; m++) {
      for (let j = m; j <= nw - (k - m); j++) {
        for (let i = m - 1; i < j; i++) {
          if (dp[i][m - 1] === Infinity) continue;
          const c = dp[i][m - 1] + lineCost(i, j, targets[m - 1]);
          if (c < dp[j][m]) {
            dp[j][m] = c;
            back[j][m] = i;
          }
        }
      }
    }
    const cuts: [number, number][] = [];
    let j = nw;
    for (let m = k; m > 0; m--) {
      cuts.push([back[j][m], j]);
      j = back[j][m];
    }
    cuts.reverse();
    if (!fill) {
      const fits = cuts.every(([a, b]) => overBy(a, b) === 0);
      const cost = dp[nw][k] + (fits ? 0 : 1e9);
      if (cost < bestCost) {
        best = cuts;
        bestCost = cost;
      }
      if (fits) break;
      continue;
    }
    const cost = dp[nw][k] + LW_FEWER * (n - k);
    if (cost < bestCost) {
      best = cuts;
      bestCost = cost;
    }
  }
  return best.map(([i, j]) => words.slice(i, j).join(' ')).join('\n');
};

/** Would these words lay out within the line budget without overflowing? */
const fitsLines = (words: TimedWord[], budget: CueBudget) => {
  let lines = 1;
  let current: TimedWord[] = [];
  for (const word of words) {
    const candidate = [...current, word];
    if (current.length === 0 || lineFits(candidate, budget)) {
      current = candidate;
    } else if (lines < budget.maxLines) {
      lines += 1;
      current = [word];
    } else {
      return false;
    }
  }
  return true;
};

/* ------------------------------------------------------------------ */
/* Cue building                                                        */
/* ------------------------------------------------------------------ */

const RUNT_FRACTION = 0.4;
const RUNT_MAX_CHARS = 8;

interface Limits {
  budget: CueBudget;
  cap: number;
  maxWords: number;
  maxSecs: number;
  pauses: Pauses;
}

/**
 * With room for more than one line, clauses said in one go share a subtitle,
 * each opening a line of its own: a finite verb then ends a line rather than
 * the subtitle. Never across a pause, a sentence end, a dub line, a speaker
 * or a script, and only while the words, the time on screen and every
 * clause's lines keep within the limits.
 */
const packClauses = (groups: TimedWord[][], { budget, maxWords, maxSecs, pauses }: Limits) => {
  const out: { words: TimedWord[]; breaks: number[]; lines: number }[] = [];
  const cps = budget.cps ?? 0;
  for (const group of groups) {
    const lines = linesNeeded(group, budget);
    const prev = out[out.length - 1];
    if (prev && budget.maxLines > 1) {
      const last = prev.words[prev.words.length - 1];
      const joined = [...prev.words, ...group];
      const ps = speakerOf(prev.words);
      const gs = speakerOf(group);
      const secs = group[group.length - 1].end - prev.words[0].start;
      if (
        !last.lineEnd &&
        !endsWith(last.raw, STRONG_END) &&
        !(ps != null && gs != null && ps !== gs) &&
        wordScript(joinText(prev.words)) === wordScript(joinText(group)) &&
        group[0].start - last.end < pauses.split &&
        prev.lines + lines <= budget.maxLines &&
        secs <= maxSecs &&
        (maxWords <= 0 || countWords(joined) <= maxWords) &&
        !(cps > 0 && secs >= 0.5 && vlen(joinText(joined)) / secs > cps)
      ) {
        out[out.length - 1] = { words: joined, breaks: [...prev.breaks, prev.words.length], lines: prev.lines + lines };
        continue;
      }
    }
    out.push({ words: group, breaks: [], lines });
  }
  return out;
};

/** A cue that opens with a phrase-completing word hands it back to the cue before. */
const reattachClitics = (groups: TimedWord[][], { budget, maxWords, maxSecs, pauses }: Limits) => {
  const out: TimedWord[][] = [];
  for (const group of groups) {
    let words = group;
    while (out.length && words.length && bindsBack(words[0].raw)) {
      const prev = out[out.length - 1];
      const head = words[0];
      const gap = head.start - prev[prev.length - 1].end;
      const limit = words.length === 1 ? GLUE_MAX_GAP : pauses.split;
      if (
        prev[prev.length - 1].lineEnd ||
        wordScript(head.text) !== wordScript(joinText(prev)) ||
        !(gap >= -0.1 && gap <= limit) ||
        (maxWords > 0 && countWords([...prev, head]) > maxWords) ||
        head.end - prev[0].start > maxSecs ||
        !fitsLines([...prev, head], budget)
      ) {
        break;
      }
      out[out.length - 1] = [...prev, head];
      words = words.slice(1);
    }
    if (words.length) out.push(words);
  }
  return out;
};

/** Must a cue close between `prev` and the word `nextRaw`? */
const breaksBefore = (prev: TimedWord, nextRaw: string) =>
  Boolean(prev.lineEnd) || (!bindsBack(nextRaw) && !endsWith(prev.raw, STRONG_END) && endsClause(prev.raw, true) && CUE_CLOSING_SCRIPTS.has(wordScript(prev.raw) ?? ''));

const speakerOf = (words: TimedWord[]) => words.find((word) => word.speaker != null)?.speaker ?? null;

/**
 * Evens out a runt cue (one stray word) against its neighbour: merge the pair
 * when nothing justified the boundary, otherwise pull words leftward into a
 * short first cue. Never across a speaker, script or sentence boundary.
 */
const rebalanceCues = (groups: TimedWord[][], { cap, maxWords, maxSecs, pauses }: Limits) => {
  const floor = Math.min(cap * RUNT_FRACTION, RUNT_MAX_CHARS);
  const legal = (words: TimedWord[]) =>
    words.length > 0 &&
    (maxWords <= 0 || countWords(words) <= maxWords) &&
    words[words.length - 1].end - words[0].start <= maxSecs &&
    vlen(joinText(words)) <= cap;

  const out: TimedWord[][] = [];
  for (const group of groups) {
    let words = group;
    if (!out.length) {
      out.push(words);
      continue;
    }
    const prev = out[out.length - 1];
    const aLen = vlen(joinText(prev));
    const bLen = vlen(joinText(words));
    const joined = [...prev, ...words];

    if (Math.min(aLen, bLen) >= floor) {
      out.push(words);
      continue;
    }

    const ps = speakerOf(prev);
    const bs = speakerOf(words);
    const gap = words[0].start - prev[prev.length - 1].end;
    if (
      (ps != null && bs != null && ps !== bs) ||
      wordScript(joinText(prev)) !== wordScript(joinText(words)) ||
      gap > GLUE_MAX_GAP ||
      breaksBefore(prev[prev.length - 1], words[0].raw) ||
      joined.slice(0, -1).some((word) => endsWith(word.raw, STRONG_END) || word.lineEnd)
    ) {
      out.push(words);
      continue;
    }

    const last = prev[prev.length - 1].raw;
    const justified =
      endsWith(last, STRONG_END) || endsWith(last, WEAK_END) || endsClause(last) || gap >= pauses.split;

    if (!justified && legal(joined)) {
      out[out.length - 1] = joined;
      continue;
    }

    if (aLen >= floor) {
      out.push(words);
      continue;
    }

    let best: [TimedWord[], TimedWord[]] | null = null;
    let bestKey: [number, number, number] = [Math.min(aLen, bLen), 0, Math.min(aLen, bLen)];
    for (let j = prev.length + 1; j < joined.length; j += 1) {
      const left = joined.slice(0, j);
      const right = joined.slice(j);
      if (!legal(left) || !legal(right)) continue;
      if (bindsBack(right[0].raw) || bindsFwd(left[left.length - 1].raw)) continue;
      const lo = Math.min(vlen(joinText(left)), vlen(joinText(right)));
      const supported = right[0].start - left[left.length - 1].end >= pauses.hint ? 1 : 0;
      const key: [number, number, number] = [Math.min(lo, floor), supported, lo];
      const better =
        key[0] !== bestKey[0] ? key[0] > bestKey[0] : key[1] !== bestKey[1] ? key[1] > bestKey[1] : key[2] > bestKey[2];
      if (better) {
        best = [left, right];
        bestKey = key;
      }
    }
    if (best) {
      out[out.length - 1] = best[0];
      words = best[1];
    }
    out.push(words);
  }
  return out;
};

/**
 * Groups a timed word stream into subtitle cues. A speaker change, a script
 * change (Devanagari ↔ Bengali), a measured silence and a sentence terminator
 * each close a cue; when a budget forces a cut, every candidate is scored.
 */
export const buildCues = (words: TimedWord[], budget: CueBudget): TimedCue[] => {
  const spoken = words.filter((word) => word.text);
  if (spoken.length === 0) return [];

  const maxLines = Math.max(1, budget.maxLines);
  const normalized: CueBudget = { ...budget, maxLines };
  const cap = budget.maxCharsPerLine * maxLines;
  const maxWords = budget.maxWordsPerLine > 0 ? budget.maxWordsPerLine * maxLines : 0;
  const maxSecs = budget.maxSecs;
  const cps = budget.cps ?? 0;
  const pauses = pauseProfile(spoken);
  const limits: Limits = { budget: normalized, cap, maxWords, maxSecs, pauses };

  const groups: TimedWord[][] = [];
  let buf: TimedWord[] = [];
  let start: number | null = null;
  let end: number | null = null;
  let currentSpeaker: string | null = null;

  const flushAt = (cut: number) => {
    if (cut <= 0 || buf.length === 0) return buf;
    groups.push(buf.slice(0, cut));
    return buf.slice(cut);
  };
  const phraseCanMove = (at: number, endTime: number) =>
    (maxWords <= 0 || countWords(buf.slice(at)) <= maxWords) && endTime - buf[at].start <= maxSecs;
  const cueFits = (at: number) => buf[at - 1].end - buf[0].start <= maxSecs;

  for (const word of spoken) {
    const { raw, text, start: ws, end: we } = word;

    // A dub line ends its cue; so does a finite verb the next word doesn't
    // complete — Hindi and Bengali close the clause on it, danda or not.
    if (buf.length && breaksBefore(buf[buf.length - 1], raw)) {
      buf = flushAt(buf.length);
      start = null;
      end = null;
    }
    if (start === null) start = ws;

    const speaker = word.speaker ?? null;
    if (buf.length && speaker !== null && currentSpeaker !== null && speaker !== currentSpeaker) {
      buf = flushAt(buf.length);
      start = ws;
      end = we;
    }
    if (speaker !== null) currentSpeaker = speaker;

    const script = wordScript(text);
    if (buf.length && script) {
      const held = bufScript(buf);
      if (held && held !== script) {
        buf = flushAt(buf.length);
        start = ws;
        end = we;
      }
    }

    // Real silence closes the cue — unless the word completes the phrase
    // before it and the gap is only the speaker's own hesitation.
    if (buf.length && end !== null) {
      const gap = ws - end;
      if (gap >= pauses.split && (!bindsBack(raw) || gap > GLUE_MAX_GAP)) {
        buf = flushAt(buf.length);
        start = ws;
        end = we;
      }
    }

    const prospectiveLen = vlen([...buf.map((entry) => entry.text), text].join(' '));
    const dur = we - (start ?? ws);
    const tooLong = prospectiveLen > cap;
    const tooLongDur = buf.length > 0 && dur > maxSecs;
    const tooFast = cps > 0 && buf.length > 0 && dur >= 0.5 && prospectiveLen / dur > cps;
    const tooManyWords = maxWords > 0 && !bindsBack(raw) && countWords(buf) >= maxWords;

    if ((tooLong || tooLongDur || tooFast || tooManyWords) && buf.length) {
      let cut = bestCut(buf, raw, ws, cap, pauses);
      const chain = cliticChainStart(buf, raw);

      // A word only moves to the next cue across a boundary that exists.
      if (cut < buf.length && !cutSupported(buf, cut, ws, pauses)) {
        if (!(cut === chain && phraseCanMove(chain, we)) && cueFits(buf.length)) cut = buf.length;
      }

      // A cue taken whole never ends on a word that leads into the next one
      // ("छह या | सात"): those words go forward with it.
      if (cut === buf.length && !bindsBack(raw)) {
        let lead = cut;
        while (lead > 1 && bindsFwd(buf[lead - 1].raw)) lead -= 1;
        if (lead < cut && phraseCanMove(lead, we)) cut = lead;
      }

      // Keep a phrase whole: hold the incoming word here (one word over
      // budget), else move the whole phrase forward, else let it open the cue.
      const bufChars = prospectiveLen - vlen(text) - 1;
      const mayDefer = !tooManyWords && !tooLongDur && bufChars <= cap;
      const realBoundary = cut < buf.length && cutSupported(buf, cut, ws, pauses);
      if (bindsBack(raw) && !realBoundary) {
        if (mayDefer) cut = 0;
        else if (cut === buf.length && chain > 0 && phraseCanMove(chain, we)) cut = chain;
      }

      buf = flushAt(cut);
      if (buf.length && we - buf[0].start > maxSecs) buf = flushAt(buf.length);
      start = buf.length ? buf[0].start : ws;
      end = buf.length ? buf[buf.length - 1].end : we;
    }

    buf.push(word);
    end = we;

    // A sentence terminator closes the cue, so sentences are never merged.
    if (endsWith(raw, STRONG_END)) {
      buf = flushAt(buf.length);
      start = null;
      end = null;
    }
  }
  if (buf.length) flushAt(buf.length);

  return packClauses(rebalanceCues(reattachClitics(groups, limits), limits), limits).map(({ words: group, breaks }) => ({
    start: group[0].start,
    end: Math.max(group[group.length - 1].end, group[0].start),
    text: layoutLines(group, breaks, normalized),
  }));
};

/* ------------------------------------------------------------------ */
/* Screen-ready timing                                                 */
/* ------------------------------------------------------------------ */

/** The frame the gap is counted in when no frame rate is picked. */
const GAP_FALLBACK_FPS = 25;

/**
 * Times on the video's frames, with a gap between subtitles, as editors and
 * broadcasters ask: `fps` > 0 puts every start and end on a frame (DaVinci,
 * Premiere and players then show each subtitle from the frame it is timed
 * to); `gapFrames` > 0 leaves that many frames clear between two subtitles
 * that would touch, so the eye sees one go and the next come. A subtitle
 * never loses its last frame to the gap; one too short keeps touching.
 */
export const frameCues = <T extends TimedCue>(cues: T[], { fps = 0, gapFrames = 0 }: { fps?: number; gapFrames?: number } = {}): T[] => {
  if (!(fps > 0) && !(gapFrames > 0)) return cues;
  const frame = 1 / (fps > 0 ? fps : GAP_FALLBACK_FPS);
  const onFrame = (t: number) => (fps > 0 ? Math.round(t * fps) / fps : t);
  const out = cues.map((cue) => {
    const start = onFrame(cue.start);
    let end = onFrame(cue.end);
    if (end <= start) end = start + frame;
    return { ...cue, start, end };
  });
  const gap = gapFrames > 0 ? gapFrames * frame : 0;
  for (let i = 0; i < out.length - 1; i += 1) {
    const next = out[i + 1].start;
    if (out[i].end > next) out[i] = { ...out[i], end: next };
    if (gap > 0 && next - out[i].end < gap - 1e-6 && next - gap - out[i].start >= frame - 1e-6) {
      out[i] = { ...out[i], end: next - gap };
    }
  }
  return out;
};

/** Cues shorter than this stay up into the following silence so they can be read. */
export const MIN_READ_SECONDS = 0.4;
/** Silences up to this long between two cues are bridged, so captions do not flicker. */
export const GAP_CLOSE_SECONDS = 1.0;
const MIN_DURATION = 0.04;

/**
 * Sorted, non-overlapping, positive durations. Overlaps truncate the earlier
 * cue (or nudge the later one when truncating would erase it); short cues are
 * extended into silence up to `readDur`; gaps up to `closeGap` are absorbed by
 * the earlier cue, 1 ms short so the SRT stays non-overlapping. Longer
 * silences stay blank.
 */
export const sanitizeCues = <T extends TimedCue>(
  cues: T[],
  { readDur = MIN_READ_SECONDS, closeGap = GAP_CLOSE_SECONDS } = {}
): T[] => {
  const cleaned: T[] = [];
  for (const cue of [...cues].sort((a, b) => a.start - b.start || a.end - b.end)) {
    if (!cue.text.trim()) continue;
    let { start, end } = cue;
    if (end <= start) end = start + MIN_DURATION;
    const prev = cleaned[cleaned.length - 1];
    if (prev && start < prev.end) {
      if (start - prev.start >= MIN_DURATION) {
        cleaned[cleaned.length - 1] = { ...prev, end: start };
      } else {
        start = prev.end;
        if (end < start + MIN_DURATION) end = start + MIN_DURATION;
      }
    }
    cleaned.push({ ...cue, start, end });
  }

  if (readDur > MIN_DURATION) {
    cleaned.forEach((cue, i) => {
      if (cue.end - cue.start >= readDur) return;
      const limit = i + 1 < cleaned.length ? cleaned[i + 1].start - 0.001 : cue.start + readDur;
      cleaned[i] = { ...cue, end: Math.max(cue.end, Math.min(cue.start + readDur, limit)) };
    });
  }

  if (closeGap > 0) {
    for (let i = 0; i < cleaned.length - 1; i += 1) {
      const gap = cleaned[i + 1].start - cleaned[i].end;
      if (gap > 0 && gap <= closeGap) {
        cleaned[i] = { ...cleaned[i], end: Math.max(cleaned[i].end, cleaned[i + 1].start - 0.001) };
      }
    }
  }

  return cleaned;
};
