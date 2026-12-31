import assert from 'node:assert/strict';
import test from 'node:test';
import { NEUTRAL_LOG } from './gradeBake.ts';
import { groundOf, needsCard, passesAt, placeAfter, placeIn, stepsOfLook, ownPassOf, allPassesAt, runSteps } from './gradePreview.ts';
import { NEUTRAL_GRADE, type VideoLook, lookMath } from './videoLooks.ts';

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

test('a clip’s own look goes to the card only when a table must say it, and comes out as its sums', async () => {
  const { NEUTRAL_LOG } = await import('./gradeBake.ts');
  const { lookPixel } = await import('./colourTools.ts');
  const warm = lookMath({ look: 'warm', strength: 1 });
  assert.equal(ownPassOf(warm), null, 'the page’s filter is exact');
  assert.equal(ownPassOf(warm, true)!.length, 1);
  const log = lookMath({ look: 'grade', strength: 1, grade: { ...NEUTRAL_GRADE, log: { ...NEUTRAL_LOG, shadow: { master: 0.4, color: '#a0b0ff' } } } });
  const pass = ownPassOf(log)!;
  assert.equal(ownPassOf(log), pass, 'made once');
  const want = lookPixel(log)(0.2, 0.3, 0.1);
  runSteps(pass[0].steps, [0.2, 0.3, 0.1]).forEach((v, i) => assert.ok(Math.abs(v - Math.min(1, Math.max(0, want[i]))) < 0.004, `${v} ${want[i]}`));
});

test('a picture saved to a file has every look on it, a plain one too, but none that is for the person alone', () => {
  const look = (id: string, more = {}) => ({ id, look: 'warm' as const, strength: 1, start: 0, end: 5, ...more });
  assert.equal(allPassesAt([look('a'), look('b', { only: 'person' }), look('c', { start: 2 }), look('d', { strength: 0 })], 3).length, 2);
  assert.equal(allPassesAt([look('a')], 6).length, 0);
});
