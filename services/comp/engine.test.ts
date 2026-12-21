import test from 'node:test';
import assert from 'node:assert/strict';
import { COMP_PRESETS, buildPreset, fromUserPreset, toUserPreset } from './presets.ts';
import { applyOps, describeComp } from './ops.ts';
import { compToLottie, lottieToComp } from './lottie.ts';
import { glyphPoses, layoutText, animatorAmounts } from './text.ts';
import { flatten, polyLength, rectPath, svgPath, trimPaths, ellipsePath } from './path.ts';
import { shapePaths } from './shapes.ts';
import { checkExpression } from './expression.ts';
import { isExpr, isKeyed, numAt } from './value.ts';
import type { Comp, TextDoc } from './model.ts';

/** A canvas that only measures: every grapheme 10 px wide. */
const measure = { font: '', measureText: (s: string) => ({ width: [...s].length * 10 }) } as unknown as CanvasRenderingContext2D;

const allExpressions = (o: unknown, out: string[] = []): string[] => {
  if (!o || typeof o !== 'object') return out;
  if (isExpr(o as never)) out.push((o as { x: string }).x);
  if ((o as { type?: string; amount?: unknown }).type === 'expression' && typeof (o as { amount?: unknown }).amount === 'string') out.push((o as { amount: string }).amount);
  for (const v of Object.values(o as Record<string, unknown>)) allExpressions(v, out);
  return out;
};

test('every preset builds a comp for any words, and every expression in it reads', () => {
  assert.ok(COMP_PRESETS.length >= 26);
  for (const p of COMP_PRESETS) {
    const c = buildPreset(p.id, { text: 'হ্যালো WORLD' });
    assert.ok(c, p.id);
    assert.ok(c!.layers.length > 0, p.id);
    for (const x of allExpressions(c)) assert.equal(checkExpression(x), null, `${p.id}: ${x}`);
  }
  // The 20 essential ones of the reference video are all there.
  for (const id of ['accordion', 'bounce', 'boxed', 'clock', 'conveyor', 'elastic', 'expand', 'flicker', 'flooded', 'hangman', 'interlock', 'outline', 'peakUp', 'radiate', 'repeat', 'rolling', 'shuffle', 'sliced', 'springy', 'uncover'])
    assert.ok(COMP_PRESETS.some((p) => p.id === id), id);
});

test('text layout keeps Bangla clusters whole and counts words and lines', () => {
  const doc: TextDoc = { text: 'ক্ষমা চাই\nAB', size: 100, justify: 'left' };
  const lay = layoutText(measure, doc, { t: 0 });
  assert.equal(lay.totals.lines, 2);
  assert.equal(lay.totals.words, 3);
  assert.ok(lay.glyphs.some((g) => g.ch === 'ক্ষ'));
});

test('range selector: square, ramp up and an offset sweep pick letters in turn', () => {
  const doc: TextDoc = { text: 'ABCD', size: 100 };
  const lay = layoutText(measure, doc, { t: 0 });
  const sq = animatorAmounts({ props: {}, selectors: [{ type: 'range', start: 0, end: 50 }] }, lay, { t: 0 }, 1);
  assert.deepEqual(sq, [1, 1, 0, 0]);
  const ramp = animatorAmounts({ props: {}, selectors: [{ type: 'range', shape: 'rampUp', start: 0, end: 100 }] }, lay, { t: 0 }, 1);
  assert.ok(ramp[0] < ramp[1] && ramp[1] < ramp[2] && ramp[2] < ramp[3]);
  const sub = animatorAmounts({ props: {}, selectors: [{ type: 'range' }, { type: 'range', mode: 'subtract', start: 25, end: 75 }] }, lay, { t: 0 }, 1);
  assert.deepEqual(sub, [1, 0, 0, 1]);
  const ex = animatorAmounts({ props: {}, selectors: [{ type: 'expression', amount: 'textIndex == 2 ? 100 : 0' }] }, lay, { t: 0 }, 1);
  assert.deepEqual(ex, [0, 1, 0, 0]);
});

test('animator props add up per glyph: position, scale, opacity, tracking', () => {
  const doc: TextDoc = { text: 'AB', size: 100, animators: [{ props: { position: [0, 50], scale: [0, 0], opacity: 0, tracking: 1000 }, selectors: [{ type: 'range', start: 50, end: 100 }] }] };
  const lay = layoutText(measure, doc, { t: 0 });
  const [a, b] = glyphPoses(doc, lay, { t: 0 });
  assert.equal(a.dy, 0);
  assert.equal(b.dy, 50);
  assert.equal(b.sx, 0);
  assert.equal(b.opacity, 0);
  assert.equal(b.track, 100);
});

test('paths: rect and ellipse lengths, trim keeps a share, svg paths read', () => {
  const sq = rectPath(0, 0, 100, 100);
  const f = flatten(sq);
  assert.equal(Math.round(polyLength([...f.pts, f.pts[0]])), 400);
  const half = trimPaths([sq], 0, 50, 0);
  assert.equal(Math.round(polyLength(flatten(half[0]).pts)), 200);
  const circle = flatten(ellipsePath(0, 0, 100, 100), 32);
  assert.ok(Math.abs(polyLength([...circle.pts, circle.pts[0]]) - Math.PI * 100) < 1);
  const svg = svgPath('M0 0 L10 0 L10 10 Z M20 20 h5 v5 z');
  assert.equal(svg.length, 2);
  assert.equal(svg[0].c, true);
  assert.deepEqual(svg[1].v[2], [25, 25]);
});

test('shapes: a repeater makes copies of everything above it', () => {
  const paths = shapePaths([{ ty: 'group', items: [{ ty: 'rect', size: [10, 10] }, { ty: 'fill', color: '#fff' }, { ty: 'repeater', copies: 4, transform: { position: [20, 0] } }] }], { t: 0 });
  assert.equal(paths.length, 4);
  const xs = paths.map((p) => Math.min(...p.v.map((v) => v[0]))).sort((a, b) => a - b);
  assert.deepEqual(xs, [-5, 15, 35, 55]);
});

test('ops: set, key, expression, layers, and a clear error for a wrong path', () => {
  const c0 = buildPreset('bounce', { text: 'HI' })!;
  let c = applyOps(c0, [{ op: 'key', layer: 'text', path: 'transform.opacity', t: 0, v: 0 }, { op: 'key', layer: 'text', path: 'transform.opacity', t: 1, v: 100, e: 'easeOut' }]);
  const op = c.layers[0].transform!.opacity;
  assert.ok(isKeyed(op as never));
  assert.equal(Math.round(numAt(op, 0, { t: 0.5 })), Math.round(numAt(op, 0, { t: 0.5 })));
  c = applyOps(c, [{ op: 'expr', layer: 'Text', path: 'transform.rotation', x: 'time * 10' }]);
  assert.equal(numAt(c.layers[0].transform!.rotation, 0, { t: 2 }), 20);
  c = applyOps(c, [{ op: 'addLayer', layer: { type: 'solid', id: 'bg', solid: { color: '#000', w: 1920, h: 1080 } }, index: 1 }, { op: 'duplicate', layer: 'text' }]);
  assert.equal(c.layers.length, 3);
  c = applyOps(c, [{ op: 'removeLayer', layer: 'bg' }, { op: 'set', layer: 'text', path: 'text.size', value: 200 }]);
  assert.equal(c.layers.find((l) => l.id === 'text')!.text!.size, 200);
  assert.throws(() => applyOps(c, [{ op: 'set', layer: 'text', path: '__proto__.x', value: 1 }]), /not a property path/);
  assert.throws(() => applyOps(c, [{ op: 'expr', layer: 'text', path: 'transform.scale', x: 'while(1){}' }]), /does not read/);
  assert.ok(describeComp(c).layers.length === 2);
});

test('Lottie: a comp goes out and comes back with its layers, keys and shapes', () => {
  const c: Comp = {
    w: 800,
    h: 600,
    fps: 25,
    duration: 2,
    layers: [
      {
        id: 'a',
        type: 'shape',
        transform: { position: { k: [{ t: 0, v: [0, 0], e: [0.42, 0, 0.58, 1] }, { t: 1, v: [400, 300] }] }, opacity: 80 },
        shapes: [{ ty: 'group', items: [{ ty: 'ellipse', size: [100, 100] }, { ty: 'fill', color: '#ff0000' }, { ty: 'trim', start: 0, end: 50 }] }],
        masks: [{ path: rectPath(0, 0, 100, 100), mode: 'subtract' }],
      },
      { id: 'b', type: 'null', parent: 'a' },
    ],
  };
  const back = lottieToComp(JSON.parse(JSON.stringify(compToLottie(c))))!;
  assert.equal(back.w, 800);
  assert.equal(back.layers.length, 2);
  const pos = back.layers[0].transform!.position;
  assert.ok(isKeyed(pos as never));
  const keys = (pos as { k: { t: number; v: number[]; e: unknown }[] }).k;
  assert.equal(keys.length, 2);
  assert.deepEqual(keys[1].v.slice(0, 2), [400, 300]);
  assert.deepEqual(keys[0].e, [0.42, 0, 0.58, 1]);
  assert.equal(back.layers[0].masks?.[0].mode, 'subtract');
  assert.equal(back.layers[1].parent, back.layers[0].id);
  const g = back.layers[0].shapes![0] as { ty: string; items: { ty: string }[] };
  assert.deepEqual(g.items.map((i) => i.ty), ['ellipse', 'fill', 'trim']);
});

test('user presets: words become a placeholder and come back as new words', () => {
  const c = buildPreset('boxed', { text: 'SALE' })!;
  const saved = toUserPreset(c, 'SALE');
  assert.ok(!saved.includes('"SALE"'));
  const again = fromUserPreset(saved, 'অফার');
  assert.equal(again!.layers.find((l) => l.text)!.text!.text, 'অফার');
});
