import assert from 'node:assert/strict';
import { test } from 'node:test';
import { asRendered, isHeavy, renderKey, renderSpan, renderState, v1Heavy, v1Ready, v1RenderKey } from './rendered.ts';
import { keyBase, type VideoInsert } from './videoEdit.ts';
import type { VideoLook } from './videoLooks.ts';

const file = (name: string) => ({ name, size: 9, lastModified: 1 }) as File;
const clip: VideoInsert = { id: 'c', file: file('a'), start: 10, duration: 40, length: 4, from: 6, speed: 2, look: { look: 'mono', strength: 1, only: 'person' }, keys: { x: [{ t: 0, v: 0 }, { t: 1, v: 0.2 }] }, opacity: 0.7 };
const rendered = (c: VideoInsert): VideoInsert => {
  const span = renderSpan(c);
  return { ...c, rendered: { file: file('r'), duration: span.length, key: renderKey(c), from: span.from } };
};

test('what is worth rendering', () => {
  assert.equal(isHeavy(clip), true);
  assert.equal(isHeavy({ ...clip, look: undefined, speed: undefined }), false);
  assert.equal(isHeavy({ ...clip, look: undefined, stabilise: true }), true);
  assert.equal(isHeavy({ ...clip, still: 'image' }), false);
});

test('the render plays at its own speed, the rest of the clip as it was', () => {
  assert.deepEqual(renderSpan(clip), { from: 4, length: 6 });
  const r = rendered(clip);
  assert.equal(renderState(r), 'ready');
  const plays = asRendered(r);
  assert.deepEqual([plays.file.name, plays.start, plays.length, plays.from, plays.speed, plays.look, plays.opacity], ['r', 10, 4, 1, undefined, undefined, 0.7]);
  const at = (c: VideoInsert) => c.keys!.x!.map((k) => Math.round((keyBase(c) + k.t) * 1000) / 1000);
  assert.deepEqual(at(plays), at(clip), 'keyframes stay on their moments');
});

test('moved, trimmed in or a little out it is still good; changed, it is not used', () => {
  const r = rendered(clip);
  assert.equal(renderState({ ...r, start: 30, opacity: 0.1 }), 'ready');
  assert.equal(asRendered({ ...r, from: 8, length: 2 }).from, 2);
  assert.equal(renderState({ ...r, from: 4.4 }), 'ready');
  assert.equal(renderState({ ...r, from: 0 }), 'old');
  assert.equal(renderState({ ...r, length: 9 }), 'old');
  assert.equal(renderState({ ...r, speed: 1 }), 'old');
  const other = { ...r, look: { look: 'mono' as const, strength: 0.5 } };
  assert.equal(renderState(other), 'old');
  assert.equal(asRendered(other), other);
  assert.equal(renderState({ ...r, look: { ...r.look!, showOnly: true } }), 'ready', 'looking at where it goes changes nothing');
});

test("V1's render goes out of date with what is under it", () => {
  const looks: VideoLook[] = [{ id: 'l', start: 0, end: 20, look: 'mono', strength: 1, only: 'person' }, { id: 'm', start: 0, end: 20, look: 'mono', strength: 1 }];
  const parts = { looks, cutFx: [], source: (t: number) => t + 3 };
  const list = [{ start: 2, end: 6, file: file('v'), key: v1RenderKey(2, 6, parts) }];
  assert.equal(v1Heavy(2, 6, parts), true);
  assert.equal(v1Heavy(30, 36, parts), false);
  assert.equal(v1Ready(list, parts).length, 1);
  assert.equal(v1Ready(list, { ...parts, source: (t: number) => t }).length, 0, 'V1 moved under it');
  assert.equal(v1Ready(list, { ...parts, looks: [{ ...looks[0], strength: 0.5 }, looks[1]] }).length, 0);
  assert.equal(v1Ready(list, { ...parts, looks: [looks[0]] }).length, 1, 'the ordinary look is not in it');
});
