import assert from 'node:assert/strict';
import test from 'node:test';
import { dividerAt, fitTracks, roomForTracks, type FitTrack } from './trackFit.ts';

const six: FitTrack[] = [['st', 54, 22], ['v2', 26, 20], ['v1', 54, 34], ['src', 66, 30], ['a1', 84, 42], ['m1', 66, 30]].map(([key, own, least]) => ({ key: String(key), own: Number(own), least: Number(least) }));
const sum = (m: Map<string, number>) => [...m.values()].reduce((a, b) => a + b, 0);

test('with room every track is its own size, and none grows past it', () => {
  assert.deepEqual([...fitTracks(six, 900).values()], [54, 26, 54, 66, 84, 66]);
});

test('with less room they shrink together and fill it to the pixel', () => {
  for (const room of [340, 301, 257, 200]) {
    const fit = fitTracks(six, room);
    assert.equal(sum(fit), room);
    for (const t of six) assert.ok(fit.get(t.key)! >= t.least && fit.get(t.key)! <= t.own);
  }
});

test('never under the least: then the timeline scrolls', () => {
  assert.deepEqual([...fitTracks(six, 100).values()], [22, 20, 34, 30, 42, 30]);
});

test('with only some in sight they grow into the room, each up to its most', () => {
  const two: FitTrack[] = [{ key: 'a1', own: 84, least: 42, most: 170 }, { key: 'm1', own: 66, least: 30, most: 150 }];
  const some = fitTracks(two, 260);
  assert.ok(sum(some) <= 260 && sum(some) >= 258);
  assert.ok(some.get('a1')! > 84 && some.get('m1')! > 66);
  assert.deepEqual([...fitTracks(two, 900).values()], [170, 150]);
  // One at its most gives its share to the other.
  assert.deepEqual([...fitTracks([{ ...two[0], most: 90 }, two[1]], 220).values()], [90, 130]);
  // One sized by hand keeps its size; too little room shrinks them as ever.
  assert.deepEqual([...fitTracks([{ ...two[0], kept: 60 }, two[1]], 180).values()], [60, 120]);
  assert.equal(sum(fitTracks(two, 100)), 100);
});

test('a track sized by hand keeps its size, the others make the room', () => {
  const fit = fitTracks(six.map((t) => (t.key === 'a1' ? { ...t, kept: 120 } : t)), 340);
  assert.equal(fit.get('a1'), 120);
  assert.equal(sum(fit), 340);
});

test('the timeline takes what its tracks ask for, up to about half the window, more only for the least', () => {
  assert.equal(roomForTracks(six, 34, { body: 1200, chrome: 120, stage: 260 }), 384);
  assert.equal(roomForTracks(six, 34, { body: 900, chrome: 120, stage: 260 }), 330);
  // A small window: the least they need, over half.
  assert.equal(roomForTracks(six, 34, { body: 620, chrome: 120, stage: 260 }), 212);
  // Not into the picture's own room.
  assert.equal(roomForTracks(six, 34, { body: 560, chrome: 120, stage: 260 }), 180);
  assert.equal(roomForTracks(six, 34, { body: 0, chrome: 0, stage: 260 }), 384);
});

test('the divider is where the picture tracks end, and stays as far from there as it was dragged', () => {
  assert.equal(dividerAt(160, 216, 376), 160);
  assert.equal(dividerAt(160, 216, 476), 210);
  assert.equal(dividerAt(160, 216, 376, 30), 190);
  assert.equal(dividerAt(100, 300, 200), 50);
  assert.equal(dividerAt(160, 216, 376, 900), 336);
  assert.equal(dividerAt(160, 0, 300), 300);
});
