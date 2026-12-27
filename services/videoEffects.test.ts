import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changeClip } from './agentClips.ts';
import { withV1Effects, v1EffectsState } from './agentPieces.ts';
import { cleanV1Fx, effectStretch, setV1Fx, v1FxForExport, type V1Fx } from './v1Fx.ts';
import { insertLayers, splitVideoInsert, type VideoInsert } from './videoEdit.ts';
import { cleanEffects, effectsMove, effectsRefused, effectUnit, newEffect, VIDEO_EFFECTS } from './videoEffects.ts';
import { asRendered, renderKey, renderParts } from './rendered.ts';
import type { Effect } from './comp/model.ts';

const glow: Effect = { type: 'glow', p: { radius: 30 } };
const made = { id: 'a', name: 'Tape', code: 'vec4 effect(vec2 uv){ return pic(uv + vec2(sin(time) * 0.1, 0.0)); }', settings: {} };
const clip = (over: Partial<VideoInsert> = {}): VideoInsert => ({ id: 'c', file: new File(['x'], 'c.mp4'), start: 2, duration: 20, length: 6, ...over });

test('saved effects are made safe: unknown ones, bad code and those that need other frames go', () => {
  assert.equal(cleanEffects(undefined), undefined);
  assert.equal(cleanEffects([{ type: 'nope' }, { type: 'echo', p: {} }, { type: 'custom', made: { ...made, code: 'while(true){}' } }]), undefined);
  const kept = cleanEffects([glow, { type: 'custom', name: 'Tape', made, p: {} }])!;
  assert.deepEqual(kept.map((e) => e.type), ['glow', 'custom']);
  assert.equal(cleanEffects(kept), kept);
  assert.ok(!VIDEO_EFFECTS.includes('echo') && !VIDEO_EFFECTS.includes('posterizeTime'));
  assert.ok(effectsMove(kept) && !effectsMove([glow]) && effectsMove([{ type: 'glow', p: { radius: { k: [{ t: 0, v: 0 }, { t: 1, v: 9 }] } } }]));
});

test('what will not be drawn is said', () => {
  assert.deepEqual(effectsRefused([glow]), []);
  assert.match(effectsRefused([{ type: 'lensFlare' }])[0], /no effect "lensFlare"/);
  assert.match(effectsRefused([{ type: 'glow', p: { size: 3 } }])[0], /no setting "size" \(it has: radius/);
  assert.match(effectsRefused([{ type: 'echo' }])[0], /Motion's layers only/);
  assert.match(effectsRefused('glow')[0], /is a list/);
  assert.throws(() => withV1Effects(null, { start: 0, end: 5 }, { effects: [{ type: 'lensFlare' }] }), /lensFlare/);
  assert.throws(() => changeClip([clip()], { op: 'set', clipId: 'c', effects: [{ type: 'nope' }] }, 60, null, () => 'n'), /"nope"/);
});

test("lengths are a 1080 picture's, and a centre starts in the middle of a tall one", () => {
  assert.equal(effectUnit(1280, 720), 720 / 1080);
  assert.deepEqual(newEffect({ type: 'radialBlur', p: {} }, 720, 1280).p?.center, [540, 960]);
  assert.deepEqual(newEffect({ type: 'glow', p: {} }, 720, 1280).p, {});
});

test('a stretch of V1 cut in two goes on where it was, and joins again', () => {
  const on = setV1Fx([], { start: 2, end: 8 }, { effects: [glow] });
  assert.deepEqual(on.map((e) => [e.start, e.end, e.effectsFrom ?? 0]), [[2, 8, 0]]);
  // Something else on a part in the middle.
  const cut = setV1Fx(on, { start: 4, end: 5 }, { motionBlur: 0.5 });
  assert.deepEqual(cut.map((e) => [e.start, e.end, e.effectsFrom ?? 0]), [[2, 4, 0], [4, 5, 2], [5, 8, 3]]);
  const back = setV1Fx(cut, { start: 4, end: 5 }, { motionBlur: undefined });
  assert.deepEqual(back.map((e) => [e.start, e.end, e.effectsFrom ?? 0]), [[2, 8, 0]]);
  // Two put on apart from each other keep a clock each.
  const two = setV1Fx(setV1Fx([], { start: 0, end: 2 }, { effects: [glow] }), { start: 2, end: 4 }, { effects: [glow] });
  assert.equal(two.length, 2);
  // New effects over all of it: one clock through the parts that were.
  const over = setV1Fx(cut, { start: 2, end: 8 }, { effects: [{ type: 'invert', p: {} }] });
  assert.deepEqual(over.map((e) => [e.start, e.effectsFrom ?? 0]), [[2, 0], [4, 2], [5, 3]]);
  assert.deepEqual(cleanV1Fx(JSON.parse(JSON.stringify(cut))), cut);
});

test('the card is for the stretch under the playhead, or what is free round it', () => {
  const list: V1Fx[] = [{ id: 'a', start: 2, end: 5, effects: [glow], effectsFrom: 1 }, { id: 'b', start: 8, end: 9, glitch: { amount: 1, every: 1, seed: 1 } }];
  assert.deepEqual(effectStretch(list, { start: 0, end: 12 }, 3), { start: 2, end: 5, effects: [glow], from: 1 });
  assert.deepEqual(effectStretch(list, { start: 3, end: 12 }, 4), { start: 3, end: 5, effects: [glow], from: 2 });
  assert.deepEqual(effectStretch(list, { start: 0, end: 12 }, 7), { start: 5, end: 12, from: 0 });
  assert.deepEqual(effectStretch(list, { start: 0, end: 12 }, 1), { start: 0, end: 2, from: 0 });
});

test('AI apps put them on V1 and on a clip, and read them back without their code', () => {
  const v1 = withV1Effects(null, { start: 1, end: 3 }, { effects: [{ type: 'custom', name: 'Tape', made, p: {} }] });
  assert.deepEqual(v1EffectsState(v1)[0].effects, [{ type: 'custom', effect: 'Tape', p: {} }]);
  assert.equal(v1FxForExport(v1!.fx as V1Fx[], 0, 10)[0].effects?.[0].made?.code, made.code);
  assert.equal(withV1Effects(v1, { start: 1, end: 3 }, { effects: null }), null);
  const { clips } = changeClip([clip()], { op: 'set', clipId: 'c', effects: [glow] }, 60, null, () => 'n');
  assert.deepEqual(clips[0].effects, [glow]);
  assert.equal(changeClip(clips, { op: 'set', clipId: 'c', effects: null }, 60, null, () => 'n').clips[0].effects, undefined);
  assert.throws(() => changeClip([clip({ still: 'blur' })], { op: 'set', clipId: 'c', effects: [glow] }, 60, null, () => 'n'), /no picture of its own/);
});

test("a clip's effects go to its layer; cut in two they go on, and its dissolve's lead counts back", () => {
  const [a, b] = splitVideoInsert(clip({ effects: [glow] }), 5, 60, 'd')!;
  assert.deepEqual([a.effectsFrom ?? 0, b.effectsFrom], [0, 3]);
  const layers = insertLayers([a, { ...b, dissolve: 1 }], 60);
  assert.deepEqual(layers.map((l) => [l.start, l.effectsFrom]), [[2, 0], [4.5, 2.5]]);
  assert.equal(insertLayers([clip({ effects: [{ ...glow, enabled: false }] })], 60)[0].effects, undefined);
  // Drawn into a file, other effects need another file.
  assert.notEqual(renderKey(clip({ effects: [glow] })), renderKey(clip()));
  assert.notEqual(renderKey(clip({ effects: [glow] })), renderKey(clip({ effects: [{ type: 'glow', p: { radius: 31 } }] })));
});

test('a render takes in the effects that leave the picture whole; ones that may clear part of it stay live, and the look over them', () => {
  const look = { look: 'grade', strength: 1, exposure: 0.2 } as unknown as VideoInsert['look'];
  const rendered = (c: VideoInsert): VideoInsert => ({ ...c, rendered: { file: new File(['r'], 'r.mp4'), duration: 6, key: renderKey(c), from: 0 } });
  const whole = asRendered(rendered(clip({ effects: [glow], look })));
  assert.deepEqual([whole.file.name, whole.effects, whole.look], ['r.mp4', undefined, undefined]);
  const wiped = asRendered(rendered(clip({ effects: [{ type: 'linearWipe', p: { completion: 30 } }], effectsFrom: 2, look })));
  assert.deepEqual([wiped.file.name, wiped.effects?.[0].type, wiped.effectsFrom, wiped.look], ['r.mp4', 'linearWipe', 2, look]);
  assert.equal(renderParts(clip({ effects: [{ type: 'custom', name: 'Tape', made, p: {} }], look })).look, undefined);
});
