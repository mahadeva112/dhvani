import test from 'node:test';
import assert from 'node:assert/strict';
import { layerHandles } from './render.ts';
import { SURFACES, normalizeComp } from './model.ts';
import { edgeDistance } from './mesh.ts';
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
