/**
 * Editing the Script view as one document: its text is a run of lines, each
 * kept on its own cue. A selection may start in one line and end in another;
 * what is left of each line stays on that line's cue, so no word changes time
 * unless it is moved. A line emptied stays, with no words.
 */

export interface ScriptPoint {
  /** The line, by its place among the lines shown. */
  line: number;
  /** Characters into it. */
  at: number;
}

export interface ScriptRange {
  from: ScriptPoint;
  to: ScriptPoint;
}

export interface ScriptEdit {
  texts: string[];
  /** What is selected after it; a caret when both ends are the same. */
  range: ScriptRange;
}

export const comparePoints = (a: ScriptPoint, b: ScriptPoint) => a.line - b.line || a.at - b.at;
export const isCaret = (r: ScriptRange) => comparePoints(r.from, r.to) === 0;
export const caretAt = (line: number, at: number): ScriptRange => ({ from: { line, at }, to: { line, at } });

/** Text as it goes in a line: a cue is one line, so a line break is a space. */
export const asOneLine = (text: string) => text.replace(/\u00A0/g, ' ').replace(/[ \t]*[\r\n]+[ \t]*/g, ' ');

/** The words of a range, a space between lines and an empty row where `breaksAfter` says a paragraph ends. */
export const textOfRange = (texts: string[], { from, to }: ScriptRange, breaksAfter?: (line: number) => boolean) => {
  let out = '';
  for (let i = from.line; i <= to.line; i++) {
    out += texts[i].slice(i === from.line ? from.at : 0, i === to.line ? to.at : undefined);
    if (i < to.line) out += breaksAfter?.(i) ? '\n\n' : ' ';
  }
  return out;
};

/** Takes a range out and puts `text` where it began. Lines after the first keep only what was past the range. */
export const replaceScriptRange = (texts: string[], { from, to }: ScriptRange, text: string): ScriptEdit => {
  const next = [...texts];
  if (from.line === to.line) {
    next[from.line] = texts[from.line].slice(0, from.at) + text + texts[from.line].slice(to.at);
  } else {
    next[from.line] = texts[from.line].slice(0, from.at) + text;
    for (let i = from.line + 1; i < to.line; i++) next[i] = '';
    next[to.line] = texts[to.line].slice(to.at).replace(/^\s+/, '');
  }
  return { texts: next, range: caretAt(from.line, from.at + text.length) };
};

const CLOSES = /^[\s.,;:!?…।॥)\]}”’"']/;

/** Puts whole words at a point, with a space on each side where the words there need one. */
const insertWords = (texts: string[], at: ScriptPoint, words: string): ScriptEdit => {
  const line = texts[at.line];
  const before = line.slice(0, at.at);
  const after = line.slice(at.at);
  const lead = before && !/\s$/.test(before) && !CLOSES.test(words) ? ' ' : '';
  const trail = after && !CLOSES.test(after) ? ' ' : '';
  const next = [...texts];
  next[at.line] = before + lead + words + trail + after;
  const start = at.at + lead.length;
  return { texts: next, range: { from: { line: at.line, at: start }, to: { line: at.line, at: start + words.length } } };
};

/** True when a range starts and ends between words, so taking it out should leave one space, not two. */
export const isWholeWords = (texts: string[], { from, to }: ScriptRange) => {
  const inWord = (line: string, at: number) => at > 0 && at < line.length && !/\s/.test(line[at - 1]) && !CLOSES.test(line[at]);
  return !inWord(texts[from.line], from.at) && !inWord(texts[to.line], to.at);
};

/** Cuts a range; whole words take one of the two spaces around them along. */
export const cutScriptRange = (texts: string[], range: ScriptRange): ScriptEdit => {
  const cut = replaceScriptRange(texts, range, '');
  if (!isWholeWords(texts, range)) return cut;
  const { line, at } = cut.range.from;
  const before = cut.texts[line].slice(0, at);
  const after = cut.texts[line].slice(at);
  if (!/^\s/.test(after) && !(/\s$/.test(before) && (after === '' || CLOSES.test(after)))) return cut;
  if (before === '' || /\s$/.test(before) || after.trim() === '') {
    const kept = after === '' || CLOSES.test(after.trimStart()) ? before.trimEnd() : before;
    cut.texts[line] = kept + after.trimStart();
    return { texts: cut.texts, range: caretAt(line, kept.length) };
  }
  return cut;
};

/** Pastes: whole words with the spaces they need, anything else as it is. Over several lines, the words are spread over them. */
export const pasteScript = (
  texts: string[],
  range: ScriptRange,
  text: string,
  { words = false, spread }: { words?: boolean; spread?: (text: string, over: string[]) => string[] } = {}
): ScriptEdit => {
  const plain = asOneLine(text);
  const last = range.to.line;
  if (spread && last > range.from.line && plain.trim()) {
    const cut = replaceScriptRange(texts, range, '');
    // The line the selection ends in takes words only when it was selected to its end.
    const to = range.to.at >= texts[last].trimEnd().length ? last : last - 1;
    const over = texts.slice(range.from.line, to + 1).map((t, i) => (i === 0 ? t.slice(range.from.at) : t));
    if (to > range.from.line) {
      const parts = spread(plain, over);
      parts.forEach((part, i) => {
        const n = range.from.line + i;
        const head = i === 0 ? cut.texts[n] : '';
        cut.texts[n] = head + (head && part && !/\s$/.test(head) ? ' ' : '') + part;
      });
      return { texts: cut.texts, range: caretAt(to, cut.texts[to].length) };
    }
  }
  const cut = replaceScriptRange(texts, range, '');
  if (!words) return replaceScriptRange(cut.texts, cut.range, plain);
  const put = insertWords(cut.texts, cut.range.from, plain.trim());
  return { texts: put.texts, range: { from: put.range.to, to: put.range.to } };
};

/** The lines a range holds whole, first and last; null when it holds part of a line. */
export const wholeLinesOf = (texts: string[], { from, to }: ScriptRange): [number, number] | null => {
  let first = from.line;
  let last = to.line;
  if (from.at > 0 && texts[first].slice(from.at).trim() === '') first++;
  else if (texts[first].slice(0, from.at).trim() !== '') return null;
  if (last > first && texts[last].slice(0, to.at).trim() === '' && texts[last].trim() !== '') last--;
  else if (texts[last].slice(to.at).trim() !== '') return null;
  if (last < first || texts.slice(first, last + 1).every((t) => !t.trim())) return null;
  return [first, last];
};

/** The words of lines `first`..`last` go before line `before`; the lines between move over, so every cue still has words. */
export const moveScriptLines = (texts: string[], first: number, last: number, before: number): ScriptEdit | null => {
  if (before >= first && before <= last + 1) return null;
  const block = texts.slice(first, last + 1);
  const rest = [...texts.slice(0, first), ...texts.slice(last + 1)];
  const at = before > last ? before - block.length : before;
  rest.splice(at, 0, ...block);
  const end = at + block.length - 1;
  return { texts: rest, range: { from: { line: at, at: 0 }, to: { line: end, at: rest[end].length } } };
};

/** Where whole lines dropped at a point go: the line they come before, or null inside a line's words. */
export const lineGapAt = (texts: string[], p: ScriptPoint): number | null => {
  if (texts[p.line].slice(0, p.at).trim() === '') return p.line;
  return texts[p.line].slice(p.at).trim() === '' ? p.line + 1 : null;
};

/**
 * Moves a range to a point, as dragging a selection does. Whole lines put
 * between two lines change places with those they pass, when `sameVoice` says
 * lines `first`..`last` are one speaker's; anything else goes into the line it
 * is dropped in. Null when it is dropped on itself.
 */
export const moveScriptRange = (
  texts: string[],
  range: ScriptRange,
  to: ScriptPoint,
  sameVoice: (first: number, last: number) => boolean
): ScriptEdit | null => {
  if (isCaret(range) || (comparePoints(to, range.from) >= 0 && comparePoints(to, range.to) <= 0)) return null;
  const whole = wholeLinesOf(texts, range);
  const gap = whole && lineGapAt(texts, to);
  if (whole && gap !== null) {
    if (gap >= whole[0] && gap <= whole[1] + 1) return null;
    if (sameVoice(Math.min(gap, whole[0]), Math.max(gap - 1, whole[1]))) return moveScriptLines(texts, whole[0], whole[1], gap);
  }
  const words = textOfRange(texts, range);
  const tidy = isWholeWords(texts, range);
  // The place is marked by what follows it in its line, which the cut leaves alone when it is on the range's far side.
  if (comparePoints(to, range.from) < 0) {
    const cut = cutScriptRange(texts, range);
    return tidy ? insertWords(cut.texts, to, words.trim()) : placed(replaceScriptRange(cut.texts, { from: to, to }, words), to, words);
  }
  const tail = texts[to.line].length - to.at;
  const cut = cutScriptRange(texts, range);
  const at = { line: to.line, at: Math.max(0, cut.texts[to.line].length - tail) };
  return tidy ? insertWords(cut.texts, at, words.trim()) : placed(replaceScriptRange(cut.texts, { from: at, to: at }, words), at, words);
};

const placed = (edit: ScriptEdit, at: ScriptPoint, words: string): ScriptEdit => ({ texts: edit.texts, range: { from: at, to: { line: at.line, at: at.at + words.length } } });

let letters: Intl.Segmenter | null = null;

/**
 * What a delete key with nothing selected takes: Backspace one character (a
 * vowel sign on its own, as everywhere else), Delete one whole letter, with
 * `word` the word. At a line's edge there is nothing to take but the gap
 * between two lines, so the caret only crosses it: a caret comes back.
 */
export const deleteReach = (texts: string[], caret: ScriptPoint, back: boolean, word = false): ScriptRange => {
  const line = texts[caret.line];
  if (back) {
    if (caret.at === 0) return caret.line > 0 ? caretAt(caret.line - 1, texts[caret.line - 1].length) : { from: caret, to: caret };
    const before = line.slice(0, caret.at);
    const n = word ? (before.match(/\S*\s*$/)?.[0].length || 1) : /[\uDC00-\uDFFF]$/.test(before) && before.length > 1 ? 2 : 1;
    return { from: { line: caret.line, at: caret.at - n }, to: caret };
  }
  if (caret.at >= line.length) return caret.line < texts.length - 1 ? caretAt(caret.line + 1, 0) : { from: caret, to: caret };
  const after = line.slice(caret.at);
  letters ??= new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  const n = word ? (after.match(/^\s*\S*/)?.[0].length || 1) : ([...letters.segment(after.slice(0, 32))][0]?.segment.length ?? 1);
  return { from: caret, to: { line: caret.line, at: caret.at + n } };
};
