/*
 * How long a voice takes over each word, learned from the words it said
 * (voicePace.ts). Syllables at one rate miss what makes a word long: कमल and
 * राजा are two syllables each, but राजा holds both its vowels; a word before a
 * pause is drawn out; a name is said slowly every time. So the seconds of
 * every word are fitted to what is in it, and a word the voice has said a few
 * times keeps some of its own difference too.
 *
 * A Sync teaches sums, not its words' list: the sums of several projects add
 * up to what all their words together would teach, and take little room.
 */

/** What is measured of a word, in the order of `featuresOf`. */
const FEATURES = 9;
/** Pulls the fit toward the voice's plain syllable rate, as this many words said exactly at it would. */
const PRIOR_WORDS = 25;
/** A word's own difference counts in full only once it was said many times more than this. */
const OWN_WORD_PRIOR = 4;
/** Words kept with their own seconds, per project: those said most, and more than once. */
const MAX_OWN_WORDS = 300;
/** No word is said faster than this. */
const MIN_WORD_SECONDS = 0.05;

type OwnWord = [n: number, paused: number, seconds: number, syllables: number];

/** What one project's words taught, as sums over them. */
export interface WordSums {
  /** Words summed. */
  n: number;
  /** The features times each other (the upper half, row by row), and times the seconds. */
  xx: number[];
  xy: number[];
  /** Words said more than once: how often, how often before a pause, their seconds together, and their syllables. */
  own: Record<string, OwnWord>;
}

/** A voice's seconds a word, ready to time a line with. */
export interface WordPace {
  weights: number[];
  /** Seconds a word takes more (or less) than its features say. */
  own: Record<string, number>;
}

/*
 * The Indian scripts share one layout inside their Unicode blocks (see
 * speechTiming.ts), so these are places in a block.
 */
const LONG_VOWELS = new Set([0x06, 0x08, 0x0a, 0x0f, 0x10, 0x13, 0x14, 0x3e, 0x40, 0x42, 0x47, 0x48, 0x4b, 0x4c]);
const BREATHY = new Set([0x16, 0x18, 0x1b, 0x1d, 0x20, 0x22, 0x25, 0x27, 0x2b, 0x2d, 0x36, 0x37, 0x38, 0x39]);
const NASAL = new Set([0x01, 0x02]);
const VIRAMA = 0x4d;

/** A word as it is looked up: its letters and digits only. */
export const wordKey = (word: string) => word.normalize('NFC').replace(/[^\p{L}\p{M}\p{N}]/gu, '');

/** What a word's length is fitted to; `paused` when the voice stops after it (a mark, or the line's end). */
const featuresOf = (word: string, syllables: number, paused: boolean): number[] => {
  let long = 0;
  let joined = 0;
  let breathy = 0;
  let nasal = 0;
  for (const ch of word) {
    const code = ch.codePointAt(0) ?? 0;
    if (code < 0x0900 || code > 0x0d7f) continue;
    const place = code & 0x7f;
    if (LONG_VOWELS.has(place)) long++;
    else if (place === VIRAMA) joined++;
    else if (BREATHY.has(place)) breathy++;
    else if (NASAL.has(place)) nasal++;
  }
  return [1, syllables, long, joined, breathy, nasal, paused ? 1 : 0, paused ? syllables : 0, syllables === 1 ? 1 : 0];
};

export interface SaidWord {
  text: string;
  syllables: number;
  seconds: number;
  /** A mark follows it, or the line ends with it. */
  paused: boolean;
}

export const wordSumsOf = (words: SaidWord[]): WordSums => {
  const xx: number[] = Array((FEATURES * (FEATURES + 1)) / 2).fill(0);
  const xy: number[] = Array(FEATURES).fill(0);
  const own = new Map<string, OwnWord>();
  for (const word of words) {
    const x = featuresOf(word.text, word.syllables, word.paused);
    let at = 0;
    for (let i = 0; i < FEATURES; i++) {
      xy[i] += x[i] * word.seconds;
      for (let j = i; j < FEATURES; j++) xx[at++] += x[i] * x[j];
    }
    const key = wordKey(word.text);
    const said = own.get(key);
    own.set(key, [(said?.[0] ?? 0) + 1, (said?.[1] ?? 0) + (word.paused ? 1 : 0), (said?.[2] ?? 0) + word.seconds, word.syllables]);
  }
  const round = (v: number) => Math.round(v * 1000) / 1000;
  const kept = [...own].filter(([key, said]) => key && said[0] > 1).sort((a, b) => b[1][0] - a[1][0]).slice(0, MAX_OWN_WORDS);
  return { n: words.length, xx, xy: xy.map(round), own: Object.fromEntries(kept.map(([key, [n, paused, seconds, syllables]]) => [key, [n, paused, round(seconds), syllables]])) };
};

/** Solves `a · x = b` for a small symmetric matrix with a firm diagonal. */
const solve = (a: number[][], b: number[]) => {
  const rows = a.map((row, i) => [...row, b[i]]);
  for (let i = 0; i < b.length; i++) {
    let pivot = i;
    for (let j = i + 1; j < b.length; j++) if (Math.abs(rows[j][i]) > Math.abs(rows[pivot][i])) pivot = j;
    [rows[i], rows[pivot]] = [rows[pivot], rows[i]];
    if (Math.abs(rows[i][i]) < 1e-9) return null;
    for (let j = 0; j < b.length; j++) {
      if (j === i) continue;
      const share = rows[j][i] / rows[i][i];
      if (share) for (let k = i; k <= b.length; k++) rows[j][k] -= share * rows[i][k];
    }
  }
  return rows.map((row, i) => row[b.length] / row[i]);
};

/** A voice's seconds a word, from what its projects taught and its plain rate; null when that says nothing. */
export const wordPaceFrom = (sums: WordSums[], syllablesPerSecond: number): WordPace | null => {
  if (!sums.length || !(syllablesPerSecond > 0)) return null;
  const a = Array.from({ length: FEATURES }, () => Array(FEATURES).fill(0) as number[]);
  const b = Array(FEATURES).fill(0) as number[];
  const own = new Map<string, OwnWord>();
  for (const { xx, xy, own: said } of sums) {
    if (xx?.length !== (FEATURES * (FEATURES + 1)) / 2 || xy?.length !== FEATURES) continue;
    let at = 0;
    for (let i = 0; i < FEATURES; i++) {
      b[i] += xy[i];
      for (let j = i; j < FEATURES; j++) {
        a[i][j] += xx[at];
        if (j !== i) a[j][i] += xx[at];
        at++;
      }
    }
    for (const [key, [n, paused, seconds, syllables]] of Object.entries(said || {})) {
      const was = own.get(key);
      own.set(key, [(was?.[0] ?? 0) + n, (was?.[1] ?? 0) + paused, (was?.[2] ?? 0) + seconds, syllables]);
    }
  }
  // Until many words say otherwise, a word takes its syllables at the voice's rate.
  for (let i = 0; i < FEATURES; i++) a[i][i] += PRIOR_WORDS;
  b[1] += PRIOR_WORDS / syllablesPerSecond;
  const weights = solve(a, b);
  if (!weights?.every(Number.isFinite)) return null;
  return { weights, own: ownDifferences(own, weights) };
};

/** Seconds the features alone say. */
const plainSeconds = (weights: number[], features: number[]) => features.reduce((sum, x, i) => sum + x * weights[i], 0);

const ownDifferences = (said: Map<string, OwnWord>, weights: number[]) =>
  Object.fromEntries(
    [...said].map(([key, [n, paused, seconds, syllables]]) => {
      const expected = (n - paused) * plainSeconds(weights, featuresOf(key, syllables, false)) + paused * plainSeconds(weights, featuresOf(key, syllables, true));
      return [key, Math.round(((seconds - expected) / (n + OWN_WORD_PRIOR)) * 1000) / 1000];
    })
  );

/** Seconds the voice takes over a word. */
export const wordSeconds = (pace: WordPace, word: string, syllables: number, paused: boolean) =>
  Math.max(MIN_WORD_SECONDS, plainSeconds(pace.weights, featuresOf(word, syllables, paused)) + (pace.own[wordKey(word)] ?? 0));
