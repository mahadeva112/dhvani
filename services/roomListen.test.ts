import test from 'node:test';
import assert from 'node:assert/strict';
import { stretchesOf } from './roomListen.ts';

test('each line is heard with the moment after it; lines that touch are one', () => {
  assert.deepEqual(stretchesOf([{ start: 1, end: 3 }, { start: 3.2, end: 5 }, { start: 9, end: 10 }], 10.2), [
    { start: 0.85, end: 5.7 },
    { start: 8.85, end: 10.2 },
  ]);
});

test('a long video is heard all over, about a minute of it', () => {
  const lines = Array.from({ length: 400 }, (_, n) => ({ start: n * 6, end: n * 6 + 4 }));
  const heard = stretchesOf(lines, 2400);
  const total = heard.reduce((s, h) => s + h.end - h.start, 0);
  assert.ok(total > 50 && total < 75, `${total} s`);
  assert.ok(heard[0].start < 10 && heard[heard.length - 1].start > 2200);
});

test('near a place only its lines', () => {
  const lines = Array.from({ length: 50 }, (_, n) => ({ start: n * 6, end: n * 6 + 4 }));
  const heard = stretchesOf(lines, 300, { start: 100, end: 120 });
  assert.ok(heard.every((h) => h.end > 100 && h.start < 121) && heard.length >= 3);
});
