import { test } from 'node:test';
import assert from 'node:assert/strict';
import { laidOn } from './laid.ts';

const wide = { w: 1920, h: 1080 };
const tall = { w: 1080, h: 1920 };
/** The box on the picture, in shares of it, as drawCompItem lays the comp. */
const onPicture = (comp: { w: number; h: number }, aspect: number, box: { x: number; y: number; w: number; h: number }) => {
  const at = laidOn(comp, aspect, box);
  const pic = { w: aspect * 1000, h: 1000 };
  const fit = Math.min(pic.w / comp.w, pic.h / comp.h) * at.scale;
  const left = at.x * pic.w - (comp.w * fit) / 2 + box.x * comp.w * fit;
  const top = at.y * pic.h - (comp.h * fit) / 2 + box.y * comp.h * fit;
  return { at, left: left / pic.w, top: top / pic.h, w: (box.w * comp.w * fit) / pic.w, h: (box.h * comp.h * fit) / pic.h };
};

test('a lower third made at 16:9 is as large on a tall picture, and still low on the left', () => {
  const box = { x: 0.08, y: 0.78, w: 0.36, h: 0.13 };
  const on = onPicture(wide, 9 / 16, box);
  assert.ok(Math.abs(on.w - (0.36 * 1920) / 1080) < 0.002, `${on.w}`);
  assert.ok(on.left > 0.02 && on.left < 0.08 && on.left + on.w < 1);
  assert.ok(on.top > 0.8 && on.top + on.h < 0.95);
});

test('one in the middle stays in the middle; a wide one takes the room there is', () => {
  const on = onPicture(wide, 9 / 16, { x: 0.1, y: 0.4, w: 0.8, h: 0.2 });
  assert.ok(Math.abs(on.w - 0.92) < 0.002 && Math.abs(on.left - 0.04) < 0.002 && Math.abs(on.top + on.h / 2 - 0.5) < 0.002);
  const back = onPicture(tall, 16 / 9, { x: 0.1, y: 0.4, w: 0.8, h: 0.1 });
  assert.ok(back.at.scale > 1.7 && Math.abs(back.left + back.w / 2 - 0.5) < 0.002);
});

test('a comp of the same shape, one that fills its frame, or an empty one is laid whole', () => {
  const whole = { x: 0.5, y: 0.5, scale: 1 };
  assert.deepEqual(laidOn(wide, 16 / 9, { x: 0.1, y: 0.7, w: 0.3, h: 0.1 }), whole);
  assert.deepEqual(laidOn(wide, 9 / 16, { x: 0, y: 0, w: 1, h: 1 }), whole);
  assert.deepEqual(laidOn(wide, 9 / 16, null), whole);
});
