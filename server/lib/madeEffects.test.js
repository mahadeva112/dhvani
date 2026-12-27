import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openEffects, readEffects, writeEffects } from './madeEffects.js';

const at = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dhvani-effects-')), 'effects.json');
const one = (id, name = id) => ({ id, name, about: '', at: 1, code: 'vec4 effect(vec2 uv) { return pic(uv); }', settings: { amount: { kind: 'number', def: 1 } } });

test('nothing is kept until a file is named', () => {
  openEffects(null);
  assert.deepEqual(readEffects(), { rev: 0, effects: [] });
});

test('effects are kept and read again, and a change made on an old copy is refused', () => {
  const file = at();
  openEffects(file);
  assert.equal(writeEffects({ effects: [one('a', 'আলোর ঝলক')] }, 0).rev, 1);
  assert.deepEqual(readEffects().effects, [one('a', 'আলোর ঝলক')]);
  assert.equal(writeEffects({ effects: [] }, 0), null);
  assert.equal(readEffects().effects.length, 1);
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ['effects.json']);
  openEffects(null);
});

test('a broken file is put aside, and what is no effect is left out', () => {
  const file = at();
  fs.writeFileSync(file, '{ half');
  openEffects(file);
  assert.deepEqual(readEffects().effects, []);
  assert.ok(fs.readdirSync(path.dirname(file)).some((n) => n.includes('.broken-')));
  openEffects(null);
  const kept = writeEffects({ effects: [one('a'), one('a', 'again'), { id: 'b', name: 'no code' }, { ...one('c'), name: ' ' }, { ...one('d'), code: 'x'.repeat(50_000) }] }, 0);
  assert.deepEqual(kept.effects.map((e) => e.name), ['a']);
});
