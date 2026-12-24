import test from 'node:test';
import assert from 'node:assert/strict';
import { checkExpression, evaluate, baseLibrary } from './expression.ts';
import { EASES, keyedAt, mix, numAt, propAt, vecAt } from './value.ts';
import { normalizeComp } from './model.ts';

const close = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`);

test('expressions: arithmetic, vectors element by element, variables, if/else, ternary', () => {
  const env = { ...baseLibrary(), value: [100, 200], time: 2 };
  assert.deepEqual(evaluate('value + [10, -20]', env), [110, 180]);
  assert.deepEqual(evaluate('value * 2', env), [200, 400]);
  assert.equal(evaluate('var a = 3; a = a * time; a + 1', env), 7);
  assert.equal(evaluate('if (time > 1) { 5 } else { 6 }', env), 5);
  assert.equal(evaluate('time > 5 ? "late" : "early"', env), 'early');
  assert.equal(evaluate('Math.round(Math.sin(Math.PI / 2) * 10)', env), 10);
  assert.equal(evaluate('return 4; 5', env), 4);
  assert.deepEqual(evaluate('linear(time, 0, 4, [0, 0], [100, 50])', env), [50, 25]);
  assert.equal(evaluate('clamp(time * 100, 0, 150)', env), 150);
});

test('expressions never reach JavaScript: no loops, no functions, no globals, no prototypes', () => {
  const env = baseLibrary();
  assert.match(checkExpression('while (true) {}') ?? '', /not allowed/);
  assert.match(checkExpression('function f() {}') ?? '', /not allowed/);
  assert.throws(() => evaluate('window.location', env), /not known/);
  assert.throws(() => evaluate('globalThis', env), /not known/);
  assert.equal(evaluate('Math.constructor', env), undefined);
  assert.equal(evaluate('"a".constructor', env), undefined);
  assert.equal(evaluate('[1,2].constructor', env), undefined);
  assert.equal(evaluate('({}).__proto__', env), undefined);
});

test('keys: linear, held and eased; before the first and after the last', () => {
  const keys = [
    { t: 1, v: 0 },
    { t: 2, v: 100, e: 'hold' as const },
    { t: 3, v: 200, e: EASES.easeInOut },
    { t: 4, v: 0 },
  ];
  assert.equal(keyedAt(keys, 0), 0);
  close(keyedAt(keys, 1.5), 50);
  assert.equal(keyedAt(keys, 2.9), 100);
  close(keyedAt(keys, 3.5), 100, 1e-3);
  assert.ok(keyedAt(keys, 3.1) > 190);
  assert.equal(keyedAt(keys, 9), 0);
});

test('mixing colours, arrays and paths', () => {
  assert.equal(mix('#000000', '#ffffff', 0.5), '#808080');
  assert.deepEqual(mix([0, 10], [10, 20], 0.5), [5, 15]);
  const a = { v: [[0, 0]], i: [[0, 0]], o: [[0, 0]], c: true };
  const b = { v: [[10, 20]], i: [[0, 0]], o: [[0, 0]], c: true };
  assert.deepEqual((mix(a, b, 0.5) as { v: number[][] }).v, [[5, 10]]);
});

test('properties with expressions: value, wiggle stays near, loopOut cycles and offsets, errors fall back', () => {
  const pos = { x: 'value + [0, time * 10]', v: [5, 5] };
  assert.deepEqual(vecAt(pos, [0, 0], { t: 2 }), [5, 25]);
  const w = numAt({ x: 'wiggle(3, 20)', v: 50 }, 0, { t: 1.234, seed: 4 });
  assert.ok(w > 20 && w < 80 && w !== 50);
  const cyc = { x: 'loopOut()', k: [{ t: 0, v: 0 }, { t: 1, v: 10 }] };
  close(numAt(cyc, 0, { t: 1.5 }), 5);
  close(numAt(cyc, 0, { t: 2.25 }), 2.5);
  const off = { x: 'loopOut("offset")', k: [{ t: 0, v: 0 }, { t: 1, v: 10 }] };
  close(numAt(off, 0, { t: 1.5 }), 15);
  const pp = { x: 'loopOut("pingpong")', k: [{ t: 0, v: 0 }, { t: 1, v: 10 }] };
  close(numAt(pp, 0, { t: 1.25 }), 7.5);
  const errors = new Set<string>();
  assert.equal(numAt({ x: 'nothing(', v: 7 }, 0, { t: 0, errors }), 7);
  assert.equal(errors.size, 1);
  assert.equal(propAt('#ff0000', '#ffffff'), '#ff0000');
});

test('normalizeComp keeps a comp and drops what is not one', () => {
  assert.equal(normalizeComp({}), undefined);
  const c = normalizeComp({ w: 99999, layers: [{ type: 'shape', id: 'a' }, { type: 'nope' }, { type: 'null', id: 'a', __proto__: { x: 1 } }] })!;
  assert.equal(c.w, 8192);
  assert.equal(c.layers.length, 2);
  assert.notEqual(c.layers[0].id, c.layers[1].id);
});

test('a key may name its ease: the comp keeps the curve, and an unknown name moves straight', () => {
  const at = (e: unknown) => {
    const comp = normalizeComp({ layers: [{ id: 'a', type: 'text', text: { text: 'x', size: 20 }, transform: { position: { k: [{ t: 0, v: [0, 0], e }, { t: 1, v: [100, 0] }] } } }] })!;
    return propAt(comp.layers[0].transform!.position as never, null as never, 0.5) as unknown as number[];
  };
  assert.ok(at('outCubic')[0] > 80);
  assert.deepEqual(at('easeOutCubic'), at('outCubic'));
  assert.deepEqual(at('hold'), [0, 0]);
  assert.deepEqual(at('nonsense'), [50, 0]);
  assert.deepEqual(at([0.215, 0.61, 0.355, 1]), at('outCubic'));
});
