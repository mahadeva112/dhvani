import test from 'node:test';
import assert from 'node:assert/strict';
import { corners, fitMost, pyramid, ThingTracker, type Pose, type TrackStep } from './thingTrack.ts';
import { onPlane, planeBack, squareTo } from './plane.ts';
import type { Gray } from './spotTrack.ts';

const W = 480;
const H = 270;

/** Smooth random brightness, the same everywhere for one seed: a picture with detail of every size, as a real one has. */
const texture = (seed: number) => {
  const hash = (x: number, y: number) => {
    let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const smooth = (x: number, y: number) => {
    const [i, j] = [Math.floor(x), Math.floor(y)];
    const [u, v] = [x - i, y - j].map((k) => k * k * (3 - 2 * k));
    return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v;
  };
  return (x: number, y: number) => 0.5 * smooth(x / 23, y / 23) + 0.3 * smooth(x / 9, y / 9) + 0.2 * smooth(x / 4, y / 4);
};
/** A texture worked out once for whole pixels, and read between them. */
const kept = (seed: number, w: number, h: number) => {
  const draw = texture(seed);
  const px = Float32Array.from({ length: w * h }, (_, i) => draw(i % w, Math.floor(i / w)));
  return (x: number, y: number) => {
    const [i, j] = [Math.floor(x), Math.floor(y)];
    const [u, v, k] = [x - i, y - j, j * w + i];
    return (px[k] * (1 - u) + px[k + 1] * u) * (1 - v) + (px[k + w] * (1 - u) + px[k + w + 1] * u) * v;
  };
};
const behind = kept(1, W + 130, H + 1);
const face = kept(2, 140, 130);

interface Shot {
  pose: (n: number) => Pose;
  /** How bright the frame is. */
  light?: (n: number) => number;
  /** Something laid over the thing: its left edge and width. */
  over?: (n: number) => [number, number] | null;
}
/** Frame `n`: a 70 × 50 thing at its pose over a background that slides the other way, with camera grain. */
const shoot = ({ pose, light = () => 1, over = () => null }: Shot, n: number): Gray => {
  const p = pose(n);
  const px = new Float32Array(W * H);
  const cos = Math.cos(p.r) / p.s;
  const sin = Math.sin(p.r) / p.s;
  const cover = over(n);
  let s = n + 1;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const [dx, dy] = [x - p.x, y - p.y];
      const u = dx * cos + dy * sin;
      const v = -dx * sin + dy * cos;
      let b = Math.abs(u) < 35 && Math.abs(v) < 25 ? face(u + 100, v + 100) : behind(x + n * 1.3, y);
      if (cover && x >= cover[0] && x < cover[0] + cover[1]) b = 0.25;
      s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff;
      px[y * W + x] = Math.min(1, b * light(n) + (s / 0x7fffffff - 0.5) * 0.04);
    }
  return { w: W, h: H, px };
};
const follow = (shot: Shot, frames: number): TrackStep[] => {
  const start = shot.pose(0);
  const tracker = new ThingTracker(shoot(shot, 0), { x: start.x, y: start.y, w: 70, h: 50 });
  assert.ok(tracker.holds);
  return Array.from({ length: frames - 1 }, (_, n) => tracker.next(shoot(shot, n + 1)));
};
const off = (step: Pose, want: Pose) => Math.hypot(step.x - want.x, step.y - want.y);

test('a thing that moves, grows and turns is followed to a part of a pixel, without drifting', () => {
  const pose = (n: number): Pose => ({ x: 120 + n * 2.6, y: 130 + Math.sin(n / 9) * 34, s: 1 + n * 0.008, r: Math.sin(n / 20) * 0.45 });
  const steps = follow({ pose }, 80);
  assert.ok(steps.every((s) => !s.lost));
  const errors = steps.map((s, n) => off(s, pose(n + 1)));
  assert.ok(Math.max(...errors) < 0.8, `worst ${Math.max(...errors).toFixed(2)} px`);
  assert.ok(errors.slice(-10).reduce((a, b) => a + b) / 10 < 0.4, 'the end is as near as the start');
  steps.forEach((s, n) => {
    assert.ok(Math.abs(s.s / pose(n + 1).s - 1) < 0.02, `size at ${n + 1}`);
    assert.ok(Math.abs(s.r - pose(n + 1).r) < 0.02, `turn at ${n + 1}`);
  });
});

test('fast moves are followed', () => {
  const pose = (n: number): Pose => ({ x: 240 + Math.sin(n / 4) * 150, y: 135 + Math.cos(n / 5) * 60, s: 1, r: 0 });
  const steps = follow({ pose }, 50);
  const errors = steps.map((s, n) => off(s, pose(n + 1)));
  assert.ok(Math.max(...errors) < 1, `worst ${Math.max(...errors).toFixed(2)} px`);
});

test('light that comes and goes does not move it', () => {
  const pose = (n: number): Pose => ({ x: 160 + n * 2, y: 135, s: 1, r: 0 });
  const steps = follow({ pose, light: (n) => 1 - 0.45 * Math.sin(n / 8) ** 2 }, 50);
  assert.ok(steps.every((s, n) => !s.lost && off(s, pose(n + 1)) < 0.8));
});

test('hidden behind something it is said to be lost, and found again after', () => {
  const pose = (n: number): Pose => ({ x: 100 + n * 3, y: 135, s: 1, r: 0 });
  // A post 110 px wide: the thing is wholly behind it for some frames.
  const steps = follow({ pose, over: () => [200, 110] }, 90);
  const lost = steps.flatMap((s, n) => (s.lost ? [n + 1] : []));
  assert.ok(lost.length > 5, 'lost behind the post');
  assert.ok(lost.every((n) => pose(n).x > 165 && pose(n).x < 345), `lost only there: ${lost}`);
  steps.forEach((s, n) => {
    if (!s.lost && (pose(n + 1).x < 170 || pose(n + 1).x > 350)) assert.ok(off(s, pose(n + 1)) < 1.2, `frame ${n + 1}: ${off(s, pose(n + 1)).toFixed(1)} px`);
  });
  assert.ok(!steps[steps.length - 1].lost);
});

test('gone from the picture it stays lost, on nothing else', () => {
  const pose = (n: number): Pose => ({ x: 380 + n * 6, y: 135, s: 1, r: 0 });
  const steps = follow({ pose }, 45);
  assert.ok(steps.slice(-15).every((s) => s.lost));
});

test('a plain wall holds nothing', () => {
  const flat: Gray = { w: 200, h: 120, px: new Float32Array(200 * 120).fill(0.5) };
  assert.equal(new ThingTracker(flat, { x: 100, y: 60, w: 50, h: 40 }).holds, false);
  assert.equal(corners(flat, { x: 100, y: 60, w: 50, h: 40, r: 0 }).length, 0);
});

test('corners that went another way have no say', () => {
  const pairs = Array.from({ length: 30 }, (_, n) => {
    const from: [number, number] = [(n * 37) % 90, (n * 53) % 70];
    const to: [number, number] = n % 3 === 0 ? [from[0] + 20, from[1] - 9] : [from[0] * 1.1 + 4, from[1] * 1.1 - 2];
    return { from, to };
  });
  const fit = fitMost(pairs, 0.5)!;
  assert.equal(fit.agree, 20);
  assert.ok(Math.abs(fit.move.a - 1.1) < 1e-6 && Math.abs(fit.move.tx - 4) < 1e-6);
});

test('the small copies keep the picture where it is', () => {
  const g = shoot({ pose: () => ({ x: 240, y: 135, s: 1, r: 0 }) }, 0);
  const [, half] = pyramid(g);
  assert.deepEqual([half.w, half.h], [240, 135]);
  // Its middle of brightness, in shares of the frame.
  const middle = (p: Gray) => {
    let [sum, x] = [0, 0];
    p.px.forEach((v, i) => {
      sum += v;
      x += v * (((i % p.w) + 0.5) / p.w);
    });
    return x / sum;
  };
  assert.ok(Math.abs(middle(g) - middle(half)) < 5e-4);
});

/** A 90 × 64 board turned `yaw` and `pitch` away from the camera, its middle at x, y: its four corners. */
const board = (x: number, y: number, yaw: number, pitch: number, s = 1) =>
  [[-45, -32], [45, -32], [45, 32], [-45, 32]].flatMap(([u, v]) => {
    const [a, b] = [u * Math.cos(yaw), v * Math.cos(pitch)];
    const depth = 1 + (u * Math.sin(yaw) + v * Math.sin(pitch)) / 260;
    return [x + (a * s) / depth, y + (b * s) / depth];
  });

test('a board that turns away from the camera: each of its corners is followed', () => {
  const quadAt = (n: number) => board(150 + n * 2.2, 140 + Math.sin(n / 8) * 18, Math.sin(n / 22) * 0.95, Math.sin(n / 30) * 0.5, 1 + n * 0.004);
  const draw = (n: number): Gray => {
    const back = planeBack(squareTo(quadAt(n))!)!;
    const px = new Float32Array(W * H);
    let s = n + 5;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const [u, v] = onPlane(back, x, y);
        s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff;
        px[y * W + x] = (u >= 0 && u <= 1 && v >= 0 && v <= 1 ? face(u * 90 + 10, v * 64 + 20) : behind(x + n * 0.8, y)) + (s / 0x7fffffff - 0.5) * 0.03;
      }
    return { w: W, h: H, px };
  };
  const tracker = new ThingTracker(draw(0), { x: 150, y: 140, w: 90, h: 64 }, true);
  const errors: number[] = [];
  for (let n = 1; n < 56; n++) {
    const step = tracker.next(draw(n));
    assert.ok(!step.lost && step.quad, `frame ${n}`);
    const want = quadAt(n);
    errors.push(Math.max(...[0, 1, 2, 3].map((k) => Math.hypot(step.quad![k * 2] - want[k * 2], step.quad![k * 2 + 1] - want[k * 2 + 1]))));
  }
  const mean = errors.reduce((a, b) => a + b) / errors.length;
  assert.ok(mean < 0.6 && Math.max(...errors) < 2, `corners off by ${mean.toFixed(2)} on average, ${Math.max(...errors).toFixed(2)} at worst`);
});
