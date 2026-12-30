import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copiesToDrop } from './binCopies.ts';

test('the copies used longest ago go until the rest fit; the newest stays', () => {
  const rows = [{ id: 'a', size: 5, used: 3 }, { id: 'b', size: 5, used: 1 }, { id: 'c', size: 5, used: 2 }];
  assert.deepEqual(copiesToDrop(rows, 15), []);
  assert.deepEqual(copiesToDrop(rows, 11), ['b']);
  assert.deepEqual(copiesToDrop(rows, 1), ['b', 'c']);
  assert.deepEqual(copiesToDrop([{ id: 'x', size: 99, used: 1 }], 1), []);
  assert.deepEqual(copiesToDrop([], 1), []);
});
