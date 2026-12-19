import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aspectOf, boxLook, fullPrompt, placeSpots, titleItem, withMotion, type ReferenceScreen } from './visualDirector.ts';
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

test('pictures move: each image its own slow move, none like the one before; a video keeps still', () => {
  const spots = withMotion([
    { kind: 'image' as const, motion: undefined },
    { kind: 'image' as const, motion: 'in' as const },
    { kind: 'video' as const, motion: undefined },
    { kind: 'image' as const, motion: 'panLeft' as const },
    { kind: 'image' as const, motion: 'panLeft' as const },
  ]);
  assert.deepEqual(spots.map((s) => s.motion ?? null), ['in', 'panRight', null, 'panLeft', 'out']);
  // The move becomes zoom keyframes over the clip's own time; a picture used as it is keeps its push in.
  const look = boxLook('full', false, 4, 'in');
  assert.deepEqual(look.keys?.zoom?.map((k) => k.t), [0, 4]);
  assert.ok((look.keys?.zoom?.[1].v ?? 0) > 1);
  assert.equal(boxLook('full', false, 4).keys, undefined);
  // It fades in and out (0.4 s, a quarter of a short one); a still without motion cuts as before.
  assert.deepEqual([look.fadeIn, look.fadeOut], [0.4, 0.4]);
  assert.deepEqual([boxLook('full', false, 1, 'out').fadeIn, boxLook('full', false, 4).fadeIn], [0.25, undefined]);
  assert.deepEqual(boxLook('pip', true, 3).keys?.zoom?.map((k) => k.t), [0, 3]);
});

test('an accepted title is a text with the dub\'s words, its animation, on a free row near the top', () => {
  const spot = { line: 2, start: 20, end: 24, text: 'साधना आपको बदल देती है', anim: 'words' as const, out: 'wordsout' as const, reason: '' };
  const busy = [{ start: 19, end: 25, y: 0.2, behind: false }];
  const item = titleItem(spot, busy, 300, 'tt');
  assert.equal(item.text, 'साधना आपको बदल देती है');
  assert.deepEqual([item.start, item.end, item.animIn, item.animOut, item.effect], [20, 24, 'words', 'wordsout', 'shadow']);
  assert.equal(item.y, 0.32);
  assert.equal(titleItem(spot, [], 22, 'end').end, 22);
});
