import assert from 'node:assert/strict';
import test from 'node:test';
import {
  STILL, SceneMove, after, back, boxAround, fromPlateInto, larger, makePlate, moved, outside, plateFits, plateSpan, putIn, ringOf, squareRound, unknownIn, wider,
  type Hole, type Move, type Sample,
} from './erase.ts';
import { grayOf } from './spotTrack.ts';

const W = 320;
const H = 180;
/** A scene without end, with detail at every size: its colour at a place. */
const scene = (x: number, y: number): [number, number, number] => {
  const v = 60 * Math.sin(x / 7.3 + 1.7 * Math.sin(y / 23)) + 40 * Math.sin(y / 5.9 + x / 31) + 25 * Math.sin((x * 1.3 - y) / 3.7);
  return [128 + v * 0.7, 120 + v * 0.6 + 12 * Math.sin(x / 60), 110 + v * 0.4];
};
const near = (a: number, b: number, by: number, say = '') => assert.ok(Math.abs(a - b) <= by, `${say} ${a} is not ${b} ± ${by}`);

/** A frame: the scene as it is from there (`cam` from the scene to the frame), `light` brighter, with a plain thing over it. */
const frame = (cam: Move, hole: Hole | null, light = 0) => {
  const data = new Uint8ClampedArray(W * H * 4);
  const inv = back(cam);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const c = hole && outside(hole, x, y) <= 0 ? [230, 20, 30] : scene(...moved(inv, x, y)).map((v) => v + light);
      data.set([c[0], c[1], c[2], 255], (y * W + x) * 4);
    }
  return data;
};
const box = (x: number, y: number, w = 44, h = 30, r = 0): Hole => ({ x, y, w, h, r });
/** How far `data` is from the scene where the hole was, on average. */
const wrong = (data: Uint8ClampedArray, cam: Move, hole: Hole, light = 0) => {
  const inv = back(cam);
  let [e, n] = [0, 0];
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (outside(hole, x, y) > 0) continue;
      const c = scene(...moved(inv, x, y));
      for (let k = 0; k < 3; k++) e += Math.abs(data[(y * W + x) * 4 + k] - Math.min(255, Math.max(0, c[k] + light)));
      n += 3;
    }
  return e / n;
};
const lean = (scale: number, turn: number, x: number, y: number): Move => [scale * Math.cos(turn), -scale * Math.sin(turn), x, scale * Math.sin(turn), scale * Math.cos(turn), y];

test('moves go one after the other, back, and to a larger picture', () => {
  const m = lean(1.1, 0.05, 12, -7);
  const [x, y] = moved(after(back(m), m), 33, 44);
  near(x, 33, 1e-9);
  near(y, 44, 1e-9);
  // The middle of a pixel stays the middle of the same place in a picture three times as large.
  const [a, b] = moved(m, 10, 20);
  const [u, v] = moved(larger(m, 3), 10 * 3 + 1, 20 * 3 + 1);
  near(u, a * 3 + 1, 1e-9);
  near(v, b * 3 + 1, 1e-9);
});

test('a hole knows its edge, turned too', () => {
  const hole = box(50, 50, 40, 20, Math.PI / 2);
  near(outside(hole, 50, 69), -1, 1e-9);
  near(outside(hole, 63, 50), 3, 1e-9);
  const { x0, y0 } = boxAround(hole);
  near(x0, 40, 1e-9);
  near(y0, 30, 1e-9);
});

test('how the scene goes by is followed past a thing in front of it, and does not run off', () => {
  const walker = new SceneMove();
  const cam = (n: number) => lean(1 + n * 0.002, n * 0.0015, -n * 3.1, n * 0.6);
  for (let n = 0; n < 60; n++) {
    // The thing stays in the middle of the picture while the scene goes by.
    const hole = box(160, 90);
    const m = walker.next(grayOf(frame(cam(n), hole), W, H), hole);
    assert.ok(m, `lost at ${n}`);
    const [x, y] = moved(m!, 160, 60);
    const [u, v] = moved(after(cam(n), back(cam(0))), 160, 60);
    assert.ok(Math.hypot(x - u, y - v) < 0.7, `frame ${n}: ${Math.hypot(x - u, y - v).toFixed(2)} off`);
  }
  // Another shot altogether: said to be lost, not guessed.
  const other = frame(STILL, null).map((v, i) => (i % 4 === 3 ? 255 : 255 - v));
  const turned = new Uint8ClampedArray(other.length);
  for (let i = 0; i < W * H; i++) turned.set(other.subarray((W * H - 1 - i) * 4, (W * H - i) * 4), i * 4);
  assert.equal(walker.next(grayOf(turned, W, H), box(160, 90)), null);
});

const shot = (holes: Hole[], cams: Move[], light: (n: number) => number = () => 0) => holes.map((hole, n): Sample => ({ data: frame(cams[n], hole, light(n)), w: W, h: H, move: cams[n], hole: wider(hole, 1) }));

test('what a thing hides is put together from the frames that show it, in each frame’s own light', async () => {
  const holes = Array.from({ length: 9 }, (_, n) => box(50 + n * 26, 90 + 3 * n));
  const cams = holes.map(() => STILL);
  const samples = shot(holes, cams, (n) => (n === 4 ? 14 : 0));
  const frames = samples.map(({ move, hole }) => ({ move, hole }));
  const span = plateSpan(frames, 30)!;
  const plate = await makePlate(span, samples);
  assert.equal(unknownIn(plate, frames), null);
  for (const n of [0, 4, 8]) {
    const { data } = samples[n];
    const light = n === 4 ? 14 : 0;
    assert.ok(wrong(data, STILL, holes[n], light) > 60);
    const ring = ringOf(plate, STILL, holes[n], data, W, H);
    assert.ok(plateFits(ring), `off ${ring.off}`);
    if (n === 4) near(ring.at[10].by[0], 14, 1.5, 'light');
    fromPlateInto(plate, STILL, holes[n], data, W, H, ring);
    assert.ok(wrong(data, STILL, holes[n], light) < 2, `frame ${n}: ${wrong(data, STILL, holes[n], light).toFixed(2)}`);
  }
});

test('what no frame shows is said to be unknown, and nothing else is', async () => {
  // A thing that stands in the scene, the camera going by.
  const cams = Array.from({ length: 8 }, (_, n) => lean(1, 0, -n * 9, 0));
  const holes = cams.map((c) => box(moved(c, 200, 90)[0], 90));
  const samples = shot(holes, cams);
  const frames = samples.map(({ move, hole }) => ({ move, hole: wider(hole, 2) }));
  const plate = await makePlate(plateSpan(frames, 40)!, samples);
  const gap = unknownIn(plate, frames)!;
  near(gap.x + plate.x + gap.w / 2, 200, 1.5);
  assert.ok(gap.w >= 44 && gap.w <= 58, `${gap.w} wide`);
  // The AI is shown it with as much again round it.
  const square = squareRound(gap, plate.w, plate.h);
  assert.ok(square.side >= 2 * Math.max(gap.w, gap.h));
});

test('a plate that is not what is behind the thing is not used', async () => {
  const holes = [box(60, 90), box(160, 90), box(260, 90)];
  const samples = shot(holes, holes.map(() => STILL));
  const plate = await makePlate(plateSpan(samples, 40)!, samples);
  // The scene itself is another in this frame.
  const moving = frame(lean(1, 0.4, 37, 11), holes[1]);
  assert.equal(plateFits(ringOf(plate, STILL, holes[1], moving, W, H)), false);
});

test('only the hole and its soft edge are touched', () => {
  const data = frame(STILL, null);
  const was = data.slice();
  const hole = box(100, 60, 30, 20);
  putIn(data, W, H, hole, [], (_x, _y, out) => {
    out[0] = out[1] = out[2] = 0;
    return true;
  });
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      if (outside(hole, x, y) >= 5) assert.deepEqual([...data.subarray(i, i + 4)], [...was.subarray(i, i + 4)]);
      if (outside(hole, x, y) < -1) assert.equal(data[i], 0);
    }
});
