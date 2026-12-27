import test from 'node:test';
import assert from 'node:assert/strict';
import { addPoint, boxOf, boxTo, cleanMasks, fromOldMask, keptPath, maskKeys, maskSaid, maskValue, masksMove, masksOn, nearestOn, newMask, ownPath, removePoints, roundPoint, seenPath, setMask, shiftMasks, stickMask, toggleMaskKey, turnPath, type PathMask } from './clipMasks.ts';
import { makeFollow } from './follow.ts';
import { flatten } from './comp/path.ts';
import type { PathData } from './comp/model.ts';
import { keepKeysInPlace } from './clipFill.ts';
import { asRendered, renderKey } from './rendered.ts';
import { changeClip, clipsState } from './agentClips.ts';
import { insertLayers, keyBase, splitVideoInsert, type VideoInsert } from './videoEdit.ts';

const near = (a: number, b: number, by = 1e-4) => assert.ok(Math.abs(a - b) < by, `${a} is not ${b}`);
const rect = (): PathMask => ({ ...newMask('rect', 16 / 9, 0), id: 'a' });
const ellipse = (): PathMask => ({ ...newMask('ellipse', 16 / 9, 0), id: 'b' });
/** How far two closed paths are apart at most, sampled. */
const apart = (a: PathData, b: PathData) => {
  const q = flatten(b, 300).pts;
  return Math.max(...flatten(a, 20).pts.map(([x, y]) => Math.min(...q.map(([u, v]) => Math.hypot(u - x, v - y)))));
};

test('an ellipse starts round on the screen, a rectangle square to it', () => {
  const b = boxOf(ownPath(ellipse(), 0));
  near((b.w * 16) / 9, b.h, 1e-3);
  assert.equal(ownPath(rect(), 0).v.length, 4);
});

test('a setting changes for all of it, and with a keyframe at the playhead', () => {
  let m = setMask(rect(), 'feather', 40, 1);
  assert.equal(m.feather, 40);
  m = toggleMaskKey(m, 'feather', 1);
  m = setMask(m, 'feather', 100, 3);
  assert.equal(maskKeys(m, 'feather').length, 2);
  near(maskValue(m, 'feather', 2), 70);
  m = setMask(m, 'feather', 20, 3.01);
  assert.equal(maskKeys(m, 'feather').length, 2, 'the one there is changed');
  m = toggleMaskKey(toggleMaskKey(m, 'feather', 3), 'feather', 1);
  assert.equal(m.feather, 40, 'the last one gone, it stays as it was there');
});

test('a path moves from one keyframe to the next, and a point more is in all of them', () => {
  let m = toggleMaskKey(rect(), 'path', 0);
  m = setMask(m, 'path', boxTo(ownPath(m, 0), { x: 0.9 }), 2);
  near(boxOf(ownPath(m, 1)).x, 0.7);
  assert.ok(masksMove([m]));
  const more = addPoint(m, 1, 0.5);
  assert.deepEqual(maskKeys(more, 'path').map((k) => (k.v as PathData).v.length), [5, 5]);
  near(boxOf(ownPath(more, 1)).x, 0.7);
  const less = removePoints(more, new Set([2]), 0)!;
  assert.equal(ownPath(less, 1).v.length, 4);
  assert.equal(removePoints(m, new Set([0, 1]), 0), null, 'never fewer than three');
});

test('a point put on a curve leaves its shape as it was', () => {
  const m = ellipse();
  const { seg, u, off } = nearestOn(ownPath(m, 0), 0.62, 0.3, 16 / 9);
  assert.ok(off < 0.1);
  const more = ownPath(addPoint(m, seg, u), 0);
  assert.equal(more.v.length, 5);
  assert.ok(apart(more, ownPath(m, 0)) < 2e-3);
});

test('a corner becomes a curve and back; turned a full round it is the same', () => {
  const p = ownPath(rect(), 0);
  const bent = roundPoint(p, 1);
  assert.ok(Math.hypot(...bent.o[1]) > 0.01);
  assert.deepEqual(roundPoint(bent, 1).o[1], [0, 0]);
  const back = turnPath(turnPath(p, 130, 1.5), -130, 1.5);
  back.v.forEach(([x, y], k) => (near(x, p.v[k][0]), near(y, p.v[k][1])));
});

const follow = makeFollow(Array.from({ length: 49 }, (_, n) => ({ x: 0.3 + n * 0.01, y: 0.5, s: 1 + n / 48, r: 0 })), { fps: 24, from: 0, ref: 0, aspect: 16 / 9, box: { w: 0.1, h: 0.1 } })!;

test('stuck to a thing it goes and grows with it; changed there it is kept so; let go it stays', () => {
  const m = stickMask(rect(), follow, 1);
  const was = boxOf(ownPath(rect(), 0));
  const at1 = boxOf(seenPath(m, 1));
  near(at1.x, was.x);
  near(at1.w, was.w);
  const at2 = boxOf(seenPath(m, 2));
  near(at2.w, (was.w * 2) / 1.5, 1e-3);
  const wanted = boxTo(seenPath(m, 2), { x: 0.4, w: 0.2 });
  const changed = setMask(m, 'path', keptPath(m, 2, wanted), 2);
  near(boxOf(seenPath(changed, 2)).x, 0.4, 1e-3);
  near(boxOf(seenPath(changed, 2)).w, 0.2, 1e-3);
  const free = stickMask(changed, undefined, 2);
  assert.equal(free.follow, undefined);
  near(boxOf(ownPath(free, 0)).x, 0.4, 1e-3);
});

test('saved and read back they are the same; broken ones are left out, and simple ones are read', () => {
  const list = [{ ...setMask(toggleMaskKey(rect(), 'path', 0), 'opacity', 50, 0), inverted: true }, stickMask(ellipse(), follow, 0)];
  const read = cleanMasks(JSON.parse(JSON.stringify(list)))!;
  assert.deepEqual(JSON.parse(JSON.stringify(read)), JSON.parse(JSON.stringify(list)));
  assert.equal(cleanMasks(read), read, 'the same list stays the same list');
  assert.equal(cleanMasks([null, { path: { v: [[0, 0]] } }, { path: { v: [[0, 'x'], [1, 1], [0, 1]] } }]), undefined);
  const simple = cleanMasks([{ shape: 'ellipse', x: 0.3, y: 0.4, w: 0.2, h: 0.3, feather: 9999 }, { points: [[0, 0], [1, 0], [0.5, 1]], mode: 'subtract' }])!;
  near(boxOf(ownPath(simple[0], 0)).w, 0.2, 2e-3);
  assert.equal(simple[0].feather, 600);
  assert.equal(ownPath(simple[1], 0).v.length, 3);
  assert.equal(masksOn([{ ...rect(), mode: 'none' }]), false);
  assert.ok(JSON.stringify(maskSaid(read[1])).length < 400, 'said without its long path');
});

test('an old mask opened as one of these has its middle and about its size', () => {
  const m = fromOldMask({ shape: 'ellipse', x: 0.4, y: 0.6, w: 0.5, h: 0.6, feather: 0.2, invert: true }, 16 / 9);
  const b = boxOf(ownPath(m, 0));
  near(b.x, 0.4, 1e-3);
  assert.ok(b.w > 0.4 && b.w < 0.5 && m.inverted && Number(m.feather) > 10);
});

const file = (name: string) => new File(['x'], name, { type: 'video/mp4', lastModified: 1 });
const clip = (more: Partial<VideoInsert> = {}): VideoInsert => ({ id: 'c', file: file('a.mp4'), start: 10, duration: 20, from: 4, length: 6, speed: 2, masks: [setMask(toggleMaskKey(rect(), 'path', 2), 'path', boxTo(ownPath(rect(), 0), { x: 0.9 }), 8)], ...more });
/** Where the first mask is at a time of the timeline. */
const seenAt = (c: VideoInsert, t: number) => {
  const layer = insertLayers([c], 100)[0];
  return boxOf(seenPath(layer.masks![0], layer.masksFrom! + t - layer.start)).x;
};

test('on the timeline its keyframes stay on the same frames: moved, cut in two, replaced, rendered', () => {
  const c = clip();
  assert.equal(keyBase(c), 8);
  near(seenAt(c, 13), 0.7);
  near(seenAt({ ...c, start: 30 }, 33), 0.7);
  const [left, right] = splitVideoInsert(c, 12, 100, 'd')!;
  near(seenAt(left, 11.5), seenAt(c, 11.5));
  near(seenAt(right, 13), 0.7);
  near(seenAt(keepKeysInPlace(c, { ...c, from: 0, speed: 1 }), 13), 0.7);
  assert.equal(shiftMasks(c.masks, 0), c.masks);
  const heavy = clip({ stabilise: true });
  const played = asRendered({ ...heavy, rendered: { file: file('r.mp4'), duration: 8, from: 2, key: renderKey(heavy) } });
  assert.equal(played.file.name, 'r.mp4');
  near(seenAt(played, 13), 0.7);
});

test('effects on a masked clip stay live with it: its masks come before them', () => {
  const c = clip({ stabilise: true, effects: [{ type: 'glow' }] });
  const played = asRendered({ ...c, rendered: { file: file('r.mp4'), duration: 8, from: 2, key: renderKey(c) } });
  assert.deepEqual([played.file.name, played.effects?.[0].type], ['r.mp4', 'glow']);
});

test('an AI app puts masks on by simple shapes, changes one by its id, and is told of them in short', () => {
  const plain = clip({ masks: undefined });
  const set = (c: VideoInsert, masks: unknown) => changeClip([c], { op: 'set', clipId: 'c', masks }, 100, null, () => 'n').clips[0];
  const one = set(plain, [{ id: 'hole', shape: 'ellipse', x: 0.3, y: 0.4, w: 0.2, h: 0.3, feather: 40 }, { points: [[0, 0], [1, 0], [0.5, 1]], mode: 'subtract' }]);
  assert.equal(one.masks!.length, 2);
  const [stuck] = [stickMask(one.masks![0], follow, 2)];
  const changed = set({ ...one, masks: [stuck, one.masks![1]] }, [{ id: 'hole', opacity: 50 }]);
  assert.equal(changed.masks!.length, 1);
  assert.deepEqual([changed.masks![0].feather, changed.masks![0].opacity, Boolean(changed.masks![0].follow)], [40, 50, true]);
  assert.ok(JSON.stringify(clipsState({ videoInserts: [changed] } as never, 100).clips[0]).length < 900, 'no long paths');
  assert.throws(() => set(plain, [{ mode: 'add' }]), /needs a shape/);
  assert.equal(set(changed, null).masks, undefined);
});
