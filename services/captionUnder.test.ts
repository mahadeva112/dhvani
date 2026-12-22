import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shownCaptions } from './captionUnder.ts';

const style = { place: 'bottom' as const, margin: 7 };
const cue = (start: number, end: number, more = {}) => ({ start, end, text: 'x', ...more });
const third = { start: 3, end: 7, box: { x: 0.05, y: 0.65, w: 0.6, h: 0.25 } };

test('a line turned off is left out of the picture; with nothing to do the same list comes back', () => {
  const all = [cue(0, 2), cue(2, 4, { off: true })];
  assert.deepEqual(shownCaptions(all, [], 'up', style), [all[0]]);
  const plain = [cue(0, 2)];
  assert.equal(shownCaptions(plain, [third], 'up', style), plain);
});

test('moves up: the whole line goes above the animation, others stay', () => {
  const [a, b] = shownCaptions([cue(0, 2), cue(2.5, 5)], [third], 'up', style) as { look?: { margin?: number } }[];
  assert.equal(a.look, undefined);
  assert.equal(b.look!.margin, 37);
});

test('an animation elsewhere on the picture moves nothing', () => {
  const cues = [cue(3, 5)];
  assert.equal(shownCaptions(cues, [{ ...third, box: { x: 0.1, y: 0.05, w: 0.5, h: 0.2 } }], 'up', style), cues);
});

test('hides: gone only while the animation is up', () => {
  assert.deepEqual(shownCaptions([cue(2, 9)], [third], 'hide', style).map((c) => [c.start, c.end]), [[2, 3], [7, 9]]);
  assert.deepEqual(shownCaptions([cue(3.5, 6)], [third], 'hide', style), []);
});

test('no room above: to the top of the picture', () => {
  const [c] = shownCaptions([cue(3, 5)], [{ ...third, box: { x: 0.1, y: 0.3, w: 0.8, h: 0.6 } }], 'up', style) as { look?: { place?: string } }[];
  assert.equal(c.look!.place, 'top');
});
