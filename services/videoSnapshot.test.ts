import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyLookToPixels, snapshotName } from './videoSnapshot.ts';
import { lookMath } from './videoLooks.ts';

test('no look leaves the pixels as they are, alpha included', () => {
  const px = new Uint8ClampedArray([128, 64, 32, 200]);
  applyLookToPixels(px, lookMath({ look: 'warm', strength: 0 }));
  assert.deepEqual([...px], [128, 64, 32, 200]);
});

test('a look on the pixels runs the same sums as ffmpeg: mix, then each channel’s line', () => {
  const px = new Uint8ClampedArray([128, 64, 32, 255]);
  const m = lookMath({ look: 'faded', strength: 1 });
  applyLookToPixels(px, m);
  const want = [0, 1, 2].map((c) => Math.round((m.matrix[c * 3] * 128 + m.matrix[c * 3 + 1] * 64 + m.matrix[c * 3 + 2] * 32) * m.slope[c] + m.intercept[c] * 255));
  assert.deepEqual([...px.slice(0, 3)], want);
  assert.equal(px[3], 255);
});

test('values past white or black are held there', () => {
  const px = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255]);
  applyLookToPixels(px, lookMath({ look: 'vivid', strength: 1 }));
  assert.deepEqual([...px.slice(0, 3)], [255, 255, 255]);
  assert.deepEqual([...px.slice(4, 7)], [0, 0, 0]);
});

test('the file is named after the project and the time', () => {
  assert.equal(snapshotName('Talk: part 1', 62.5), 'Talk part 1 1m02.5s.png');
  assert.equal(snapshotName('', 3), 'DHVANI 0m03.0s.png');
});
