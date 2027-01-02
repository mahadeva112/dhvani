import assert from 'node:assert/strict';
import test from 'node:test';
import { lookPixel } from './colourTools.ts';
import { CAMERAS, cameraOf, cleanHdr, cleanLog, gridOf, NEUTRAL_HDR, NEUTRAL_LOG, plainZone, runCamera, runGrade, runHdr, runLog, runTable, toXyz, type HdrWheels, type LogWheels } from './gradeBake.ts';
import { gradeMath, lookMath, NEUTRAL_GRADE, normalizeGrade, type LookGrade } from './videoLooks.ts';

const near = (a: number, b: number, by = 0.002) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);
const px = (run: (buf: Float32Array) => void, r: number, g = r, b = r) => {
  const buf = Float32Array.of(r, g, b);
  run(buf);
  return [...buf];
};
const wheel = (master: number, color = '#ffffff') => ({ master, color });

test('Log wheels change their own part and leave the rest', () => {
  const l: LogWheels = { ...NEUTRAL_LOG, shadow: wheel(0.4) };
  const at = (v: number) => px((b) => runLog(l, b), v)[0];
  near(at(0.1), 0.2);
  near(at(0.7), 0.7);
  near(at(1), 1);
  const high = (v: number) => px((b) => runLog({ ...NEUTRAL_LOG, high: wheel(-0.4) }, b), v)[0];
  near(high(0.2), 0.2);
  near(high(0.9), 0.8);
  // The three together are the same as the offset, wherever they meet.
  for (const v of [0.05, 0.25, 0.333, 0.44, 0.55, 0.7]) near(px((b) => runLog({ ...NEUTRAL_LOG, shadow: wheel(0.2), mid: wheel(0.2), high: wheel(0.2) }, b), v)[0], v + 0.05);
  // Never folded over: lighter stays lighter.
  for (const m of [-1, 1]) for (let v = 0, last = -1; v <= 1; v += 0.01) {
    const y = px((b) => runLog({ ...NEUTRAL_LOG, mid: wheel(m * 0.4) }, b), v)[0];
    assert.ok(y >= last - 0.02, `${v}`);
    last = Math.max(last, y);
  }
  const [r, , b] = px((buf) => runLog({ ...NEUTRAL_LOG, shadow: wheel(0, '#ff8080') }, buf), 0.15);
  assert.ok(r > 0.15 && b < 0.15);
});

test('HDR zones are in stops: one stop up is twice the light, and only in its zone', () => {
  const light = (v: number) => v ** 2.4;
  const all: HdrWheels = { ...NEUTRAL_HDR, global: { exposure: 1, color: '#ffffff', sat: 1 } };
  near(light(px((b) => runHdr(all, b), 0.4)[0]) / light(0.4), 2, 0.01);
  const dark: HdrWheels = { zones: { dark: { ...plainZone('dark'), exposure: 1 } }, global: NEUTRAL_HDR.global };
  near(light(px((b) => runHdr(dark, b), 0.12)[0]) / light(0.12), 2, 0.02);
  near(px((b) => runHdr(dark, b), 0.8)[0], 0.8);
  const bright: HdrWheels = { zones: { highlight: { ...plainZone('highlight'), exposure: -1 } }, global: NEUTRAL_HDR.global };
  near(px((b) => runHdr(bright, b), 0.3)[0], 0.3);
  assert.ok(px((b) => runHdr(bright, b), 0.95)[0] < 0.8);
  // Grey without colour, twice as strong with sat 2, and the light stays.
  const grey = px((b) => runHdr({ zones: {}, global: { exposure: 0, color: '#ffffff', sat: 0 } }, b), 0.7, 0.3, 0.2);
  near(grey[0], grey[1]);
  near(light(grey[0]), 0.2126 * light(0.7) + 0.7152 * light(0.3) + 0.0722 * light(0.2), 0.003);
});

test('saved wheels are made safe, and ones that do nothing are not kept', () => {
  assert.equal(cleanLog(NEUTRAL_LOG), undefined);
  assert.equal(cleanHdr(NEUTRAL_HDR), undefined);
  assert.equal(cleanLog('x'), undefined);
  assert.deepEqual(cleanLog({ shadow: { master: 9, color: 'red' }, low: 0.9 }), { ...NEUTRAL_LOG, shadow: wheel(1), low: 0.9, top: 0.95 });
  assert.deepEqual(cleanHdr({ zones: { dark: { exposure: 99 }, nowhere: { exposure: 1 }, light: {} } }), { zones: { dark: { ...plainZone('dark'), exposure: 6 } }, global: { exposure: 0, color: '#ffffff', sat: 1 } });
});

/** Where an 18 % grey card is recorded: read off the makers' tables, or worked out from their formula by another hand (colour-science). */
const EXACT = { logc4: 0.27839583654826527, applelog: 0.48827245852686763, bmdfilm5: 0.38356164383561653, clog2: 0.39825469256149191, dlog: 0.3987645561893306, flog: 0.45931845866162124, flog2: 0.39100724189123004, nlog: 0.36366777011713869, log3g10: 1 / 3 };
const GREY: Record<string, number> = { slog3: 420 / 1023, vlog: 0.4233, clog3: 0.3434, logc3: 0.391, ...EXACT };
test("a camera's grey card is mid-grey, by the makers' own numbers", () => {
  // Where each maker says an 18 % grey card is recorded.
  for (const [id, code] of Object.entries(GREY)) near(cameraOf(id)!.light(code), 0.18, id in EXACT ? 0.0001 : 0.004);
  assert.deepEqual(CAMERAS.map((c) => c.id).sort(), Object.keys(GREY).sort(), 'every camera is checked');
  // Nothing recorded is no light, and brighter is brighter.
  for (const c of CAMERAS) for (let x = 0.05, last = -1; x <= 1; x += 0.01) {
    assert.ok(c.light(x) > last, c.id);
    last = c.light(x);
  }
  // Sony's own table for S-Gamut3.Cine to XYZ.
  const xyz = toXyz(cameraOf('slog3')!.gamut);
  [0.5990839, 0.2489255, 0.1024465, 0.2150758, 0.8850685, -0.1001443, -0.0320658, -0.0276584, 1.148782].forEach((v, i) => near(xyz[i], v, 0.0005));
  for (const id of Object.keys(GREY)) {
    const [r, g, b] = px((buf) => runCamera(id, buf), GREY[id]);
    near(r, 0.41, 0.012);
    near(g, r, 0.003);
    near(b, r, 0.003);
    // The brightest recorded is near white, not cut before it.
    assert.ok(px((buf) => runCamera(id, buf), 0.9)[0] < 0.999);
  }
});

test('a table read in tetrahedra gives back what was put in it', () => {
  const lut = { name: 't', size: 17, data: gridOf(17) };
  for (const c of [[0.1, 0.5, 0.9], [0.9, 0.2, 0.4], [0.33, 0.33, 0.33], [1, 0, 1], [0.7, 0.71, 0.2], [0.2, 0.9, 0.6]]) px((b) => runTable(lut, b), c[0], c[1], c[2]).forEach((v, i) => near(v, c[i], 1e-5));
});

test('the whole grade as a table is the grade as sums, wheels, curves and hue curves with it', () => {
  const grade: LookGrade = normalizeGrade({
    ...NEUTRAL_GRADE, lift: wheel(0.04, '#ffd0c0'), gamma: wheel(0.2), gain: wheel(1.1, '#d0e0ff'), contrast: 1.15, saturation: 1.3, temperature: 12,
    curves: { master: [[0, 0], [0.4, 0.33], [1, 1]], r: [[0, 0], [1, 1]], g: [[0, 0], [1, 1]], b: [[0, 0.02], [1, 0.98]] }, hues: { sat: [0.3, 0, 0, 0, -0.4, 0], hue: [0, 0.2, 0, 0, 0, 0], light: [0, 0, 0, 0.1, 0, 0] },
  });
  const sums = lookPixel(lookMath({ look: 'grade', strength: 1, grade }));
  for (const c of [[0.1, 0.5, 0.9], [0.9, 0.2, 0.4], [0.5, 0.5, 0.5], [0.8, 0.7, 0.1], [0.05, 0.1, 0.08]]) px((b) => runGrade(grade, gradeMath(grade), b), c[0], c[1], c[2]).forEach((v, i) => near(v, sums(c[0], c[1], c[2])[i], 0.004));
});

test('a look with Log or HDR is one table for the preview, the scopes and the MP4', () => {
  const grade = { ...NEUTRAL_GRADE, log: { ...NEUTRAL_LOG, shadow: wheel(0.4) } };
  const math = lookMath({ look: 'grade', strength: 1, grade });
  assert.ok(math.lut && math.slope.every((s) => s === 1));
  near(lookPixel(math)(0.1, 0.1, 0.1)[0], 0.2, 0.004);
  near(lookPixel(lookMath({ look: 'grade', strength: 0.5, grade }))(0.1, 0.1, 0.1)[0], 0.15, 0.004);
  // Made once while it is the same.
  assert.equal(lookMath({ look: 'grade', strength: 1, grade }).lut!.data, math.lut!.data);
  assert.equal(lookMath({ look: 'grade', strength: 1, grade: NEUTRAL_GRADE }).lut, undefined);
});
