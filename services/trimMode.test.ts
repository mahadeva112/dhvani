import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clipCuts, clipFrames, nearestCut, nextRun, nextSide, trimClips, trimV1, v1Cuts } from './trimMode.ts';
import type { VideoInsert } from './videoEdit.ts';
import type { V1Piece } from './v1Runs.ts';

const clip = (id: string, start: number, length: number, from: number, more: Partial<VideoInsert> = {}): VideoInsert => ({ id, file: { name: 'a' } as File, start, duration: 12, length, from, ...more });
const clips = [clip('a', 2, 3, 1), clip('b', 5, 4, 2, { speed: 2 }), clip('c', 9, 2, 0), clip('x', 12, 2, 0)];
const places = (list: VideoInsert[]) => list.map((c) => [c.id, c.start, c.length, c.from]);

test('the cuts are where clips meet on a track that can be changed', () => {
  assert.deepEqual(clipCuts(clips, 30).map((c) => [c.left.id, c.right.id, c.at]), [['a', 'b', 5], ['b', 'c', 9]]);
  assert.equal(clipCuts(clips, 30, { locked: [2] }).length, 0);
  assert.equal(nearestCut(clipCuts(clips, 30), 6.9)!.at, 5);
  assert.equal(nearestCut([{ track: 1, at: 5 }, { track: 2, at: 5 }], 5)!.track, 2);
});

test('the cut rolls, or one side goes and what follows moves with it', () => {
  const both = trimClips(clips, clips[0], clips[1], 'both', 1);
  assert.deepEqual(places(both.clips), [['a', 2, 4, 1], ['b', 6, 3, 4], ['c', 9, 2, 0], ['x', 12, 2, 0]]);
  assert.deepEqual([both.by, both.at], [1, 6]);
  const left = trimClips(clips, clips[0], clips[1], 'left', -1);
  assert.deepEqual(places(left.clips), [['a', 2, 2, 1], ['b', 4, 4, 2], ['c', 8, 2, 0], ['x', 11, 2, 0]]);
  assert.deepEqual([left.by, left.at], [-1, 4]);
  const right = trimClips(clips, clips[0], clips[1], 'right', 1);
  assert.deepEqual(places(right.clips), [['a', 2, 3, 1], ['b', 5, 3, 4], ['c', 8, 2, 0], ['x', 11, 2, 0]]);
  assert.deepEqual([right.by, right.at], [1, 5]);
});

test('a trim stops where the file does, and says how far it got', () => {
  assert.equal(trimClips(clips, clips[0], clips[1], 'both', -30).by, -1, 'b has a second before its in point at 200 %');
  assert.ok(Math.abs(trimClips(clips, clips[0], clips[1], 'left', 50).by - 8) < 1e-6);
});

test('the frames shown are the last before the cut and the first after it', () => {
  const at = clipFrames(clips[0], clips[1], 'both', 1, 30, 0.04);
  assert.ok(Math.abs(at.left - 4.96) < 1e-6);
  assert.equal(at.right, 4);
  assert.equal(clipFrames(clips[0], clips[1], 'left', 1, 30, 0.04).right, 2, 'the other side stays');
});

test("V1's cut goes the same three ways", () => {
  const pieces: V1Piece[] = [{ start: 0, end: 6, from: 0, removed: false }, { start: 6, end: 12, from: 9, removed: false }] as V1Piece[];
  const [cut] = v1Cuts(pieces);
  assert.equal(cut.at, 6);
  const both = trimV1(pieces, 30, cut.left, cut.right, 'both', 1);
  assert.deepEqual([both.by, both.at, both.result!.runs.map((r) => [r.at, r.from, r.to])], [1, 7, [[0, 0, 7], [7, 10, 15]]]);
  const left = trimV1(pieces, 30, cut.left, cut.right, 'left', -1);
  assert.deepEqual([left.at, left.result!.runs.map((r) => [r.at, r.from, r.to])], [5, [[0, 0, 5], [5, 9, 15]]]);
  const right = trimV1(pieces, 30, cut.left, cut.right, 'right', 1);
  assert.deepEqual([right.at, right.result!.runs.map((r) => [r.at, r.from, r.to])], [6, [[0, 0, 6], [6, 10, 15]]]);
});

test('J and L double, and turn round', () => {
  assert.deepEqual([nextRun(0, 1), nextRun(0.5, 1), nextRun(4, 1), nextRun(2, -1)], [0.5, 1, 4, -0.5]);
  assert.deepEqual([nextSide('left'), nextSide('both'), nextSide('right')], ['both', 'right', 'left']);
});
