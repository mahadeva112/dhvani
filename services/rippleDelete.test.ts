import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rippleShifts, type RipplePart } from './rippleDelete.ts';

const p = (id: string, start: number, end: number, scope = 'dub', muted = false): RipplePart => ({ id, start, end, scope, muted });
const shifts = (parts: RipplePart[], ...gone: string[]) => Object.fromEntries([...rippleShifts(parts, new Set(gone))].map(([id, by]) => [id, Math.round(by * 1000) / 1000]));

test('what comes after moves up by the length taken off, gaps kept', () => {
  assert.deepEqual(shifts([p('a', 0, 2), p('b', 3, 5), p('c', 6, 8), p('d', 9, 10)], 'b'), { c: 2, d: 2 });
});

test('two apart: each closes its own length', () => {
  assert.deepEqual(shifts([p('a', 0, 2), p('b', 3, 5), p('c', 6, 7), p('d', 9, 10)], 'a', 'c'), { b: 2, d: 3 });
});

test('another track does not move', () => {
  assert.deepEqual(shifts([p('a', 0, 2, 't1'), p('b', 3, 5, 't1'), p('x', 4, 6, 't2'), p('l', 4, 6)], 'a'), { b: 2 });
});

test('a line another speaker still talks through is closed only where nobody talks', () => {
  // b (3-7) goes; x talks 5-9 over its end: only 3-5 is empty.
  assert.deepEqual(shifts([p('a', 0, 2), p('b', 3, 7), p('x', 5, 9), p('c', 10, 11)], 'b'), { x: 2, c: 2 });
  // x talks all through b: nothing is empty, nothing moves.
  assert.deepEqual(shifts([p('b', 3, 5), p('x', 2, 6), p('c', 7, 8)], 'b'), {});
});

test('a muted part moves along but holds no time open', () => {
  assert.deepEqual(shifts([p('b', 3, 5), p('m', 2, 6, 'dub', true), p('n', 5, 6, 'dub', true), p('c', 7, 8)], 'b'), { n: 2, c: 2 });
});

test('no two parts that were apart end up over each other', () => {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let round = 0; round < 300; round++) {
    const parts = Array.from({ length: 8 }, (_, i) => {
      const start = random() * 20;
      return p(`${i}`, start, start + 0.2 + random() * 4);
    });
    const gone = new Set(parts.filter(() => random() < 0.3).map((x) => x.id));
    const by = rippleShifts(parts, gone);
    const after = parts.filter((x) => !gone.has(x.id)).map((x) => ({ ...x, start: x.start - (by.get(x.id) ?? 0), end: x.end - (by.get(x.id) ?? 0) }));
    for (const a of after) {
      assert.ok(a.start > -1e-6);
      for (const b of after) {
        const [wasA, wasB] = [parts[Number(a.id)], parts[Number(b.id)]];
        if (wasA.end <= wasB.start) assert.ok(a.end <= b.start + 1e-6, `${round}: ${a.id} runs into ${b.id}`);
      }
    }
  }
});
