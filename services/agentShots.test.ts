import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HOP, isReactionClip, overSeam, peopleIn, reactionClips, reactionsIn, seamOf, withReactions, type Pixels } from './agentShots.ts';
import type { FaceBox } from './textPlace.ts';

const face = (y: number, x = 0.4): FaceBox => ({ x, y, w: 0.2, h: 0.15, score: 0.9 });
/** A picture whose rows are `shade(y)`, every `noisy` one a little off. */
const picture = (shade: (y: number, x: number) => number, width = 90, height = 160): Pixels => {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.fill(shade(y, x), (y * width + x) * 4, (y * width + x) * 4 + 4);
  return { data, width, height };
};
const two = picture((y) => (y < 80 ? 10 : 40));

test('Two pictures, one over the other, with a face in each: the seam is found', () => {
  assert.equal(seamOf([two, two], [[face(0.1), face(0.6)], [face(0.1)]]), 0.5 - 1 / 160 > 0.49 ? Math.round(((80 - 1) / 160) * 1000) / 1000 : 0);
});

test('A line across one picture is no seam, nor is one that is not there in every frame', () => {
  assert.equal(seamOf([two], [[face(0.6)]]), null, 'nobody above it: the edge of a screen behind one person');
  assert.equal(seamOf([two, picture(() => 10)], [[face(0.1), face(0.6)]]), null);
  assert.equal(seamOf([picture((y, x) => (y < 80 || x > 45 ? 10 : 40))], [[face(0.1), face(0.6)]]), null, 'only half the width');
  assert.equal(seamOf([two], [[face(0.45), face(0.1), face(0.45, 0.1)]]), null, 'a face across it');
  assert.equal(seamOf([], []), null);
});

test('The caption sits over the seam, within what a caption style can have', () => {
  assert.deepEqual(overSeam(0.497), { place: 'top', margin: 40 });
  assert.deepEqual(overSeam(0.4), { place: 'top', margin: 30 });
  assert.equal(overSeam(0.1), null);
});

/** Faces as found in a real reel: y, height, score. */
const seen = (...list: [number, number, number][]) => list.map(([y, h, score]) => ({ x: 0.4, y, w: h * 1.4, h, score }));

test('People are the faces in one frame: a beard, a chest and a hand are none', () => {
  assert.equal(peopleIn([seen([0.576, 0.154, 0.961], [0.104, 0.171, 0.834], [0.333, 0.193, 0.537]), seen([0.566, 0.154, 0.956], [0.1, 0.16, 0.847], [0.301, 0.21, 0.724])]), 2);
  assert.equal(peopleIn([seen([0.25, 0.115, 0.802]), seen([0.225, 0.191, 0.739], [0.591, 0.058, 0.79]), seen([0.245, 0.113, 0.86], [0.584, 0.078, 0.758])]), 1, 'a hand on a knee');
  assert.equal(peopleIn([seen([0.3, 0.2, 0.55])]), 1, 'only a doubtful one: the surest counts');
  assert.equal(peopleIn([[], []]), 0);
  assert.equal(peopleIn([]), 0);
});

/** Levels: speech at -20, a room at -50, and `loud` stretches. */
const sound = (seconds: number, spoken: [number, number][], loud: [number, number, number][]) => {
  const levels = new Float32Array(Math.round(seconds / HOP)).fill(-50);
  for (const [a, b] of spoken) levels.fill(-20, Math.round(a / HOP), Math.round(b / HOP));
  for (const [a, b, db] of loud) levels.fill(db, Math.round(a / HOP), Math.round(b / HOP));
  return levels;
};
const spans = (list: [number, number][]) => list.map(([start, end]) => ({ start, end }));

test('Laughter between the words is found; silence, a click and the speech are not', () => {
  const spoken: [number, number][] = [[0, 4], [7, 10], [13, 20]];
  const { found, steady } = reactionsIn(sound(22, spoken, [[4.5, 6.5, -25], [11, 11.2, -15]]), spans(spoken));
  assert.equal(found.length, 1);
  assert.ok(Math.abs(found[0].start - 4.5) < 0.06 && Math.abs(found[0].end - 6.5) < 0.06, JSON.stringify(found));
  assert.ok(Math.abs(found[0].db + 5) < 1, String(found[0].db));
  assert.equal(steady, false);
});

test('Music under everything is not taken for laughter, and is named where the sound has a silence too', () => {
  const spoken: [number, number][] = [[0, 4], [9, 12], [18, 20]];
  assert.deepEqual(reactionsIn(sound(20, spoken, [[4, 9, -25], [12, 18, -25]]), spans(spoken)).found, []);
  const quiet: [number, number][] = [[1.2, 4], [15, 18]];
  assert.equal(reactionsIn(sound(20, quiet, [[4, 15, -25], [18, 20, -25]]), spans(quiet)).steady, true);
  assert.deepEqual(reactionsIn(new Float32Array(100).fill(-20), []), { found: [], steady: false });
});

test('Laid, they are clips of the original where they were; laid again, the first ones go and the user\'s own stay', () => {
  const own = { 'original:mine': { parts: [], locked: true }, 'line-1': { parts: [], locked: true } };
  const once = withReactions(own, [{ at: 4, from: 4, to: 6 }, { at: 9, from: 9, to: 9.6 }], -3, 'a');
  assert.deepEqual(reactionClips(once), [{ start: 4, end: 6, gainDb: -3 }, { start: 9, end: 9.6, gainDb: -3 }]);
  const again = withReactions(once, [{ at: 1, from: 1, to: 2 }], 0, 'b');
  assert.deepEqual(Object.keys(again).filter((k) => !isReactionClip(k)), Object.keys(own));
  assert.equal(reactionClips(again).length, 1);
  assert.deepEqual(withReactions(again, []), own);
});
