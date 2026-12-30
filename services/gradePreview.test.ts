import assert from 'node:assert/strict';
import test from 'node:test';
import { NEUTRAL_LOG } from './gradeBake.ts';
import { groundOf, needsCard, passesAt, placeAfter, placeIn, stepsOfLook } from './gradePreview.ts';
import { NEUTRAL_GRADE, type VideoLook } from './videoLooks.ts';

const look = (more: Partial<VideoLook> = {}): VideoLook => ({ id: 'l', start: 1, end: 5, look: 'grade', strength: 1, grade: NEUTRAL_GRADE, ...more });
const log = look({ id: 'log', grade: { ...NEUTRAL_GRADE, log: { ...NEUTRAL_LOG, shadow: { master: 0.4, color: '#ffffff' } } } });
const at = (p: readonly number[], x: number, y: number) => [p[0] * x + p[2] * y + p[4], p[1] * x + p[3] * y + p[5]].map((v) => Math.round(v * 1000) / 1000);

test('the card draws only while a look needs a table, and then all that are on', () => {
  assert.equal(needsCard(look()), false);
  assert.equal(needsCard(log), true);
  assert.equal(passesAt([look()], 2), null);
  assert.equal(passesAt([log], 6), null);
  assert.deepEqual(passesAt([look({ id: 'a', start: 0 }), log], 2)!.map((p) => p.t), [2, 1]);
  assert.equal(passesAt([{ ...log, only: 'person' }], 2), null);
  assert.equal(stepsOfLook(log), stepsOfLook(log));
  assert.equal(groundOf(passesAt([log], 2)!), 'rgb(26 26 26)');
});

test('where a picture lies in the frame', () => {
  const still = { zoom: 1, x: 0, y: 0, rotation: 0 };
  // An upright picture in a wide frame stands in its middle.
  const up = placeIn(1080, 1920, 1920, 1080, still);
  assert.deepEqual([at(up, 0, 0), at(up, 1, 1), at(up, 0.5, 0.5)], [[0.342, 0], [0.658, 1], [0.5, 0.5]]);
  const half = placeIn(1920, 1080, 1920, 1080, { ...still, zoom: 0.5, x: 0.25, y: -0.25 });
  assert.deepEqual([at(half, 0, 0), at(half, 1, 1)], [[0.5, 0], [1, 0.5]]);
  // A quarter turn: its top left goes to the top right.
  const turned = placeIn(1000, 1000, 1000, 1000, { ...still, rotation: 90 });
  assert.deepEqual([at(turned, 0, 0), at(turned, 1, 0)], [[1, 0], [1, 1]]);
  assert.deepEqual(at(placeAfter(half, turned), 0, 0), [1, 0]);
});
