import assert from 'node:assert/strict';
import test from 'node:test';
import { asV1Lies, layClip, layV1 } from './followPlace.ts';
import { clipTransform, keyBase, shiftKeys, transformAt, type VideoInsert } from './videoEdit.ts';
import { DEFAULT_FRAME } from './videoFrame.ts';

const wide = { width: 1920, height: 1080 };
const still = { zoom: 1, x: 0, y: 0, rotation: 0 };
const value = (keys: { t: number; v: number }[], t: number) => {
  const n = Math.max(1, keys.findIndex((k) => k.t >= t - 1e-9));
  const [a, b] = [keys[n - 1], keys[n] ?? keys[n - 1]];
  return b.t === a.t ? a.v : a.v + ((b.v - a.v) * (t - a.t)) / (b.t - a.t);
};
const same = (a: ReturnType<typeof layClip>, b: ReturnType<typeof layClip>, by = 1e-3) => {
  for (const k of ['x', 'y', 'w', 'h', 'r'] as const) assert.ok(Math.abs(a[k] - b[k]) < by, `${k}: ${a[k]} is not ${b[k]}`);
};

test('a clip of V1’s own picture lies where V1 lies: as it is, in a tall frame, and moved', () => {
  assert.deepEqual(asV1Lies(wide, DEFAULT_FRAME, 16 / 9, () => still, 3, 7), { transform: still });
  const tall = { ...DEFAULT_FRAME, ratio: '9:16' as const, x: 0.3, y: 0.5, keys: [] };
  const move = { zoom: 1.4, x: 0.1, y: -0.05, rotation: 8 };
  const made = asV1Lies(wide, tall, 9 / 16, () => move, 0, 4);
  assert.equal(made.keys, undefined);
  same(layClip(wide, 9 / 16, made.transform), layV1(wide, tall, move, 1));
});

test('it goes with V1 where the Frame or V1 moves, by keyframes on its own clock', () => {
  const tall = { ...DEFAULT_FRAME, ratio: '9:16' as const, x: 0.3, y: 0.5, keys: [{ t: 2, x: 0.3, y: 0.5 }, { t: 6, x: 0.7, y: 0.5 }] };
  const moveAt = (t: number) => ({ ...still, zoom: 1 + t / 20 });
  const { transform, keys } = asV1Lies(wide, tall, 9 / 16, moveAt, 3, 8);
  assert.ok(keys?.x && keys.zoom && !keys.rotation);
  assert.ok(keys.x.length < 60, `${keys.x.length} keyframes`);
  for (const t of [3, 4.33, 5.9, 6.4, 7.9]) {
    const at = { zoom: value(keys.zoom, t - 3), x: value(keys.x, t - 3), y: keys.y ? value(keys.y, t - 3) : transform.y, rotation: 0 };
    same(layClip(wide, 9 / 16, at), layV1(wide, tall, moveAt(t), t), 4e-3);
  }
});

test('a part of a made video, put later than it began, lies where V1 does there', () => {
  // V1 goes slowly to the right for ten seconds.
  const move = (t: number) => ({ zoom: 1.2, x: t / 50, y: 0, rotation: 0 });
  // Made of ten seconds; only from its fourth second on is it still on V1, and plays at 20 s now.
  const [start, from, length] = [20, 4, 6];
  const { transform, keys } = asV1Lies(wide, DEFAULT_FRAME, 16 / 9, move, start, start + length);
  const clip = { id: 'a', file: new File([], 'a.mp4'), duration: 10, start, from, length, track: 1, transform, keys: shiftKeys(keys, from) ?? undefined } as VideoInsert;
  for (const t of [20, 22.5, 26]) assert.ok(Math.abs(transformAt(clipTransform(clip), clip.keys ?? null, t - keyBase(clip)).x - move(t).x) < 0.002, `at ${t}`);
});
