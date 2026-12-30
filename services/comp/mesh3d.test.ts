import test from 'node:test';
import assert from 'node:assert/strict';
import { layerHandles } from './render.ts';
import { SURFACES, SURROUNDINGS, normalizeComp } from './model.ts';
import { edgeDistance, outlineKey, softened } from './mesh.ts';
import { SURROUND_GLSL, LETTER_STUDIO, aroundOf, inSurroundings } from './light.ts';
import { unreadIn } from './unread.ts';
import { COMP_PRESETS, buildPreset } from './presets.ts';

const comp = (layer: object) => normalizeComp({ w: 1920, h: 1080, fps: 30, duration: 2, layers: [{ id: 'a', type: 'text', text: { text: 'Title', size: 100 }, ...layer }] })!;

test('a layer keeps its light and side colours when a project is read back', () => {
  const read = comp({ threeD: true, lightColor: '#4f7dff', sideColor: { k: [{ t: 0, v: '#ff0000' }, { t: 1, v: '#00ff00' }] } });
  assert.equal(read.layers[0].lightColor, '#4f7dff');
  assert.deepEqual((read.layers[0].sideColor as { k: unknown[] }).k.length, 2);
});

test('a 3D layer placed with two numbers stands at depth 0', () => {
  const flat = layerHandles(comp({ threeD: true, transform: { position: [960, 540] } }), 'a', 0)!;
  const deep = layerHandles(comp({ threeD: true, transform: { position: [960, 540, 0] } }), 'a', 0)!;
  assert.deepEqual(flat.anchor, deep.anchor);
});

test('the edge map counts in from the nearest side, and a soft edge moves it by its cover', () => {
  // A 9 × 9 block of ink in an 11 × 11 sheet.
  const w = 11;
  const ink = (edge: number) => {
    const px = new Uint8ClampedArray(w * w * 4);
    for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) px[4 * (y * w + x) + 3] = x > 0 && y > 0 && x < w - 1 && y < w - 1 ? 255 : edge;
    return edgeDistance(px, w, w);
  };
  const hard = ink(0);
  assert.equal(hard[0], 0);
  assert.ok(Math.abs(hard[5 * w + 1] - 0.5) < 1e-6);
  assert.ok(Math.abs(hard[5 * w + 5] - 4.5) < 1e-6);
  assert.ok(Math.abs(ink(102)[5 * w + 1] - 0.9) < 1e-6);
});

test('the ready 3D titles are 3D, keep the words whole in every script, and read back as they were', () => {
  const ready = COMP_PRESETS.filter((p) => p.group === '3D');
  assert.ok(ready.length >= 14);
  for (const p of ready)
    for (const words of ['New Life', 'नया जीवन', 'নতুন জীবন']) {
      const made = buildPreset(p.id, { text: words, w: 1080, h: 1920, size: 150 })!;
      const text = made.layers.find((l) => l.text)!;
      assert.equal(text.text!.text, words, p.id);
      assert.equal(text.threeD, true, p.id);
      if (text.surface) assert.ok(SURFACES.includes(text.surface), p.id);
      assert.deepEqual(normalizeComp(JSON.parse(JSON.stringify(made))), made, p.id);
    }
});

test('node places survive a read back, and nonsense in them does not', () => {
  const read = normalizeComp({ w: 100, h: 100, layers: [], nodePlaces: { a: [10, 20], b: 'x', c: [1], d: [-5, 9e9] } })!;
  assert.deepEqual(read.nodePlaces, { a: [10, 20], d: [0, 20000] });
});

test('letters keep their surroundings; older titles have none and stay as they were', () => {
  assert.equal(comp({ threeD: true }).layers[0].surroundings, undefined);
  assert.equal(comp({ threeD: true, surroundings: 'fire' }).layers[0].surroundings, 'fire');
  assert.equal(comp({ threeD: true, surroundings: 'simple' }).layers[0].surroundings, undefined);
  assert.equal(inSurroundings({}), false);
  assert.equal(inSurroundings({ surroundings: 'simple' }), false);
  assert.match(unreadIn({ layers: [{ type: 'text', name: 'T', surroundings: 'space' }] })[0], /no surroundings "space" \(there are: studio/);
});

test('every surrounding has light of its own in the shader, and models keep the numbers they had', () => {
  assert.deepEqual(['studio', 'day', 'sunset', 'night'].map((s) => aroundOf(s as never)), [0, 1, 2, 3]);
  assert.equal(aroundOf('studio', true), LETTER_STUDIO);
  for (const s of SURROUNDINGS) if (s !== 'studio') assert.ok(SURROUND_GLSL.includes(`around == ${aroundOf(s, true)}`), s);
});

test('new 3D titles are lit by their surroundings', () => {
  for (const p of COMP_PRESETS.filter((x) => x.group === '3D'))
    for (const l of buildPreset(p.id, { text: 'नया' })!.layers) if (l.threeD) assert.ok(inSurroundings(l), p.id);
});

test('softening keeps the amount and spreads it evenly', () => {
  const src = new Float32Array(21 * 21);
  src[10 * 21 + 10] = 1;
  const soft = softened(src, 21, 21, 1);
  assert.ok(Math.abs(soft.reduce((a, b) => a + b, 0) - 1) < 1e-5);
  assert.ok(Math.abs(soft[10 * 21 + 8] - soft[8 * 21 + 10]) < 1e-6);
  assert.ok(soft[10 * 21 + 10] > soft[10 * 21 + 11]);
  assert.deepEqual(softened(src, 21, 21, 0), src);
});

test('a letter is known again while it fades in, and measured again once it is clearer', () => {
  const sheet = (alpha: number, wide = 8) => {
    const px = new Uint8ClampedArray(24 * 24 * 4);
    for (let y = 4; y < 20; y++) for (let x = 4; x < 4 + wide; x++) px[4 * (y * 24 + x) + 3] = alpha;
    return px;
  };
  const whole = outlineKey(sheet(255), 24, 24)!;
  assert.equal(whole.fresh, true);
  for (const alpha of [30, 90, 200]) assert.deepEqual([outlineKey(sheet(alpha), 24, 24)!.key === whole.key, outlineKey(sheet(alpha), 24, 24)!.fresh], [true, false]);
  assert.notEqual(outlineKey(sheet(255, 12), 24, 24)!.key, whole.key);
  assert.equal(outlineKey(sheet(2), 24, 24), null);
  const faint = outlineKey(sheet(30, 5), 24, 24)!;
  const clear = outlineKey(sheet(255, 5), 24, 24)!;
  assert.deepEqual([clear.fresh, clear.key === faint.key], [true, false]);
});
