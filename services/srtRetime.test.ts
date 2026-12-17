import { test } from 'node:test';
import assert from 'node:assert/strict';
import { retimeSrt } from './srtRetime.ts';

const srt = ['1', '00:00:01,000 --> 00:00:02,500', 'one', '', '2', '00:00:02,800 --> 00:00:04,000', 'two', 'lines', '', '3', '00:00:09,000 --> 00:00:10,000', 'three', ''].join('\n');

test('retimeSrt keeps the cut only: cues across its edges end there, the rest move, numbered again', () => {
  assert.equal(
    retimeSrt(srt, { start: 2, end: 8 }, 1),
    ['1', '00:00:01,000 --> 00:00:01,500', 'one', '', '2', '00:00:01,800 --> 00:00:03,000', 'two', 'lines', ''].join('\n')
  );
});

test('retimeSrt with no cut only moves by the lead-in', () => {
  assert.match(retimeSrt(srt, null, 2), /^1\n00:00:03,000 --> 00:00:04,500\n/);
  assert.equal(retimeSrt(srt, { start: 20, end: 30 }), '');
});

test('retimeSrt closes V1 pieces left out in between', () => {
  const srt = '1\n00:00:01,000 --> 00:00:02,000\nA\n\n2\n00:00:05,000 --> 00:00:06,000\nB\n\n3\n00:00:09,000 --> 00:00:13,000\nC\n\n4\n00:00:14,000 --> 00:00:15,000\nD\n';
  assert.equal(
    retimeSrt(srt, { start: 0, end: 20, removed: [{ start: 4, end: 7 }, { start: 10, end: 12 }] }),
    '1\n00:00:01,000 --> 00:00:02,000\nA\n\n2\n00:00:06,000 --> 00:00:08,000\nC\n\n3\n00:00:09,000 --> 00:00:10,000\nD\n\n'
  );
});
