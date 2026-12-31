import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanMix, cleanWarp, fromNet, KNOTS, knotId, knotNear, MIDDLE, PLAIN_MIX, pullColour, pullKnot, restOf, runMix, runWarp, toNet, warpChanged, type ColourWarp } from './colourWarp.ts';
import { gridOf, needsTable } from './gradeBake.ts';
import { compileGraph, graphOf, oneTable } from './colourGraph.ts';
import { looksForExport, NEUTRAL_GRADE, normalizeGrade, type VideoLook } from './videoLooks.ts';

const run = (warp: ColourWarp, ...rgb: number[]) => {
  const buf = Float32Array.from(rgb);
  runWarp(warp, buf);
  return [...buf];
};
const near = (a: readonly number[], b: readonly number[], by = 0.002) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) <= by, `${a.map((x) => x.toFixed(3))} is not ${b}`));
/** A colour at a knot's own place, in a middle light. */
const at = (id: string) => fromNet(0.5, ...restOf(id));

test('the net and back is the same colour', () => {
  for (const c of [[0.2, 0.5, 0.9], [1, 0, 0], [0.4, 0.4, 0.4]]) near(fromNet(...toNet(c[0], c[1], c[2])), c, 1e-6);
  const [, x, y] = toNet(0.5, 0.5, 0.5);
  near([x, y], [0, 0], 1e-9);
});

test('skin of any shade is on the first spoke', () => {
  for (const [r, g, b] of [[0.87, 0.67, 0.55], [0.55, 0.36, 0.26], [0.36, 0.22, 0.15]]) assert.equal(knotNear(r, g, b).split('.')[0], '0');
});

test('a pulled knot takes its own colour there, and leaves the others and the greys', () => {
  const id = knotId(8, 1);
  const to: [number, number] = [0.1, 0.2];
  const warp = pullKnot(undefined, id, { at: to })!;
  const [light, x, y] = toNet(...(run(warp, ...at(id)) as [number, number, number]));
  near([light, x, y], [0.5, ...to], 0.002);
  for (const other of [knotId(8, 2), knotId(7, 1), knotId(9, 1), knotId(2, 1), MIDDLE]) near(run(warp, ...at(other)), at(other), 1e-6);
  for (const v of [0, 0.3, 1]) near(run(warp, v, v, v), [v, v, v], 1e-6);
});

test('light alone changes how light it is', () => {
  const id = knotId(5, 1);
  const [light, x, y] = toNet(...(run(pullKnot(undefined, id, { light: 0.3 })!, ...at(id)) as [number, number, number]));
  assert.ok(light > 0.6);
  near([x, y], restOf(id), 0.002);
});

test('whatever is pulled, every colour can be shown, and black and white stay', () => {
  let warp: ColourWarp | undefined;
  for (const [n, id] of KNOTS.entries()) warp = pullKnot(warp, id, { at: [Math.cos(n * 2.4), Math.sin(n * 2.4)], light: Math.sin(n) });
  const buf = gridOf(17);
  runWarp(warp!, buf);
  assert.ok(buf.every((v) => Number.isFinite(v) && v >= 0 && v <= 1));
  near([...buf.subarray(0, 3)], [0, 0, 0], 1e-6);
  near([...buf.subarray(buf.length - 3)], [1, 1, 1], 1e-6);
});

test('a small step in colour is a small step after it: no crease', () => {
  const warp = pullKnot(pullKnot(undefined, knotId(0, 1), { at: [0.3, 0.1] }), knotId(6, 0), { at: [0, 0.3] })!;
  let was: number[] | null = null;
  for (let a = 0; a <= 720; a++) {
    const out = run(warp, ...fromNet(0.5, Math.cos((a * Math.PI) / 360) * 0.3, Math.sin((a * Math.PI) / 360) * 0.3));
    if (was) for (let c = 0; c < 3; c++) assert.ok(Math.abs(out[c] - was[c]) < 0.02);
    was = out;
  }
});

test('a saved net is made safe', () => {
  assert.equal(cleanWarp(null), undefined);
  assert.equal(cleanWarp({ '1.1': { dx: 0, dy: 0, light: 0 }, nope: { dx: 1, dy: 1, light: 0 } }), undefined);
  assert.deepEqual(cleanWarp({ '1.1': { dx: 0.12345, dy: 9, light: 'x' }, constructor: { dx: 1 } }), { '1.1': { dx: 0.123, dy: 2, light: 0 } });
  assert.equal(warpChanged(pullKnot(undefined, '3.2', { at: restOf('3.2') })), false);
});

test('the Mixer: as it was, crossed over, and grey', () => {
  const mix = (m: Parameters<typeof runMix>[0], ...rgb: number[]) => {
    const buf = Float32Array.from(rgb);
    runMix(m, buf);
    return [...buf];
  };
  near(mix(PLAIN_MIX, 0.2, 0.5, 0.8), [0.2, 0.5, 0.8], 1e-6);
  near(mix({ rows: [0, 0, 1, 0, 1, 0, 1, 0, 0] }, 0.2, 0.5, 0.8), [0.8, 0.5, 0.2], 1e-6);
  const [r, g, b] = mix({ rows: [0.6, 0.4, 0, 0, 1, 0, 0, 0, 1], keepLight: true }, 0.2, 0.5, 0.8);
  near([0.2126 * r + 0.7152 * g + 0.0722 * b], [0.2126 * 0.2 + 0.7152 * 0.5 + 0.0722 * 0.8], 1e-4);
  const grey = mix({ rows: [0.3, 0.6, 0.1, 0, 1, 0, 0, 0, 1], mono: true }, 0.2, 0.5, 0.8);
  near(grey, [0.44, 0.44, 0.44], 1e-6);
  assert.equal(cleanMix({ rows: [1, 0, 0, 0, 1, 0, 0, 0, 1], keepLight: true }), undefined);
  assert.deepEqual(cleanMix({ rows: [5, 'a'] })?.rows, [2, 0, 0, 0, 1, 0, 0, 0, 1]);
});

test('both are kept in a grade, make it a table, and go in the MP4', () => {
  const grade = normalizeGrade({ ...NEUTRAL_GRADE, warp: { '4.1': { dx: 0.2, dy: 0, light: 0 } }, mix: { rows: [1, 0.2, 0, 0, 1, 0, 0, 0, 1] } });
  assert.ok(grade.warp && grade.mix && needsTable(grade));
  assert.equal(needsTable(normalizeGrade({ ...NEUTRAL_GRADE, warp: {}, mix: PLAIN_MIX })), false);
  const look: VideoLook = { id: 'a', start: 0, end: 2, look: 'grade', strength: 1, grade };
  assert.ok(oneTable(compileGraph(graphOf(look))));
  assert.equal(looksForExport([look], 0, 2)[0].lut?.size, 33);
});

test('one colour is brought to another, and greys stay', () => {
  const [sky, teal]: [number, number, number][] = [[0.42, 0.62, 0.85], [0.35, 0.68, 0.7]];
  const warp = pullColour(undefined, sky, teal)!;
  near(run(warp, ...sky), teal, 0.02);
  near(run(warp, 0.5, 0.5, 0.5), [0.5, 0.5, 0.5], 1e-6);
  near(run(warp, 0.8, 0.5, 0.3), [0.8, 0.5, 0.3], 1e-6);
});
