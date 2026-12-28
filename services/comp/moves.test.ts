import test from 'node:test';
import assert from 'node:assert/strict';
import type { Comp, Key, Keyed, Layer, PathData, Vec } from './model.ts';
import { normalizeComp } from './model.ts';
import { applyOps } from './ops.ts';
import { easeAt, easeOf, headingAt, propAt, valueOf } from './value.ts';
import { smoothWay } from './motionPath.ts';
import { matchPaths, morph } from './morph.ts';
import { SHAPE_NAMES, namedShape, pathFrom } from './shapeLibrary.ts';
import { flatten, pathBounds, svgPath } from './path.ts';
import { layerHandles } from './render.ts';
import { gapOf, paceOf, ranks } from './several.ts';
import { heardAt, measure, tuneComp, tuneTexts, wordOf, type ProjectSound, type SaidWordAt } from './heard.ts';
import { compToLottie, lottieToComp } from './lottie.ts';
import { svgToLayers } from './svg.ts';
import { unreadIn } from './unread.ts';
import { peaksBuilder } from '../waveform.ts';

const near = (a: number, b: number, eps = 1e-3, what = '') => assert.ok(Math.abs(a - b) < eps, `${what} ${a} ≉ ${b}`);
const comp = (layers: Partial<Layer>[], more: Partial<Comp> = {}): Comp => normalizeComp({ w: 1920, h: 1080, fps: 30, duration: 4, layers, ...more })!;
const dist = (a: number[], b: number[]) => Math.hypot(...a.map((x, d) => x - b[d]));

// ---- Curved ways -------------------------------------------------------------

const bow: Keyed<Vec> = { k: [{ t: 0, v: [0, 0], o: [0, -400] }, { t: 2, v: [1000, 0], i: [0, -400] }] };
test('a place with handles goes round by the curve, at an even pace along it', () => {
  assert.deepEqual(valueOf(bow, 0), [0, 0]);
  assert.deepEqual(valueOf(bow, 2), [1000, 0]);
  const mid = valueOf(bow, 1);
  near(mid[0], 500, 0.5);
  near(mid[1], -300, 0.5);
  const steps = Array.from({ length: 20 }, (_, n) => dist(valueOf(bow, n / 10), valueOf(bow, (n + 1) / 10)));
  assert.ok(Math.max(...steps) / Math.min(...steps) < 1.06, `${Math.min(...steps)}-${Math.max(...steps)}`);
});
test('without handles nothing has changed: straight, and past the key with a back ease', () => {
  const p: Keyed<Vec> = { k: [{ t: 0, v: [0, 0] }, { t: 1, v: [100, 50] }] };
  assert.deepEqual(valueOf(p, 0.5), [50, 25]);
  assert.deepEqual(propAt({ k: [{ t: 0, v: 0, e: 'hold' }, { t: 1, v: 9 }] }, 0, 0.9), 0);
});
test('a spring runs on straight past the end of a curved way and comes back to it', () => {
  const p: Keyed<Vec> = { k: [{ ...bow.k[0], e: { spring: 2, strength: 80 } }, bow.k[1]] };
  const all = Array.from({ length: 60 }, (_, n) => valueOf(p, n / 30));
  assert.ok(all.some((v) => v[1] > 20), 'goes under the line it ends on');
  assert.ok(all.every((v) => v.every(Number.isFinite)));
});
test('one speed over the whole way: no slowing at the keys between', () => {
  const k: Key<Vec>[] = [{ t: 0, v: [0, 0], e: 'linear' }, { t: 1, v: [100, 0], e: [0.42, 0, 0.58, 1] }, { t: 4, v: [900, 0] }];
  near(valueOf({ k, even: true }, 2)[0], 450, 0.01);
  near(valueOf({ k }, 1)[0], 100, 0.01);
  const held: Keyed<Vec> = { k: k.map((x) => ({ ...x, e: 'hold' })), even: true };
  assert.ok(valueOf(held, 2)[0] > 0, 'a held key does not stop an even way');
});
test('heading: along the curve, kept while it stands, taken from the next move before the first', () => {
  near(headingAt(bow, 0)!, -90, 0.5);
  near(headingAt(bow, 1)!, 0, 0.5);
  near(headingAt(bow, 2)!, 90, 0.5);
  const stands: Keyed<Vec> = { k: [{ t: 0, v: [5, 5] }, { t: 1, v: [5, 5] }, { t: 2, v: [5, 105] }, { t: 3, v: [5, 105] }] };
  near(headingAt(stands, 0.5)!, 90);
  near(headingAt(stands, 2.5)!, 90);
  assert.equal(headingAt({ k: [{ t: 0, v: [1, 1] }, { t: 1, v: [1, 1] }] }, 0.5), null);
});
test('a layer that faces its way is turned on the picture, on top of its own rotation', () => {
  const c = comp([{ id: 'a', type: 'shape', shapes: [{ ty: 'rect', size: [100, 10] }], orient: true, orientAngle: 10, transform: { rotation: 5, position: bow } }]);
  const turn = (t: number) => { const m = layerHandles(c, 'a', t)!.matrix; return (Math.atan2(m[1], m[0]) * 180) / Math.PI; };
  near(turn(1), 15, 0.6);
  near(turn(0), -75, 0.6);
  const x = comp([{ id: 'a', type: 'shape', shapes: [], orient: true, transform: { position: { x: '[time * 100, time * 100]', v: [0, 0] } } }]);
  const m = layerHandles(x, 'a', 1)!.matrix;
  near((Math.atan2(m[1], m[0]) * 180) / Math.PI, 45, 0.1);
});
test('way: bends straight keys through every one of them, and straightens them again', () => {
  const c = comp([{ id: 'a', type: 'null', transform: { position: { k: [{ t: 0, v: [0, 0] }, { t: 1, v: [500, 300] }, { t: 2, v: [1000, 0] }] } } }]);
  const bent = applyOps(c, [{ op: 'way', layer: 'a', way: 'curved', even: true }]);
  const p = bent.layers[0].transform!.position as Keyed<Vec>;
  assert.equal(p.even, true);
  assert.ok(p.k[0].o && p.k[1].i && p.k[1].o && p.k[2].i);
  near(p.k[1].i![1], 0, 0.5, 'level at the top');
  assert.deepEqual(valueOf({ k: p.k }, 1), [500, 300]);
  const back = applyOps(bent, [{ op: 'way', layer: 'a', way: 'straight', even: false }]).layers[0].transform!.position as Keyed<Vec>;
  assert.deepEqual(back, { k: [{ t: 0, v: [0, 0] }, { t: 1, v: [500, 300] }, { t: 2, v: [1000, 0] }] });
  const two = smoothWay([{ t: 0, v: [0, 0] }, { t: 1, v: [600, 0] }]);
  assert.ok(valueOf({ k: two }, 0.5)[1] < -80, 'two keys make an arc upwards');
  assert.throws(() => applyOps(comp([{ id: 'a', type: 'null' }]), [{ op: 'way', layer: 'a', way: 'curved' }]), /two keys/);
});
test('a key put on a curve keeps the curve; a key changed keeps its handles and its ease; moved, all of it', () => {
  const c = comp([{ id: 'a', type: 'null', transform: { position: { k: [{ ...bow.k[0], e: 'linear' }, bow.k[1]] } } }]);
  const before = Array.from({ length: 21 }, (_, n) => valueOf(bow, n / 10));
  const at = valueOf(bow, 0.7);
  const put = applyOps(c, [{ op: 'key', layer: 'a', path: 'transform.position', t: 0.7, v: at }]).layers[0].transform!.position as Keyed<Vec>;
  assert.equal(put.k.length, 3);
  before.forEach((v, n) => assert.ok(dist(v, valueOf(put, n / 10)) < 1.5, `at ${n / 10}`));
  const moved = applyOps(c, [{ op: 'key', layer: 'a', path: 'transform.position', t: 0, v: [10, 10] }, { op: 'moveKey', layer: 'a', path: 'transform.position', t: 0, to: 0.5 }]).layers[0].transform!.position as Keyed<Vec>;
  assert.deepEqual(moved.k[0], { t: 0.5, v: [10, 10], e: 'linear', o: [0, -400] });
  const off = applyOps(c, [{ op: 'key', layer: 'a', path: 'transform.position', t: 0, o: null, e: 'spring' }]).layers[0].transform!.position as Keyed<Vec>;
  assert.deepEqual(off.k[0], { t: 0, v: [0, 0], e: { spring: 3, strength: 55 } });
  assert.throws(() => applyOps(c, [{ op: 'key', layer: 'a', path: 'transform.position', t: 1.3 }]), /needs its value/);
});

// ---- Springs --------------------------------------------------------------------

test('springs and bounces start and end on their keys, swing as often as asked, and only a spring goes past', () => {
  for (const e of [easeOf('spring')!, easeOf('bounce')!, { spring: 6, strength: 100 }, { bounce: 7, strength: 0 }] as const) {
    assert.equal(easeAt(e, 0), 0);
    assert.equal(easeAt(e, 1), 1);
    near(easeAt(e, 0.999), 1, 0.05);
  }
  const over = (e: Parameters<typeof easeAt>[0]) => { let n = 0; let was = false; for (let x = 0; x <= 1; x += 0.001) { const up = easeAt(e, x) > 1.0005; if (up && !was) n++; was = up; } return n; };
  assert.equal(over({ spring: 3, strength: 70 }), 3);
  assert.equal(over({ bounce: 3, strength: 70 }), 0);
  assert.ok(Math.max(...Array.from({ length: 100 }, (_, n) => easeAt({ spring: 3, strength: 90 }, n / 100))) > Math.max(...Array.from({ length: 100 }, (_, n) => easeAt({ spring: 3, strength: 10 }, n / 100))));
  assert.deepEqual(easeOf({ spring: 99, strength: -4 }), { spring: 12, strength: 0 });
  assert.equal(easeOf({ wobble: 3 }), undefined);
  assert.deepEqual((comp([{ id: 'a', type: 'null', transform: { scale: { k: [{ t: 0, v: [0, 0], e: 'bounce' as never }, { t: 1, v: [100, 100] }] } } }]).layers[0].transform!.scale as Keyed<Vec>).k[0].e, { bounce: 3, strength: 50 });
});

// ---- Shapes into shapes -----------------------------------------------------------

const area = (p: PathData) => { const { pts } = flatten(p, 24); return Math.abs(pts.reduce((s, a, n) => { const b = pts[(n + 1) % pts.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) / 2); };
test('any shape goes into any other: the same outline at both ends, never collapsing on the way', () => {
  for (const a of SHAPE_NAMES) for (const b of SHAPE_NAMES) {
    if (a === b) continue;
    const [from, to] = [namedShape(a, 400), namedShape(b, 400)];
    const [x, y] = matchPaths(from, to, 0);
    assert.equal(x.v.length, y.v.length, `${a} ${b}`);
    near(area(x) / area(from), 1, 0.01, `${a} as it was`);
    near(area(y) / area(to), 1, 0.01, `${b} as it was`);
    const half = morph(from, to, 0.5, 0);
    assert.ok(half.v.flat().every(Number.isFinite));
    assert.ok(area(half) > 0.45 * Math.min(area(from), area(to)), `${a} → ${b}: ${Math.round(area(half))} of ${Math.round(area(from))}, ${Math.round(area(to))}`);
  }
});
test('morph: a turn asked for twists it, the same points go point to point, an open line into a closed shape', () => {
  const [c, s] = [namedShape('circle', 400), namedShape('star', 400)];
  assert.notDeepEqual(morph(c, s, 0.5, 25).v, morph(c, s, 0.5).v);
  const [p, q] = [svgPath('M0 0L10 0L10 10Z')[0], svgPath('M0 0L30 0L10 30Z')[0]];
  assert.deepEqual(morph(p, q, 0.5).v, [[0, 0], [20, 0], [10, 20]]);
  const open = morph(svgPath('M-100 0L100 0')[0], c, 0.5);
  assert.ok(open.v.length >= 4 && open.v.flat().every(Number.isFinite));
  const comp1 = applyOps(comp([{ id: 'a', type: 'shape', shapes: [{ ty: 'path', path: 'circle' as never }, { ty: 'fill', color: '#fff000' }] }]), [
    { op: 'key', layer: 'a', path: 'shapes.0.path', t: 0, v: { shape: 'circle', size: 500 } },
    { op: 'key', layer: 'a', path: 'shapes.0.path', t: 1, v: 'heart', e: 'easeInOut' },
  ]);
  const path = (comp1.layers[0].shapes![0] as { path: Keyed<PathData> }).path;
  near(pathBounds([path.k[0].v]).w, 500, 0.5);
  assert.notEqual(path.k[0].v.v.length, path.k[1].v.v.length);
  assert.ok(area(propAt(path, path.k[0].v, 0.5)) > 20000);
  assert.throws(() => applyOps(comp1, [{ op: 'key', layer: 'a', path: 'shapes.0.path', t: 2, v: { shape: 'blob' } }]), /no shape "blob"/);
});
test('paths by name or as SVG text, in a whole comp too; what is not known is named', () => {
  const c = comp([{ id: 'a', type: 'shape', shapes: [{ ty: 'path', path: { d: 'M0 0H100V50H0Z', size: 300, at: [10, 20] } as never }] }]);
  const p = (c.layers[0].shapes![0] as { path: PathData }).path;
  assert.deepEqual(pathBounds([p]), { x: -140, y: -55, w: 300, h: 150 });
  assert.equal(pathFrom({ shape: 'square', type: 'range' })!.c, true);
  // A letter selector's shape and a particle's are not paths.
  const kept = comp([{ id: 't', type: 'text', text: { text: 'A', animators: [{ props: {}, selectors: [{ type: 'range', shape: 'square' }] }] } }, { id: 'p', type: 'shape', particles: { shape: 'circle' } }]);
  assert.deepEqual(kept.layers[0].text!.animators![0].selectors[0], { type: 'range', shape: 'square' });
  assert.deepEqual(kept.layers[1].particles, { shape: 'circle' });
  const bad = unreadIn({ layers: [{ id: 'a', type: 'shape', shapes: [{ ty: 'path', path: { k: [{ t: 0, v: 'blob', e: 'wobbly' }] } }], moves: { to: 'drums' }, cue: {} }] }).join('\n');
  assert.match(bad, /no shape "blob"/);
  assert.match(bad, /no ease "wobbly"/);
  assert.match(bad, /moves is/);
  assert.match(bad, /cue needs/);
});

// ---- Several layers ---------------------------------------------------------------

const five = () => comp(['a', 'b', 'c', 'd', 'e'].map((id, n) => ({ id, type: 'text', text: { text: id }, in: 0.3, transform: { position: n ? [200 + n * 300, 600] : { k: [{ t: 0.3, v: [200, 900], e: 'outBack' as never }, { t: 1, v: [200, 500] }] } } })));
test('stagger: each comes in after the other with its keys, in any order, and again from the same place', () => {
  assert.deepEqual([ranks(5, 'middle'), ranks(4, 'middle'), ranks(3, 'last')], [[2, 1, 0, 1, 2], [1, 0, 0, 1], [2, 1, 0]]);
  assert.deepEqual([...ranks(7, 'mixed')].sort(), [0, 1, 2, 3, 4, 5, 6]);
  const c = applyOps(five(), [{ op: 'stagger', gap: 0.2 }]);
  assert.deepEqual(c.layers.map((l) => l.in), [0.3, 0.5, 0.7, 0.9, 1.1]);
  assert.deepEqual(c.layers.map((l) => l.start ?? 0), [0, 0.2, 0.4, 0.6, 0.8]);
  assert.deepEqual(gapOf(c, ['a', 'b', 'c', 'd', 'e']), { gap: 0.2, order: 'first' });
  const again = applyOps(c, [{ op: 'stagger', gap: 0.1, order: 'middle' }]);
  assert.deepEqual(again.layers.map((l) => l.in), [0.5, 0.4, 0.3, 0.4, 0.5]);
  assert.equal(gapOf(again, ['a', 'b', 'c', 'd', 'e']).order, 'middle');
  assert.deepEqual(applyOps(five(), [{ op: 'stagger', layers: ['c', 'a', 'e'], gap: 0.2 }]).layers.map((l) => l.in), [0.5, 0.3, 0.3, 0.3, 0.7], 'in the order they are named');
  assert.throws(() => applyOps(five(), [{ op: 'stagger', layers: ['a'], gap: 1 }]), /2 or more/);
});
test('speed: what is seen as it comes in stays, the rest goes quicker', () => {
  const c = applyOps(applyOps(five(), [{ op: 'stagger', gap: 0.2 }]), [{ op: 'speed', by: 200 }]);
  assert.equal(paceOf(c.layers[0]), 200);
  const at = (t: number) => layerHandles(c, 'a', t)!.anchor;
  near(at(0.3)[1], 900);
  near(at(0.65)[1], 500);
  assert.equal(paceOf(applyOps(c, [{ op: 'speed', by: 100 }]).layers[0]), 100);
});
test('same motion: the others rise as the first does, each to its own place', () => {
  const c = applyOps(five(), [{ op: 'sameMotion', as: 'a' }, { op: 'stagger', gap: 0.2 }]);
  near(layerHandles(c, 'c', 0.7)!.anchor[1], 1000);
  near(layerHandles(c, 'c', 2)!.anchor[1], 600);
  near(layerHandles(c, 'c', 2)!.anchor[0], 800);
  const sized = applyOps(comp([
    { id: 'a', type: 'null', transform: { scale: { k: [{ t: 0, v: [0, 0] }, { t: 1, v: [100, 100] }] }, opacity: { k: [{ t: 0, v: 0 }, { t: 1, v: 100 }] } } },
    { id: 'b', type: 'null', transform: { scale: [50, 50], opacity: 60 } },
  ]), [{ op: 'sameMotion', as: 'a', layers: ['b'] }]);
  assert.deepEqual((sized.layers[1].transform!.scale as Keyed<Vec>).k.map((k) => k.v), [[0, 0], [50, 50]]);
  assert.deepEqual((sized.layers[1].transform!.opacity as Keyed<number>).k.map((k) => k.v), [0, 100]);
});

// ---- Sound and words -----------------------------------------------------------------

const words: SaidWordAt[] = [['5', 0, 'একটু', 10.4], ['5', 1, 'থামুন,', 10.8], ['6', 0, 'শ্বাস', 11.9], ['6', 1, 'নিন,', 12.4], ['6', 2, 'শ্বাস', 13]].map(([line, word, text, start]) => ({ line, word, text, start, end: (start as number) + 0.3 }) as SaidWordAt);
const beats = (rate = 24000, seconds = 8): ProjectSound['music'][number] => {
  const data = new Float32Array(rate * seconds);
  for (let n = 0; n < data.length; n++) { const t = n / rate; data[n] = 0.8 * Math.exp(-(t % 0.5) * 14) * Math.sin(2 * Math.PI * 80 * t); }
  const builder = peaksBuilder(rate, data.length);
  builder.add(data);
  return { wave: { kind: 'streamed', duration: seconds, sampleRate: rate, length: data.length, numberOfChannels: 1, peaks: builder.done() }, start: 10, offset: 0, length: seconds };
};
const sound = (more: Partial<ProjectSound> = {}): ProjectSound => ({ words, music: [beats()], voice: [], ...more });
test('a word is found by its own place, by its text when the line changed, and the first time it is said', () => {
  assert.equal(wordOf(words, { text: 'শ্বাস' }, 0)!.start, 11.9);
  assert.equal(wordOf(words, { text: 'শ্বাস' }, 12.5)!.start, 13);
  assert.equal(wordOf(words, { text: 'শ্বাস', word: 1 }, 0)!.start, 13);
  assert.equal(wordOf(words, { text: 'শ্বাস', line: '6', word: 2 }, 0)!.start, 13);
  assert.equal(wordOf(words, { text: 'নিন', line: '6', word: 0 }, 0)!.start, 12.4);
  assert.equal(wordOf(words, { text: 'গেছে', line: '6', word: 1 }, 0)!.text, 'নিন,');
  assert.equal(wordOf(words, { text: 'নেই' }, 0), null);
});
test('a layer comes in on its word, follows the dub when it moves, and shows the word', () => {
  const c = comp([{ id: 'w', type: 'text', text: { text: 'x' }, cue: { text: 'নিন', lead: 0.1, show: true }, transform: { opacity: { k: [{ t: 0, v: 0 }, { t: 0.3, v: 100 }] } } }]);
  const a = tuneComp(c, 10, 4, sound());
  near(a.layers[0].in!, 2.3, 0.001);
  near(a.layers[0].start!, 2.3, 0.001);
  assert.equal(a.layers[0].text!.text, 'নিন');
  assert.deepEqual(a.layers[0].cue, { text: 'নিন,', line: '6', word: 1, lead: 0.1, show: true });
  assert.equal(tuneComp(a, 10, 4, sound()), a, 'nothing to do the second time');
  const later = tuneComp(a, 10, 4, sound({ words: words.map((w) => (w.line === '6' ? { ...w, start: w.start + 0.5, end: w.end + 0.5 } : w)) }));
  near(later.layers[0].in!, 2.8, 0.001);
  const lost: string[] = [];
  assert.equal(tuneComp(a, 10, 4, sound({ words: words.slice(0, 2) }), lost), a);
  assert.deepEqual(lost, ['নিন,']);
});
test('beats and loudness are measured from the sound under the comp and kept in it', () => {
  const c = comp([{ id: 'r', type: 'shape', shapes: [{ ty: 'ellipse', size: [100, 100] }], moves: { to: 'beat', what: 'size', amount: 50 }, transform: { position: [500, 500] } }]);
  const a = tuneComp(c, 11, 4, sound());
  assert.ok(a.heard!.beats!.length >= 6 && a.heard!.beats!.length <= 9, String(a.heard!.beats));
  a.heard!.beats!.forEach((b) => assert.ok(Math.min(b % 0.5, 0.5 - (b % 0.5)) < 0.06, `beat at ${b}`));
  assert.equal(a.heard!.voice, undefined);
  assert.equal(tuneComp(a, 11, 4, sound()), a);
  const wide = (t: number) => { const h = layerHandles(a, 'r', t)!.matrix; return h[0]; };
  const b = a.heard!.beats![2];
  near(wide(b), 1.5, 0.01);
  assert.ok(wide(b + 0.3) < 1.12);
  assert.deepEqual(normalizeComp(JSON.parse(JSON.stringify(a)))!.heard, a.heard);
  // With the sound not here (still loading), what was measured stays; with nothing listening any more it goes.
  assert.equal(tuneComp(a, 11, 4, sound({ music: [] })), a);
  assert.equal(measure(sound(), 'voice', 0, 1), null);
  assert.equal(heardAt(a.heard, 'beat', b - 0.1) < heardAt(a.heard, 'beat', b), true);
});
test('an expression that says beat, music or voice hears them too; texts that follow nothing are left as they are', () => {
  const c = comp([{ id: 'r', type: 'null', transform: { position: { x: '[value[0], value[1] - music]', v: [100, 500] } } }]);
  const a = tuneComp(c, 10, 4, sound());
  assert.ok(a.heard!.music!.some((v) => v > 80));
  const t = a.heard!.beats![1];
  assert.ok(layerHandles(a, 'r', t)!.anchor[1] < 440);
  const plain = [{ start: 0, end: 4, comp: comp([{ id: 'x', type: 'null' }]) }];
  assert.equal(tuneTexts(plain, sound()), plain);
  const own = comp([{ id: 'r', type: 'null', moves: { to: 'music', what: 'move', amount: 100 } }], { soundtrack: { id: 'tone:Low Pulse', name: 'Low Pulse', levels: [0, 100, 0], fps: 30 } });
  near(layerHandles(own, 'r', 1 / 30)!.anchor[1], 540 - 270, 0.5);
});

// ---- To and from Lottie ------------------------------------------------------------------

test('Lottie: a curved way, facing it, and a spring made frame by frame', () => {
  const c = comp([{ id: 'a', type: 'shape', shapes: [], orient: true, transform: { position: bow, scale: { k: [{ t: 0, v: [0, 0], e: { spring: 3, strength: 60 } }, { t: 1, v: [100, 100] }] } } }]);
  const j = compToLottie(c);
  assert.equal(j.layers[0].ao, 1);
  assert.deepEqual(j.layers[0].ks.p.k[0].to, [0, -400]);
  assert.ok(j.layers[0].ks.s.k.length > 25);
  const back = lottieToComp(j)!;
  assert.equal(back.layers[0].orient, true);
  const p = back.layers[0].transform!.position as Keyed<Vec>;
  for (const t of [0.4, 1, 1.7]) assert.ok(dist(valueOf(p, t), valueOf(bow, t)) < 1);
});

// ---- SVG --------------------------------------------------------------------------------

const LOGO = `<?xml version="1.0"?><!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd"><!-- made up -->
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 200 100">
<defs><linearGradient id="g" x1="0" x2="1"><stop offset="0" stop-color="#f00"/><stop offset="100%" style="stop-color:blue;stop-opacity:.5"/></linearGradient><circle id="dot" r="5"/>
<style>.a{fill:#0a0;stroke:navy;stroke-width:2} #line{fill:none}</style><clipPath id="c"><rect x="0" y="0" width="50" height="50"/></clipPath></defs>
<g transform="translate(100 50)" fill="gold" opacity=".5"><path id="petal" d="M0 0C-10-10-10-30 0-40 10-30 10-10 0 0z"/><path d="M0,0a10 10 0 01 10 10"/></g>
<rect class="a" id="box" x="10" y="20" width="40" height="20" rx="4"/><rect x="100" y="0" width="100" height="50" fill="url(#g)"/>
<polyline id="line" class="a" points="0,0 10,10 20,0"/><use xlink:href="#dot" x="150" y="80" fill="rgb(255,0,0)"/>
<path d="M0 0H20V20H0ZM5 5H15V15H5Z" fill-rule="evenodd" clip-path="url(#c)"/><text x="100" y="90" text-anchor="middle" font-size="12">Om &amp; Shanti</text>
<rect width="5" height="5" fill="none"/><rect width="9" height="9" display="none"/><rect x="1" y="1" width="8" height="8" filter="url(#f)"/></svg>`;
test('an SVG comes in as layers: transforms, classes, gradients, arcs, use, clips and holes, top first', () => {
  const d = svgToLayers(LOGO, { size: [1000, 1000], at: [960, 540], name: 'logo', id: 's' })!;
  assert.equal(d.parts, 9);
  const by = (n: string) => d.layers.find((l) => l.name === n)!;
  const root = d.layers[d.layers.length - 1];
  assert.deepEqual([root.type, root.name, root.transform!.position], ['null', 'logo', [960, 540]]);
  assert.ok(d.layers.slice(0, -1).every((l) => l.parent === root.id));
  assert.equal(d.layers[d.layers.length - 2].name, 'petal', 'the first drawn lies lowest');
  // Fitted: 200 × 100 in 1000 × 1000 is five times as big.
  assert.deepEqual(by('petal').transform, { position: [0, -100], opacity: 50 });
  assert.deepEqual(by('petal').shapes!.at(-1), { ty: 'fill', color: '#ffd700' });
  assert.deepEqual(by('box').transform!.position, [-350, -100]);
  assert.deepEqual(by('box').shapes!.slice(1), [{ ty: 'stroke', color: '#000080', width: 10, cap: 'butt', join: 'miter', miter: 4 }, { ty: 'fill', color: '#00aa00' }]);
  const grad = d.layers.flatMap((l) => l.shapes ?? []).find((s) => s.ty === 'gfill') as { start: number[]; end: number[]; stops: unknown };
  assert.deepEqual([grad.start, grad.end], [[-250, -125], [250, -125]]);
  assert.deepEqual(grad.stops, [[0, '#ff0000'], [1, '#0000ff80']]);
  assert.equal(by('line').shapes!.length, 2, 'a class says stroke, its id no fill');
  const dot = d.layers.find((l) => l.name === 'dot')!;
  assert.equal(svgToLayers('<svg viewBox="0 0 9 9"><defs><rect id="r" width="1" height="1"/></defs><use id="left" href="#r"/></svg>', { size: [9, 9], at: [0, 0] })!.layers[0].name, 'left');
  assert.deepEqual(dot.transform!.position, [250, 150]);
  assert.deepEqual(dot.shapes![1], { ty: 'fill', color: '#ff0000' });
  const holed = d.layers.find((l) => l.masks)!;
  assert.equal(holed.shapes!.filter((s) => s.ty === 'path').length, 2);
  assert.equal((holed.shapes!.at(-1) as { rule?: string }).rule, 'evenodd');
  assert.equal(by('Om & Shanti').text!.justify, 'center');
  assert.match(d.left.join(), /filter/);
  assert.ok(normalizeComp({ w: 1920, h: 1080, layers: d.layers }));
  assert.equal(svgToLayers('<html><body/></html>', { size: [1, 1], at: [0, 0] }), null);
  assert.equal(svgToLayers('not an svg', { size: [1, 1], at: [0, 0] }), null);
});
test('an SVG of very many shapes is put together by its groups', () => {
  const many = `<svg viewBox="0 0 100 100">${Array.from({ length: 5 }, (_, g) => `<g id="part${g}">${Array.from({ length: 40 }, (_, n) => `<circle cx="${n}" cy="${g * 20}" r="1"/>`).join('')}</g>`).join('')}</svg>`;
  const d = svgToLayers(many, { size: [500, 500], at: [0, 0] })!;
  assert.deepEqual(d.layers.map((l) => l.name), ['part4', 'part3', 'part2', 'part1', 'part0', 'Drawing']);
  assert.equal(d.layers[0].shapes!.length, 40);
});
test('SVG paths: every command, flags with no space between, arcs that meet their ends', () => {
  const [p] = svgPath('M10 80 Q 52.5 10, 95 80 T 180 80');
  assert.deepEqual(p.v.at(-1), [180, 80]);
  near(p.i.at(-1)![1], (2 / 3) * 70, 0.01);
  const [round] = svgPath('M50 0a50 50 0 1150 50');
  assert.deepEqual(round.v.at(-1), [100, 50]);
  const b = pathBounds(svgPath('M0 50A50 50 0 1 1 100 50A50 50 0 1 1 0 50Z'));
  near(b.w, 100, 0.2);
  near(b.h, 100, 0.2);
  assert.equal(svgPath('M0 0L10 10L20')[0].v.length, 2);
});
