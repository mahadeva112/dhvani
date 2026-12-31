import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanRuns, dropPiece, edgeLimits, editEdge, piecesOf, playedOf, insertMap, liftMap, mapRuns, movedTime, rippleMap, runGaps, runsEnd, runsOf, savedRuns, shiftMap, sourceAt, timelineAt, type V1Runs, placesOf } from './v1Runs.ts';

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

const three = piecesOf([{ at: 0, from: 0, to: 10 }, { at: 10, from: 15, to: 20 }, { at: 15, from: 20, to: 28 }], null);
const spans = (runs: V1Runs) => runs.map((r) => [r.at, r.from, r.to]);

test('an edge trims and leaves a gap, and the same edge brings it back', () => {
  const cut = editEdge(three, 30, { kind: 'end', at: 0 }, -3)!;
  assert.deepEqual(spans(cut.runs)[0], [0, 0, 7]);
  assert.deepEqual(cut.map, liftMap(7, 10));
  assert.deepEqual(cut.piece, { start: 0, end: 7 });
  const back = editEdge(piecesOf(cut.runs, null), 30, { kind: 'end', at: 0 }, 9)!;
  assert.equal(back.by, 3, 'only as far as the next piece');
  assert.deepEqual(spans(back.runs)[0], [0, 0, 10]);
  assert.deepEqual(back.map, [{ start: 0, end: Infinity, by: 0 }]);
  const head = editEdge(three, 30, { kind: 'start', at: 10 }, 2)!;
  assert.deepEqual(spans(head.runs)[1], [12, 17, 28]);
  assert.deepEqual(head.splits, [15], 'the cut between pieces that follow on in the file stays');
});

test('with ripple what comes after moves along, both ways, for either edge', () => {
  assert.deepEqual(spans(editEdge(three, 30, { kind: 'end', at: 0, ripple: true }, -3)!.runs), [[0, 0, 7], [7, 15, 28]]);
  assert.deepEqual(spans(editEdge(three, 30, { kind: 'end', at: 0, ripple: true }, 2)!.runs), [[0, 0, 12], [12, 15, 28]]);
  const start = editEdge(three, 30, { kind: 'start', at: 10, ripple: true }, 2)!;
  assert.deepEqual([spans(start.runs), start.splits, start.piece], [[[0, 0, 10], [10, 17, 28]], [13], { start: 10, end: 13 }]);
  assert.deepEqual(spans(editEdge(three, 30, { kind: 'start', at: 10, ripple: true }, -4)!.runs), [[0, 0, 10], [10, 11, 28]]);
});

test('a cut rolls: one piece grows as the other shrinks, inside what the file has', () => {
  const on = editEdge(three, 30, { kind: 'roll', at: 0 }, 2)!;
  assert.deepEqual(spans(on.runs), [[0, 0, 12], [12, 17, 28]]);
  assert.deepEqual(on.map, liftMap(10, 12));
  assert.deepEqual(edgeLimits(three, 30, { kind: 'roll', at: 0 }), [-9.8, 4.8]);
  // The Blade's cut in one stretch of the file: only the cut moves.
  const blade = editEdge(piecesOf([{ at: 0, from: 0, to: 30 }], { splits: [12] }), 30, { kind: 'roll', at: 0 }, -2)!;
  assert.deepEqual([spans(blade.runs), blade.splits, blade.map], [[[0, 0, 30]], [10], [{ start: 0, end: Infinity, by: 0 }]]);
});

test('V1 never cut trims too, never past its file or shorter than a piece can be', () => {
  const whole = piecesOf([{ at: 0, from: 0, to: 30 }], null);
  assert.equal(edgeLimits(whole, 30, { kind: 'start', at: 0 })[1], 29.8);
  assert.equal(editEdge(whole, 30, { kind: 'start', at: 0 }, -5), null);
  assert.equal(editEdge(whole, 30, { kind: 'end', at: 0 }, 5), null);
  assert.deepEqual(spans(editEdge(whole, 30, { kind: 'start', at: 0 }, 99)!.runs), [[29.8, 29.8, 30]]);
});

test('V1\'s sound cut apart from the picture: rolled at a cut, kept through moves, back on the picture', async () => {
  const { editSound, resetSound, soundRuns, soundLimits, swapMap } = await import('./v1Runs.ts');
  const runs = [{ at: 0, from: 0, to: 10 }, { at: 10, from: 20, to: 30 }];
  const pieces = piecesOf(runs, null);
  assert.equal(soundRuns(runs), runs, 'the same list while none is');
  // The next piece's sound starts 2 s before its picture (J cut).
  const j = editSound(pieces, 60, { kind: 'roll', piece: 0 }, -2)!;
  assert.deepEqual(j.runs, [{ at: 0, from: 0, to: 10, so: -2 }, { at: 10, from: 20, to: 30, si: -2 }]);
  assert.deepEqual(soundRuns(j.runs), [{ at: 0, from: 0, to: 8 }, { at: 8, from: 18, to: 30 }]);
  // The picture's own runs are as they were, and a swap takes the sounds' ends along.
  const swapped = mapRuns(j.runs, swapMap({ start: 0, end: 10 }, { start: 10, end: 20 }));
  assert.deepEqual(swapped, [{ at: 0, from: 20, to: 30, si: -2 }, { at: 10, from: 0, to: 10, so: -2 }]);
  assert.deepEqual(soundRuns(swapped), [{ at: 0, from: 20, to: 30 }, { at: 10, from: 0, to: 8 }]);
  assert.deepEqual(resetSound(piecesOf(j.runs, null), 60, 1), runs);
  // Its end alone: silence after it, as far as there is sound; out again to the next piece's.
  const short = editSound(pieces, 60, { kind: 'end', piece: 0 }, -3)!;
  assert.deepEqual(soundRuns(short.runs), [{ at: 0, from: 0, to: 7 }, { at: 10, from: 20, to: 30 }]);
  assert.deepEqual(soundLimits(piecesOf(short.runs, null), 60, { kind: 'end', piece: 0 }), [-6.8, 3]);
  // On past the last picture, to the file's end.
  assert.equal(editSound(pieces, 60, { kind: 'end', piece: 1 }, 99)!.by, 30);
});

test('a Blade cut in one stretch of the video holds a sound cut elsewhere, and joins again without it', async () => {
  const { editSound, resetSound, savedRuns, soundRuns } = await import('./v1Runs.ts');
  const pieces = piecesOf([{ at: 0, from: 0, to: 30 }], { splits: [12] });
  const quiet = editSound(pieces, 30, { kind: 'start', piece: 1 }, 1.5)!;
  assert.deepEqual(quiet.runs, [{ at: 0, from: 0, to: 12 }, { at: 12, from: 12, to: 30, si: 1.5 }]);
  assert.deepEqual(soundRuns(quiet.runs), [{ at: 0, from: 0, to: 12 }, { at: 13.5, from: 13.5, to: 30 }]);
  assert.equal(savedRuns(resetSound(piecesOf(quiet.runs, null), 30, 1), 30), null);
});

test('what is left of a line once a piece of V1 is deleted: nothing of the part that went', () => {
  const runs = [{ at: 0, from: 0, to: 7.5 }, { at: 13, from: 13, to: 65 }];
  assert.deepEqual(playedOf(null, 5, 9), [{ start: 5, end: 9 }]);
  assert.deepEqual(playedOf(runs, 5, 9), [{ start: 5, end: 7.5 }]);
  assert.deepEqual(playedOf(runs, 8, 12), []);
  assert.deepEqual(playedOf(runs, 7, 14), [{ start: 7, end: 7.5 }, { start: 13, end: 14 }]);
  // A cut the sound runs on through is no gap.
  assert.deepEqual(playedOf([{ at: 0, from: 0, to: 5 }, { at: 5, from: 5, to: 9 }], 4, 6), [{ start: 4, end: 6 }]);
});

test('where a stretch of the file plays by now: as it was, moved, cut in two, or gone', () => {
  assert.deepEqual(placesOf(null, 10, 20), [{ start: 10, from: 0, length: 10 }]);
  // Five seconds taken out before it, the gap closed.
  assert.deepEqual(placesOf([{ at: 0, from: 0, to: 3 }, { at: 3, from: 8, to: 60 }], 10, 20), [{ start: 5, from: 0, length: 10 }]);
  // Cut in the middle, and the second half put somewhere else.
  assert.deepEqual(placesOf([{ at: 0, from: 0, to: 14 }, { at: 40, from: 14, to: 60 }], 10, 20), [{ start: 10, from: 0, length: 4 }, { start: 40, from: 4, length: 6 }]);
  assert.deepEqual(placesOf([{ at: 0, from: 0, to: 9 }, { at: 9, from: 21, to: 60 }], 10, 20), []);
});
