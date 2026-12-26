import assert from 'node:assert/strict';
import test from 'node:test';
import { createSoundClockWatch, DEAD_AFTER, MOST_RESTARTS } from './soundClock.ts';

/** Looks every 250 ms for `ms`, the clock given by `clockAt`; how many times it was found dead. */
const run = (watch: ReturnType<typeof createSoundClockWatch>, from: number, ms: number, clockAt: (t: number) => number) => {
  let dead = 0;
  for (let t = from; t <= from + ms; t += 250) if (watch.look(clockAt(t), t)) dead++;
  return dead;
};

test('a clock that runs is left alone', () => {
  assert.equal(run(createSoundClockWatch(), 0, 60_000, (t) => t / 1000), 0);
});

test('a clock that stands still is dead after DEAD_AFTER, and not before', () => {
  const watch = createSoundClockWatch();
  assert.equal(run(watch, 0, DEAD_AFTER - 250, () => 7), 0);
  assert.equal(watch.look(7, DEAD_AFTER), true);
});

test('a clock at 0 that never starts is dead too', () => {
  assert.equal(run(createSoundClockWatch(), 0, DEAD_AFTER, () => 0), 1);
});

test('a hidden window, looking once a second, finds it too', () => {
  const watch = createSoundClockWatch();
  assert.deepEqual([0, 1000, 2000].map((t) => watch.look(7, t)), [false, false, true]);
});

test('paused between plays, or a page that stood still, is not a dead clock', () => {
  const watch = createSoundClockWatch();
  watch.look(7, 0);
  assert.equal(watch.look(7, 60_000), false);
  assert.equal(watch.look(7, 60_250), false);
});

test('gives up after MOST_RESTARTS when no new one runs, and is ready again once one does', () => {
  const watch = createSoundClockWatch();
  assert.equal(run(watch, 0, 60_000, () => 0), MOST_RESTARTS);
  assert.equal(run(watch, 60_250, 5000, (t) => t / 1000), 0);
  assert.equal(run(watch, 65_500, DEAD_AFTER + 250, () => 65.25), 1);
});
