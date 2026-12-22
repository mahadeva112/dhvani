import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildMoves, buildPose, buildSpans, buildTimes, buildTurns, buildUnitMs, easeAt, EASE_KINDS, EASE_WAYS, normalizeBuild, starterAnim, tuneBuild, wholeBuild, buildWholeView, type BuildAnim, type PieceAt } from './build.ts';
import { PRESETS } from './presets.ts';
import { DEFAULT_MOTION_SETTINGS, playFor } from './play.ts';
import { changeText } from '../agentText.ts';
import { applyTextPreset, presetOfText } from '../textPresets.ts';
import { motionIdsOf, newTextItem, normalizeTextItems, textBuildSpans, textFrameKey, withBuild, withMotion } from '../textOverlay.ts';
import { captionAnimAt, DEFAULT_CAPTION_STYLE, normalizeCaptionStyle, OWN_MOTION, withCaptionBuild, withCaptionMotion } from '../captionStyle.ts';
import { overlayRun } from '../videoExportPlan.ts';

const made = PRESETS.filter((p) => p.build);
const counts = { letters: 6, words: 2, lines: 1 };
const piece = (letter = 0, patch: Partial<PieceAt> = {}): PieceAt => ({ letter, word: letter > 2 ? 1 : 0, line: 0, x: letter * 0.6 - 1.5, y: 0, w: 0.6, wordX: letter > 2 ? 1 : -1, wordW: 1.8, lineX: 0, lineW: 3.6, blockW: 3.6, blockH: 1.2, ...patch });
const isStill = (p: ReturnType<typeof buildPose>) => p.alpha === 1 && Math.abs(p.dx) < 1e-6 && Math.abs(p.dy) < 1e-6 && p.blur < 1e-9 && (p.m ?? [1, 0, 0, 1]).every((v, i) => Math.abs(v - [1, 0, 0, 1][i]) < 1e-6);

test('every curve starts at 0, ends at 1 and is finite between', () => {
  for (const { id } of EASE_KINDS) for (const { id: way } of EASE_WAYS) {
    const e = id === 'linear' ? 'linear' : `${id}.${way}`;
    assert.equal(easeAt(e, 0), 0);
    assert.equal(easeAt(e, 1), 1);
    for (let t = 0.01; t < 1; t += 0.01) assert.ok(Number.isFinite(easeAt(e, t)), e);
    // No jump at either end.
    assert.ok(Math.abs(easeAt(e, 0.0005)) < 0.05 && Math.abs(easeAt(e, 0.9995) - 1) < 0.05, e);
  }
  assert.ok(Math.abs(easeAt('power2.out', 0.5) - 0.875) < 1e-9);
  assert.ok(easeAt('back.out', 0.6) > 1);
  assert.ok(Math.abs(easeAt([0.42, 0, 0.58, 1], 0.5) - 0.5) < 1e-3);
});

test('the turns are spread from the start, the end, the middle, the edges, or by the same chance each time', () => {
  assert.deepEqual(buildTurns('start', 4), [0, 1, 2, 3]);
  assert.deepEqual(buildTurns('end', 4), [3, 2, 1, 0]);
  assert.deepEqual(buildTurns('center', 5), [2, 1, 0, 1, 2]);
  assert.deepEqual(buildTurns('edges', 5), [0, 1, 2, 1, 0]);
  assert.deepEqual([...buildTurns('random', 9)].sort((a, b) => a - b), [0, 1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(buildTurns('random', 9), buildTurns('random', 9));
  assert.notDeepEqual(buildTurns('random', 9, 1), buildTurns('random', 9, 2));
});

test('every ready one comes in from away and lands whole, or leaves from whole', () => {
  for (const p of made) {
    const b = p.build!;
    const dur = 20000;
    const t = buildTimes(b, dur, counts);
    for (const letter of [0, 3, 5]) for (const ms of [0, t.inEnd / 2, t.inEnd, t.inEnd + 200, dur / 2, dur - 100, dur]) {
      const pose = buildPose(b, ms, dur, counts, piece(letter), false);
      assert.ok([pose.alpha, pose.dx, pose.dy, pose.blur, ...(pose.m ?? [])].every(Number.isFinite), `${p.id} at ${ms}`);
    }
    if (b.in) {
      assert.ok(!isStill(buildPose(b, 0, dur, counts, piece(0), false)), p.id);
      assert.ok(isStill(buildPose(b, t.inEnd + 1, dur, counts, piece(5), false)), p.id);
      assert.equal(buildMoves(b, t.inEnd + 1, dur, counts), false, p.id);
    }
    if (b.out) {
      assert.ok(isStill(buildPose(b, t.outStart - 1, dur, counts, piece(5), false)), p.id);
      assert.ok(!isStill(buildPose(b, dur, dur, counts, piece(0), false)), p.id);
    }
    // Shown still (a card): as it sits.
    assert.ok(isStill(buildPose(b, undefined, dur, counts, piece(2), false)), p.id);
    // Saved and read back, it is the same animation.
    assert.deepEqual(normalizeBuild(JSON.parse(JSON.stringify(b))), JSON.parse(JSON.stringify(b)), p.id);
  }
});

test('a moment looks the same whenever it is asked for, and a new draw changes only what is by chance', () => {
  const b = made.find((p) => p.id === 'v-enter-expand-scatter-loose')!.build!;
  const first = buildPose(b, 300, 5000, counts, piece(2), false);
  buildPose(b, 900, 5000, counts, piece(4), false);
  assert.deepEqual(buildPose(b, 300, 5000, counts, piece(2), false), first);
  const again = { in: { ...b.in!, seed: 7 } };
  assert.notDeepEqual(buildPose(again, 300, 5000, counts, piece(2), false), first);
});

test('a short text squeezes the way in and out alike, so both finish', () => {
  const b = { in: starterAnim('in'), out: starterAnim('out') };
  const t = buildTimes(b, 600, counts);
  assert.ok(t.inEnd < t.outStart && t.outStart < 600);
  assert.ok(isStill(buildPose(b, (t.inEnd + t.outStart) / 2, 600, counts, piece(5), false)));
  assert.equal(buildPose(b, 600, 600, counts, piece(5), false).alpha, 0);
});

test('words turn about their own middle, and 3D nearer the camera is bigger', () => {
  const word: BuildAnim = { by: 'words', gap: 0, layers: [{ prop: 'turn', from: 90, to: 90, ms: 100 }] };
  // The letter half a height left of its word's middle ends that far above it.
  const p = buildPose({ in: word }, 50, 5000, counts, piece(0, { x: -0.5, wordX: 0 }), false);
  assert.ok(Math.abs(p.dx - 0.5) < 1e-6 && Math.abs(p.dy + 0.5) < 1e-6, JSON.stringify(p));
  const near: BuildAnim = { by: 'letters', gap: 0, lens: 10, layers: [{ prop: 'z', from: 5, to: 5, ms: 100 }] };
  const n = buildPose({ in: near }, 50, 5000, counts, piece(0, { x: 1 }), false);
  assert.ok(Math.abs(n.m![0] - 2) < 1e-6 && Math.abs(n.dx - 1) < 1e-6);
  const whole: BuildAnim = { by: 'whole', gap: 0, lens: 8, layers: [{ prop: 'tiltY', from: 60, to: 0, ms: 1000 }] };
  assert.ok(buildWholeView({ in: whole }, 10, 5000, counts, 3, 1));
  assert.equal(buildWholeView({ in: whole }, 2000, 5000, counts, 3, 1), null);
});

test('a movement repeats with its rest, and stops after its times', () => {
  const loop: BuildAnim = { ...starterAnim('loop'), by: 'whole', gap: 0, rest: 450, times: 2 };
  assert.deepEqual(buildSpans({ loop }, 5000, counts), [[0, 550], [1000, 1550]]);
  assert.equal(buildMoves({ loop }, 700, 5000, counts), false);
  assert.equal(buildMoves({ loop }, 1200, 5000, counts), true);
  assert.equal(buildMoves({ loop }, 2300, 5000, counts), false);
});

test('a text takes a way in, a movement and a way out apart, in place of its In, Loop and Out', () => {
  const text = { ...newTextItem(0, 10, 't'), text: 'Big news', end: 5, animIn: 'fade' as const, animOut: 'fade' as const, preset: 'pop' };
  const one = withMotion(text, 'v-enter-fade-up');
  assert.equal(one.animIn, 'none');
  assert.equal(one.animOut, 'fade');
  assert.equal(one.preset, undefined);
  const two = withMotion(withMotion(one, 'v-exit-fade-down'), 'v-emphasis-pulse');
  assert.deepEqual(motionIdsOf(two), ['v-enter-fade-up', 'v-emphasis-pulse', 'v-exit-fade-down']);
  const [saved] = normalizeTextItems(JSON.parse(JSON.stringify([two])));
  assert.deepEqual(saved.build, JSON.parse(JSON.stringify(two.build)));
  // Another kind takes over the way in and out; None takes all of them off.
  assert.deepEqual(motionIdsOf(withMotion(two, 'pop')), ['pop', 'v-emphasis-pulse']);
  assert.deepEqual(motionIdsOf(withMotion(two, '')), []);
  assert.deepEqual(motionIdsOf(withBuild(two, 'in', null)), ['v-emphasis-pulse', 'v-exit-fade-down']);
  // One named as a preset (an AI app, an older file) is opened into its layers.
  const [named] = normalizeTextItems([{ ...text, preset: 'v-enter-spin-scatter' }]);
  assert.equal(named.preset, undefined);
  assert.equal(named.build?.in?.preset, 'v-enter-spin-scatter');
});

test('broken layers are left out, and every number is kept in range', () => {
  const b = normalizeBuild({ in: { by: 'nobody', gap: -4, layers: [{ prop: 'x', from: 1e9, to: 0, ms: -5, ease: 'nonsense' }, { prop: 'magic', from: 0, to: 1 }, null, { prop: 'y', from: 'a', to: 0 }] }, out: { layers: [] }, loop: 'x' });
  assert.deepEqual(b, { in: { layers: [{ prop: 'x', from: 80, to: 0, ms: 10 }], by: 'letters', gap: 0 } });
  assert.equal(normalizeBuild({}), undefined);
});

test('saved presets keep an own animation, and an AI app can set one part of it', () => {
  const text = { ...newTextItem(0, 10, 't'), text: 'Hello', end: 4 };
  const own = withBuild(text, 'in', starterAnim('in'));
  const back = applyTextPreset(withMotion(text, 'pop'), presetOfText(own, { look: false, motion: true }));
  assert.deepEqual(back.build, own.build);
  assert.equal(back.preset, undefined);
  const { item, ignored } = changeText(own, { preset: 'v-exit-fade-down' });
  assert.deepEqual(ignored, []);
  assert.ok(item.build?.in && item.build.out);
  assert.equal(changeText(item, { build: { out: null } }).item.build?.out, undefined);
  assert.equal(changeText(item, { animIn: 'fade' }).item.animIn, 'fade');
});

test('the MP4 draws every step while it moves and one picture while it stands', () => {
  const text = withMotion({ ...newTextItem(0, 10, 't'), text: 'Hello', start: 1, end: 6, animIn: 'none', animOut: 'none' }, 'v-enter-fade-up');
  const [[, end]] = textBuildSpans(text);
  assert.notEqual(textFrameKey(text, 40), textFrameKey(text, 120));
  assert.equal(textFrameKey(text, end + 50), textFrameKey(text, 4000));
  const run = overlayRun([], [], DEFAULT_CAPTION_STYLE, [text], { start: 0, end: 7 });
  const moving = run.frames.filter((f) => f.texts.length).length;
  assert.ok(moving >= Math.floor((end / 1000) * 30) && moving <= Math.ceil((end / 1000) * 30) + 3, String(moving));
  assert.ok(run.frames.every((f) => f.texts.every((x) => x.ms !== undefined)));
});

test('captions play them too, with the quick settings, together, and as their own', () => {
  const cue = { start: 0, end: 4, text: 'Hello there' };
  const style = withCaptionMotion({ ...DEFAULT_CAPTION_STYLE, motionSpeed: 2 }, 'v-enter-fade-up');
  assert.equal(style.motion, 'v-enter-fade-up');
  const play = captionAnimAt(style, [cue], cue, 0.1).play!;
  assert.equal(buildUnitMs(play.build!.in), 250);
  const both = withCaptionMotion(style, 'v-exit-fade-down');
  assert.equal(both.motion, OWN_MOTION);
  assert.ok(both.motionBuild?.in && both.motionBuild.out);
  assert.equal(both.motionSpeed, 1);
  assert.equal(both.motionBuild.in!.speed, 2);
  assert.deepEqual(normalizeCaptionStyle(JSON.parse(JSON.stringify(both))).motionBuild, JSON.parse(JSON.stringify(both.motionBuild)));
  assert.ok(captionAnimAt(both, [cue], cue, 0.1).play?.build?.out);
  assert.equal(withCaptionMotion(both, 'pop').motionBuild, undefined);
  assert.equal(withCaptionBuild(both, undefined).motion, '');
  const faded = playFor('v-enter-fade-up', 'Hi', 3000, { ...DEFAULT_MOTION_SETTINGS, out: 'fade', outMs: 300 })!;
  assert.equal(buildTimes(faded.build!, 3000, faded.counts!).outStart, 2700);
});

test('the quick settings set the gap in real time at any speed; a title moves whole', () => {
  const b = tuneBuild({ in: starterAnim('in') }, { ...DEFAULT_MOTION_SETTINGS, speed: 2, stepMs: 50 });
  assert.equal(buildTimes(b, 60000, counts).inEnd, 5 * 50 + 250);
  assert.equal(wholeBuild(b).in!.by, 'whole');
});
