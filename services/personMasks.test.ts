import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MaskStore, PERSON_SEEN, fpsFromSteps, frameAt, frameTime, personShare, refineMask, resizeMask, type PersonMask } from './personMasks.ts';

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

test('a cut is softened with the frames round it, and stands alone without any', () => {
  const store = new MaskStore(30);
  assert.equal(store.maskFor(5), undefined);
  store.set(5, mask(200));
  assert.deepEqual([...store.maskFor(5)!.data], [200, 200, 200, 200]);
  // A neighbour that agrees pulls the cut a little towards it; one that disagrees hardly counts (the person moved).
  store.set(4, mask(180));
  store.set(6, mask(0));
  const v = store.maskFor(5)!.data[0];
  assert.ok(v < 200 && v > 185, `softened ${v}`);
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

test('the guided filter pulls a soft edge onto the sharp edge of the picture itself', () => {
  const w = 40;
  const h = 8;
  // The picture: dark left half, bright right half, edge at x = 20. The model's cut: a ramp across x = 14..26.
  const guide = new Float32Array(w * h);
  const data = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      guide[y * w + x] = x < 20 ? 0.1 : 0.9;
      data[y * w + x] = Math.round(255 * Math.min(1, Math.max(0, (x - 14) / 12)));
    }
  const out = refineMask({ width: w, height: h, data }, guide, 6, 1e-3);
  const row = (m: PersonMask, x: number) => m.data[3 * w + x];
  // Sharper where the picture has its edge: the jump across x = 19..21 grows.
  const jump = (m: PersonMask) => row(m, 21) - row(m, 19);
  assert.ok(jump(out) > jump({ width: w, height: h, data }) * 1.5, `${jump(out)} vs ${jump({ width: w, height: h, data })}`);
});

test('a mask stretched to another size keeps its values', () => {
  const m = resizeMask({ width: 2, height: 2, data: new Uint8Array([0, 255, 0, 255]) }, 4, 4);
  assert.equal(m.data.length, 16);
  assert.ok(m.data[0] < 20 && m.data[3] > 235);
});
