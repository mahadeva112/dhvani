import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boxIn, compSize, coveredBox, easedMove, graphicComp, likenessOf, normalizeGraphics, placeGraphic, poseOf, readyLangs, refitCopies, seconds, thinKeys, type CopyPart, type Graphic, type PartKey } from './graphicCopy.ts';
import { normalizeComp, type Keyed, type Vec } from './comp/model.ts';
import { bezierEase } from './comp/value.ts';
import { copyLanes } from './motionCopy.ts';
import { normalizeTextItems } from './textOverlay.ts';

const settled = { x: 0, y: 0, sx: 1, sy: 1, o: 1 };
const part = (id: string, o: Partial<CopyPart>): CopyPart => ({ id, name: id, kind: 'shape', form: 'rect', box: { x: 0.1, y: 0.7, w: 0.5, h: 0.15 }, color: '#e4572e', in: null, out: null, from: 0, to: 4, z: 0, fit: 97, edit: {}, ...o });
const graphic = (): Graphic => ({
  id: 'g1',
  name: 'Lower third',
  start: 1,
  end: 5,
  aspect: 16 / 9,
  words: { Hindi: { title: 'इनर इंजीनियरिंग' }, Bengali: {} },
  parts: [
    part('bar', { in: { keys: [{ t: 0, ...settled, x: -0.6 }, { t: 0.5, ...settled }], curve: [0.2, 0.6, 0.35, 1] }, out: { keys: [{ t: 3.6, ...settled }, { t: 4, ...settled, x: -0.6 }] } }),
    part('title', { kind: 'text', form: 'text', text: 'INNER ENGINEERING', box: { x: 0.2, y: 0.74, w: 0.35, h: 0.05 }, letter: 0.066, base: 0.79, color: '#ffffff', z: 2, from: 0.6, order: { by: 'letter', step: 0.022 }, face: { kind: 'sans', font: 'Arial', weight: 800 }, in: { keys: [{ t: 0.6, ...settled, y: 0.06, o: 0 }, { t: 1, ...settled }] } }),
    part('ring', { form: 'ring', box: { x: 0.02, y: 0.65, w: 0.13, h: 0.23 }, stroke: 0.007, z: 1, drawFrom: 0, in: { keys: [{ t: 0.5, ...settled, d: 0 }, { t: 1.1, ...settled, d: 1 }] } }),
  ],
});

test('keys: a straight run is two keys, an eased one is two and a curve, a bounce keeps its turns', () => {
  const at = (n: number, f: (p: number) => Partial<PartKey>): PartKey[] => Array.from({ length: n }, (_, i) => ({ ...settled, ...f(i / (n - 1)), t: i / 30 }));
  assert.equal(thinKeys(at(16, (p) => ({ x: p - 1 }))).length, 2);
  const eased = easedMove(at(16, (p) => ({ x: bezierEase([0.16, 1, 0.3, 1], p) - 1 })));
  assert.equal(eased.keys.length, 2);
  assert.ok(eased.curve, 'a curve to bend');
  for (const p of [0.1, 0.3, 0.6]) assert.ok(Math.abs(bezierEase(eased.curve!, p) - bezierEase([0.16, 1, 0.3, 1], p)) < 0.08, String(eased.curve));
  const bounce = easedMove(at(24, (p) => ({ y: Math.cos(p * 14) * Math.exp(-4 * p) * 0.3 })));
  assert.ok(bounce.keys.length > 4 && !bounce.curve);
});

test('the comp: clear, in order, the words given, letters one after another as long as in the reference', () => {
  const c = graphicComp(graphic(), 'Hindi');
  assert.equal(c.bg, undefined);
  assert.deepEqual(c.layers.map((l) => l.id), ['title', 'ring', 'bar']);
  assert.deepEqual([c.w, c.h, c.duration], [1920, 1080, 4]);
  assert.ok(normalizeComp(c), 'an ordinary comp');
  const title = c.layers[0];
  assert.equal(title.text!.text, 'इनर इंजीनियरिंग');
  assert.ok(title.text!.animators!.length >= 2);
  const bar = c.layers[2].transform!.position as Keyed<Vec>;
  assert.equal(bar.k[0].t, 0);
  assert.ok(bar.k[0].v[0] < 0, 'starts off the picture');
  assert.deepEqual(bar.k[0].e, [0.2, 0.6, 0.35, 1]);
  const ring = c.layers[1].shapes![0];
  assert.ok(ring.ty === 'group' && ring.items.some((i) => i.ty === 'trim'), 'the ring draws itself');
});

test('no words in a language: its texts are left out, never made up', () => {
  const g = graphic();
  assert.deepEqual(readyLangs(g, ['Hindi', 'Bengali']), ['Hindi']);
  assert.ok(!graphicComp(g, 'Bengali').layers.some((l) => l.type === 'text'));
  assert.equal(graphicComp(g, null).layers[0].text!.text, 'INNER ENGINEERING');
});

test('a longer clip holds longer: the way out stays at its end', () => {
  const c = graphicComp(graphic(), 'Hindi', { length: 6 });
  const bar = c.layers.find((l) => l.id === 'bar')!.transform!.position as Keyed<Vec>;
  assert.equal(bar.k.at(-1)!.t, 6);
  assert.equal(c.layers.find((l) => l.id === 'bar')!.out, 6);
});

test('what the user changes: speed, shift, a ready motion, no way in, a layer left out', () => {
  const g = graphic();
  const bar = g.parts[0];
  assert.ok(likenessOf(bar) === 97);
  bar.edit = { speed: 2 };
  assert.ok(Math.abs(poseOf(bar, 0.25)!.x) < 1e-6, 'twice as fast');
  assert.ok(likenessOf(bar) < 97);
  bar.edit = { shift: 0.5 };
  assert.equal(poseOf(bar, 0.4), null);
  bar.edit = { motion: 'pop' };
  assert.equal(poseOf(bar, 0)!.sx, 0);
  bar.edit = { noIn: true };
  assert.equal(poseOf(bar, 0)!.x, 0);
  bar.edit = { off: true };
  assert.ok(!graphicComp(g, 'Hindi').layers.some((l) => l.id === 'bar'));
});

test('a bar that follows the words is as wide as they are, from the same left edge', () => {
  const g = graphic();
  const { w, h } = compSize(g.aspect);
  g.parts[0].edit = { follow: true };
  g.words.Hindi.title = 'योग';
  const short = boxIn(g, g.parts[0], 'Hindi', w, h);
  assert.equal(short.x, 0.1);
  assert.ok(short.w < 0.4, String(short.w));
});

test('on the timeline: one clip a language, or a track for each layer; put again, it stays where it is', () => {
  const g = graphic();
  g.words.Bengali.title = 'ইনার ইঞ্জিনিয়ারিং';
  const one = placeGraphic([], g, ['Hindi', 'Bengali'], { at: 3, limit: 60, split: false, ref: 'ref.mp4' });
  assert.equal(one.made.length, 2);
  assert.deepEqual([one.made[0].start, one.made[0].end], [3, 3 + seconds(g)]);
  assert.deepEqual(copyLanes(one.texts).map((l) => l.label), ['T3', 'T4']);
  const moved = one.texts.map((t) => ({ ...t, start: t.start + 5, end: t.end + 5 }));
  const again = placeGraphic(moved, g, ['Hindi', 'Bengali'], { at: 3, limit: 60, split: false });
  assert.equal(again.made[0].start, 8);
  assert.equal(again.made[0].id, one.made[0].id);
  const split = placeGraphic(moved, g, ['Hindi'], { at: 3, limit: 60, split: true });
  const hindi = split.texts.filter((t) => t.copy!.lane === 'Hindi');
  assert.deepEqual(hindi.map((t) => t.comp!.layers.length), [1, 1, 1]);
  assert.equal(copyLanes(split.texts).filter((l) => l.part).length, 3);
  assert.equal(split.texts.filter((t) => t.copy!.lane === 'Bengali').length, 1, 'the other language is left as it was');
  // Kept with the project as it is.
  assert.deepEqual(normalizeTextItems(split.texts)[0].copy, split.texts[0].copy);
});

test('a copy made longer on the timeline is made again to that length; one changed in Motion is left alone', () => {
  const g = graphic();
  const { texts } = placeGraphic([], g, ['Hindi'], { at: 0, limit: 60, split: false });
  const long = refitCopies([{ ...texts[0], end: 7 }], [g]);
  assert.equal(long[0].comp!.duration, 7);
  const own = refitCopies([{ ...texts[0], end: 7, copy: { ...texts[0].copy!, own: true } }], [g]);
  assert.equal(own[0].comp!.duration, 4);
});

test('kept and read back: whole graphics only; and where one is, to keep the subtitles off it', () => {
  const g = graphic();
  assert.deepEqual(normalizeGraphics(JSON.parse(JSON.stringify([g, { id: 'x' }, null])))[0], JSON.parse(JSON.stringify(g)));
  assert.equal(normalizeGraphics([{ id: 'x' }]).length, 0);
  const box = coveredBox(g, 'Hindi')!;
  assert.ok(Math.abs(box.y - 0.65) < 1e-6);
});

test('a copy of the copy follows too; taken apart into tracks and back, each keeps its place', () => {
  const g = graphic();
  const { texts } = placeGraphic([], g, ['Hindi'], { at: 2, limit: 60, split: false });
  const twice = [...texts, { ...texts[0], id: 'again', start: 20, end: 24 }];
  g.words.Hindi.title = 'योग';
  const next = placeGraphic(twice, g, ['Hindi'], { at: 0, limit: 60, split: false }).texts;
  assert.deepEqual(next.map((t) => [t.start, t.text]), [[2, 'योग'], [20, 'योग']]);
  const apart = placeGraphic(texts, g, ['Hindi'], { at: 0, limit: 60, split: true }).texts;
  assert.equal(apart.length, 3);
  assert.ok(apart.every((t) => t.start === 2));
  const back = placeGraphic(apart, g, ['Hindi'], { at: 0, limit: 60, split: false }).texts;
  assert.deepEqual(back.map((t) => [t.start, t.comp!.layers.length]), [[2, 3]]);
});
