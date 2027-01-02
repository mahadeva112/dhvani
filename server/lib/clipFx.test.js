import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RAMP_PRESETS,
  SHAKE_KINDS,
  blurFrames,
  chromaGeq,
  chromaMatrix,
  chromaPixel,
  chromaSvgValues,
  cleanChroma,
  cleanGlitch,
  cleanRamp,
  glitchAt,
  glitchBursts,
  glitchFilters,
  rampOutput,
  rampSetpts,
  rampSource,
  rampSteps,
  shakeKeys,
  splitPlace,
  tiltPoint,
} from './clipFx.js';
import { insertPlan, insertSettings, movingCorners } from './videoExport.js';

const close = (a, b, d = 1e-3) => assert.ok(Math.abs(a - b) <= d, `${a} ≈ ${b}`);

test('speed ramp: the file runs through as fast as the ramp says, and back again', () => {
  const ramp = cleanRamp([{ t: 0, v: 1 }, { t: 1, v: 1 }, { t: 2, v: 3 }]);
  const steps = rampSteps(ramp, 4);
  // 1 s at 1×, then 1 s going 1→3 (2 s of file), then 2 s at 3× (6 s).
  close(rampSource(steps, 1), 1);
  close(rampSource(steps, 2), 3, 0.05);
  close(rampSource(steps, 4), 9, 0.05);
  for (const u of [0.3, 1.5, 2.7, 3.9]) close(rampOutput(steps, rampSource(steps, u)), u, 1e-6);
  assert.equal(cleanRamp([{ t: 0, v: 2 }, { t: 1, v: 2 }]), null, 'one speed is no ramp');
  assert.equal(cleanRamp([{ t: 0, v: 50 }, { t: 1, v: 1 }])[0].v, 8, 'held in range');
  for (const p of RAMP_PRESETS) assert.ok(cleanRamp(p.points(5)), p.id);
});

test('speed ramp setpts: an expression ffmpeg can read, reaching the right clip time', () => {
  const steps = rampSteps(cleanRamp([{ t: 0, v: 1 }, { t: 2, v: 0.25 }]), 3);
  const expr = rampSetpts(steps, 0);
  assert.match(expr, /^setpts='\(.+\)\/TB'$/);
  // Evaluate it as ffmpeg would at a file time (PTS*TB = s): the clip time it gives is rampOutput's.
  const body = expr.slice("setpts='(".length, -")/TB'".length);
  const at = (s) => Function('lt', 'if_', `return ${body.replace(/\(PTS-STARTPTS\)\*TB/g, String(s)).replace(/if\(/g, 'if_(')}`)((a, b) => (a < b ? 1 : 0), (c, a, b) => (c ? a : b));
  for (const s of [0.2, 0.9, 1.4]) close(at(s), rampOutput(steps, s), 1e-4);
});

test('green screen: green goes clear, skin and grey stay, the SVG and ffmpeg sums are one matrix', () => {
  const m = chromaMatrix(cleanChroma({ color: '#00ff00', strength: 0.5, spill: 0.5 }));
  assert.equal(chromaPixel(m, [0, 1, 0]).alpha, 0);
  assert.equal(chromaPixel(m, [0.12, 0.75, 0.2]).alpha, 0);
  assert.equal(chromaPixel(m, [0.9, 0.7, 0.6]).alpha, 1, 'skin');
  assert.equal(chromaPixel(m, [0.5, 0.5, 0.5]).alpha, 1, 'grey');
  assert.deepEqual(chromaPixel(m, [0.5, 0.5, 0.5]).rgb, [0.5, 0.5, 0.5], 'spill leaves grey alone');
  assert.ok(chromaPixel(m, [0.5, 0.8, 0.5]).rgb[1] < 0.8, 'a green fringe is greyed');
  const svg = chromaSvgValues(m).split(' ').map(Number);
  assert.equal(svg.length, 20);
  close(svg[15], m.alpha[0], 1e-6);
  close(svg[18], m.alpha[3], 1e-6);
  assert.equal(svg[19], 0, 'a clear pixel stays clear');
  const geq = chromaGeq(m);
  assert.match(geq, /^geq=r='clip\(.+\)':g='.+':b='.+':a='.+alpha\(X,Y\)\/255'$/);
  // Blue screen: blue goes, green stays.
  const b = chromaMatrix(cleanChroma({ color: '#0047bb', strength: 0.5, spill: 0 }));
  assert.equal(chromaPixel(b, [0.05, 0.25, 0.75]).alpha, 0);
  assert.equal(chromaPixel(b, [0.1, 0.8, 0.1]).alpha, 1);
});

test('glitch: the same bursts every time for a seed, short, inside the clip', () => {
  const g = cleanGlitch({ amount: 0.6, every: 1, seed: 42 });
  const a = glitchBursts(g, 10);
  assert.deepEqual(a, glitchBursts(g, 10));
  assert.ok(a.length >= 5 && a.length <= 20);
  assert.ok(a.every((x) => x.b > x.a && x.b - x.a <= 0.21 && x.b <= 10));
  assert.notDeepEqual(a, glitchBursts({ ...g, seed: 43 }, 10));
  assert.equal(glitchAt(a, a[0].a + 0.01), a[0]);
  assert.equal(glitchAt(a, a[0].b + 0.001 < a[1].a ? a[0].b + 0.001 : -1), null);
  const f = glitchFilters(a, 0, 1080, 0.6);
  assert.match(f[0], /^rgbashift=rh=-?\d+:bh=-?\d+:edge=smear:enable='between\(t,/);
  assert.equal(f.length, a.length * 3);
});

test('motion blur and camera shake', () => {
  assert.equal(blurFrames(0), 0);
  assert.equal(blurFrames(1), 9);
  for (const kind of SHAKE_KINDS) {
    const k = shakeKeys(kind.id, 2, 6, 1, 3, { x: 0.1, y: 0, rotation: 0 });
    assert.ok(k.x.length >= 2 && k.x.length <= 201, kind.id);
    assert.equal(k.x[0].t, 2);
    assert.ok(k.x.every((p) => Math.abs(p.v - 0.1) <= kind.move * 1.2 + 1e-9), 'around its own place');
    assert.ok(k.rotation.every((p) => Math.abs(p.v) <= kind.turn * 1.2 + 1e-9));
  }
  const hit = shakeKeys('impact', 0, 5, 1, 1);
  assert.ok(hit.x.at(-1).t <= 0.6 + 1e-9, 'an impact is over in about half a second');
  assert.ok(Math.abs(hit.x.at(-1).v) < 0.002, 'and settles');
});

test('split screen: a 16:9 clip fills the top half of a 9:16 frame, cut at its sides', () => {
  const p = splitPlace('top', 16 / 9, 9 / 16);
  assert.equal(p.transform.y, -0.25);
  assert.equal(p.transform.x, 0);
  assert.ok(p.crop.left > 0.15 && p.crop.left === p.crop.right && p.crop.top === 0);
  // Its kept part, fitted then zoomed, is the slot's size: the frame's width, half its height.
  const fitW = 9 / 16;
  close(fitW * (1 - 2 * p.crop.left) * p.transform.zoom, 9 / 16, 2e-3);
  close((fitW / (16 / 9)) * p.transform.zoom, 0.5, 2e-3);
  const q = splitPlace('right', 9 / 16, 16 / 9);
  assert.equal(q.transform.x, 0.25);
  assert.ok(q.crop.top > 0 && q.crop.left === 0);
});

test('3D tilt: CSS perspective() rotateY() rotateX() numbers, and the MP4 draws the clip by its corners', () => {
  close(tiltPoint(100, 50, 0, 0, 1000).x, 100);
  // Turned sideways: its right edge goes away (smaller), its left comes near.
  const right = tiltPoint(100, 0, 0, 40, 1000);
  const left = tiltPoint(-100, 0, 0, 40, 1000);
  assert.ok(right.x < 100 && right.x > 0);
  assert.ok(Math.abs(left.x) > Math.abs(right.x) * 0.9);
  // Tipped back: its top goes away and narrows (y up is −).
  const top = tiltPoint(100, -100, 30, 0, 1000);
  const bottom = tiltPoint(100, 100, 30, 0, 1000);
  assert.ok(Math.abs(top.x) !== Math.abs(bottom.x));
  const settings = insertSettings({ transform: { tiltY: 25 }, chroma: { color: '#00ff00' }, glitch: [{ a: 0.2, b: 0.3, shift: 0.01 }], motionBlur: 0.5, ramp: [{ t: 0, v: 1 }, { t: 1, v: 2 }] });
  assert.equal(settings.transform.tiltY, 25);
  assert.ok(settings.chroma && settings.glitch && settings.motionBlur && settings.ramp);
  const corners = movingCorners({ keys: null, base: settings.transform, crop: null, w: 1920, h: 1080, width: 1920, height: 1080, T: 't' });
  assert.match(corners, /perspective=x0='.*sin\(/);
});

test('insertPlan: a clip with every effect becomes one chain of filters ffmpeg knows', () => {
  const clip = {
    file: 'a.mp4',
    start: 1,
    end: 5,
    from: 0,
    duration: 20,
    width: 1920,
    height: 1080,
    ...insertSettings({ transform: { tiltX: 15 }, chroma: { color: '#00ff00' }, glitch: [{ a: 0.5, b: 0.6, shift: -0.02 }], glitchAmount: 0.5, motionBlur: 0.4, ramp: [{ t: 0, v: 1 }, { t: 2, v: 0.5 }] }),
  };
  const plan = insertPlan(clip, { start: 0, end: 10, frame: { width: 1080, height: 1920 }, fps: 30 });
  const chain = plan.filters.join(',');
  assert.match(chain, /setpts='\(if\(/);
  assert.match(chain, /colorchannelmixer=rr=/);
  assert.doesNotMatch(chain, /geq/);
  assert.match(chain, /perspective=/);
  assert.match(chain, /rgbashift=/);
  assert.match(chain, /tmix=frames=\d/);
  // The ramp reads more of the file where it is fast: 2 s at 1→0.5, 2 s at 0.5.
  assert.ok(plan.fileSpan > 2 && plan.fileSpan < 4);
});
