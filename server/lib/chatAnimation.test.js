import test from 'node:test';
import assert from 'node:assert/strict';
import { animationLookPrompt, animationPrompt, animationRequest, MAX_COMP, readAnimation } from './chatAnimation.js';
import { chatPrompt, chatRequest, MAX_ANIMATIONS, readChat } from './editChat.js';

const comp = { w: 1080, h: 1920, layers: [{ id: 'a', type: 'text' }] };

test('the request made safe; nothing to draw is none', () => {
  assert.equal(animationRequest({ say: ' ' }), null);
  const r = animationRequest({ say: 'lamp', w: 'x', h: -4, seconds: null, spoken: 'no', comp: { layers: 'x' }, moments: [1, 'x'], options: { effects: [], eases: [4, 'hold'] } });
  assert.deepEqual([r.w, r.h, r.seconds, r.spoken, r.comp, r.moments, r.options.effects, r.options.eases], [1920, 16, 6, [], '', [1, 0], '', ['hold']]);
  assert.equal(animationRequest({ say: 'x', comp: { layers: [{ id: 'a'.repeat(MAX_COMP) }] } }).comp, '');
});

test('a new one, one changed, and one looked at are asked for each in its way', () => {
  const made = animationPrompt(animationRequest({ say: 'প্রদীপ', brief: 'a lamp', comp, overVideo: false }));
  assert.match(made, /nothing under it but black/);
  assert.doesNotMatch(made, /AS IT IS/);
  const changed = animationPrompt(animationRequest({ say: 'লাল', comp, change: true, overVideo: true, marked: 'from 10% to 20% across', faults: ['It held no comp.'] }));
  for (const part of [/AS IT IS/, /"id":"a"/, /OVER A VIDEO/, /from 10% to 20%/, /COULD NOT BE USED: It held no comp\./]) assert.match(changed, part);
  const look = animationLookPrompt(animationRequest({ say: 'লাল', comp, moments: [0.3, 2.123], faults: ['wiggle'] }));
  for (const part of [/at 0\.3 s, 2\.12 s/, /"id":"a"/, /- wiggle/, /\{"ok":true\}/]) assert.match(look, part);
});

test('the answer: a comp, bare or wrapped, or none', () => {
  assert.deepEqual(readAnimation({ ok: true }), { ok: true, name: '', wrong: '', comp: null });
  assert.deepEqual(readAnimation({ name: ' ল  ', comp }), { ok: false, name: 'ল', wrong: '', comp });
  assert.equal(readAnimation([comp]).comp, comp);
  assert.equal(readAnimation({ comp: 'no' }).comp, null);
});

test('the chat may ask for an animation, change one that is there, or only move it', () => {
  const things = [{ id: 'm1', kind: 'animation', name: 'প্রদীপ', draft: true }, { id: 't1', kind: 'text', name: 'আলো' }];
  const r = chatRequest({ say: 'প্রদীপ', things });
  assert.equal(r.things[0].kind, 'animation');
  assert.match(chatPrompt(r), /"do":"animate"/);
  const { steps, lost } = readChat({ steps: [{ do: 'animate', of: null, name: 'প্রদীপ', brief: ' a lamp ', end: 9 }, { do: 'animate', of: 'm1', brief: 'red' }, { do: 'animate', of: 'm1', start: 4 }, { do: 'animate', of: 't1', brief: 'x' }, { do: 'animate', of: 'm1' }, { do: 'animate' }, { do: 'text', of: 'm1', change: { size: 9 } }] }, r);
  assert.deepEqual(steps, [
    { do: 'animate', of: null, name: 'প্রদীপ', brief: 'a lamp', end: 9 },
    { do: 'animate', of: 'm1', name: '', brief: 'red' },
    { do: 'animate', of: 'm1', name: '', brief: '', start: 4 },
  ]);
  assert.equal(lost, 4);
  assert.equal(readChat({ steps: Array.from({ length: 5 }, () => ({ do: 'animate', brief: 'x' })) }, r).steps.length, MAX_ANIMATIONS);
});
