import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shotAt, shotsOf } from './shots.ts';
import type { VideoLook } from './videoLooks.ts';

const look = (id: string, start: number, end: number) => ({ id, start, end, look: 'warm', strength: 1 }) as VideoLook;

test('each kept piece of V1 is a shot; what is cut out is none', () => {
  const shots = shotsOf([{ start: 0, end: 4 }, { start: 4, end: 6, removed: true }, { start: 6, end: 10 }], []);
  assert.deepEqual(shots, [{ start: 0, end: 4, look: null }, { start: 6, end: 10, look: null }]);
});

test('a look that begins inside a piece makes a shot of its part, and one on a cut makes none more', () => {
  const shots = shotsOf([{ start: 0, end: 10 }, { start: 10, end: 20 }], [look('a', 3, 10.05), look('b', 12, 15)]);
  assert.deepEqual(shots, [
    { start: 0, end: 3, look: null },
    { start: 3, end: 10, look: 'a' },
    { start: 10, end: 12, look: null },
    { start: 12, end: 15, look: 'b' },
    { start: 15, end: 20, look: null },
  ]);
});

test('the shot at a time, also in a gap and past the end', () => {
  const shots = shotsOf([{ start: 0, end: 4 }, { start: 6, end: 10 }], []);
  assert.equal(shotAt(shots, 0), 0);
  assert.equal(shotAt(shots, 5), 0);
  assert.equal(shotAt(shots, 6), 1);
  assert.equal(shotAt(shots, 99), 1);
  assert.equal(shotAt([], 3), 0);
});
