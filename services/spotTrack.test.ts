import test from 'node:test';
import assert from 'node:assert/strict';
import { findPatch, patchAt, spotKeys, trackSpot, type Gray } from './spotTrack.ts';

/** A noisy frame with a checked 12 px square at x, y. */
const frame = (x: number, y: number, seed = 1, w = 160, h = 90): Gray => {
  const px = new Float32Array(w * h);
  let s = seed;
  for (let i = 0; i < px.length; i++) {
    s = (s * 1103515245 + 12345) % 2147483648;
    px[i] = 0.35 + 0.1 * (s / 2147483648);
  }
  for (let dy = -6; dy <= 6; dy++)
    for (let dx = -6; dx <= 6; dx++) {
      const X = Math.round(x) + dx;
      const Y = Math.round(y) + dy;
      if (X >= 0 && Y >= 0 && X < w && Y < h) px[Y * w + X] = (dx + dy) % 2 === 0 ? 0.95 : 0.05;
    }
  return { w, h, px };
};

test('a patch is found again where it moved', () => {
  const a = frame(50, 40);
  const b = frame(58, 37, 2);
  const t = patchAt(a, 50, 40, 8)!;
  const got = findPatch(b, t, 8, { x: 50, y: 40 }, 16);
  assert.equal(got.x, 58);
  assert.equal(got.y, 37);
});

test('a thing moving across the frame is followed; keys keep the text where it sits from it', () => {
  const frames = Array.from({ length: 20 }, (_, n) => ({ t: n / 15, gray: frame(30 + n * 4, 45 + Math.sin(n / 3) * 8, n + 1) }));
  const samples = trackSpot(frames, { x: 30 / 160, y: 45 / 90 });
  assert.ok(samples.every((s) => s.x !== null), 'never lost');
  assert.ok(Math.abs(samples[19].x! * 160 - (30 + 19 * 4)) <= 1);
  const keys = spotKeys(samples, 0, { x: 0.2, y: 0.3 })!;
  assert.equal(keys.x[0].v, 0.2);
  assert.ok(Math.abs(keys.x[19].v - (0.2 + (19 * 4) / 160)) < 0.01);
});

test('nothing to follow (a flat place): null keys', () => {
  const flat: Gray = { w: 64, h: 64, px: new Float32Array(64 * 64).fill(0.5) };
  const samples = trackSpot([{ t: 0, gray: flat }, { t: 0.1, gray: frame(10, 10, 3, 64, 64) }], { x: 0.8, y: 0.8 });
  assert.equal(spotKeys(samples, 0, { x: 0.5, y: 0.5 }), null);
});
