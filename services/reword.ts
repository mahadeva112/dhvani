/*
 * A line said in other words (a retake used in the dub): its rows in the
 * script and its hand-edited subtitles take the new words where the old ones
 * were. Only what changed is touched: a word still said stays in its own row
 * or subtitle, with whatever was done to it by hand.
 */

/** One step from the old words to the new: a word kept, one changed into another, one taken out or one put in. */
export interface WordStep {
  /** The old word, null for one put in. */
  i: number | null;
  /** The new word, null for one taken out. */
  j: number | null;
  /** `same`: the same word (marks and case aside); `like`: another form of it; `new`: anything else. */
  kind: 'same' | 'like' | 'new';
}

export const wordTokens = (text: string) => text.split(/\s+/).filter(Boolean);

/** A word as it is compared: letters, vowel signs and digits only. */
const bare = (word: string) => word.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');

/** How alike two words are, 0 to 1 (letters to change, over the longer word). */
const likeness = (a: string, b: string): number => {
  if (a === b) return 1;
  const x = [...a];
  const y = [...b];
  if (x.length === 0 || y.length === 0) return 0;
  let row = Array.from({ length: y.length + 1 }, (_, n) => n);
  for (let i = 1; i <= x.length; i++) {
    const next = [i];
    for (let j = 1; j <= y.length; j++) next.push(Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1)));
    row = next;
  }
  return 1 - row[y.length] / Math.max(x.length, y.length);
};

/** Words at least this alike are one word in another form ("ಒಂದು", "ಒಂದ್"). */
const ALIKE = 0.5;
/** What taking a word out or putting one in costs; a word changed into an unlike one costs a little under both. */
const GAP_COST = 0.7;
const UNLIKE_COST = 1.3;

/** The cheapest steps from the words `a` to the words `b`, and what they cost. */
export const alignWords = (a: string[], b: string[]): { steps: WordStep[]; cost: number } => {
  const x = a.map(bare);
  const y = b.map(bare);
  const alike = x.map((word) => y.map((other) => likeness(word, other)));
  const swap = (i: number, j: number) => (alike[i][j] === 1 ? 0 : alike[i][j] >= ALIKE ? 1 - alike[i][j] : UNLIKE_COST);
  const cost: number[][] = Array.from({ length: x.length + 1 }, () => new Array<number>(y.length + 1).fill(0));
  for (let i = x.length; i >= 0; i--)
    for (let j = y.length; j >= 0; j--) {
      if (i === x.length && j === y.length) continue;
      cost[i][j] = Math.min(
        i < x.length && j < y.length ? swap(i, j) + cost[i + 1][j + 1] : Infinity,
        i < x.length ? GAP_COST + cost[i + 1][j] : Infinity,
        j < y.length ? GAP_COST + cost[i][j + 1] : Infinity
      );
    }
  const steps: WordStep[] = [];
  let i = 0;
  let j = 0;
  while (i < x.length || j < y.length) {
    if (i < x.length && j < y.length && Math.abs(cost[i][j] - swap(i, j) - cost[i + 1][j + 1]) < 1e-9) {
      steps.push({ i, j, kind: alike[i][j] === 1 ? 'same' : alike[i][j] >= ALIKE ? 'like' : 'new' });
      i++;
      j++;
    } else if (i < x.length && Math.abs(cost[i][j] - GAP_COST - cost[i + 1][j]) < 1e-9) steps.push({ i: i++, j: null, kind: 'new' });
    else steps.push({ i: null, j: j++, kind: 'new' });
  }
  return { steps, cost: cost[0][0] };
};

/** `words` shared out over `weights` in proportion, in order; every share gets a word when there are enough. */
const shareOut = (words: string[], weights: number[]): string[][] => {
  const total = weights.reduce((sum, w) => sum + w, 0) || 1;
  const out: string[][] = [];
  let used = 0;
  let share = 0;
  weights.forEach((weight, n) => {
    share += weight / total;
    const left = weights.length - n - 1;
    const end = left === 0 ? words.length : Math.max(used, Math.min(words.length - left, Math.max(used + 1, Math.round(share * words.length))));
    out.push(words.slice(used, end));
    used = end;
  });
  return out;
};

/** Below this share of words kept (or only changed in form), the line is a new one: its words are shared out over all its rows. */
const KEPT_SHARE = 0.25;
const ENDS = /[.!?।॥]["'”’)\]]*$/;

/**
 * `texts` (a line's rows or subtitles, in the order they are said, with any
 * hand edits) saying `to` where they said `from`. A text nothing changed in
 * comes back as it was, line breaks and all; one left without words comes
 * back empty. `mark` is how a new word is written there (its marks taken off,
 * say).
 */
export const rewordTexts = (texts: string[], from: string, to: string, mark: (word: string) => string = (word) => word): string[] => {
  const old = wordTokens(from);
  const next = wordTokens(to);
  const written = texts.flatMap((text, owner) => wordTokens(text).map((word) => ({ word, owner })));
  if (texts.length === 0 || next.length === 0) return texts;
  const shown = written.map(({ word }) => word);
  const toOld = alignWords(shown, old);
  // They say the new words already (the script was changed first, and the line retaken in it): nothing to do.
  if (alignWords(shown, next).cost < toOld.cost) return texts;

  const { steps } = alignWords(old, next);
  const kept = steps.filter((step) => step.kind !== 'new').length;
  const all = kept < KEPT_SHARE * Math.max(old.length, next.length);
  if (all || written.length === 0) {
    const weights = texts.map((text) => Math.max(1, text.trim().length));
    return shareOut(next, weights).map((words) => words.map(mark).filter(Boolean).join(' '));
  }

  /** Which old word each written one is; null for one written in by hand. */
  const oldOf: (number | null)[] = shown.map(() => null);
  for (const step of toOld.steps) if (step.i !== null && step.j !== null) oldOf[step.i] = step.j;
  /** What each written word becomes, and the words that go in before it (at the end: after them all). */
  const become: string[][] = shown.map((word) => [word]);
  const into: { at: number; owner: number; words: string[] }[] = [];
  const put = (words: string[], a: number, b: number) => {
    const spots = oldOf.map((o, n) => ({ o, n })).filter(({ o }) => o !== null && o >= a && o < b).map(({ n }) => n);
    if (spots.length === 0) {
      if (words.length === 0) return;
      // Nothing of it was written: it goes after the word before it, or at the head of the next row when that one ends a sentence.
      let before = -1;
      oldOf.forEach((o, n) => {
        if (o !== null && o < a) before = n;
      });
      const at = before + 1;
      const owner = before < 0 || (at < written.length && ENDS.test(shown[before])) ? written[Math.min(at, written.length - 1)].owner : written[before].owner;
      into.push({ at, owner, words });
      return;
    }
    // Every word written between its first and its last goes with it.
    const first = spots[0];
    const last = spots[spots.length - 1];
    const owners = [...new Set(written.slice(first, last + 1).map(({ owner }) => owner))];
    const weights = owners.map((owner) => written.slice(first, last + 1).reduce((sum, w) => sum + (w.owner === owner ? w.word.length : 0), 0));
    for (let n = first; n <= last; n++) become[n] = [];
    shareOut(words, weights).forEach((share, k) => {
      const spot = written.findIndex((w, n) => n >= first && n <= last && w.owner === owners[k]);
      become[spot] = share.map(mark);
    });
  };
  for (let s = 0; s < steps.length; ) {
    const step = steps[s];
    if (step.kind !== 'new') {
      const n = oldOf.indexOf(step.i);
      // A word still said keeps what was done to it by hand; one written as it was takes the new one's marks.
      if (n >= 0 && (step.kind === 'like' || shown[n] === old[step.i!] || shown[n] === mark(old[step.i!]))) become[n] = [mark(next[step.j!])];
      s++;
      continue;
    }
    let e = s;
    while (e < steps.length && steps[e].kind === 'new') e++;
    const run = steps.slice(s, e);
    const before = steps.slice(0, s).filter((x) => x.i !== null).length;
    put(run.filter((x) => x.j !== null).map((x) => next[x.j!]), before, before + run.filter((x) => x.i !== null).length);
    s = e;
  }

  const rows: string[][] = texts.map(() => []);
  for (let n = 0; n <= written.length; n++) {
    for (const extra of into) if (extra.at === n) rows[extra.owner].push(...extra.words.map(mark));
    if (n < written.length) rows[written[n].owner].push(...become[n]);
  }
  return texts.map((text, n) => {
    const words = rows[n].filter(Boolean);
    return words.join(' ') === wordTokens(text).join(' ') ? text : words.join(' ');
  });
};

/** A line's script rows saying `to`: each row keeps its words where they are still said, and none is left empty while there are words for all. */
export const rewordRows = (rows: string[], to: string): string[] => {
  const next = wordTokens(to);
  const from = rows.join(' ');
  if (rows.length <= 1) return rows.map(() => next.join(' '));
  const out = from.trim() ? rewordTexts(rows, from, to) : rows;
  const whole = wordTokens(out.join(' ')).join(' ') === next.join(' ');
  if (whole && (out.every((row) => row.trim()) || next.length < rows.length)) return out;
  return shareOut(next, rows.map((row) => Math.max(1, row.trim().length))).map((words) => words.join(' '));
};

/**
 * A line's words once one of its copies says `takeText`: only words the
 * line's own pieces don't say any more, and the copy does, become the
 * copy's. `own` tells which words of `text` the line's own pieces say,
 * `copy` which words of `takeText` the copy says.
 */
export const wordingWithCopy = (text: string, takeText: string, own: boolean[], copy: boolean[]): string => {
  const old = wordTokens(text);
  const next = wordTokens(takeText);
  const free = (n: number) => n >= 0 && n < old.length && !own[n];
  const out: string[] = [];
  /** The last old and new word passed. */
  let i = -1;
  let j = -1;
  for (const step of alignWords(old, next).steps) {
    if (step.i !== null && step.j !== null) {
      i = step.i;
      j = step.j;
      out.push(step.kind !== 'same' && !own[i] && copy[j] ? next[j] : old[i]);
    } else if (step.i !== null) {
      i = step.i;
      // Taken out: gone only where the copy says the words around it.
      if (own[i] || !(copy[j] || copy[j + 1])) out.push(old[i]);
    } else {
      j = step.j!;
      if (copy[j] && (free(i) || free(i + 1))) out.push(next[j]);
    }
  }
  return out.join(' ') === old.join(' ') ? text : out.join(' ');
};
