import test from 'node:test';
import assert from 'node:assert/strict';
import { readSay, sayPrompt, sayRequest } from './sayIt.js';

const options = { effects: [{ id: 'neon', label: 'Neon' }], animIn: [{ id: 'bounce', label: 'Bounce' }], layers: [{ id: 'y', hint: 'minus is up' }], eases: [{ id: 'cubic' }] };

test('nothing said is no request; the rest is made safe', () => {
  assert.equal(sayRequest({ say: '  ' }), null);
  const r = sayRequest({ say: 'লাল করো', aspect: 'x', playhead: -4, before: ['a', 5, 'b'], now: [], options: { effects: 'x' } });
  assert.deepEqual([r.aspect, r.playhead, r.before, r.now, r.options.effects], [16 / 9, 0, ['a', 'b'], null, []]);
});

test('the prompt carries the sentence, the choices and the text as it is', () => {
  const fresh = sayPrompt(sayRequest({ say: '"আলো আসছে" লাফিয়ে পড়ুক', playhead: 3, length: 12, options }));
  assert.match(fresh, /আলো আসছে/);
  assert.match(fresh, /NO TEXT YET/);
  assert.match(fresh, /neon/);
  assert.match(fresh, /y: minus is up/);
  assert.doesNotMatch(fresh, /OTHER TEXTS/);
  assert.match(sayPrompt(sayRequest({ say: '"A"', others: [{ text: 'Title', start: 0, end: 4, y: 0.3 }, { text: 'never', start: 3, end: 3 }], options })), /OTHER TEXTS[^]*"Title"[^]*"y":0\.3/);
  const change = sayPrompt(sayRequest({ say: 'slower', before: ['make it bounce'], another: true, now: { text: 'Hi', animIn: 'bounce' }, options }));
  assert.match(change, /"animIn":"bounce"/);
  assert.match(change, /- make it bounce/);
  assert.match(change, /ANOTHER WAY/);
});

test('only settings the app knows come back', () => {
  assert.deepEqual(readSay({ change: { color: '#ff0000', id: 'x', comp: {}, cover: 1 }, note: ' লাল  হলো ', ask: 3 }), { change: { color: '#ff0000' }, note: 'লাল হলো', ask: '' });
  assert.deepEqual(readSay([{ change: { size: 9 } }]).change, { size: 9 });
  assert.deepEqual(readSay('no').change, {});
});
