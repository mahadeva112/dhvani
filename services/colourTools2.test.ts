import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanHues, hueCorners, huePixel, NO_HUES } from './hueCurves.ts';
import { autoBalance, matchFrames } from './colourMatch.ts';
import { curveFn, lookPixel } from './colourTools.ts';
import { isMaskedWindow, lookMath, NEUTRAL_GRADE, normalizeGrade, normalizeLooks } from './videoLooks.ts';
import { windowMask } from '../server/lib/clipFx.js';

const near = (a: number[], b: number[], by = 0.002) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) <= by, `${a} against ${b}`));

test('hue curves with nothing set change no colour, and never a grey', () => {
  const none = hueCorners(NO_HUES);
  const strong = hueCorners({ sat: [1, -1, 0.5, 1, -1, 1], hue: [1, -1, 1, 0, 0, 0], light: [1, 1, -1, 0, 0, 1] });
  for (const p of [[0.2, 0.7, 0.4], [0.9, 0.1, 0.1], [0, 0, 1], [0.6, 0.6, 0.2]] as [number, number, number][]) near(huePixel(none, ...p), p);
  for (const v of [0, 0.3, 1]) near(huePixel(strong, v, v, v), [v, v, v]);
});

test('one colour is changed and the others left', () => {
  const noRed = hueCorners({ ...NO_HUES, sat: [-1, 0, 0, 0, 0, 0] });
  const [r, g, b] = huePixel(noRed, 0.8, 0.2, 0.2);
  assert.ok(Math.abs(r - g) < 0.002 && Math.abs(g - b) < 0.002);
  near(huePixel(noRed, 0.2, 0.8, 0.2), [0.2, 0.8, 0.2]);
  // Half way to its neighbour: half the change.
  near(huePixel(hueCorners({ ...NO_HUES, hue: [1, 0, 0, 0, 0, 0] }), 1, 0, 0), [1, 1, 0]);
  near(huePixel(hueCorners({ ...NO_HUES, hue: [1, 0, 0, 0, 0, 0] }, 0.5), 1, 0, 0), [1, 0.5, 0]);
  assert.equal(cleanHues({ sat: [0, 0, 0, 0, 0, 0] }), undefined);
  assert.equal(cleanHues({ sat: [9] })?.sat[0], 1);
});

test('hue curves run after the look and after its nodes', () => {
  const grade = { ...NEUTRAL_GRADE, hues: { ...NO_HUES, sat: [-1, -1, -1, -1, -1, -1] } };
  const grey = ([r, g, b]: number[]) => Math.max(r, g, b) - Math.min(r, g, b);
  assert.ok(grey(lookPixel(lookMath({ look: 'grade', strength: 1, grade }))(0.8, 0.3, 0.1)) < 0.003);
  assert.ok(grey(lookPixel(lookMath({ look: 'grade', strength: 1, grade, nodes: [{ look: 'warm', strength: 1, hue: 0, range: 180 }] }))(0.8, 0.3, 0.1)) < 0.003);
  assert.deepEqual(normalizeGrade(normalizeGrade(grade)), normalizeGrade(grade));
});

const frame = (f: (i: number) => [number, number, number], n = 2000) => Array.from({ length: n }, (_, i) => [...f(i).map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255)), 255]).flat();

test('Auto balance takes a cast out of greys and leaves a balanced frame alone', () => {
  const ramp = (i: number) => 0.05 + (0.88 * (i % 100)) / 100;
  const cast = autoBalance(frame((i) => [ramp(i) * 1.08, ramp(i), ramp(i) * 0.9]))!;
  assert.ok(cast.temperature < -40, String(cast.temperature));
  const px = lookPixel(lookMath({ look: 'grade', strength: 1, grade: { ...NEUTRAL_GRADE, temperature: cast.temperature, tint: cast.tint } }));
  const [r, g, b] = px(0.54, 0.5, 0.45);
  assert.ok(Math.max(r, g, b) - Math.min(r, g, b) < 0.02, `${[r, g, b]}`);
  const fine = autoBalance(frame((i) => [ramp(i), ramp(i), ramp(i)]))!;
  assert.deepEqual([fine.temperature, fine.tint], [0, 0]);
  assert.equal(autoBalance(frame(() => [0.01, 0.01, 0.01])), null);
});

test('Match a shot moves one frame\'s levels to the other\'s', () => {
  const x = (i: number) => (i % 200) / 199;
  const from = frame((i) => [0.1 + 0.5 * x(i), 0.1 + 0.5 * x(i), 0.1 + 0.5 * x(i)]);
  const to = frame((i) => [0.2 + 0.7 * x(i), 0.15 + 0.6 * x(i), 0.1 + 0.5 * x(i)]);
  const { curves } = matchFrames(from, to);
  near([curveFn(curves!.r)(0.35), curveFn(curves!.g)(0.35), curveFn(curves!.b)(0.35)], [0.55, 0.45, 0.35], 0.02);
  const same = matchFrames(from, from);
  near([curveFn(same.curves!.r)(0.35), same.saturation], [0.35, 1], 0.01);
});

test('a window can be an oval, drawn, soft or turned about; a plain box stays the plain box', () => {
  const at = (m: Uint8Array, x: number, y: number) => m[Math.floor(y * 64) * 64 + Math.floor(x * 64)];
  const oval = windowMask({ shape: 'oval' }, 64);
  assert.deepEqual([at(oval, 0.5, 0.5), at(oval, 0.03, 0.03)], [255, 0]);
  const soft = windowMask({ shape: 'rect', soft: 1 }, 64);
  assert.ok(at(soft, 0.5, 0.5) > 245 && at(soft, 0.25, 0.5) > 110 && at(soft, 0.25, 0.5) < 145);
  const drawn = windowMask({ shape: 'draw', path: [[0, 0], [1, 0], [0, 1]] }, 64);
  assert.deepEqual([at(drawn, 0.2, 0.2), at(drawn, 0.8, 0.8)], [255, 0]);
  const base = { x: 0.5, y: 0.5, w: 0.4, h: 0.4 };
  const look = (window: object) => normalizeLooks([{ id: 'a', look: 'warm', start: 0, end: 2, strength: 1, window }])[0].window!;
  assert.equal(isMaskedWindow(look(base)), false);
  assert.equal(look({ ...base, shape: 'draw', path: [[0, 0]] }).shape, undefined);
  assert.equal(isMaskedWindow(look({ ...base, outside: true })), true);
  assert.equal(look({ ...base, soft: 4 }).soft, 1);
});
