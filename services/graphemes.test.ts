import { test } from 'node:test';
import assert from 'node:assert/strict';
import { graphemes } from './graphemes.ts';
import { graphemeCount } from './motion/play.ts';
import { layoutText } from './comp/text.ts';

const WHOLE: [string, string[]][] = [
  ['অ্যানিমেশন', ['অ্যা', 'নি', 'মে', 'শ', 'ন']],
  ['অ্যাপ', ['অ্যা', 'প']],
  ['র‍্যাম', ['র‍্যা', 'ম']],
  ['ক্ষমতা', ['ক্ষ', 'ম', 'তা']],
  ['स्त्री', ['स्त्री']],
  ['ಪ್ರೀತಿ', ['ಪ್ರೀ', 'ತಿ']],
  ['ਪ੍ਰੇਮ', ['ਪ੍ਰੇ', 'ਮ']],
  ['ക്ഷ', ['ക്ഷ']],
  // Tamil's pulli keeps its letter apart, but for its two ligatures.
  ['அம்மா', ['அ', 'ம்', 'மா']],
  ['பக்ஷி', ['ப', 'க்ஷி']],
  ['ஸ்ரீ', ['ஸ்ரீ']],
  ['ab c', ['a', 'b', ' ', 'c']],
  // A virama at a word's end joins nothing: the space after it stays its own.
  ['সম্যক্ জ্ঞান', ['স', 'ম্য', 'ক্', ' ', 'জ্ঞা', 'ন']],
];

test('a joined letter is one letter, in every script', () => {
  for (const [word, letters] of WHOLE) assert.deepEqual(graphemes(word), letters, word);
});

test('Motion lays out, and captions count, the same letters', () => {
  const ctx = { font: '', measureText: (s: string) => ({ width: s.length * 10 }) } as never;
  for (const [word, letters] of WHOLE) {
    assert.deepEqual(layoutText(ctx, { text: word }, { t: 0 } as never).glyphs.map((g) => g.ch), letters, word);
    assert.equal(graphemeCount(word), letters.length, word);
  }
});
