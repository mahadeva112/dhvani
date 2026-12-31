import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeComp, type Comp, type Layer, type ShapeItem, type Vec } from './model.ts';
import { goesWithWords, grown, grownForGood, growsIn, guessing, readyToGrow, withWordsOn } from './grow.ts';
import { linesOf, withLine, withWholeSize } from './parts.ts';
import { withWords } from './controls.ts';
import { applyOps } from './ops.ts';
import { buildLowerThird, CLEAN_LOWER_THIRDS } from './lowerThirds.ts';

// With no canvas a letter is 0.62 of the size wide: "Asha Rao" at 100 is 496, 80 over the line and 25 under.
const words = (id: string, text: string, size: number, x: number, y: number, more: object = {}, doc: object = {}) => ({ id, name: id, type: 'text', transform: { position: [x, y] }, text: { text, size, fill: '#ffffff', justify: 'left', ...doc }, ...more });
const band = (id: string, x: number, y: number, w: number, h: number, more: object = {}) => ({ id, name: id, type: 'shape', transform: { position: [x, y], scale: { k: [{ t: 0, v: [0, 100] }, { t: 0.4, v: [100, 100] }] } }, shapes: [{ ty: 'rect', size: [w, h], position: [w / 2, h / 2], roundness: 12 }, { ty: 'gfill', kind: 'linear', start: [0, 0], end: [w, 0], stops: [[0, '#e66610'], [1, '#f1933d']] }], ...more });
const comp = (layers: object[], more: object = {}): Comp => normalizeComp({ w: 1920, h: 1080, fps: 25, duration: 9, layers, ...more })!;
/** A name and a role on two bands, low on the left. */
const two = () => applyOps(comp([words('name', 'Asha Rao', 100, 200, 900), words('role', 'Teacher', 40, 200, 980), band('b1', 180, 810, 600, 125), band('b2', 180, 940, 240, 60)]), [{ op: 'settings', list: 'auto' }]);
const of = (c: Comp, id: string): Layer => grown(c).layers.find((l) => l.id === id)!;
/** A band's left, top, right and bottom as drawn. */
const box = (c: Comp, id: string) => {
  const l = of(c, id);
  const [r, p] = [l.shapes![0] as Extract<ShapeItem, { ty: 'rect' }>, l.transform!.position as Vec];
  const [[w, h], [x, y]] = [r.size as Vec, r.position as Vec];
  return [p[0] + x - w / 2, p[1] + y - h / 2, p[0] + x + w / 2, p[1] + y + h / 2].map((n) => Math.round(n * 10) / 10);
};
const y = (c: Comp, id: string) => (of(c, id).transform!.position as Vec)[1];

test('nothing changes until the words do', () => {
  const c = two();
  assert.equal(grown(c), c);
  assert.equal(grown(readyToGrow(c)).layers, readyToGrow(c).layers);
  assert.deepEqual(growsIn(c)!.plates, [{ layer: 'b1', lines: ['name'] }, { layer: 'b2', lines: ['role'] }]);
  assert.deepEqual(growsIn(c)!.lines.map((l) => l.side), ['bottom', 'bottom']);
});

test('a longer name makes its own band wider, and only that one', () => {
  const c = withWords(two(), ['Asha Rao Iyer']);
  assert.deepEqual(box(c, 'b1'), [180, 810, 780 + 5 * 62, 935]);
  assert.deepEqual(box(c, 'b2'), box(two(), 'b2'));
  const g = of(c, 'b1').shapes![1] as unknown as { end: Vec };
  assert.deepEqual(g.end, [910, 0], 'the run of colours goes to the new end');
  assert.equal((of(c, 'b1').shapes![0] as { roundness: number }).roundness, 12);
  // And back.
  assert.deepEqual(box(withWords(c, ['Asha Rao']), 'b1'), [180, 810, 780, 935]);
});

test('a bigger name makes its band higher, upwards for a title low in the picture', () => {
  const c = withLine(two(), linesOf(two())[0], { size: 200 });
  assert.deepEqual(box(c, 'b1'), [180, 810 - 105, 780 + 496, 935]);
  assert.equal(y(c, 'name'), 900 - 25);
  assert.deepEqual([box(c, 'b2'), y(c, 'role')], [box(two(), 'b2'), 980]);
});

test('a bigger lower line lifts the one over it, band and words', () => {
  const c = withLine(two(), linesOf(two())[1], { size: 80 });
  assert.deepEqual(box(c, 'b2'), [180, 940 - 42, 420 + 7 * 40 * 0.62, 1000].map((n) => Math.round(n * 10) / 10));
  assert.deepEqual([box(c, 'b1'), y(c, 'name')], [[180, 768, 780, 893], 858]);
});

test('high in the picture it goes down', () => {
  const c = comp([words('name', 'Asha Rao', 100, 200, 190), words('role', 'Teacher', 40, 200, 270), band('b1', 180, 100, 600, 125), band('b2', 180, 230, 240, 60)]);
  const next = withLine(c, linesOf(c)[0], { size: 200 });
  assert.deepEqual(box(next, 'b1'), [180, 100, 1276, 330]);
  assert.deepEqual([y(next, 'name'), y(next, 'role'), box(next, 'b2')[1]], [270, 375, 335]);
});

test('two lines on one plate make room for each other, and it goes round both', () => {
  const c = comp([words('name', 'Asha Rao', 100, 200, 900), words('role', 'Teacher', 40, 200, 960), band('p', 180, 800, 600, 190)]);
  const next = withLine(c, linesOf(c)[1], { size: 80 });
  assert.deepEqual(box(next, 'p'), [180, 758, 780, 990], 'the role is still shorter than the name');
  assert.deepEqual([y(next, 'name'), y(next, 'role')], [858, 950]);
});

test('words in the middle and to the right grow their own way', () => {
  const c = comp([words('t', 'Asha Rao', 100, 960, 560, {}, { justify: 'center' }), { ...band('p', 960, 540, 600, 140), shapes: [{ ty: 'rect', size: [600, 140] }, { ty: 'fill', color: '#000000' }] }]);
  assert.deepEqual(box(withWords(applyOps(c, [{ op: 'settings', list: 'auto' }]), ['Asha Rao Iyer']), 'p'), [505, 470, 1415, 610]);
  const r = comp([words('t', 'Asha Rao', 100, 1800, 900, {}, { justify: 'right' }), band('p', 1220, 810, 600, 125)]);
  assert.deepEqual(box(withWords(applyOps(r, [{ op: 'settings', list: 'auto' }]), ['Asha Rao Iyer']), 'p'), [910, 810, 1820, 935]);
});

test('a bar at its end, one along its foot and a plain colour go with it', () => {
  const c = applyOps(comp([
    words('name', 'Asha Rao', 100, 200, 900), band('end', 780, 810, 10, 125), band('foot', 180, 935, 600, 6),
    { id: 'p', name: 'p', type: 'solid', solid: { color: '#112233', w: 600, h: 125 }, transform: { position: [480, 872.5] } },
  ]), [{ op: 'settings', list: 'auto' }]);
  const next = withWords(c, ['Asha Rao Iyer']);
  assert.deepEqual(box(next, 'end'), [1090, 810, 1100, 935]);
  assert.deepEqual(box(next, 'foot'), [180, 935, 1090, 941]);
  const p = of(next, 'p');
  assert.deepEqual([(p.transform!.position as Vec)[0], p.solid!.w, p.transform!.scale], [635, 910, undefined], 'made wider itself, so what hangs on it is not');
});

test('turned off it stays as it is now, turned on it follows again; and both are kept in the project', () => {
  const long = withWords(two(), ['Asha Rao Iyer']);
  assert.equal(goesWithWords(long, 'b1'), true);
  assert.equal(goesWithWords(long, 'name'), undefined);
  const off = withWordsOn(long, 'b1', false);
  assert.equal(goesWithWords(off, 'b1'), false);
  const longer = withWords(off, ['Asha Rao Iyer Nair']);
  assert.deepEqual(box(longer, 'b1'), box(long, 'b1'));
  const kept = normalizeComp(JSON.parse(JSON.stringify(longer)))!;
  assert.deepEqual(kept, longer);
  assert.deepEqual(box(withWordsOn(kept, 'b1', true), 'b1'), [180, 810, 780 + 10 * 62, 935]);
});

test('sized as a whole, one that stands out of its band already, and plates that measure themselves', () => {
  const big = withWholeSize(withWords(two(), ['Asha Rao Iyer']), 2, [180, 1000]);
  assert.deepEqual(box(big, 'b1'), [180, 810, 1090, 935], 'in the space of the layer they all hang on');
  // Made too long before plates went with their words: the next change fits it.
  const out = applyOps(comp([words('name', 'Asha Rao Iyer Nair', 100, 200, 900), band('p', 180, 780, 600, 160)]), [{ op: 'settings', list: 'auto' }]);
  const [, , right] = box(withLine(out, linesOf(out)[0], { size: 101 }), 'p');
  assert.ok(Math.abs(right - (200 + 18 * 62.62 + 20)) < 1, String(right));
  for (const d of CLEAN_LOWER_THIRDS) assert.equal(growsIn(buildLowerThird(d)), null, d.id);
});

test('pictures behind, the ground and a shape turned on its side are left alone', () => {
  const c = comp([words('t', 'Asha Rao', 100, 200, 900), { id: 'g', type: 'solid', solid: { color: '#000000', w: 1920, h: 1080 } }, { ...band('r', 180, 810, 600, 125), transform: { position: [180, 810], rotation: 5 } }]);
  assert.equal(growsIn(c), null);
});

const auto = (c: Comp) => applyOps(c, [{ op: 'settings', list: 'auto' }]);

test('a name too long for its band already: the band goes round it at the next change, no higher and nothing moved', () => {
  const c = auto(comp([words('name', 'Asha Rao Iyer Nair', 100, 200, 900), words('top', 'Welcome', 40, 200, 780), band('p', 180, 810, 600, 125), band('p0', 180, 745, 240, 50)]));
  const next = withWords(c, ['Asha Rao Iyer Naik']);
  assert.deepEqual(box(next, 'p'), [180, 810, 200 + 18 * 62 + 20, 935]);
  assert.deepEqual([y(next, 'name'), y(next, 'top'), box(next, 'p0')], [900, 780, [180, 745, 420, 795]]);
  // Turning one off before any word is changed changes nothing.
  const off = withWordsOn(c, 'p0', false);
  assert.deepEqual([box(off, 'p'), box(off, 'p0')], [[180, 810, 780, 935], [180, 745, 420, 795]]);
});

test('a card, a panel and a strip with room to spare grow only when the words need it', () => {
  const card = auto(comp([words('t', 'Asha Rao', 100, 300, 400), band('card', 240, 160, 1400, 760)]));
  assert.deepEqual(box(withWords(card, ['Asha Rao Iyer Nair']), 'card'), [240, 160, 1640, 920]);
  assert.deepEqual(box(withLine(card, linesOf(card)[0], { size: 160 }), 'card'), [240, 160, 1640, 920]);
  assert.deepEqual(box(withWords(card, ['Asha Rao Iyer Nair and all of us']), 'card'), [240, 160, 300 + 32 * 62 + 60, 920]);
  const panel = comp([words('t', 'Asha Rao', 100, 350, 540, {}, { justify: 'center' }), band('panel', 0, 0, 700, 1080)]);
  assert.deepEqual(box(withLine(panel, linesOf(panel)[0], { size: 50 }), 'panel'), [0, 0, 700, 1080]);
  const strip = comp([words('t', 'Asha Rao', 100, 200, 950), band('strip', 0, 780, 1920, 300)]);
  assert.deepEqual(box(withLine(strip, linesOf(strip)[0], { size: 50 }), 'strip'), [0, 780, 1920, 1080]);
  const ground = comp([words('t', 'Asha Rao', 100, 200, 950), { id: 'g', type: 'shape', transform: { position: [960, 540] }, shapes: [{ ty: 'group', items: [{ ty: 'rect', size: [1920, 1080] }, { ty: 'fill', color: '#000000' }] }] }]);
  assert.equal(growsIn(ground), null);
});

test('a disc stays round, and a mark behind some of the words is not their plate', () => {
  const disc = auto(comp([words('n', '9', 100, 500, 535, {}, { justify: 'center' }), { id: 'c', type: 'shape', transform: { position: [500, 500] }, shapes: [{ ty: 'ellipse', size: [200, 200] }, { ty: 'fill', color: '#ff0000' }] }]));
  assert.equal(of(withWords(disc, ['10']), 'c').transform!.scale, undefined);
  const s = of(withWords(disc, ['100']), 'c').transform!.scale as Vec;
  assert.ok(s[0] === s[1] && s[0] > 120 && s[0] < 140, String(s));
  const mark = comp([words('t', 'Peace is within you', 100, 200, 560), band('m', 190, 470, 330, 120)]);
  assert.equal(growsIn(mark), null);
});

test('one title after another at the same place: each its own', () => {
  const c = auto(comp([words('a', 'Asha Rao', 100, 200, 900, { out: 4 }), band('pa', 180, 810, 600, 125, { out: 4 }), words('b', 'Ravi Das', 100, 200, 900, { in: 5 }), band('pb', 180, 810, 600, 125, { in: 5 })]));
  assert.deepEqual(growsIn(c)!.plates.map((p) => p.lines), [['a'], ['b']]);
  const next = withWords(c, ['Asha Rao Iyer']);
  assert.deepEqual([box(next, 'pa')[2], box(next, 'pb')[2]], [1090, 780]);
});

test('a scale given as one number is that both ways', () => {
  const c = auto(comp([words('name', 'Asha Rao', 50, 200, 900, { transform: { position: [200, 900], scale: 200 } }), band('p', 180, 810, 600, 125, { transform: { position: [180, 810], scale: { k: [{ t: 0, v: 0 }, { t: 0.4, v: 100 }] } } })]));
  const next = withWords(c, ['Asha Rao Iyer']);
  assert.deepEqual(box(next, 'p'), [180, 810, 1090, 935]);
  assert.ok(!/NaN|null/.test(JSON.stringify(grown(next))));
});

test('outlines, mattes, inner frames and full-width rules', () => {
  const c = auto(comp([
    words('name', 'Asha Rao', 100, 200, 900, { matte: { layer: 'seen', mode: 'alpha' } }), words('o', '', 100, 200, 900, {}, { text: { x: 'thisComp.layer("name").text.sourceText' } }),
    band('seen', 194, 824, 572, 97), band('frame', 194, 824, 572, 97), words('role', 'Teacher', 40, 200, 980),
    band('b1', 180, 810, 600, 125), band('b2', 180, 940, 240, 60), band('rule', 0, 1000, 1920, 4),
  ]));
  const high = withLine(c, linesOf(c).find((l) => l.at[0].layer === 'role')!, { size: 80 });
  assert.deepEqual([y(high, 'name'), y(high, 'o'), box(high, 'seen')[1], box(high, 'frame')[1]], [858, 858, 782, 782]);
  assert.deepEqual(box(high, 'rule'), [0, 1000, 1920, 1004]);
  const long = withWords(c, ['Asha Rao Iyer']);
  assert.deepEqual([box(long, 'seen'), box(long, 'frame'), box(long, 'b1')[2]], [[194, 824, 1076, 921], [194, 824, 1076, 921], 1090]);
});

test('words that hang on their own band grow it too', () => {
  const shape = auto(comp([words('name', 'Asha Rao', 100, 20, 90, { parent: 'p' }), band('p', 180, 810, 600, 125)]));
  const next = withLine(withWords(shape, ['Asha Rao Iyer']), linesOf(shape)[0], { size: 200 });
  assert.deepEqual([box(next, 'p')[1], box(next, 'p')[3], y(next, 'name')], [705, 935, 65]);
  const plain = auto(comp([words('name', 'Asha Rao', 100, 20, 90, { parent: 'p' }), { id: 'p', type: 'solid', solid: { color: '#000000', w: 600, h: 125 }, transform: { position: [480, 872.5] } }]));
  const big = withLine(plain, linesOf(plain)[0], { size: 200 });
  const [p, l] = [of(big, 'p'), of(big, 'name')];
  assert.deepEqual([p.solid, p.transform!.position, l.transform!.position], [{ color: '#000000', w: 1096, h: 230 }, [728, 820], [20, 170]]);
});

test('its words taken away, the band stays; a line dragged past another moves only itself', () => {
  const c = two();
  assert.deepEqual(box(withWords(c, [undefined, '']), 'b2'), [180, 940, 420, 1000]);
  const big = withLine(c, linesOf(c)[1], { size: 80 });
  const past = withLine(big, linesOf(big)[1], { y: 700 });
  assert.equal(y(past, 'name'), y(big, 'name'));
});

test('for Motion and AI apps it is made as big as it is drawn, and a plate they size is that size', () => {
  const long = withWordsOn(withWords(two(), ['Asha Rao Iyer']), 'b2', false);
  assert.equal(grownForGood(long), long, 'with nothing to measure on it is left as it is');
  guessing.on = true;
  try {
    const made = grownForGood(long);
    assert.equal(made.grows, undefined);
    assert.deepEqual(made.layers.map((l) => l.shapes ?? l.transform!.position), grown(long).layers.map((l) => l.shapes ?? l.transform!.position));
    const kept = normalizeComp(JSON.parse(JSON.stringify(made)))!;
    assert.deepEqual([goesWithWords(kept, 'b1'), goesWithWords(kept, 'b2')], [true, false], 'one turned off stays off');
    assert.equal(goesWithWords(withWordsOn(kept, 'b2', true), 'b2'), true);
    assert.deepEqual(box(withWords(kept, ['Asha Rao']), 'b1'), [180, 810, 780, 935]);
  } finally {
    guessing.on = false;
  }
  const sized = applyOps(long, [{ op: 'set', layer: 'b1', path: 'shapes.0.size', value: [1600, 125] }, { op: 'set', layer: 'b1', path: 'shapes.0.position', value: [800, 62.5] }]);
  assert.deepEqual(box(sized, 'b1'), [180, 810, 1780, 935]);
});

test('a bar as high as both bands goes along both, and one a little past its band with that', () => {
  const c = comp([words('name', 'Asha Rao', 100, 200, 900), words('role', 'Teacher', 40, 200, 980), band('b1', 180, 810, 600, 125), band('b2', 180, 940, 240, 60), band('bar', 172, 810, 8, 190)]);
  assert.deepEqual(box(withLine(c, linesOf(c)[1], { size: 80 }), 'bar'), [172, 768, 180, 1000]);
  assert.deepEqual(box(withLine(c, linesOf(c)[0], { size: 200 }), 'bar'), [172, 705, 180, 1000]);
  const one = comp([words('name', 'Asha Rao', 100, 200, 900), band('b1', 180, 810, 600, 125), band('bar', 172, 790, 8, 165)]);
  assert.deepEqual(box(withLine(one, linesOf(one)[0], { size: 200 }), 'bar'), [172, 685, 180, 955]);
});

test('a band recoloured or rounded by an op still goes with its words; one sized by an op does not', () => {
  const long = withWords(two(), ['Asha Rao Iyer']);
  for (const [path, value] of [['shapes.1.stops.0.1', '#00ff00'], ['shapes.0.roundness', 4]] as const) assert.deepEqual(box(applyOps(long, [{ op: 'set', layer: 'b1', path, value }]), 'b1'), box(long, 'b1'), path);
  assert.deepEqual(box(applyOps(long, [{ op: 'set', layer: 'b1', path: 'shapes.0.size', value: [600, 125] }]), 'b1'), [180, 810, 780, 935]);
  assert.equal(applyOps(long, [{ op: 'set', layer: 'b1', path: 'transform.scale', value: [120, 100] }]).grows!.plates.length, 1);
});
