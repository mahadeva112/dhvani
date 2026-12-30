import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isScrubbing, paced, scrub, scrubSoundOn, setScrubSound } from './scrubSound.ts';

test('only a seek inside a drag counts as one, also when it fails', () => {
  assert.equal(isScrubbing(), false);
  scrub(() => assert.equal(isScrubbing(), true));
  assert.equal(isScrubbing(), false);
  assert.throws(() => scrub(() => { throw new Error('x'); }));
  assert.equal(isScrubbing(), false);
});

test('it is on until it is turned off', () => {
  assert.equal(scrubSoundOn(), true);
  setScrubSound(false);
  assert.equal(scrubSoundOn(), false);
  setScrubSound(true);
});

test('a drag is heard at its pace, from its first place to its last', () => {
  let now = 0;
  const due: { at: number; run: () => void }[] = [];
  const to = (t: number) => {
    now = t;
    for (const d of due.splice(0)) if (d.at <= now) d.run(); else due.push(d);
  };
  const heard: [number, number][] = [];
  const go = paced((t) => heard.push([now, t]), 60, { now: () => now, later: (run, ms) => due.push({ at: now + ms, run }) });
  go(1);
  to(10); go(2);
  to(30); go(3);
  to(60);
  to(61); go(4);
  to(120);
  to(500);
  assert.deepEqual(heard, [[0, 1], [60, 3], [120, 4]]);
  go(9);
  assert.deepEqual(heard.at(-1), [500, 9]);
});
