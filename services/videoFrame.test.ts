import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_FRAME, centreAt, cropOrigin, cropPath, cropSize, normalizeFrame, setKeyAt } from './videoFrame.ts';

const HD = { width: 1920, height: 1080 };

test('cropSize keeps the largest window of the shape, in even numbers', () => {
  assert.deepEqual(cropSize(HD, 'source'), { width: 1920, height: 1080 });
  assert.deepEqual(cropSize(HD, '9:16'), { width: 606, height: 1080 });
  assert.deepEqual(cropSize(HD, '1:1'), { width: 1080, height: 1080 });
  assert.deepEqual(cropSize(HD, '4:5'), { width: 864, height: 1080 });
  // A tall video cut square loses height, not width.
  assert.deepEqual(cropSize({ width: 1080, height: 1920 }, '1:1'), { width: 1080, height: 1080 });
});

test('centreAt glides between keyframes and holds outside them', () => {
  const frame = { ...DEFAULT_FRAME, ratio: '9:16' as const, keys: [{ t: 2, x: 0.2, y: 0.5 }, { t: 4, x: 0.6, y: 0.5 }] };
  assert.deepEqual(centreAt(frame, 0), { x: 0.2, y: 0.5 });
  assert.deepEqual(centreAt(frame, 3), { x: 0.4, y: 0.5 });
  assert.deepEqual(centreAt(frame, 9), { x: 0.6, y: 0.5 });
  assert.deepEqual(centreAt({ ...frame, keys: [], x: 0.7 }, 3), { x: 0.7, y: 0.5 });
});

test('cropOrigin keeps the window inside the picture', () => {
  const crop = cropSize(HD, '9:16');
  assert.deepEqual(cropOrigin(HD, crop, { x: 0.5, y: 0.5 }), { left: 657, top: 0 });
  assert.deepEqual(cropOrigin(HD, crop, { x: 0, y: 0.5 }), { left: 0, top: 0 });
  assert.deepEqual(cropOrigin(HD, crop, { x: 1, y: 0.5 }), { left: 1920 - 606, top: 0 });
});

test('cropPath: a corner at each end of the trim and at each keyframe inside it, times from the trim', () => {
  const frame = { ...DEFAULT_FRAME, ratio: '9:16' as const, keys: [{ t: 1, x: 0.2, y: 0.5 }, { t: 5, x: 0.8, y: 0.5 }, { t: 20, x: 0.5, y: 0.5 }] };
  const path = cropPath(frame, HD, cropSize(HD, '9:16'), { start: 2, end: 10 });
  assert.deepEqual(path.map((p) => p.t), [0, 3, 8]);
  assert.equal(path[1].x, cropOrigin(HD, cropSize(HD, '9:16'), { x: 0.8, y: 0.5 }).left);
});

test('setKeyAt adds a keyframe, or moves the one already there', () => {
  let frame = setKeyAt(DEFAULT_FRAME, 3, { x: 0.3, y: 0.5 });
  frame = setKeyAt(frame, 1, { x: 0.6, y: 0.5 });
  assert.deepEqual(frame.keys.map((k) => k.t), [1, 3]);
  frame = setKeyAt(frame, 3.02, { x: 0.9, y: 0.5 });
  assert.deepEqual(frame.keys, [{ t: 1, x: 0.6, y: 0.5 }, { t: 3, x: 0.9, y: 0.5 }]);
});

test('normalizeFrame drops broken keys and sorts them', () => {
  const f = normalizeFrame({ ratio: '9:16', keys: [{ t: 5, x: 2, y: 0.5 }, { t: -1, x: 0.5, y: 0.5 }, { t: 1, x: 0.1, y: 0.5 }] as never });
  assert.deepEqual(f.keys, [{ t: 1, x: 0.1, y: 0.5 }, { t: 5, x: 1, y: 0.5 }]);
  assert.equal(normalizeFrame({ ratio: 'wide' as never }).ratio, 'source');
});
