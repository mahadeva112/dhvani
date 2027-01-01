import test from 'node:test';
import assert from 'node:assert/strict';
import { ALL_EFFECT_KINDS, cleanEffects, DUB_EFFECT_KINDS, effectsLabel, EFFECT_KINDS, KNOWN_EFFECTS } from './audioEffects.ts';
import { EFFECT_DISTANCES } from '../server/lib/audioEffects.js';

test('saved effects keep only the kinds a place allows, and none is null', () => {
  const all = { distance: 'far', filter: 'phone', space: 'hall', noise: 'cafe' };
  assert.deepEqual(cleanEffects(all), all);
  assert.deepEqual(cleanEffects(all, DUB_EFFECT_KINDS), { distance: 'far', filter: 'phone' });
  for (const none of [null, undefined, {}, 'far', { distance: '' }, { space: 4 }]) assert.equal(cleanEffects(none), null);
  assert.equal(cleanEffects({ space: 'hall' }, DUB_EFFECT_KINDS), null);
});

test('what Add effect starts with is on the list, and the server knows every distance', () => {
  for (const kind of EFFECT_KINDS) assert.ok(KNOWN_EFFECTS[kind.id].some((option) => option.id === kind.start), kind.id);
  assert.deepEqual(KNOWN_EFFECTS.distance.map((option) => option.id), Object.keys(EFFECT_DISTANCES));
  assert.equal(ALL_EFFECT_KINDS.length, 4);
});

test('the effects read as a few words', () => {
  assert.equal(effectsLabel({ filter: 'phone', distance: 'medium' }), 'Distance Medium · Phone');
  assert.equal(effectsLabel({ noise: 'rain_forest' }), 'rain forest');
  assert.equal(effectsLabel(null), '');
});
