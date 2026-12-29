import { test } from 'node:test';
import assert from 'node:assert/strict';
import { forgetLastPlace, keepLastPlace, lastPlaceOf, type LastPlaceStore } from './lastPlace.ts';

const memory = () => {
  const kept = new Map<string, string>();
  const store: LastPlaceStore = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v), removeItem: (k) => void kept.delete(k) };
  return { kept, store };
};

test('each project has its own last place', () => {
  const { store } = memory();
  keepLastPlace('a', 754.12345, store);
  keepLastPlace('b', 12, store);
  assert.equal(lastPlaceOf('a', store), 754.123);
  assert.equal(lastPlaceOf('b', store), 12);
  assert.equal(lastPlaceOf('c', store), 0);
});

test('back at the start, or deleted, nothing is kept', () => {
  const { kept, store } = memory();
  keepLastPlace('a', 90, store);
  keepLastPlace('a', 0.2, store);
  assert.equal(kept.size, 0);
  keepLastPlace('a', 90, store);
  forgetLastPlace('a', store);
  assert.equal(lastPlaceOf('a', store), 0);
});

test('a time that is none changes nothing, and what cannot be read is the start', () => {
  const { kept, store } = memory();
  keepLastPlace('a', 90, store);
  keepLastPlace('a', NaN, store);
  assert.equal(lastPlaceOf('a', store), 90);
  for (const key of kept.keys()) kept.set(key, 'x');
  assert.equal(lastPlaceOf('a', store), 0);
});

test('a store that refuses never throws', () => {
  const no = () => {
    throw new Error('full');
  };
  const store: LastPlaceStore = { getItem: no, setItem: no, removeItem: no };
  keepLastPlace('a', 90, store);
  forgetLastPlace('a', store);
  assert.equal(lastPlaceOf('a', store), 0);
});
