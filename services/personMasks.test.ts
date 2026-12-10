import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MaskStore, PERSON_SEEN, fpsFromSteps, frameAt, frameTime, personShare, type PersonMask } from './personMasks.ts';

const mask = (v: number, size = 4): PersonMask => ({ width: size, height: 1, data: new Uint8Array(size).fill(v) });

test('a frame is found again from the time it is sought at and from its own shown time', () => {
  for (const fps of [23.976, 25, 29.97, 30, 60]) {
    for (const n of [0, 1, 7, 299, 1800]) {
      assert.equal(frameAt(frameTime(n, fps), fps), n, `seek ${fps} ${n}`);
      // A shown frame's own time is its start, sometimes a hair before it.
      assert.equal(frameAt(n / fps, fps), n, `shown ${fps} ${n}`);
      assert.equal(frameAt(n / fps - 1e-6, fps), n, `shown early ${fps} ${n}`);
      // A file whose frames start a little late still names them right.
      assert.equal(frameAt(n / fps + 0.012, fps), n, `late start ${fps} ${n}`);
    }
  }
});

test('a cut is softened with the frame before it, and stands alone without one', () => {
  const store = new MaskStore(30);
  assert.equal(store.maskFor(5), undefined);
  store.set(5, mask(200));
  assert.deepEqual([...store.maskFor(5)!.data], [200, 200, 200, 200]);
  store.set(4, mask(0));
  // The frame before came in: frame 5 is drawn softened now.
  assert.deepEqual([...store.maskFor(5)!.data], [130, 130, 130, 130]);
  store.set(6, null);
  assert.equal(store.maskFor(6), null);
});

test('the store keeps at most its cap, dropping the least lately used', () => {
  const store = new MaskStore(30, 3);
  store.set(1, mask(1));
  store.set(2, mask(2));
  store.set(3, mask(3));
  store.maskFor(1);
  store.set(4, mask(4));
  assert.equal(store.size, 3);
  assert.equal(store.has(2), false);
  assert.equal(store.has(1), true);
});

test('a person is seen when enough of the frame is them', () => {
  assert.equal(personShare(mask(255)), 1);
  assert.equal(personShare(mask(100)), 0);
  assert.ok(PERSON_SEEN > 0 && PERSON_SEEN < 0.1);
});

test('the frame rate is the nearest usual one, so 24 is not taken for 23.976', () => {
  const steps = (fps: number, n = 13) => Array.from({ length: n }, () => Math.round(1e6 / fps) / 1e6);
  for (const fps of [23.976, 24, 25, 29.97, 30, 50, 59.94, 60]) assert.equal(fpsFromSteps(steps(fps)), fps, `${fps}`);
  // A dropped frame among them does not move it.
  assert.equal(fpsFromSteps([...steps(24), 2 / 24]), 24);
  // An odd rate stays as measured; too few frames give the fallback.
  assert.equal(fpsFromSteps(steps(15)), 15);
  assert.equal(fpsFromSteps(steps(24, 3), 30), 30);
});
