import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreRun, gate, table } from './score.mjs';

test('a run is scored by lost words, lost "not", length against the budget and time', () => {
  const s = scoreRun({
    units: [{ syllables: 10, said: 11 }, { syllables: 10, said: 10 }, { syllables: null, said: 4 }],
    seconds: 12.34,
    judged: { sentences: [{ words: [{ english: 'god', same: false }, { english: 'way', same: true }], englishShaped: '' }, { words: [], englishShaped: 'trailing which-part' }] },
    negationLost: 1,
  });
  assert.equal(s.lengthPct, 5);
  assert.equal(s.meaningLost, 1);
  assert.deepEqual(s.lostWords, ['god']);
  assert.equal(s.englishShaped, 1);
  assert.equal(s.seconds, 12.3);
});

test('the gate stops a change that makes any number worse, and lets equal or better through', () => {
  const base = { 'a · natural': { meaningLost: 2, negationLost: 0, lengthPct: 5, seconds: 20, englishShaped: 1 } };
  assert.deepEqual(gate(base, { 'a · natural': { meaningLost: 1, negationLost: 0, lengthPct: 6, seconds: 22, englishShaped: 1 } }), []);
  const worse = gate(base, { 'a · natural': { meaningLost: 3, negationLost: 1, lengthPct: 8, seconds: 25, englishShaped: 2 } });
  assert.equal(worse.length, 5);
  assert.match(table({ 'a · natural': { meaningLost: 1, negationLost: 0, lengthPct: 6, seconds: 22, englishShaped: 1, doubts: 0 } }, base), /2 → 1/);
});
