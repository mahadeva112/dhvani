import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alignWords, rewordRows, rewordTexts, wordingWithCopy } from './reword.ts';

test('a word changed into another form of it is told from a new word', () => {
  const kinds = (a: string, b: string) => alignWords(a.split(' '), b.split(' ')).steps.map((s) => s.kind);
  assert.deepEqual(kinds('ಒಂದು ಮೀನು ಬಂತು,', 'ಒಂದ್ ಮೀನು ಬಂತು'), ['like', 'same', 'same']);
  assert.deepEqual(kinds('one two', 'one xyz'), ['same', 'new']);
});

test('script rows: one word changed leaves the other rows as they are', () => {
  const rows = ['ಇನ್ನೊಂದ್ ಮೀನು ಈ ಕಡೆ ಬಂದು,', "'ಫಿಲಾಸಫರ್' ಮೀನನ್ನ ನೋಡಿ,", 'ಅಂತ ಕೇಳ್ತು.'];
  assert.deepEqual(rewordRows(rows, "ಇನ್ನೊಂದ್ ಮೀನು ಈ ಕಡೆ ಬಂದು, 'ತತ್ವಜ್ಞಾನಿ' ಮೀನನ್ನ ನೋಡಿ, ಅಂತ ಕೇಳ್ತು."), [rows[0], "'ತತ್ವಜ್ಞಾನಿ' ಮೀನನ್ನ ನೋಡಿ,", rows[2]]);
});

test('script rows always say just the new line, with no row left empty', () => {
  const rows = ['one two three', 'four five', 'six'];
  for (const to of ['one two three four five six seven', 'nine ten eleven twelve', 'one six', 'four five', 'one two three, four! five six.', 'six one two four']) {
    const out = rewordRows(rows, to);
    assert.equal(out.filter(Boolean).join(' '), to, to);
    if (to.split(' ').length >= 3) assert.ok(out.every(Boolean), to);
  }
  assert.deepEqual(rewordRows(['one'], 'two three'), ['two three']);
  assert.equal(rewordRows(['', ''], 'two three').join(' '), 'two three');
});

test('subtitles take the new words and keep what was done to them by hand', () => {
  const from = 'I wanted to see the ocean, so I went everywhere.';
  const to = 'I wanted to see the sea, so I travelled everywhere.';
  // "WANTED" and the line break are by hand; the marks were left out.
  const strip = (w: string) => w.replace(/[.,]/g, '');
  assert.deepEqual(rewordTexts(['I WANTED\nto see', 'the ocean', 'so I went everywhere'], from, to, strip), ['I WANTED\nto see', 'the sea', 'so I travelled everywhere']);
  // Already in the new words: nothing to do, twice over.
  assert.deepEqual(rewordTexts(['I wanted to see', 'the sea', 'so I travelled everywhere'], from, to, strip), ['I wanted to see', 'the sea', 'so I travelled everywhere']);
  // A word taken out by hand stays out.
  assert.deepEqual(rewordTexts(['wanted to see', 'the ocean'], 'I wanted to see the ocean', 'I wanted to see the sea', strip), ['wanted to see', 'the sea']);
});

test('subtitles of a line said in words all its own share them out', () => {
  const out = rewordTexts(['one two', 'three four'], 'one two three four', 'alpha beta gamma delta epsilon zeta');
  assert.equal(out.join(' '), 'alpha beta gamma delta epsilon zeta');
  assert.ok(out.every(Boolean));
  // A phrase dropped from the line leaves its subtitle empty; the others keep theirs.
  assert.deepEqual(rewordTexts(['one two', 'three four', 'five six'], 'one two three four five six', 'one two five six'), ['one two', '', 'five six']);
});

test('a copy in other words changes only what the line itself no longer says', () => {
  const text = 'a fish came here, looked and asked';
  const own = [false, false, false, false, true, true, true];
  const all = (n: number) => new Array<boolean>(n).fill(true);
  // The copy has the first four words.
  assert.equal(wordingWithCopy(text, 'one trout came there, stared and begged', own, [true, true, true, true, false, false, false]), 'one trout came there, looked and asked');
  // It plays the whole new take, a word longer.
  assert.equal(wordingWithCopy(text, 'one more trout came there, looked and asked', own, all(8)), 'one more trout came there, looked and asked');
  // The line still says all of it: the copy is a repeat, and the script stays.
  assert.equal(wordingWithCopy(text, 'one trout came there, stared and begged', all(7), all(7)), text);
  // The same words: the script keeps its own marks.
  assert.equal(wordingWithCopy(text, 'a fish came here looked and asked', own, all(7)), text);
});
