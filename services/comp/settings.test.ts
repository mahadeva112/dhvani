import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeComp, type Comp } from './model.ts';
import { controlValue, findControl, withControl, withWords } from './controls.ts';
import { autoControls, autoEnds } from './settings.ts';
import { applyOps, describeComp } from './ops.ts';
import { buildPreset } from './presets.ts';

const text = (id: string, words: string, size: number, more: object = {}) => ({ id, type: 'text', text: { text: words, font: 'Poppins', size, fill: '#ffffff' }, ...more });
const card = (more: object = {}): Comp =>
  normalizeComp({
    w: 1920, h: 1080, fps: 30, duration: 5,
    layers: [
      text('role', 'Teacher', 40, { transform: { position: [300, 900], opacity: { k: [{ t: 0.4, v: 0 }, { t: 0.9, v: 100 }] } } }),
      text('name', 'Asha', 80, { transform: { position: [300, 820] } }),
      text('echo', 'Asha', 80, { transform: { position: [306, 826], opacity: 40 } }),
      { id: 'plate', name: 'Plate', type: 'shape', shapes: [{ ty: 'rect', size: [600, 200] }, { ty: 'fill', color: '#2f5bff' }], transform: { scale: { k: [{ t: 0, v: [0, 100] }, { t: 1.2, v: [100, 100] }, { t: 4, v: [100, 100] }, { t: 5, v: [0, 100] }] } } },
      { id: 'bar', name: 'Bar', type: 'solid', solid: { color: '#2F5BFFcc', w: 20, h: 200 } },
    ],
    ...more,
  })!;

test('picked by itself: each wording, font and colour once, the biggest words first', () => {
  const list = autoControls(card());
  assert.deepEqual(list.map((c) => [c.kind, c.label, c.to.length]), [
    ['text', 'Words', 2],
    ['text', 'Second line', 1],
    ['font', 'Font', 3],
    ['color', 'Text colour', 3],
    ['color', 'Plate', 1],
    ['color', 'Bar', 1],
  ]);
  assert.equal(new Set(list.map((c) => c.id)).size, list.length);
  assert.ok(normalizeComp({ ...card(), controls: list })!.controls!.length === list.length);
});

test('a wording changes on every layer that says it, and a see-through colour stays see-through', () => {
  const c = applyOps(card(), [{ op: 'settings', list: 'auto' }]);
  const next = withWords(c, ['ধ্যান', undefined]);
  assert.deepEqual(next.layers.filter((l) => l.text).map((l) => l.text!.text), ['Teacher', 'ধ্যান', 'ধ্যান']);
  const red = withControl(next, findControl(next, 'bar')!.id, '#ff0000');
  assert.equal(red.layers.find((l) => l.id === 'bar')!.solid!.color, '#ff0000cc');
});

test('the way in and out are found when there is a still middle, and only then', () => {
  assert.deepEqual(autoEnds(card()), { in: 1.2, out: 1 });
  const c = card();
  c.layers[1].transform = { position: { k: [{ t: 0, v: [0, 0] }, { t: 5, v: [100, 0] }] } } as never;
  assert.equal(autoEnds(c), undefined);
  const x = card();
  x.layers[1].transform = { rotation: { x: 'time * 20' } } as never;
  assert.equal(autoEnds(x), undefined);
});

test('settings by hand: made, joined, named, moved, valued and taken off', () => {
  let c = applyOps(card(), [
    { op: 'setting', name: 'Main colour', layer: 'plate', path: 'shapes.1.color' },
    { op: 'setting', name: 'Main colour', layer: 'bar', path: 'solid.color' },
    { op: 'setting', name: 'Name', layer: 'name', path: 'text.text' },
    { op: 'setting', name: 'Round', layer: 'echo', path: 'transform.opacity', range: [0, 100, 1] },
    { op: 'setting', name: 'Bar', layer: 'bar', path: 'hidden' },
  ]);
  assert.deepEqual(c.controls!.map((x) => x.label), ['Name', 'Main colour', 'Round', 'Bar']);
  assert.deepEqual(c.controls![2], { id: 'number', label: 'Round', kind: 'number', to: [{ layer: 'echo', path: 'transform.opacity' }], range: [0, 100, 1], def: 40 });
  c = applyOps(c, [{ op: 'setting', name: 'main colour', value: '#00ff00', label: 'Colour' }, { op: 'setting', name: 'Bar', value: false }, { op: 'setting', name: 'Round', value: 10, index: 0 }]);
  assert.equal((c.layers[3].shapes![1] as { color: string }).color, '#00ff00');
  assert.equal(c.layers[4].hidden, true);
  assert.equal(controlValue(c, findControl(c, 'Bar')!), false);
  assert.deepEqual(c.controls!.map((x) => x.label), ['Round', 'Name', 'Colour', 'Bar']);
  // A property goes from one setting to another, never under both.
  c = applyOps(c, [{ op: 'setting', name: 'Bar colour', layer: 'bar', path: 'solid.color' }]);
  assert.deepEqual(findControl(c, 'Colour')!.to, [{ layer: 'plate', path: 'shapes.1.color' }]);
  c = applyOps(c, [{ op: 'setting', name: 'Bar colour', off: true }, { op: 'settings', list: null }]);
  assert.equal(c.controls, undefined);
});

test('a wording and a colour of one name: the value says which', () => {
  const c = normalizeComp({ ...card(), controls: [{ id: 'name', label: 'Name', kind: 'text', to: [{ layer: 'name', path: 'text.text' }] }, { id: 'nameColor', label: 'Name', kind: 'color', to: [{ layer: 'name', path: 'text.fill' }] }] })!;
  const next = applyOps(c, [{ op: 'setting', name: 'Name', value: '#ff0000' }, { op: 'setting', name: 'Name', value: 'রবি' }]);
  assert.deepEqual([next.layers[1].text!.text, next.layers[1].text!.fill], ['রবি', '#ff0000']);
});

test('what cannot be a setting is said in words', () => {
  const c = applyOps(card(), [{ op: 'settings', list: 'auto' }]);
  assert.throws(() => applyOps(c, [{ op: 'setting', name: 'Place', layer: 'name', path: 'transform.position' }]), /cannot be a setting/);
  assert.throws(() => applyOps(c, [{ op: 'setting', name: 'Colour of the sky', value: '#fff000' }]), /There is no setting .*There are: Words/);
  assert.throws(() => applyOps(c, [{ op: 'setting', name: 'Plate', value: 'red' }]), /takes a colour/);
  assert.throws(() => applyOps(c, [{ op: 'setting', name: 'Plate', layer: 'name', path: 'text.text' }]), /cannot be one setting/);
});

test('a part put over another, or an effect taken off, leaves each setting on its own part', () => {
  let c = applyOps(card(), [{ op: 'settings', list: 'auto' }]);
  const plate = c.layers.find((l) => l.id === 'plate')!;
  c = applyOps(c, [{ op: 'set', layer: 'plate', path: 'shapes', value: [plate.shapes![0], { ty: 'stroke', color: '#111111', width: 4 }, plate.shapes![1]] }]);
  assert.deepEqual(findControl(c, 'Plate')!.to, [{ layer: 'plate', path: 'shapes.2.color' }]);
  // Recoloured, it is still that part.
  c = applyOps(c, [{ op: 'set', layer: 'plate', path: 'shapes.2.color', value: '#abcdef' }]);
  assert.equal(controlValue(c, findControl(c, 'Plate')!), '#abcdef');
  c = applyOps(c, [{ op: 'set', layer: 'plate', path: 'shapes.1', value: null }]);
  assert.deepEqual(findControl(c, 'Plate')!.to, [{ layer: 'plate', path: 'shapes.1.color' }]);
  c = applyOps(c, [{ op: 'set', layer: 'plate', path: 'shapes.1', value: null }]);
  assert.equal(findControl(c, 'Plate'), undefined);
});

test('a title nested in another motion has its words and colours too', () => {
  const inner = buildPreset('boxed', { text: 'সকাল', accent: '#ffcc00', color: '#101010' })!;
  const c = applyOps(card({ layers: [] }), [{ op: 'asset', id: 'a', comp: inner }, { op: 'addLayer', layer: { type: 'precomp', id: 'p', precomp: { comp: 'a' } } }, { op: 'settings', list: 'auto' }]);
  const next = withWords(c, ['সন্ধ্যা']);
  assert.ok(next.assets!.a.layers.some((l) => l.text?.text === 'সন্ধ্যা'));
  assert.ok(c.controls!.some((x) => x.kind === 'color' && controlValue(c, x) === '#ffcc00'));
  const shown = describeComp(next).settings!;
  assert.equal(shown[0].value, 'সন্ধ্যা');
});

test('every ready animation gets settings that hold', () => {
  for (const id of ['boxed', 'outline', 'springy', 'flicker', 'gold-floor']) {
    const c = applyOps(buildPreset(id, { text: 'TITLE' })!, [{ op: 'settings', list: 'auto' }]);
    assert.ok(c.controls!.some((x) => x.kind === 'text'), id);
    for (const x of c.controls!) assert.notEqual(controlValue(c, x), undefined, `${id}: ${x.label}`);
  }
});
