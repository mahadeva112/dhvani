import assert from 'node:assert/strict';
import { test } from 'node:test';
import { personPass, personPasses } from './personLook.ts';
import { looksForExport, lookMath, NEUTRAL_GRADE, normalizeLooks, showVersion, type VideoLook } from './videoLooks.ts';
import { insertLayers, type VideoInsert } from './videoEdit.ts';

const look = (more: Partial<VideoLook> = {}): VideoLook => ({ id: 'a', start: 0, end: 5, look: 'mono', strength: 1, ...more });

test('only a look for one side, or a blur, needs the person', () => {
  assert.equal(personPass(look()), null);
  assert.equal(personPass(look({ only: 'person' }))!.only, 'person');
  assert.equal(personPass(look({ only: 'person', look: 'grade', grade: NEUTRAL_GRADE })), null, 'it changes nothing');
  assert.equal(personPass(look({ only: 'person', look: 'grade', grade: NEUTRAL_GRADE, showOnly: true }))!.show, true);
  assert.deepEqual(personPass(look({ fx: { blur: 0.8 } })), { blur: 0.8 });
  assert.equal(personPass(look({ fx: { blur: 0.8 }, strength: 0.5 }))!.blur, 0.4);
  assert.equal(personPass(look({ only: 'person', strength: 0 })), null);
});

test('it survives a save, and goes with a version', () => {
  const [kept] = normalizeLooks([look({ only: 'background', fx: { blur: 0.5 } })]);
  assert.equal(kept.only, 'background');
  assert.equal(kept.fx!.blur, 0.5);
  assert.equal(normalizeLooks([{ ...look(), only: 'sky' as never }])[0].only, undefined);
  const two = showVersion(kept, 1);
  assert.equal(two.only, 'background');
  assert.equal(showVersion({ ...two, only: undefined }, 0).only, 'background');
});

test('the ordinary look leaves out what is for one side', () => {
  assert.equal(lookMath(look({ fx: { blur: 0.8 } })).fx, undefined);
  assert.equal(looksForExport([look({ only: 'person' }), look({ id: 'b' })], 0, 9).length, 1);
  assert.deepEqual(personPasses([look({ only: 'person' }), look({ id: 'b' })]).map((p) => p.id), ['a']);
  const clip = { id: 'c', file: { name: 'a' } as File, start: 0, duration: 9, look: { look: 'mono', strength: 1, only: 'person' } } as VideoInsert;
  const [layer] = insertLayers([clip], 20);
  assert.equal(layer.look, undefined);
  assert.equal(layer.person!.only, 'person');
});
