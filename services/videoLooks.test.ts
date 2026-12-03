import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lookAt, lookMath, looksForExport, newLook, normalizeLooks, svgMatrixValues, type VideoLook } from './videoLooks.ts';

test('a look at no strength changes nothing, at full strength is the look itself', () => {
  assert.deepEqual(lookMath({ look: 'mono', strength: 0 }), { matrix: [1, 0, 0, 0, 1, 0, 0, 0, 1], slope: [1, 1, 1], intercept: [0, 0, 0] });
  const full = lookMath({ look: 'faded', strength: 1 });
  assert.deepEqual(full.slope, [0.85, 0.85, 0.85]);
  assert.deepEqual(full.intercept, [0.08, 0.08, 0.08]);
});

test('half strength is halfway between no change and the look', () => {
  const half = lookMath({ look: 'faded', strength: 0.5 });
  assert.deepEqual(half.slope, [0.925, 0.925, 0.925]);
  assert.deepEqual(half.intercept, [0.04, 0.04, 0.04]);
});

test('the last look on the lane that covers a time is the one shown', () => {
  const looks: VideoLook[] = [
    { id: 'a', start: 0, end: 10, look: 'warm', strength: 1 },
    { id: 'b', start: 5, end: 8, look: 'mono', strength: 1 },
  ];
  assert.equal(lookAt(looks, 6)?.id, 'b');
  assert.equal(lookAt(looks, 9)?.id, 'a');
  assert.equal(lookAt(looks, 10), null);
});

test('saved looks are checked: unknown looks, bad times and too short ones are dropped', () => {
  const kept = normalizeLooks([
    { id: 'x', start: 4, end: 9, look: 'cool', strength: 3 },
    { id: 'y', start: 1, end: 2, look: 'made-up', strength: 1 },
    { id: 'z', start: 2, end: 2.1, look: 'warm', strength: 1 },
    { id: 'w', start: 0, end: 3, look: 'sepia' },
    null,
  ]);
  assert.deepEqual(kept.map((l) => [l.id, l.strength]), [['w', 1], ['x', 1]]);
  assert.deepEqual(normalizeLooks('nope'), []);
});

test('a new look starts at the playhead and stays inside the video', () => {
  const look = newLook('warm', 28, 30);
  assert.equal(look.start, 28);
  assert.equal(look.end, 30);
  assert.equal(newLook('warm', 30, 30).start, 29.8);
});

test('the export gets only the looks in the kept stretch, cut to it', () => {
  const looks: VideoLook[] = [
    { id: 'a', start: 0, end: 4, look: 'warm', strength: 1 },
    { id: 'b', start: 3, end: 12, look: 'mono', strength: 0.5 },
    { id: 'c', start: 20, end: 25, look: 'cool', strength: 1 },
    { id: 'd', start: 6, end: 7, look: 'night', strength: 0 },
  ];
  const out = looksForExport(looks, 5, 15);
  assert.equal(out.length, 1);
  assert.deepEqual([out[0].start, out[0].end], [5, 12]);
});

test('the SVG matrix leaves alpha alone', () => {
  const values = svgMatrixValues(lookMath({ look: 'warm', strength: 0 })).split(' ').map(Number);
  assert.equal(values.length, 20);
  assert.deepEqual(values.slice(15), [0, 0, 0, 1, 0]);
});
