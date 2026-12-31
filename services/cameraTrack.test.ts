import test from 'node:test';
import assert from 'node:assert/strict';
import { CornerTracks, cameraOf, sheetIn, sheetSeen } from './cameraTrack.ts';
import type { Solved } from './cameraSolve.ts';
import type { Gray } from './spotTrack.ts';

/*
 * A small world drawn as a camera sees it: a floor, a wall at the back and one
 * at the right, all with blotches on them, so that what the tracker is given
 * is a picture and not a list of corners.
 */
const [W, H] = [480, 270];
const F = 0.8;
const hash = (a: number, b: number, c: number) => {
  let h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(c, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const smooth = (t: number) => t * t * (3 - 2 * t);
const blotch = (x: number, y: number, k: number) => {
  let sum = 0;
  for (const [scale, much] of [[1.3, 0.5], [3.1, 0.35], [7.3, 0.25]]) {
    const [u, v] = [x * scale, y * scale];
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const [a, b] = [smooth(u - i), smooth(v - j)];
    sum += much * ((hash(i, j, k) * (1 - a) + hash(i + 1, j, k) * a) * (1 - b) + (hash(i, j + 1, k) * (1 - a) + hash(i + 1, j + 1, k) * a) * b);
  }
  return sum;
};
type Cam = { at: number[]; yaw: number; pitch: number };
const toWorld = (c: Cam, x: number, y: number, z: number) => {
  const [cp, sp, cy, sy] = [Math.cos(c.pitch), Math.sin(c.pitch), Math.cos(c.yaw), Math.sin(c.yaw)];
  const [y1, z1] = [y * cp + z * sp, -y * sp + z * cp];
  return [x * cy + z1 * sy, y1, -x * sy + z1 * cy];
};
/** Where a place of the world is in the picture, pixels. */
const seen = (c: Cam, p: number[]) => {
  const d = p.map((v, i) => v - c.at[i]);
  const ax = toWorld(c, 1, 0, 0);
  const ay = toWorld(c, 0, 1, 0);
  const az = toWorld(c, 0, 0, 1);
  const by = (a: number[]) => a[0] * d[0] + a[1] * d[1] + a[2] * d[2];
  const z = by(az);
  return [W / 2 + (F * W * by(ax)) / z, H / 2 + (F * W * by(ay)) / z];
};
const draw = (c: Cam): Gray => {
  const px = new Float32Array(W * H);
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const d = toWorld(c, (i + 0.5 - W / 2) / (F * W), (j + 0.5 - H / 2) / (F * W), 1);
      let t = Infinity;
      let v = 0.5;
      const hit = (s: number, shade: () => number) => {
        if (s > 0.01 && s < t) {
          t = s;
          v = shade();
        }
      };
      hit((1.2 - c.at[1]) / d[1], () => blotch(c.at[0] + d[0] * ((1.2 - c.at[1]) / d[1]), c.at[2] + d[2] * ((1.2 - c.at[1]) / d[1]), 1));
      hit((9 - c.at[2]) / d[2], () => blotch(c.at[0] + d[0] * ((9 - c.at[2]) / d[2]), c.at[1] + d[1] * ((9 - c.at[2]) / d[2]), 2));
      hit((3 - c.at[0]) / d[0], () => blotch(c.at[2] + d[2] * ((3 - c.at[0]) / d[0]), c.at[1] + d[1] * ((3 - c.at[0]) / d[0]), 3));
      px[j * W + i] = v + (hash(i, j, Math.round(c.at[0] * 1e4)) - 0.5) * 0.02;
    }
  return { w: W, h: H, px };
};
const N = 48;
const REF = 16;
const path = (n: number): Cam => ({ at: [-0.9 + (n / N) * 1.8 + 0.01 * Math.sin(n), 0.02 * Math.sin(n * 1.7), (n / N) * 1.1], yaw: -0.05 + 0.1 * (n / N) + 0.004 * Math.sin(n * 0.9), pitch: 0.12 + 0.004 * Math.cos(n * 1.3) });
let kept: Promise<Solved> | null = null;
const shot = () =>
  (kept ??= (async () => {
    const tracks = new CornerTracks(W, H);
    for (let n = 0; n < N; n++) tracks.next(draw(path(n)));
    const solved = await cameraOf(tracks, N, REF);
    assert.ok(!('why' in solved), 'why' in solved ? solved.why : '');
    return solved as Solved;
  })());
const ASPECT = W / H;

test('a text put on the floor lies there and stays on it as the camera goes by', async () => {
  const solved = await shot();
  assert.equal(solved.cameras.filter(Boolean).length, N);
  // A place on the floor, five away.
  const spot = [0.4, 1.2, 5];
  const at = seen(path(REF), spot);
  const box = { x: at[0] / W, y: at[1] / H, w: 0.22, h: 0.14 };
  const put = sheetIn(solved, box, ASPECT, 'lie')!;
  assert.equal(put.way, 'lie');
  const found = sheetSeen(solved, put.sheet, ASPECT);
  let worst = 0;
  found.forEach((p, n) => {
    const real = seen(path(n), spot);
    if (real[0] < 0 || real[0] > W || real[1] > H) return;
    worst = Math.max(worst, Math.hypot(p!.x * W - real[0], p!.y * H - real[1]));
  });
  assert.ok(worst < 1.2, `${worst.toFixed(2)} px of ${W}`);
  // As the floor lies: what is farther up the sheet is farther off, so its upper edge is the shorter.
  const q = found[REF]!.quad!;
  const wide = (a: number, b: number) => Math.hypot((q[a * 2] - q[b * 2]) * W, (q[a * 2 + 1] - q[b * 2 + 1]) * H);
  assert.ok(wide(0, 1) < wide(3, 2) * 0.98, `${wide(0, 1).toFixed(1)} against ${wide(3, 2).toFixed(1)}`);
  // And flatter than it was drawn.
  assert.ok(Math.abs(q[5] - q[3]) < box.h * 0.75);
});

test('a text that stands is just as it was drawn on its frame, and at its place on the others', async () => {
  const solved = await shot();
  // Before the back wall, where there is nothing itself: at the depth of what is behind it.
  const at = seen(path(REF), [-1, -0.6, 9]);
  const box = { x: at[0] / W, y: at[1] / H, w: 0.2, h: 0.12 };
  const put = sheetIn(solved, box, ASPECT, 'stand')!;
  const found = sheetSeen(solved, put.sheet, ASPECT);
  const q = found[REF]!.quad!;
  [box.x - box.w / 2, box.y - box.h / 2, box.x + box.w / 2, box.y - box.h / 2, box.x + box.w / 2, box.y + box.h / 2, box.x - box.w / 2, box.y + box.h / 2].forEach((v, i) => assert.ok(Math.abs(q[i] - v) < 1e-6));
  assert.ok(Math.abs(found[REF]!.s - 1) < 1e-9);
  let worst = 0;
  found.forEach((p, n) => {
    const real = seen(path(n), [-1, -0.6, 9]);
    worst = Math.max(worst, Math.hypot(p!.x * W - real[0], p!.y * H - real[1]));
  });
  assert.ok(worst < 1.6, `${worst.toFixed(2)} px of ${W}`);
  // The camera went nearer: it grew.
  assert.ok(found[N - 1]!.s > 1.05);
});

test('a plain picture says so', async () => {
  const tracks = new CornerTracks(W, H);
  const plain: Gray = { w: W, h: H, px: new Float32Array(W * H).fill(0.5) };
  for (let n = 0; n < 12; n++) tracks.next(plain);
  const none = await cameraOf(tracks, 12, 3);
  assert.ok('why' in none && /too little detail/.test(none.why));
});
