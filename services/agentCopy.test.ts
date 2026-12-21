import test from 'node:test';
import assert from 'node:assert/strict';
import { copyAnimations, copyState, refKeyOf } from './agentScreen.ts';
import type { TextItem } from './textOverlay.ts';

const look = (kind: 'fade' | 'cut') => ({
  box: { x: 0.1, y: 0.7, w: 0.5, h: 0.08 },
  textColor: '#ffffff',
  bandColor: '#000000',
  in: { kind, seconds: 0.4 },
  out: { kind: 'fade' as const, seconds: 0.3 },
});
const find = (id: string, text: string, start: number, end: number, kind: 'fade' | 'cut' = 'fade') => ({
  id,
  text,
  start,
  end,
  box: look(kind).box,
  look: look(kind),
  replace: '',
  measured: true,
});
const REF = 'promo.mp4|1234|0';
const saved = {
  finds: [find('a', 'Inner Engineering', 2, 5)],
  step: 0.5,
  scannedTo: 30,
  done: true,
  refs: { [REF]: { finds: [find('r1', 'FREE ONLINE', 1, 4), find('r2', 'Register now', 6, 9), find('r3', 'Plain', 10, 12, 'cut')], step: 0.5, scannedTo: 20, done: true } },
};
let n = 0;
const newId = () => `t${++n}`;

test('copy state lists the texts of this video or a reference, with the motion measured for each', () => {
  const own = copyState(saved, '');
  assert.equal(own.finds.length, 1);
  assert.equal(own.finds[0].text, 'Inner Engineering');
  assert.equal(own.finds[0].watched, false);
  assert.ok(own.finds[0].matches.length > 0, 'a measured fade is offered as its own In motion');
  assert.deepEqual(own.references, [{ ref: REF, name: 'promo.mp4' }]);
  const ref = copyState(saved, REF);
  assert.deepEqual(ref.finds.map((f) => f.id), ['r1', 'r2', 'r3']);
  assert.equal(copyState(null, '').finds.length, 0);
});

test('a reference is named by its file name or its key', () => {
  assert.equal(refKeyOf(saved, 'promo.mp4'), REF);
  assert.equal(refKeyOf(saved, 'PROMO.MP4'), REF);
  assert.equal(refKeyOf(saved, REF), REF);
  assert.equal(refKeyOf(saved, ''), '');
  assert.equal(refKeyOf(saved, undefined), '');
});

test("copies go on their language's lane in the given words, at the reference's times or from a start keeping the spacing", () => {
  const same = copyAnimations(saved, [], { ref: REF, lang: 'Bengali', asks: [{ findId: 'r1', text: 'বিনামূল্যে অনলাইন' }, { findId: 'r2', text: 'এখনই নাম লেখান' }], length: 60, newId });
  assert.equal(same.made.length, 2);
  assert.deepEqual(same.made.map((m) => m.start), [1, 6]);
  assert.ok(same.texts.every((t) => t.copy?.lane === 'Bengali' && t.copy.ref === 'promo.mp4'));
  assert.deepEqual(same.texts.map((t) => t.text), ['বিনামূল্যে অনলাইন', 'এখনই নাম লেখান']);

  const moved = copyAnimations(saved, [], { ref: REF, lang: 'Hindi', asks: [{ findId: 'r1', text: 'मुफ़्त' }, { findId: 'r2', text: 'अभी जुड़ें' }], at: 20, length: 60, newId });
  assert.deepEqual(moved.made.map((m) => m.start), [20, 25], 'the second keeps its 5 s after the first');
});

test('copying the same text in the same language again updates it instead of adding another', () => {
  const first = copyAnimations(saved, [], { ref: REF, lang: 'Bengali', asks: [{ findId: 'r1', text: 'এক' }], length: 60, newId });
  const again = copyAnimations(saved, first.texts, { ref: REF, lang: 'Bengali', asks: [{ findId: 'r1', text: 'দুই' }], length: 60, newId });
  assert.equal(again.texts.length, 1);
  assert.equal(again.texts[0].id, first.texts[0].id);
  assert.equal(again.texts[0].text, 'দুই');
  // Another language is a text of its own.
  const other = copyAnimations(saved, again.texts, { ref: REF, lang: 'Hindi', asks: [{ findId: 'r1', text: 'एक' }], length: 60, newId });
  assert.equal(other.texts.length, 2);
});

test('what cannot be copied is said, and nothing is made up', () => {
  const kept: TextItem[] = [];
  const out = copyAnimations(saved, kept, {
    ref: REF,
    lang: 'Bengali',
    asks: [{ findId: 'nope', text: 'x' }, { findId: 'r1', text: '   ' }, { findId: 'r3', text: 'সাধারণ' }, { findId: 'r2', text: 'ঠিক', match: 'no-such' }],
    length: 60,
    newId,
  });
  assert.equal(out.made.length, 0);
  assert.deepEqual(out.skipped.map((s) => s.findId), ['nope', 'r1', 'r3', 'r2']);
  assert.match(out.skipped[1].why, /no words/);
  assert.match(out.skipped[2].why, /not watched/);
  assert.throws(() => copyAnimations(null, [], { lang: 'Bengali', asks: [{ findId: 'a', text: 'x' }], length: 60, newId }), /look at it first/);
});

test('a copy never runs past the end of the video', () => {
  const out = copyAnimations(saved, [], { ref: REF, lang: 'Bengali', asks: [{ findId: 'r2', text: 'শেষ' }], at: 58, length: 60, newId });
  assert.equal(out.made[0].end, 60);
  const late = copyAnimations(saved, [], { ref: REF, lang: 'Bengali', asks: [{ findId: 'r2', text: 'শেষ' }], at: 61, length: 60, newId });
  assert.equal(late.made.length, 0);
});
