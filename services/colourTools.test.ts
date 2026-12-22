import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanCurve, cleanCurves, curveFn, curveTables, curvesAt, ffmpegPoints, isStraight, lookPixel, lutApprox, lutAt, lutSample, packLut, parseCube, unpackLut, wheelColor, wheelPlace } from './colourTools.ts';
import { lookMath, normalizeGrade, NEUTRAL_GRADE } from './videoLooks.ts';

const cube = (n: number, f: (r: number, g: number, b: number) => number[]) => {
  const lines = [`TITLE "t"`, `LUT_3D_SIZE ${n}`];
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) lines.push(f(r / (n - 1), g / (n - 1), b / (n - 1)).join(' '));
  return lines.join('\n');
};

test('curves: monotone through their points, straight when untouched, cleaned', () => {
  const f = curveFn([[0, 0], [0.5, 0.8], [1, 1]]);
  assert.equal(f(0), 0);
  assert.ok(Math.abs(f(0.5) - 0.8) < 1e-9);
  for (let x = 0; x < 1; x += 0.01) assert.ok(f(x + 0.01) >= f(x) - 1e-9, 'never turns back');
  assert.deepEqual(cleanCurve([[1, 2], [0, -1], [0.001, 0.5]]), [[0, 0], [1, 1]], 'held in range, one per x');
  assert.equal(cleanCurves({ master: [[0, 0], [1, 1]] }), undefined, 'all straight: none');
  // At no strength every point sits on the straight line.
  assert.ok(curvesAt({ master: [[0, 0], [0.5, 0.9], [1, 1]], r: [[0, 0], [1, 1]], g: [[0, 0], [1, 1]], b: [[0, 0], [1, 1]] }, 0).master.every(([x, y]) => x === y));
  assert.ok(isStraight([[0, 0], [1, 1]]));
  assert.equal(ffmpegPoints([[0, 0], [0.5, 0.75]]), '0/0 0.5/0.75');
  // Channel first, then master.
  const t = curveTables({ master: [[0, 0], [1, 0.5]], r: [[0, 1], [1, 1]], g: [[0, 0], [1, 1]], b: [[0, 0], [1, 1]] }, 4);
  assert.deepEqual(t.r, [0.5, 0.5, 0.5, 0.5, 0.5]);
  assert.deepEqual(t.g, [0, 0.125, 0.25, 0.375, 0.5]);
});

test('LUTs: read from .cube, kept packed, sampled, mixed, and stood in for in the preview', () => {
  assert.throws(() => parseCube('LUT_1D_SIZE 4'), /1D/);
  assert.throws(() => parseCube('LUT_3D_SIZE 2\n0 0 0'), /needs 8/);
  const swap = parseCube(cube(5, (r, g, b) => [g, b, r]), 'swap');
  assert.deepEqual(lutSample(swap, 1, 0, 0).map((v) => Math.round(v * 1000) / 1000), [0, 0, 1]);
  const back = unpackLut(packLut(swap))!;
  assert.equal(back.size, 5);
  assert.ok(Math.abs(back.data[3] - swap.data[3]) < 1 / 60000, '16-bit round trip');
  const half = lutAt(swap, 0.5);
  assert.deepEqual(lutSample(half, 1, 0, 0).map((v) => Math.round(v * 100) / 100), [0.5, 0, 0.5]);
  // A per-channel power: the stand-in is the power on the grey axis and (near) no matrix.
  const pow = parseCube(cube(9, (r, g, b) => [r, g, b].map((v) => v ** 0.5)));
  const fit = lutApprox(pow);
  fit.matrix.forEach((v, n) => assert.ok(Math.abs(v - [1, 0, 0, 0, 1, 0, 0, 0, 1][n]) < 0.05, `matrix ${n}`));
  assert.ok(Math.abs(fit.tables.r[16] - Math.sqrt(0.25)) < 0.02);
});

test('a Colour look keeps its curves and LUT, and the scopes run the same sums', () => {
  const lut = packLut(parseCube(cube(3, (r, g, b) => [g, b, r])));
  const grade = normalizeGrade({ ...NEUTRAL_GRADE, curves: { master: [[0, 0], [1, 0.5]], r: [[0, 0], [1, 1]], g: [[0, 0], [1, 1]], b: [[0, 0], [1, 1]] }, lut });
  assert.ok(grade.curves && grade.lut);
  assert.equal(normalizeGrade({ ...NEUTRAL_GRADE, lut: { ...lut, data: 'short' } }).lut, undefined, 'a broken LUT is dropped');
  const math = lookMath({ look: 'grade', strength: 1, grade });
  assert.equal(math.lut?.strength, 1);
  const px = lookPixel(math);
  const [r, g, b] = px(1, 0, 0);
  assert.ok(r < 0.01 && g < 0.01 && Math.abs(b - 0.5) < 0.01, `red → blue, then halved: ${r} ${g} ${b}`);
  assert.equal(lookMath({ look: 'grade', strength: 0, grade }).lut, undefined, 'off at no strength');
});

test('colour wheels: the puck sits where its colour is, and the middle is none', () => {
  assert.equal(wheelColor(200, 0), '#ffffff');
  assert.deepEqual(wheelPlace('#ffffff'), { hue: 0, sat: 0 });
  assert.equal(wheelColor(0, 1), '#ff0000');
  assert.equal(wheelColor(120, 1), '#00ff00');
  assert.equal(wheelColor(240, 1), '#0000ff');
  // Past the ring it stays on the ring.
  assert.equal(wheelColor(0, 3), '#ff0000');
  for (const [hue, sat] of [[24, 0.76], [150, 0.4], [287, 0.52], [355, 1]]) {
    const at = wheelPlace(wheelColor(hue, sat));
    assert.ok(Math.abs(at.hue - hue) < 1.5 && Math.abs(at.sat - sat) < 0.01, `${hue} ${sat} came back as ${at.hue} ${at.sat}`);
  }
  // The swatches older grades were made with land on the wheel too.
  assert.ok(Math.abs(wheelPlace('#ff8a3d').hue - 24) < 1);
  // Every look keeps a wheel's colour as saved.
  assert.equal(normalizeGrade({ ...NEUTRAL_GRADE, gain: { master: 1, color: wheelColor(150, 0.4) } }).gain.color, wheelColor(150, 0.4));
});
