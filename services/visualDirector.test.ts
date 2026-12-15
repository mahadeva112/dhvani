import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aspectOf, boxLook, fullPrompt, placeSpots, type ReferenceScreen } from './visualDirector.ts';
import type { VideoInsert } from './videoEdit.ts';

const clip = (start: number, length: number, track = 2) => ({ id: `c${start}`, file: new File([], 'x.mp4'), duration: length, start, length, track }) as VideoInsert;

test('spots go on the lowest track with room, cut where the room ends', () => {
  const placed = placeSpots(
    [{ start: 1, end: 5 }, { start: 3, end: 6 }, { start: 9, end: 14 }],
    { clips: [clip(10, 5)], held: [], limit: 60, top: 2, locked: new Set() }
  );
  assert.deepEqual(placed.map(({ track, start, end }) => ({ track, start, end })), [
    { track: 2, start: 1, end: 5 },
    { track: 3, start: 3, end: 6 },
    { track: 2, start: 9, end: 10 },
  ]);
});

test('locked tracks are passed over', () => {
  const placed = placeSpots([{ start: 1, end: 4 }], { clips: [], held: [], limit: 60, top: 3, locked: new Set([2]) });
  assert.equal(placed[0].track, 3);
});

test('the prompt carries the look and a content reference\'s note', () => {
  const ref = { id: 'r', role: 'content', note: 'a green leaf mascot' } as ReferenceScreen;
  const prompt = fullPrompt('a forest', { refs: [ref], bible: 'warm amber', palette: [] }, ref);
  assert.equal(prompt, 'a forest\nShow this: a green leaf mascot\nLook: warm amber');
});

test('placement and a picture used as it is', () => {
  assert.deepEqual(boxLook('full', false, 4), {});
  assert.equal(boxLook('pip', false, 4).transform?.zoom, 0.36);
  const asIs = boxLook(undefined, true, 4);
  assert.deepEqual(asIs.keys?.zoom, [{ t: 0, v: 1 }, { t: 4, v: 1.08 }]);
  assert.equal(aspectOf({ width: 1080, height: 1920 }), '9:16');
});
