import test from 'node:test';
import assert from 'node:assert/strict';
import { seenFrom, solveCamera, type Camera, type Track } from './cameraSolve.ts';

const random = (seed: number) => () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
const about = (x: number, y: number, z: number): number[] => {
  // Turned about y, then x, then z, small angles in radians.
  const [cx, sx, cy, sy, cz, sz] = [Math.cos(x), Math.sin(x), Math.cos(y), Math.sin(y), Math.cos(z), Math.sin(z)];
  return [cz * cy + sz * sx * sy, sz * cx, -cz * sy + sz * sx * cy, -sz * cy + cz * sx * sy, cz * cx, sz * sy + cz * sx * cy, cx * sy, -sx, cx * cy];
};
/** A camera standing at `at`, turned by `R`. */
const standing = (R: number[], at: number[]): Camera => ({ R, t: [0, 1, 2].map((i) => -(R[i * 3] * at[0] + R[i * 3 + 1] * at[1] + R[i * 3 + 2] * at[2])) });

type Shot = { f: number; path: (s: number) => { at: number[]; turn: [number, number, number] }; world: (r: () => number) => number[]; noise?: number; walkers?: number };
/** Corners as a tracker gives them: seen for a while, a third of a pixel off, some of them on things that move. */
const film = ({ f, path, world, noise = 0.35, walkers = 0 }: Shot, frames: number, seed = 7) => {
  const r = random(seed);
  const gauss = () => (r() + r() + r() + r() - 2) * 1.7;
  const cams = Array.from({ length: frames }, (_, n) => {
    const { at, turn } = path(n / (frames - 1));
    return standing(about(...turn), at);
  });
  const tracks: Track[] = [];
  const inside = (p: [number, number] | null) => p && Math.abs(p[0]) < 0.49 && Math.abs(p[1]) < 0.27;
  for (let k = 0; k < 420; k++) {
    const X = world(r);
    const from = Math.floor(r() * frames * 1.2 - frames * 0.2);
    const until = from + 25 + Math.floor(r() * frames);
    const moves = r() < walkers ? [(r() - 0.5) * 0.02, 0, (r() - 0.5) * 0.02] : [0, 0, 0];
    const xy: number[] = [];
    let first = -1;
    for (let n = Math.max(0, from); n < Math.min(frames, until); n++) {
      const p = seenFrom(f, cams[n], X.map((v, i) => v + moves[i] * n));
      if (!inside(p)) {
        if (first >= 0) break;
        continue;
      }
      if (first < 0) first = n;
      xy.push(p![0] + (gauss() * noise) / 960, p![1] + (gauss() * noise) / 960);
    }
    if (xy.length >= 16) tracks.push({ first, xy });
  }
  return { tracks, cams };
};
/**
 * A sheet put in the scene as the app does: where the true camera of `ref`
 * sees it, at the depth found there; then how far off its corners are in
 * every other frame, in pixels of a 1920 picture.
 */
const wander = async (shot: Shot, frames: number, spot: number[], seed?: number) => {
  const { tracks, cams } = film(shot, frames, seed);
  const ref = Math.floor(frames / 3);
  const solved = await solveCamera(tracks, frames, ref);
  assert.ok(solved, 'it is solved');
  const seen = seenFrom(shot.f, cams[ref], spot)!;
  const trueZ = cams[ref].R[6] * spot[0] + cams[ref].R[7] * spot[1] + cams[ref].R[8] * spot[2] + cams[ref].t[2];
  // The scene's own unit: from the points both know.
  const units = solved!.points.map((p) => p.z).sort((a, b) => a - b)[solved!.points.length >> 1];
  let least = Infinity;
  let worst = 0;
  for (let i = 0; i <= 200; i++) {
    const z = units * 0.2 * 25 ** (i / 200);
    let far = 0;
    cams.forEach((cam, n) => {
      const a = seenFrom(shot.f, cam, spot);
      const b = solved!.cameras[n] && seenFrom(solved!.f, solved!.cameras[n]!, [(seen[0] / solved!.f) * z, (seen[1] / solved!.f) * z, z]);
      if (a && b && Math.abs(a[0]) < 0.5) far = Math.max(far, Math.hypot(a[0] - b[0], a[1] - b[1]) * 1920);
    });
    if (far < least) least = far;
  }
  worst = least;
  return { solved: solved!, worst, trueZ, told: solved!.cameras.filter(Boolean).length };
};
const street = (r: () => number) => {
  const k = r();
  // The ground, a wall at the right, and things standing about.
  return k < 0.4 ? [(r() - 0.5) * 8, 1.4, 2 + r() * 9] : k < 0.7 ? [3 + r() * 0.2, 1.4 - r() * 3, 2 + r() * 9] : [(r() - 0.5) * 7, 1.4 - r() * 2.5, 3 + r() * 9];
};
const shake = (s: number, by = 1): [number, number, number] => [by * 0.01 * Math.sin(s * 31), by * 0.012 * Math.sin(s * 23 + 1), by * 0.006 * Math.sin(s * 40)];

test('a walk down a street: what is put in it stays where it is', async () => {
  const shot: Shot = { f: 0.75, world: street, path: (s) => ({ at: [s * 0.8 + 0.02 * Math.sin(s * 40), 0.02 * Math.sin(s * 55), s * 1.6], turn: shake(s) }) };
  const { worst, solved, told } = await wander(shot, 120, [0.6, 1.4, 5]);
  assert.equal(told, 120);
  assert.equal(solved.still, false);
  assert.ok(worst < 2.5, `${worst.toFixed(2)} px`);
  assert.ok(Math.abs(solved.f / 0.75 - 1) < 0.12, `lens ${solved.f}`);
});

test('a slide past a wall alone, where everything is flat', async () => {
  const shot: Shot = { f: 0.9, world: (r) => [(r() - 0.5) * 9, (r() - 0.5) * 4, 4 + (r() - 0.5) * 0.02], path: (s) => ({ at: [s * 1.2 - 0.6, 0.05 * Math.sin(s * 9), 0], turn: [0.02 * s, 0.15 * s, 0] }) };
  const { worst } = await wander(shot, 90, [0.3, 0.2, 4]);
  assert.ok(worst < 3, `${worst.toFixed(2)} px`);
});

test('a camera on a tripod that only turns', async () => {
  const shot: Shot = { f: 1.2, world: street, path: (s) => ({ at: [0, 0, 0], turn: [0.05 * Math.sin(s * 3), 0.35 * s, 0] }) };
  const { worst, solved } = await wander(shot, 100, [0.4, 0.3, 6]);
  assert.ok(worst < 4, `${worst.toFixed(2)} px`);
  assert.equal(solved.points.length > 20, true);
});

test('people walking through do not carry it off', async () => {
  const shot: Shot = { f: 0.8, world: street, walkers: 0.25, noise: 0.5, path: (s) => ({ at: [s * 1.4 - 0.7, 0.03 * Math.sin(s * 30), s * 0.5], turn: shake(s) }) };
  const { worst } = await wander(shot, 110, [0.2, 1.4, 5], 21);
  assert.ok(worst < 3.5, `${worst.toFixed(2)} px`);
});

test('a hand that only shakes gives enough to stay on', async () => {
  const shot: Shot = { f: 0.75, world: street, path: (s) => ({ at: [0.05 * Math.sin(s * 9), 0.03 * Math.sin(s * 14), 0.03 * Math.sin(s * 6)], turn: shake(s, 2) }) };
  const { worst } = await wander(shot, 90, [0.5, 1, 5], 5);
  assert.ok(worst < 2.5, `${worst.toFixed(2)} px`);
});

test('too little to go by is said, not guessed', async () => {
  assert.equal(await solveCamera([], 50, 10), null);
  const r = random(3);
  // Corners that each wander their own way: no camera sees that.
  const loose: Track[] = Array.from({ length: 60 }, () => {
    let [x, y] = [(r() - 0.5) * 0.8, (r() - 0.5) * 0.4];
    const [dx, dy] = [(r() - 0.5) * 0.02, (r() - 0.5) * 0.02];
    return { first: 0, xy: Array.from({ length: 40 }, () => [(x += dx + (r() - 0.5) * 0.01), (y += dy + (r() - 0.5) * 0.01)]).flat() };
  });
  assert.equal(await solveCamera(loose, 40, 10), null);
});
