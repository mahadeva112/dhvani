import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gapsInText, nearestGap, type WordBox } from './cutPoint.ts';

/** Words 30 px wide, 6 apart, `perRow` to a row 20 px tall, from (8, 4). */
const lay = (first: number, count: number, perRow: number, left = 8): WordBox[] =>
  Array.from({ length: count }, (_, i) => {
    const x = left + (i % perRow) * 36;
    const y = 4 + Math.floor(i / perRow) * 20;
    return { k: first + i, left: x, right: x + 30, top: y, bottom: y + 20 };
  });

test('a gap stands between its two words, and after the last word of a row', () => {
  const gaps = gapsInText([{ first: 0, left: 0, words: lay(0, 5, 3) }], 56);
  assert.deepEqual(gaps.map((g) => [g.k, g.x, g.top]), [[0, 41, 4], [1, 77, 4], [2, 113, 4], [3, 41, 24]]);
  assert.deepEqual(gaps.map((g) => g.low), [false, false, false, true]);
});

test('the pointer picks the gap on the row it is on, not one nearer on another row', () => {
  const gaps = gapsInText([{ first: 0, left: 0, words: lay(0, 5, 3) }], 56);
  assert.deepEqual([nearestGap(gaps, 78, 14)?.gap.k, nearestGap(gaps, 78, 14)?.away], [1, 1]);
  // On the second row at the same place: only the gap after word 3 is there.
  assert.equal(nearestGap(gaps, 78, 34)?.gap.k, 3);
  // Under the text, the last row's.
  assert.equal(nearestGap(gaps, 40, 54)?.gap.k, 3);
  assert.equal(nearestGap([], 10, 10), null);
});

test('two pieces part at the seam between them, the whole clip high, written or not', () => {
  const gaps = gapsInText([{ first: 0, left: 0, words: [] }, { first: 1, left: 14, words: lay(1, 3, 3, 22) }], 56);
  assert.deepEqual(gaps[0], { k: 0, x: 14, top: 0, bottom: 56, low: false });
  assert.deepEqual(gaps.map((g) => g.k), [0, 1, 2]);
  assert.equal(nearestGap(gaps, 16, 50)?.gap.k, 0);
});
