import test from 'node:test';
import assert from 'node:assert/strict';
import { FAILS_OVER, MOST_REVIVALS, revive } from './mediaRevive.ts';

const media = (readyState: number, error: unknown = { code: 2 }) => ({ readyState, error, loads: 0, load() { this.loads++; } });

test('a file that failed after it had opened is loaded again', () => {
  const el = media(1);
  assert.equal(revive(el, 0), true);
  assert.equal(el.loads, 1);
});

test('a file that never opened is left alone', () => {
  const el = media(0);
  assert.equal(revive(el, 0), false);
  assert.equal(el.loads, 0);
});

test('without an error nothing is loaded again', () => {
  const el = media(4, null);
  assert.equal(revive(el, 0), false);
  assert.equal(el.loads, 0);
});

test('a file that keeps failing is given up, and may be tried again later', () => {
  const el = media(1);
  for (let i = 0; i < MOST_REVIVALS; i++) assert.equal(revive(el, i), true);
  assert.equal(revive(el, 100), false);
  assert.equal(el.loads, MOST_REVIVALS);
  assert.equal(revive(el, FAILS_OVER + 100), true);
});
