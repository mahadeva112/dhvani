import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readShare, spokenSeconds } from './readProgress.ts';
import type { AudioSegment } from '../types';

const seg = (startTime: number, endTime: number, textTarget = 'नमस्ते') => ({ id: startTime, startTime, endTime, textTarget }) as unknown as AudioSegment;

test('a one-passage read moves with the audio that has streamed in', () => {
  const share = readShare({ totalChars: 1493, charsDone: 0, secondsGenerated: 60 }, 120);
  assert.equal(share, 0.5);
});

test('the seconds guess never claims the read is finished', () => {
  assert.equal(readShare({ totalChars: 100, charsDone: 0, secondsGenerated: 200 }, 120), 0.95);
});

test('finished passages win when they are further along', () => {
  assert.equal(readShare({ totalChars: 100, charsDone: 100, secondsGenerated: 10 }, 120), 1);
});

test('with nothing to go on the bar stays at the start', () => {
  assert.equal(readShare({ totalChars: 0, charsDone: 0, secondsGenerated: 0 }, 0), 0);
});

test('the original speaks only for lines that have text, gaps left out', () => {
  assert.equal(spokenSeconds([seg(0, 2), seg(5, 8), seg(9, 10, '')]), 5);
});
