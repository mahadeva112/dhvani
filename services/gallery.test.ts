import assert from 'node:assert/strict';
import test from 'node:test';
import { nextName, stillLook, wearStill } from './gallery.ts';
import { NEUTRAL_GRADE, type VideoLook } from './videoLooks.ts';

test("a still has a shot's colours, and gives them to another without moving it", () => {
  const from: VideoLook = { id: 'a', start: 1, end: 4, look: 'grade', strength: 0.8, grade: NEUTRAL_GRADE, denoise: 2, versions: [null, null, null], version: 0, window: { x: 0.5, y: 0.5, w: 0.2, h: 0.2 } };
  const still = stillLook(from);
  assert.deepEqual(Object.keys(still).sort(), ['denoise', 'grade', 'look', 'strength', 'window']);
  const to: VideoLook = { id: 'b', start: 10, end: 12, look: 'warm', strength: 1, version: 1, fx: { grain: 1 } };
  assert.deepEqual(wearStill(to, still), { ...still, id: 'b', start: 10, end: 12, version: 1 });
  assert.equal(nextName([{ name: 'Still 1' }, { name: 'Sky' }, { name: 'Still 2' }]), 'Still 3');
});
