import test from 'node:test';
import assert from 'node:assert/strict';
import { cutGrip, cutRun, meetAtCut, moveCut, partsBeside, pullEdge } from './cutMove.ts';
import { partEnd, type SyncEditPart } from './syncEditModel.ts';

const part = (id: string, start: number, from: number, to: number, over: Partial<SyncEditPart> = {}): SyncEditPart => ({ id, start, from, to, rate: 1, gainDb: 0, fadeIn: 0, fadeOut: 0, muted: false, ...over });
/** A line of 6 s at 10 s, cut at 12 and 14. */
const three = () => [part('a', 10, 0, 2, { fadeIn: 0.2 }), part('b', 12, 2, 4), part('c', 14, 4, 6, { fadeOut: 0.3 })];
const round = (n: number) => Math.round(n * 1000) / 1000;
const seen = (parts: SyncEditPart[]) => parts.map((p) => `${p.id} ${round(p.start)} ${round(p.from)}-${round(p.to)}`);
const room = { lo: 0, hi: 100, seconds: 6 };

test('the middle of a cut moves it, its sides trim, and the rest of the part is free', () => {
  const at = (width: number) => [0, 3, 5, 6, 10, 14, 15, 30].map((from) => cutGrip(from, width));
  assert.deepEqual(at(200), ['cut', 'cut', 'cut', 'trim', 'trim', 'trim', null, null]);
  // A narrow part keeps all three, and room in its middle to be moved.
  assert.deepEqual([0, 2, 3, 7, 9].map((from) => cutGrip(from, 24)), ['cut', 'cut', 'cut', 'trim', null]);
  assert.deepEqual([0, 2, 3, 5].map((from) => cutGrip(from, 12)), ['cut', 'cut', 'trim', null]);
});

test('a cut moves with both sides, either way, and nothing is lost or heard twice', () => {
  assert.deepEqual(seen(moveCut(three(), 'a', 13)!.parts), ['a 10 0-3', 'b 13 3-4', 'c 14 4-6']);
  assert.deepEqual(seen(moveCut(three(), 'a', 11)!.parts), ['a 10 0-1', 'b 11 1-4', 'c 14 4-6']);
});

test('a cut goes over the next cut and takes it in', () => {
  assert.deepEqual(seen(moveCut(three(), 'a', 15)!.parts), ['a 10 0-5', 'c 15 5-6']);
  assert.deepEqual(seen(moveCut(three(), 'b', 11)!.parts), ['a 10 0-1', 'c 11 1-6']);
  // Right on it, or a hair from it, no sliver is left.
  assert.deepEqual(seen(moveCut(three(), 'a', 13.98)!.parts), ['a 10 0-4', 'c 14 4-6']);
});

test('at either end of the line the cut is gone, and the line is as it was before', () => {
  const whole = part('a', 10, 0, 6, { fadeIn: 0.2, fadeOut: 0.3 });
  const two = [{ ...whole, to: 2, fadeOut: 0 }, { ...whole, id: 'b', start: 12, from: 2, fadeIn: 0 }];
  for (const t of [30, 15.97]) {
    const end = moveCut(two, 'a', t)!;
    assert.deepEqual(end.parts, [whole]);
    assert.equal(end.gone, true);
  }
  assert.deepEqual(moveCut(two, 'a', 0)!.parts, [whole]);
  assert.deepEqual(seen(moveCut(three(), 'a', 99)!.parts), ['a 10 0-6']);
  assert.deepEqual(seen(moveCut(three(), 'b', 0)!.parts), ['a 10 0-6']);
  assert.deepEqual(seen(moveCut(three(), 'a', 0)!.parts), ['a 10 0-4', 'c 14 4-6']);
});

test('a cut in a line played faster lands where the pointer is, and other parts of the line keep their place', () => {
  const fast = [part('x', 2, 0, 1, { copy: true }), part('a', 10, 0, 2.4, { rate: 1.2 }), part('b', 12, 2.4, 6, { rate: 1.2 })];
  const moved = moveCut(fast, 'a', 13)!;
  assert.deepEqual(seen(moved.parts), ['x 2 0-1', 'a 10 0-3.6', 'b 13 3.6-6']);
  assert.equal(round(partEnd(moved.parts[1])), 13);
});

test('only what a split left is a cut: not another speed, a gap, a copy or a muted part', () => {
  const [a, b] = three();
  assert.equal(meetAtCut(a, b), true);
  for (const other of [{ ...b, rate: 1.1 }, { ...b, start: 12.5 }, { ...b, from: 2.5 }, { ...b, copy: true }, { ...b, muted: true }]) assert.equal(meetAtCut(a, other), false);
  const all = three();
  assert.deepEqual(cutRun(all, all[1]).map((p) => p.id), ['a', 'b', 'c']);
  assert.equal(moveCut(three(), 'c', 11), null);
});

/** The same line with its middle trimmed out: a gap from 11 to 13. */
const gap = () => [part('a', 10, 0, 1), part('b', 13, 3, 6)];

test('an edge at a gap fills it, goes on over the next part, and at the end the line is whole', () => {
  assert.deepEqual(seen(pullEdge(gap(), 'a', 'end', 12, room)!.parts), ['a 10 0-2', 'b 13 3-6']);
  assert.deepEqual(seen(pullEdge(gap(), 'a', 'end', 14, room)!.parts), ['a 10 0-4', 'b 14 4-6']);
  assert.deepEqual(seen(pullEdge(gap(), 'a', 'end', 99, room)!.parts), ['a 10 0-6']);
  assert.deepEqual(seen(pullEdge(gap(), 'b', 'start', 10.5, room)!.parts), ['a 10 0-0.5', 'b 10.5 0.5-6']);
  assert.deepEqual(seen(pullEdge(gap(), 'b', 'start', 0, room)!.parts), ['b 10 0-6']);
});

test('a part moved away gives up the words the edge brings back once it is reached', () => {
  const moved = [part('a', 10, 0, 2), part('b', 13, 2, 6)];
  assert.deepEqual(seen(pullEdge(moved, 'a', 'end', 12.9, room)!.parts), ['a 10 0-2.9', 'b 13 2-6']);
  assert.deepEqual(seen(pullEdge(moved, 'a', 'end', 14, room)!.parts), ['a 10 0-4', 'b 15 4-6']);
  assert.deepEqual(seen(pullEdge(moved, 'a', 'end', 99, room)!.parts), ['a 10 0-6']);
  assert.deepEqual(seen(pullEdge(moved, 'b', 'start', 0, room)!.parts), ['b 11 0-6']);
});

test('the line’s own start and end go on past a cut, to a last sliver', () => {
  assert.deepEqual(seen(pullEdge(three(), 'a', 'start', 13, room)!.parts), ['b 13 3-4', 'c 14 4-6']);
  assert.deepEqual(seen(pullEdge(three(), 'a', 'start', 99, room)!.parts), ['c 15.95 5.95-6']);
  assert.deepEqual(seen(pullEdge(three(), 'c', 'end', 11, room)!.parts), ['a 10 0-1']);
  assert.deepEqual(seen(pullEdge(three(), 'c', 'end', 0, room)!.parts), ['a 10 0-0.05']);
  // In a gap the part is gone and the next one still whole.
  const over = pullEdge(gap(), 'a', 'start', 12, room)!;
  assert.deepEqual([seen(over.parts), over.at, over.id], [['b 13 3-6'], 12, null]);
  assert.deepEqual(seen(pullEdge(gap(), 'a', 'end', 0, room)!.parts), ['b 13 3-6']);
});

test('a line never cut keeps its last sliver, its sound’s ends and the lines beside it', () => {
  const one = [part('a', 10, 1, 4)];
  assert.deepEqual(seen(pullEdge(one, 'a', 'end', 0, room)!.parts), ['a 10 1-1.05']);
  assert.deepEqual(seen(pullEdge(one, 'a', 'end', 99, room)!.parts), ['a 10 1-6']);
  assert.deepEqual(seen(pullEdge(one, 'a', 'start', 0, room)!.parts), ['a 9 0-4']);
  assert.deepEqual(seen(pullEdge(one, 'a', 'end', 99, { ...room, hi: 14 })!.parts), ['a 10 1-5']);
  assert.deepEqual(seen(pullEdge(one, 'a', 'start', 0, { ...room, lo: 9.5 })!.parts), ['a 9.5 0.5-4']);
});

test('alone (Shift), one part is trimmed and the next is let be', () => {
  assert.deepEqual(seen(pullEdge(three(), 'a', 'end', 11, room, true)!.parts), ['a 10 0-1', 'b 12 2-4', 'c 14 4-6']);
  assert.deepEqual(seen(pullEdge(three(), 'a', 'end', 13, { ...room, hi: 12 }, true)!.parts), seen(three()));
  assert.deepEqual(seen(pullEdge(three(), 'a', 'start', 99, room, true)!.parts), ['a 11.95 1.95-2', 'b 12 2-4', 'c 14 4-6']);
});

test('a copy, a muted part and a part from elsewhere in the line are never covered', () => {
  const a = part('a', 10, 2, 3);
  const others = [part('copy', 12, 3, 4, { copy: true }), part('mute', 12, 3, 4, { muted: true }), part('early', 12, 0, 1)];
  assert.deepEqual(partsBeside([a, ...others], a).after, []);
});

test('fades never outgrow a part made short', () => {
  const [a, b] = moveCut([part('a', 10, 0, 2, { fadeIn: 1 }), part('b', 12, 2, 6, { fadeOut: 2 })], 'a', 11)!.parts;
  assert.equal(a.fadeIn, 0.5);
  assert.equal(b.fadeOut, 2);
});
