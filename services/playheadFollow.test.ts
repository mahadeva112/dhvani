import test from 'node:test';
import assert from 'node:assert/strict';
import { ranOffRight, zoomHold } from './playheadFollow.ts';

test('playing over the right edge turns the page, once', () => {
  assert.equal(ranOffRight(19.99, 20.01, 0, 20), true);
  assert.equal(ranOffRight(20.01, 20.03, 0, 20), false);
  assert.equal(ranOffRight(10, 10.02, 0, 20), false);
});

test('a scroll back that leaves the playhead past the edge never turns it', () => {
  // Stopped at 19.8 s, the timeline scrolled back step by step (user, 2026-12-22: it jumped on again)
  for (let start = 14; start >= 0; start -= 0.5) assert.equal(ranOffRight(19.8, 19.8, start, 13.7), false);
  // Playing on while scrolled back
  assert.equal(ranOffRight(19.8, 19.82, 4, 13.7), false);
});

test('a jump far past the edge is not playing on', () => {
  assert.equal(ranOffRight(5, 40, 0, 20), false);
});

test('a zoom while playing holds the playhead still, else what the pointer is on', () => {
  assert.deepEqual(zoomHold(true, 5, 0.9, 0, 20), { time: 5, at: 0.25 });
  assert.deepEqual(zoomHold(false, 5, 0.9, 0, 20), { time: 18, at: 0.9 });
  assert.deepEqual(zoomHold(true, 50, 0.5, 0, 20), { time: 10, at: 0.5 });
});
