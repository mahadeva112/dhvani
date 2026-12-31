import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeComp, type Comp, type Keyed, type Vec } from './model.ts';
import { dragSize, footIn, linesOf, shapesOf, WHOLE, wholeSize, withDragSize, withLine, withShape, withWholeSize } from './parts.ts';
import { applyOps } from './ops.ts';
import { controlValue } from './controls.ts';
import { buildLowerThird, CLEAN_LOWER_THIRDS } from './lowerThirds.ts';

/** A name and a date on two orange bands that open from the left, as an AI app makes one. */
const bands = (): Comp => {
  const line = (id: string, name: string, words: string, size: number, y: number) => ({
    id, name, type: 'text', in: 0.12,
    transform: { position: { k: [{ t: 0.12, v: [196, y] }, { t: 0.5, v: [210, y], e: 'hold' }, { t: 8.9, v: [210, y] }, { t: 9.2, v: [196, y] }] } },
    text: { text: words, font: 'Vesper Libre', weight: 700, size, fill: '#ffffff', justify: 'left' },
  });
  const band = (id: string, name: string, y: number, w: number, h: number) => ({
    id, name, type: 'shape',
    transform: { position: [188, y], scale: { k: [{ t: 0, v: [0, 100] }, { t: 0.42, v: [100, 100], e: 'hold' }, { t: 8.95, v: [100, 100] }, { t: 9.36, v: [0, 100] }] } },
    shapes: [{ ty: 'rect', size: [w, h], position: [w / 2, h / 2] }, { ty: 'gfill', kind: 'linear', start: [0, 0], end: [w, 0], stops: [[0, '#e66610'], [0.5, '#e97f2a'], [1, '#f1933d']] }],
  });
  const c = normalizeComp({ w: 1920, h: 1080, fps: 25, duration: 9.4, layers: [line('line1', 'Name', 'सद्‌गुरु दर्शन', 88, 891), line('line2', 'Date and place', '25 दिसंबर 2026', 37, 967), band('band1', 'Band 1', 813, 552, 113), band('band2', 'Band 2', 932, 494, 48)] })!;
  return applyOps(c, [{ op: 'settings', list: 'auto' }]);
};
const keysOf = (p: unknown) => (p as Keyed<Vec>).k.map((k) => k.v);

test('each line is sized, placed and made plain on its own, and keeps its moves', () => {
  const c = bands();
  const [name, date] = linesOf(c);
  assert.deepEqual([name.label, name.size, name.x, name.y, name.bold, date.label, date.size], ['Name', 88, 210, 891, true, 'Date and place', 37]);
  const next = withLine(withLine(c, name, { size: 120, bold: false, font: 'Poppins' }), linesOf(c)[0], { x: 260, y: 880 });
  assert.equal(next.layers[0].text!.size, 120);
  assert.equal(next.layers[0].text!.weight, 400);
  assert.equal(next.layers[0].text!.font, 'Poppins');
  assert.deepEqual(keysOf(next.layers[0].transform!.position), [[246, 880], [260, 880], [260, 880], [246, 880]]);
  assert.deepEqual(next.layers[1], c.layers[1]);
  assert.equal(c.layers[0].text!.size, 88, 'the one before is left as it was');
  assert.deepEqual(normalizeComp(JSON.parse(JSON.stringify(next))), next, 'and it is saved whole');
});

test('a shape is made wider and higher and still opens from nothing', () => {
  const c = bands();
  const [one] = shapesOf(c);
  assert.deepEqual([one.label, one.wide, one.high, one.x, one.y, one.opacity, one.shown], ['Band 1', 100, 100, 188, 813, 100, true]);
  const next = withShape(c, one, { wide: 150, high: 120, x: 200 });
  assert.deepEqual(keysOf(next.layers[2].transform!.scale), [[0, 120], [150, 120], [150, 120], [0, 120]]);
  assert.deepEqual(next.layers[2].transform!.position, [200, 813]);
  const again = shapesOf(next)[0];
  assert.deepEqual([again.wide, again.high], [150, 120]);
  const off = withShape(next, again, { shown: false });
  assert.equal(shapesOf(off)[0].shown, false);
  assert.equal(shapesOf(withShape(off, shapesOf(off)[0], { shown: true }))[0].shown, true);
});

test('all of it is sized about where it stands, and goes back', () => {
  const c = bands();
  assert.equal(wholeSize(c), 1);
  const big = withWholeSize(c, 1.5, [188, 980]);
  assert.equal(big.layers.at(-1)!.id, WHOLE);
  assert.ok(big.layers.slice(0, -1).every((l) => l.parent === WHOLE));
  assert.equal(wholeSize(big), 1.5);
  const back = withWholeSize(big, 1);
  assert.equal(back.layers.length, big.layers.length, 'one layer for it, not one each time');
  assert.equal(wholeSize(back), 1);
  assert.deepEqual(linesOf(big).map((l) => l.size), [88, 37]);
  assert.deepEqual(footIn([0.1, 0.75, 0.38, 0.91]), [0.1, 0.91]);
  assert.deepEqual(footIn([0.2, 0.05, 0.8, 0.2]), [0.5, 0.05]);
});

test('its settings go on working after it was sized', () => {
  const c = withWholeSize(withLine(bands(), linesOf(bands())[0], { size: 100 }), 2, [0, 1080]);
  for (const x of c.controls!) assert.notEqual(controlValue(c, x), undefined, x.label);
  assert.deepEqual(c.controls!.filter((x) => x.kind === 'color').map((x) => x.label), ['Text colour', 'Band 1 start and Band 2 start', 'Band 1 middle and Band 2 middle', 'Band 1 end and Band 2 end']);
});

test('a Clean lower third: the name and its cut-out are one line, and its own Size is the one a corner drags', () => {
  for (const d of CLEAN_LOWER_THIRDS) {
    const c = buildLowerThird(d, { name: 'Asha', role: 'Teacher' });
    const [name] = linesOf(c);
    assert.deepEqual(name.at.map((a) => a.layer), ['name', 'cut'], d.id);
    const next = withLine(c, name, { size: name.size! * 2 });
    const size = (id: string) => next.layers.find((l) => l.id === id)!.text!.size;
    assert.equal(size('name'), size('cut'), d.id);
    assert.equal(wholeSize(c), undefined);
    assert.equal(dragSize(c), 1);
    assert.equal(dragSize(withDragSize(c, 1.4)), 1.4);
  }
});

test('two lines that say the same stay two, an outline keeps its colour, and what is made by an expression is left alone', () => {
  const c = normalizeComp({
    w: 1000, h: 1000, fps: 30, duration: 4,
    layers: [
      { id: 'a', name: 'One', type: 'text', text: { text: 'OM', size: 50, fill: '#ffffff' } },
      { id: 'a2', name: 'One outline', type: 'text', text: { text: 'OM', size: 50, fill: '#ff0000' } },
      { id: 'b', name: 'Two', type: 'text', text: { text: 'OM', size: { x: 'time * 10' } }, transform: { position: { x: '[time, 0]' } } },
    ],
    controls: [{ id: 't1', label: 'One', kind: 'text', to: [{ layer: 'a', path: 'text.text' }, { layer: 'a2', path: 'text.text' }] }, { id: 't2', label: 'Two', kind: 'text', to: [{ layer: 'b', path: 'text.text' }] }],
  })!;
  const [one, two] = linesOf(c);
  assert.deepEqual([one.label, one.at.length, one.x, two.label, two.size, two.x], ['One', 2, 500, 'Two', undefined, undefined]);
  const next = withLine(c, one, { fill: '#00ff00', size: 75 });
  assert.deepEqual(next.layers.slice(0, 2).map((l) => [l.text!.fill, l.text!.size]), [['#00ff00', 75], ['#ff0000', 75]]);
  assert.deepEqual(withLine(c, two, { size: 90, x: 10 }).layers[2], c.layers[2]);
});

const bare = (layers: object[], more: object = {}): Comp => normalizeComp({ w: 1000, h: 500, fps: 30, duration: 4, layers, ...more })!;

test('layers with no names of their own are lines of their own', () => {
  const c = bare([{ id: 'a', type: 'text', text: { text: 'Name', size: 100 } }, { id: 'b', type: 'text', text: { text: 'Role', size: 40 } }, { id: 's', type: 'shape', shapes: [{ ty: 'rect', size: [10, 10] }] }]);
  assert.deepEqual(linesOf(c).map((l) => l.at.map((a) => a.layer)), [['a'], ['b']]);
  assert.deepEqual(withLine(c, linesOf(c)[0], { size: 200 }).layers.map((l) => l.text?.size), [200, 40, undefined]);
});

test('a shape turned round stays so, and an outline that hangs on its line moves once', () => {
  const c = bare([{ id: 's', type: 'shape', shapes: [{ ty: 'rect', size: [10, 10] }], transform: { scale: [-100, 100] } }]);
  const [s] = shapesOf(c);
  assert.equal(s.wide, 100);
  assert.deepEqual(withShape(c, s, { wide: 150 }).layers[0].transform!.scale, [-150, 100]);
  const o = bare([{ id: 'a', type: 'text', text: { text: 'OM', size: 50 }, transform: { position: [500, 100] } }, { id: 'o', type: 'text', parent: 'a', text: { text: 'OM', size: 50 }, transform: { position: [0, 0] } }]);
  assert.deepEqual(withLine(o, linesOf(o)[0], { x: 600 }).layers.map((l) => l.transform!.position), [[600, 100], [0, 0]]);
});

test('a layer put in after it was sized stays as it looks, then goes along', () => {
  const word = (id: string, x: number) => ({ id, type: 'text' as const, text: { text: id, size: 50 }, transform: { position: [x, 100] } });
  const c = withWholeSize(bare([word('a', 100)]), 2, [0, 0]);
  const z = normalizeComp({ ...c, layers: [...c.layers, word('z', 300)] })!;
  const same = withWholeSize(z, 2);
  const put = same.layers.find((l) => l.id === 'z')!;
  assert.deepEqual([put.parent, put.transform!.position, put.transform!.scale], [WHOLE, [150, 50], [50, 50]]);
  assert.equal(same.layers.filter((l) => l.id === WHOLE).length, 1);
});

test('what cannot hang on one layer is left to Zoom, the ground stays, and effects are sized with it', () => {
  const t = { id: 'a', type: 'text', text: { text: 'OM', size: 50 }, effects: [{ type: 'dropShadow', p: { distance: 4 } }, { type: 'gradientRamp', p: { start: [100, 0], end: [200, 0] } }] };
  assert.equal(wholeSize(bare([{ ...t, transform: { position: { x: 'thisComp.layer("b").toComp([0,0])' } } }])), undefined);
  assert.equal(wholeSize(bare([{ ...t, threeD: true }])), undefined);
  const c = withWholeSize(bare([t, { id: 'g', type: 'solid', solid: { color: '#000000', w: 1000, h: 500 } }]), 2, [100, 0]);
  assert.deepEqual(c.layers.map((l) => l.parent), [WHOLE, undefined, undefined]);
  const [shadow, ramp] = c.layers[0].effects!.map((e) => e.p as Record<string, unknown>);
  assert.deepEqual([shadow.distance, shadow.softness, ramp.start, ramp.end], [8, 20, [100, 0], [300, 0]]);
  const back = withWholeSize(c, 1).layers[0].effects!.map((e) => e.p as Record<string, unknown>);
  assert.deepEqual([back[0].distance, back[1].end], [4, [200, 0]]);
});

test('a line that changes colour as it goes has no colour of its own to set', () => {
  const c = bare([{ id: 'a', type: 'text', text: { text: 'OM', size: 50, fill: { k: [{ t: 0, v: '#ff0000' }, { t: 2, v: '#00ff00' }] } } }]);
  assert.equal(linesOf(c)[0].fill, undefined);
});
