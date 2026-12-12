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
