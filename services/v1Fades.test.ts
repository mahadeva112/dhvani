import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanFades, fadeLevel, fadesOf, moveFades, placeFades, setFade } from './v1Fades.ts';
import { arrangeV1 } from './v1Arrange.ts';
import { editEdge, insertMap, liftMap, piecesOf, rippleMap, runsOf } from './v1Runs.ts';

const whole = piecesOf(runsOf(null, 30), null);
const cut = piecesOf(runsOf(null, 30), { splits: [10, 20] });
const both = setFade(setFade([], whole[0], 'in', 1), whole[0], 'out', 2);

test('a fade is set on an edge, changed there and taken off', () => {
  assert.deepEqual(both, [{ side: 'in', at: 0, seconds: 1 }, { side: 'out', at: 30, seconds: 2 }]);
  assert.deepEqual(fadesOf(both, whole[0]), { in: 1, out: 2 });
  assert.equal(setFade(both, whole[0], 'in', 3).length, 2);
  assert.deepEqual(setFade(both, whole[0], 'in', 0), [{ side: 'out', at: 30, seconds: 2 }]);
  // Never longer than its piece.
  assert.equal(setFade([], cut[0], 'in', 99)[0].seconds, 10);
});

test('saved fades are made safe', () => {
  assert.deepEqual(cleanFades([{ side: 'in', at: 0, seconds: 1 }, { side: 'in', at: 0.01, seconds: 2 }, { side: 'up', at: 1, seconds: 1 }, { side: 'out', at: 'x', seconds: 1 }, { side: 'out', at: 3, seconds: 0 }, null]), [{ side: 'in', at: 0, seconds: 1 }]);
  assert.deepEqual(cleanFades(null), []);
});

test('the picture comes up from black, goes down to it, and stays black after its end', () => {
  const placed = placeFades(both, whole);
  assert.deepEqual([0, 0.5, 1, 15, 28, 29, 30, 45].map((t) => Math.round(fadeLevel(placed, t) * 100)), [0, 50, 100, 100, 100, 50, 0, 0]);
});

test('on a cut, one piece goes out and the next comes in', () => {
  const fades = setFade(setFade([], cut[0], 'out', 1), cut[1], 'in', 1);
  const placed = placeFades(fades, cut);
  assert.deepEqual([9, 9.5, 10, 10.5, 11].map((t) => Math.round(fadeLevel(placed, t) * 100)), [100, 50, 0, 50, 100]);
  // Joined again, the cut is no edge: V1 does not dip in the middle of a piece.
  assert.deepEqual(placeFades(fades, whole), []);
});

test('In and Out: the fades are at the start and end of the MP4', () => {
  const placed = placeFades(both, whole, { start: 5, end: 25 });
  assert.deepEqual(placed.map((f) => [f.side, f.start, f.end, f.until]), [['in', 5, 6, 6], ['out', 23, 25, 25]]);
  assert.equal(fadeLevel(placed, 27), 1);
});

test('a piece left out of the MP4 does not fade, and what is after it ends the black', () => {
  const pieces = piecesOf(runsOf(null, 30), { splits: [10, 20], removed: [{ start: 10, end: 20 }] });
  const fades = setFade(setFade([], pieces[0], 'out', 1), pieces[1], 'in', 1);
  assert.deepEqual(placeFades(fades, pieces), [{ side: 'out', start: 9, end: 10, until: 20 }]);
});

test('the fades go with their pieces: moved, cut out, trimmed', () => {
  const runs = runsOf(null, 30);
  const fades = setFade(setFade([], cut[1], 'in', 1), cut[1], 'out', 2);
  const how = { source: 30, length: 30, link: false };
  const job = { videoTrim: { start: 0, end: 30, splits: [10, 20] }, videoTransform: { fades } } as never;
  const said = (out: unknown) => (out as { videoTransform: { fades: { side: string; at: number }[] } }).videoTransform.fades.map((f) => [f.side, f.at]);
  // The middle piece put first.
  assert.deepEqual(said(arrangeV1(job, insertMap(10, 20, 0), how)), [['in', 0], ['out', 10]]);
  // The piece before it closed up.
  assert.deepEqual(said(arrangeV1(job, rippleMap(0, 10), how)), [['in', 0], ['out', 10]]);
  // The piece itself taken off: its fades go too.
  assert.deepEqual(said(arrangeV1(job, liftMap(10, 20), how)), []);
  // Its start trimmed by a second: the fade is on the new edge, and comes back with it.
  const edge = editEdge(piecesOf(runs, { splits: [10, 20] }), 30, { kind: 'start', at: 10 }, 1)!;
  const trimmed = arrangeV1(job, edge.map, { ...how, edge });
  assert.deepEqual(said(trimmed), [['in', 11], ['out', 20]]);
  // A stretch taken out of its middle: in on the first part, out on the last.
  assert.deepEqual(said(arrangeV1(job, rippleMap(14, 15), how)), [['in', 10], ['out', 19]]);
});

test('a fade on no edge is dropped when V1 is moved', () => {
  assert.deepEqual(moveFades([{ side: 'in', at: 4, seconds: 1 }], cut, cut), []);
});
