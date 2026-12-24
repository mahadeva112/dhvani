import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanRuns, dropPiece, insertMap, liftMap, mapRuns, movedTime, rippleMap, runGaps, runsEnd, runsOf, savedRuns, shiftMap, sourceAt, timelineAt } from './v1Runs.ts';

const whole = runsOf(null, 30);
const cuts = [0, 5.5, 11, 17.4, 23.6, 30];
const pieces = cuts.slice(0, -1).map((start, n) => ({ start, end: cuts[n + 1] }));

test('V1 untouched is the whole file, and nothing is saved for it', () => {
  assert.deepEqual(whole, [{ at: 0, from: 0, to: 30 }]);
  assert.equal(savedRuns(whole, 30), null);
  assert.equal(sourceAt(null, 12), 12);
});

test('Delete leaves a gap, Shift + Delete closes it, and a gap closes on its own', () => {
  const gone = mapRuns(whole, liftMap(5.5, 11));
  assert.deepEqual(gone, [{ at: 0, from: 0, to: 5.5 }, { at: 11, from: 11, to: 30 }]);
  assert.deepEqual(runGaps(gone), [{ start: 5.5, end: 11 }]);
  assert.equal(sourceAt(gone, 8), null);
  assert.equal(timelineAt(gone, 8), null);
  const closed = mapRuns(whole, rippleMap(5.5, 11));
  assert.deepEqual(closed, [{ at: 0, from: 0, to: 5.5 }, { at: 5.5, from: 11, to: 30 }]);
  assert.deepEqual(mapRuns(gone, rippleMap(5.5, 11)), closed);
  assert.equal(runsEnd(closed), 24.5);
  assert.equal(sourceAt(closed, 6), 11.5);
  assert.equal(timelineAt(closed, 11.5), 6);
});

test('a piece put between two others: they make room and close up behind it, both ways', () => {
  // Piece 4 before piece 2.
  const back = mapRuns(whole, insertMap(17.4, 23.6, 5.5));
  assert.deepEqual(back, [{ at: 0, from: 0, to: 5.5 }, { at: 5.5, from: 17.4, to: 23.6 }, { at: 11.7, from: 5.5, to: 17.4 }, { at: 23.6, from: 23.6, to: 30 }]);
  // And put back after what is now before it: V1 is whole again.
  assert.equal(savedRuns(mapRuns(back, insertMap(5.5, 11.7, 23.6)), 30), null);
  const forward = insertMap(0, 5.5, 30);
  assert.equal(movedTime(forward, 0), 24.5);
  assert.equal(movedTime(forward, 5.5), 0);
});

test('a drop: into an empty stretch as it is, between two pieces at the nearer cut, nowhere when it stays', () => {
  const far = dropPiece(pieces, 23.6, 30, 33);
  assert.deepEqual([far.start, far.cut], [33, null]);
  assert.deepEqual(mapRuns(whole, far.map!).at(-1), { at: 33, from: 23.6, to: 30 });
  const between = dropPiece(pieces, 17.4, 23.6, 5);
  assert.deepEqual([between.start, between.cut], [5.5, 5.5]);
  assert.equal(dropPiece(pieces, 5.5, 11, 6).map, null);
  const last = dropPiece(pieces, 0, 5.5, 27);
  assert.deepEqual([last.start, last.cut], [24.5, 30]);
});

test('saved runs are made safe: overlaps trimmed, nonsense dropped, neighbours in the file joined', () => {
  assert.deepEqual(cleanRuns([{ at: 5, from: 5, to: 9 }, { at: 0, from: 0, to: 6 }, { at: 'x' }, { at: 20, from: 40, to: 50 }], 30), [{ at: 0, from: 0, to: 9 }]);
  assert.deepEqual(mapRuns(mapRuns(whole, shiftMap(23.6, 30, 33)), shiftMap(33, 39.4, 23.6)), whole);
});
