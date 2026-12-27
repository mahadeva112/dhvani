import test from 'node:test';
import assert from 'node:assert/strict';
import { isFlat, setSheetCorner, sheetAt, followCovers, followFrameAt, followPoint, followShows, laterFollow, makeFollow, normalizeFollow, unfollowPoint, type Follow, type Found } from './follow.ts';
import { onPlane, planeBetween } from './plane.ts';
import { newMask, seenPath, setMask, keptPath, stickMask } from './clipMasks.ts';
import { clipKeysOn, windowPointsOn } from './followKeys.ts';
import { cleanKeys, transformAt } from './videoEdit.ts';
import { layClip, layV1, onFrame, onPicture } from './followPlace.ts';
import { DEFAULT_FRAME } from './videoFrame.ts';
import { newTextItem, normalizeTextItems, textFrameKey, textFrom, textPlacedAt, textPlaceFor } from './textOverlay.ts';
import { splitText } from './clipEdit.ts';
import { overlayRun } from './videoExportPlan.ts';
import { DEFAULT_CAPTION_STYLE } from './captionStyle.ts';

const near = (a: number, b: number, by = 1e-6) => assert.ok(Math.abs(a - b) < by, `${a} is not ${b}`);
/** A thing going right, growing to twice its size and turning a quarter round over 24 frames. */
const found: Found[] = Array.from({ length: 25 }, (_, n) => ({ x: 0.2 + n * 0.02, y: 0.5, s: 1 + n / 24, r: ((Math.PI / 2) * n) / 24 }));
const about = { fps: 24, from: 0, ref: 0, aspect: 16 / 9, box: { w: 0.1, h: 0.1 } };
const path = (more: Partial<Follow> = {}) => ({ ...makeFollow(found, about)!, ...more });

test('a point goes with the thing: moved, then sized and turned about it', () => {
  const f = path({ turn: true });
  assert.deepEqual(followPoint(f, 0, 0.3, 0.4), { x: 0.3, y: 0.4, scale: 1, turn: 0 });
  const end = followPoint(f, 1.01, 0.2, 0.4);
  // It was a tenth of the height above: twice as far now, and a quarter turn takes up to right.
  near(end.y, 0.5, 1e-4);
  near(end.x, 0.68 + 0.2 / (16 / 9), 1e-4);
  near(end.scale, 2);
  near(end.turn, 90);
  const plain = followPoint(path({ size: false }), 1.01, 0.2, 0.4);
  near(plain.x, 0.68);
  near(plain.y, 0.4);
});

test('and back: the place to give it so that it is seen there', () => {
  const f = path({ turn: true, smooth: 0.4 });
  for (const t of [0, 0.3, 0.77, 5]) {
    const own = unfollowPoint(f, t, 0.61, 0.27);
    const seen = followPoint(f, t, own.x, own.y);
    near(seen.x, 0.61);
    near(seen.y, 0.27);
  }
});

test('it steps with the frames, never between them', () => {
  const f = path();
  assert.equal(followFrameAt(f, 10 / 24), 10);
  assert.equal(followFrameAt(f, 10.9 / 24), 10);
  assert.equal(followPoint(f, 10.1 / 24, 0.2, 0.5).x, followPoint(f, 10.9 / 24, 0.2, 0.5).x);
  assert.equal(followFrameAt(f, -3), 0);
  assert.equal(followFrameAt(f, 99), 24);
});

test('through a stretch it was hidden in it goes straight on, and with hide it is gone there', () => {
  const holes = found.map((p, n) => (n >= 8 && n <= 15 ? null : p));
  const f = makeFollow(holes, about)!;
  assert.deepEqual(f.lost, [[8, 15]]);
  near(f.path[12 * 4], 0.2 + 12 * 0.02, 1e-4);
  assert.equal(followShows(f, 12 / 24), 1);
  const hiding = { ...f, hide: true };
  assert.equal(followShows(hiding, 12 / 24), 0);
  assert.equal(followShows(hiding, 2 / 24), 1);
  assert.ok(followShows(hiding, 6.5 / 24) < 1);
  assert.equal(makeFollow([null, found[0], null], about), null);
});

test('evening out takes the shake and leaves the ends', () => {
  const shaky = makeFollow(Array.from({ length: 60 }, (_, n) => ({ x: 0.2 + n * 0.005 + (n % 2 ? 0.004 : -0.004), y: 0.5, s: 1, r: 0 })), about)!;
  const wobble = (f: Follow) => {
    let most = 0;
    for (let n = 11; n < 49; n++) most = Math.max(most, Math.abs(followPoint(f, n / 24, 0.2, 0.5).x - 2 * followPoint(f, (n + 1) / 24, 0.2, 0.5).x + followPoint(f, (n + 2) / 24, 0.2, 0.5).x));
    return most;
  };
  assert.ok(wobble({ ...shaky, smooth: 0.5 }) < wobble(shaky) / 20);
  near(followPoint({ ...shaky, smooth: 0.5 }, 0, shaky.path[0], 0.5).x, shaky.path[0]);
});

test('saved and read back it is the same; a broken one is left out', () => {
  const f = { ...path({ turn: true, smooth: 0.2, hide: true }), lost: [[3, 5]] as [number, number][], view: 'abc' };
  assert.deepEqual(normalizeFollow(JSON.parse(JSON.stringify(f))), f);
  for (const bad of [null, {}, { ...f, path: [1, 2, 3] }, { ...f, path: [0, 0, 0, 0, 0, 0, 0, 0] }, { ...f, fps: 0 }, { ...f, path: f.path.map(() => null) }]) assert.equal(normalizeFollow(bad), undefined);
  assert.equal(followCovers(f, 0, 1), true);
  assert.equal(followCovers(f, 0, 1.2), false);
});

const text = (more = {}) => ({ ...newTextItem(10, 100, 'a'), start: 10, end: 11, x: 0.3, y: 0.4, follow: path(), ...more });

test('a stuck text: placed with the thing, dragged on it, kept through saving', () => {
  const item = text();
  near(textPlacedAt(item, 10.5).x, 0.2 + 12 * 0.02 + 0.1 * 1.5, 1e-4);
  const at = textPlaceFor(item, 10.5, 0.8, 0.7);
  const moved = textPlacedAt({ ...item, ...at }, 10.5);
  near(moved.x, 0.8);
  near(moved.y, 0.7);
  assert.deepEqual(normalizeTextItems([item])[0].follow, item.follow);
  assert.notEqual(textFrameKey(item, 100), textFrameKey(item, 150));
});

test('its start moved, or cut in two, it stays with the thing', () => {
  const item = text();
  const later = textFrom(item, 10.25);
  near(textPlacedAt(later, 10.75).x, textPlacedAt(item, 10.75).x, 1e-5);
  const [a, b] = splitText(item, 10.5, 'b')!;
  near(textPlacedAt(a, 10.4).x, textPlacedAt(item, 10.4).x);
  near(textPlacedAt(b, 10.9).x, textPlacedAt(item, 10.9).x, 1e-5);
  assert.equal(laterFollow(item.follow, 0), item.follow);
});

test('in the MP4 it has a picture for each frame of the video, changed on the frames’ own edges', () => {
  const { entries, frames } = overlayRun([], [], DEFAULT_CAPTION_STYLE, [text({ animIn: 'none', animOut: 'none', loop: 'none' })], { start: 9.5, end: 11.5 });
  assert.equal(frames.length, 25);
  const shown = entries.filter((e) => e.frame > 0);
  assert.equal(shown.length, 24);
  assert.ok(shown.every((e) => Math.abs(e.duration - 1 / 24) < 1e-5));
});

test('a point of V1 in the frame, and back, through a 9:16 window, a zoom and a turn', () => {
  const video = { width: 1920, height: 1080 };
  const plain = layV1(video, DEFAULT_FRAME, { zoom: 1, x: 0, y: 0, rotation: 0 }, 0);
  near(onFrame(plain, 16 / 9, 0.25, 0.75).x, 0.25);
  near(onFrame(plain, 16 / 9, 0.25, 0.75).y, 0.75);
  const lay = layV1(video, { ...DEFAULT_FRAME, ratio: '9:16', x: 0.3, y: 0.5, keys: [] }, { zoom: 1.5, x: 0.1, y: -0.05, rotation: 20 }, 0);
  const aspect = 608 / 1080;
  // The window's own middle is the frame's middle, moved.
  const middle = onPicture(lay, aspect, 0.6, 0.45);
  near(middle.x, 0.3, 2e-3);
  near(middle.y, 0.5, 2e-3);
  const p = onFrame(lay, aspect, 0.4, 0.6);
  const home = onPicture(lay, aspect, p.x, p.y);
  near(home.x, 0.4);
  near(home.y, 0.6);
});

test('a clip fitted in the frame: a tall one stands in the middle', () => {
  const lay = layClip({ width: 1080, height: 1920 }, 16 / 9, { zoom: 1, x: 0, y: 0, rotation: 0 });
  near(lay.h, 1);
  near(onFrame(lay, 16 / 9, 0, 0).x, 0.5 - (9 / 16) / 2 / (16 / 9));
  near(onFrame(lay, 16 / 9, 0, 0).y, 0);
});

test('a clip’s keyframes keep it on the thing, with fewer of them than frames', () => {
  const long = makeFollow(Array.from({ length: 600 }, (_, n) => ({ x: 0.5 + Math.sin(n / 30) * 0.3, y: 0.5 + Math.cos(n / 47) * 0.2, s: 1 + n / 900, r: Math.sin(n / 80) * 0.3 })), about)!;
  const now = { zoom: 0.4, x: 0.05, y: 0.1, rotation: 0 };
  const f = { ...long, turn: true };
  const keys = cleanKeys(clipKeysOn(f, now, 3))!;
  assert.ok(Object.values(keys).every((l) => l!.length <= 190) && keys.x!.length > 5);
  for (let n = 0; n < 600; n += 7) {
    const at = transformAt(now, keys, 3 + n / 24);
    const want = followPoint(f, (n + 0.4) / 24, 0.55, 0.6);
    near(at.x, want.x - 0.5, 0.002);
    near(at.y, want.y - 0.5, 0.002);
    near(at.zoom, 0.4 * want.scale, 0.005);
    near(at.rotation, want.turn, 0.2);
  }
  assert.equal(clipKeysOn(long, now, 0).rotation, undefined);
});

test('a colour window goes with the thing in at most 32 points', () => {
  const points = windowPointsOn(makeFollow(Array.from({ length: 240 }, (_, n) => ({ x: 0.5 + Math.sin(n / 30) * 0.3, y: 0.5, s: 1, r: 0 })), about)!, { x: 0.5, y: 0.4 });
  assert.ok(points.length <= 32 && points.length > 6);
  assert.equal(points[0].t, 0);
  near(points[0].x, 0.5, 1e-3);
  near(Math.max(...points.map((p) => p.x)), 0.8, 0.01);
});

/** A sign seen from the front at first, then turning away: its corners in shares of a 16:9 picture. */
const sign = (n: number) => {
  const yaw = (n / 24) * 0.8;
  return [[-0.2, -0.15], [0.2, -0.15], [0.2, 0.15], [-0.2, 0.15]].flatMap(([u, v]) => {
    const d = 1 + u * Math.sin(yaw) * 1.5;
    return [(0.8 + n * 0.005 + (u * Math.cos(yaw)) / d) / (16 / 9), 0.5 + v / d];
  });
};
const flatOn = (more: Partial<Follow> = {}) => ({ ...makeFollow(found.map((p, n) => p && { ...p, quad: sign(n) }), about)!, flat: true, ...more }) as Follow & { quad: number[] };

test('flat on a sign: a point on it goes where the sign’s own does, and back', () => {
  const f = flatOn();
  assert.ok(isFlat(f) && !isFlat({ ...f, flat: undefined }));
  const at0 = followPoint(f, 0, 0.5, 0.45);
  near(at0.x, 0.5);
  near(at0.scale, 1, 1e-4);
  const even = (q: number[]) => q.map((v, k) => (k % 2 ? v : v * (16 / 9)));
  const [x, y] = onPlane(planeBetween(even(sign(0)), even(sign(20)))!, 0.5 * (16 / 9), 0.45);
  const at20 = followPoint(f, 20.2 / 24, 0.5, 0.45);
  near(at20.x, x / (16 / 9), 1e-4);
  near(at20.y, y, 1e-4);
  const back = unfollowPoint(f, 20.2 / 24, at20.x, at20.y);
  near(back.x, 0.5, 1e-6);
  near(back.y, 0.45, 1e-6);
  assert.deepEqual(normalizeFollow(JSON.parse(JSON.stringify(f))), f);
  assert.equal(normalizeFollow({ ...f, quad: [1, 2] })?.flat, undefined);
});

test('a corner dragged at any moment stays on the thing, and the text leans with the corners', () => {
  const f = flatOn();
  const t = 12.2 / 24;
  const q = sheetAt(f, t);
  const set = setSheetCorner(f, t, 1, q[2] + 0.03, q[3] + 0.05)! as Follow & { quad: number[] };
  near(sheetAt(set, t)[2], q[2] + 0.03, 1e-4);
  near(sheetAt(set, t)[3], q[3] + 0.05, 1e-4);
  near(sheetAt(set, t)[0], q[0], 1e-4);
  // The middle of the picked corners stays the middle; a text there is leant about it.
  assert.ok(followPoint(set, 0, 0.5, 0.4).y !== 0.4);
  assert.equal(setSheetCorner(f, t, 1, q[6], q[7] + 0.2), null, 'a folded sheet is refused');
});

test('a mask flat on a screen keeps to its sides as it turns, and is changed there as it is seen', () => {
  const m = { ...stickMask({ ...newMask('rect', 16 / 9, 0), path: { v: [0, 1, 2, 3].map((k) => [sign(0)[k * 2], sign(0)[k * 2 + 1]] as [number, number]), i: [], o: [], c: true } }, undefined, 0), follow: flatOn() };
  const zero = m.path as { v: [number, number][] };
  const full = { ...m, path: { v: zero.v, i: zero.v.map((): [number, number] => [0, 0]), o: zero.v.map((): [number, number] => [0, 0]), c: true } };
  const seen = seenPath(full, 18.2 / 24);
  seen.v.forEach(([x, y], k) => (near(x, sign(18)[k * 2], 1e-3), near(y, sign(18)[k * 2 + 1], 1e-3)));
  const moved = { ...seen, v: seen.v.map(([x, y]): [number, number] => [x + 0.05, y]) };
  const kept = setMask(full, 'path', keptPath(full, 18.2 / 24, moved), 18.2 / 24);
  near(seenPath(kept, 18.2 / 24).v[2][0], moved.v[2][0], 1e-3);
});
