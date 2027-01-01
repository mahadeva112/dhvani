import test from 'node:test';
import assert from 'node:assert/strict';
import { createStretchCache } from './stretchCache.js';

const samples = (n) => new Float32Array(n);
/** One render over `keys`: how many had to be stretched. */
const render = (cache, owner, keys) => {
  cache.begin(new Map([[owner, new Set(keys)]]));
  let stretched = 0;
  for (const key of keys) {
    if (cache.get(owner, key)) continue;
    stretched += 1;
    cache.set(owner, key, samples(100));
  }
  return stretched;
};
const names = (n, from = 0) => Array.from({ length: n }, (_, i) => `l${from + i}`);

test('with room for all, only a changed line is stretched again', () => {
  const cache = createStretchCache(400 * 1000);
  assert.equal(render(cache, 'a', names(1000)), 1000);
  assert.equal(render(cache, 'a', names(1000)), 0);
  assert.equal(render(cache, 'a', [...names(999), 'new']), 1);
});

test('a bank that goes on under a new id after a retake keeps its stretched lines', () => {
  const cache = createStretchCache(400 * 1000);
  render(cache, 'before', names(100));
  const { bytes } = cache;
  cache.move('before', 'after');
  assert.equal(cache.bytes, bytes);
  assert.equal(render(cache, 'after', [...names(100), 'take']), 1, 'only the new take is stretched');
  cache.drop('before');
  assert.equal(render(cache, 'after', names(100)), 0);
  cache.drop('after');
  assert.equal(cache.bytes, 0);
});

test('with room for half, that half stays useful instead of every line pushing out the next', () => {
  const cache = createStretchCache(400 * 500);
  render(cache, 'a', names(1000));
  assert.equal(render(cache, 'a', names(1000)), 500);
  assert.equal(render(cache, 'a', names(1000)), 500);
  assert.ok(cache.bytes <= 400 * 500);
});

test('room is made from what the render does not need, and a bank that goes takes its lines', () => {
  const cache = createStretchCache(400 * 10);
  render(cache, 'old', names(10));
  assert.equal(render(cache, 'new', names(10)), 10);
  assert.equal(render(cache, 'new', names(10)), 0);
  cache.drop('new');
  assert.equal(cache.bytes, 0);
  assert.equal(cache.get('new', 'l0'), null);
});
