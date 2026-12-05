import test from 'node:test';
import assert from 'node:assert/strict';
import { copiesOf, partClips, partsChanged, rollTo, shiftParts, slipBy, slipRoom, touching, trimEndTo, trimStartTo, withFade } from './simplePartEdits.ts';
import { partEnd, type SyncEditPart } from './syncEditModel.ts';

const part = (over: Partial<SyncEditPart> = {}): SyncEditPart => ({
  id: '1#0',
  start: 10,
  from: 0.5,
  to: 2.5,
  rate: 1,
  gainDb: 0,
  fadeIn: 0,
  fadeOut: 0,
  muted: false,
  ...over,
});

test('trimStartTo cuts the start and keeps the end, never before the audio starts', () => {
  const p = trimStartTo(part(), 10.4);
  assert.equal(p.start, 10.4);
  assert.ok(Math.abs(p.from - 0.9) < 1e-9);
  assert.equal(partEnd(p), 12);
  const early = trimStartTo(part(), 5);
  assert.equal(early.from, 0);
  assert.equal(early.start, 9.5);
});

test('trimEndTo cuts the end, held to the audio and a shortest part', () => {
  assert.equal(partEnd(trimEndTo(part(), 11, 3)), 11);
  assert.equal(trimEndTo(part(), 20, 3).to, 3);
  assert.ok(trimEndTo(part(), 9, 3).to > 0.5);
});

test('trims follow the part speed', () => {
  const fast = part({ rate: 1.25 });
  const p = trimStartTo(fast, 10.4);
  assert.ok(Math.abs(p.from - 1) < 1e-9);
  assert.ok(Math.abs(partEnd(p) - partEnd(fast)) < 1e-9);
});

test('slipBy moves the audio inside, place and length kept, never past the audio', () => {
  const p = slipBy(part(), 0.3, 3);
  assert.equal(p.start, 10);
  assert.ok(Math.abs(p.from - 0.2) < 1e-9 && Math.abs(p.to - 2.2) < 1e-9);
  assert.equal(slipBy(part(), 2, 3).from, 0);
  assert.equal(slipBy(part(), -2, 3).to, 3);
  assert.deepEqual(slipRoom([{ part: part(), seconds: 3 }]), { min: -0.5, max: 0.5 });
});

test('rollTo moves a cut, both sides following', () => {
  const left = part({ to: 1.5 });
  const right = part({ id: '1#s1', start: 11, from: 1.5, to: 2.5 });
  assert.ok(touching(left, right));
  const rolled = rollTo(left, right, 11.3, 3)!;
  assert.ok(Math.abs(partEnd(rolled.left) - 11.3) < 1e-9);
  assert.ok(Math.abs(rolled.right.start - 11.3) < 1e-9);
  assert.equal(partEnd(rolled.right), 12);
  assert.equal(rollTo(left, { ...right, start: 11.5 }, 11.3, 3), null);
});

test('withFade holds a fade to what the other end leaves', () => {
  assert.equal(withFade(part(), 'in', 0.35).fadeIn, 0.35);
  assert.equal(withFade(part({ fadeOut: 1.5 }), 'in', 1).fadeIn, 0.5);
  assert.equal(withFade(part(), 'out', -1).fadeOut, 0);
});

test('partClips groups own parts by cuts made with S, copies apart', () => {
  const a = part({ id: '1#0', start: 1 });
  const b = part({ id: '1#1', start: 4 });
  const c = part({ id: '1#s9', start: 7 });
  const copy = part({ id: '1#cx', start: 2, copy: true });
  const clips = partClips([c, copy, b, a]);
  assert.deepEqual(clips.map((clip) => clip.map((p) => p.id)), [['1#0', '1#1'], ['1#cx'], ['1#s9']]);
});

test('copiesOf and shiftParts', () => {
  const [copy] = copiesOf('1', [part()], 2);
  assert.ok(copy.copy && copy.id !== '1#0' && copy.start === 12);
  const shifted = shiftParts([part(), part({ id: 'x', start: 3 })], new Set(['1#0']), -20);
  assert.equal(shifted[0].start, 0);
  assert.equal(shifted[1].start, 3);
  assert.ok(!partsChanged([part()], [part()]));
  assert.ok(partsChanged([part()], [part({ gainDb: 1 })]));
});
