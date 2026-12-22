import { test } from 'node:test';
import assert from 'node:assert/strict';
import { frameMs, graphemeCount, letterAt, letterTurn, presetInMs, lettersMoveAt, MOTION_STEP_MS, movingSpans, playFor, PRESETS, presetById, timeTracks, valueAt, wholeAt, wordFxAt } from './play.ts';

test('the library has every MotionCaption animation, each with a unique id', () => {
  assert.equal(PRESETS.filter((p) => !p.build).length, 164);
  assert.equal(PRESETS.filter((p) => p.build).length, 243);
  assert.equal(new Set(PRESETS.map((p) => p.id)).size, PRESETS.length);
  assert.equal(presetById('fade')?.name, 'Fade');
});

test('advanced captions play through short and long cues with finite transforms', () => {
  const library = PRESETS.filter((p) => p.family === 'Advanced');
  assert.equal(library.length, 8);
  for (const preset of library) for (const duration of [320, 3000]) {
    const clip = playFor(preset.id, 'শব্দ', duration)!;
    const n = graphemeCount('শব্দ');
    for (const ms of [0, duration / 4, duration / 2, duration]) {
      const pose = wholeAt(clip, ms);
      assert.ok(Object.values(pose).every(Number.isFinite), preset.id);
      if (clip.letters) assert.ok(Object.values(letterAt(clip, ms, 0, n)).every(Number.isFinite), preset.id);
    }
    assert.ok(wholeAt(clip, duration).opacity < 0.01, preset.id);
  }
});

test('valueAt holds before the first key and after the last, and eases between', () => {
  const keys = [
    { ms: 100, v: 0, ease: [0, 0, 1, 1] as [number, number, number, number] },
    { ms: 300, v: 1, ease: [0, 0, 1, 1] as [number, number, number, number] },
  ];
  assert.equal(valueAt(keys, 0), 0);
  assert.equal(valueAt(keys, 500), 1);
  const mid = valueAt(keys, 200) as number;
  assert.ok(mid > 0.4 && mid < 0.6, String(mid));
});

test('timeTracks squeezes in and out into a short caption, keeping out keys at its end', () => {
  const tracks = [{ target: 'text' as const, input: 'Opacity1', keys: [{ at: 0, v: 0 }, { at: 600, v: 1 }, { at: -600, from: 'end' as const, v: 1 }, { at: 0, from: 'end' as const, v: 0 }] }];
  const long = timeTracks(tracks, 10000)[0].keys.map((k) => k.ms);
  assert.deepEqual(long, [0, 600, 9400, 10000]);
  const short = timeTracks(tracks, 1000)[0].keys.map((k) => k.ms);
  assert.ok(short[1] <= 450 && short[2] >= 550, short.join());
  assert.equal(short[3], 1000);
});

test('a fade comes in from nothing, sits whole, and is gone at its end', () => {
  const p = playFor('fade', 'Hello there', 3000)!;
  assert.ok(wholeAt(p, 0).opacity < 0.05);
  assert.equal(wholeAt(p, 1500).opacity, 1);
  assert.ok(wholeAt(p, 3000).opacity < 0.05);
});

test('letters land in order and are all in by the time they are done', () => {
  const p = PRESETS.find((x) => x.letters && x.family === 'Letters')!;
  const played = playFor(p.id, 'Letters', 4000)!;
  const n = graphemeCount('Letters');
  assert.ok(played.letters);
  assert.ok(lettersMoveAt(played, 50, n));
  const done = movingSpans(played, n).reduce((a, [, b]) => Math.max(a, b), 0);
  assert.ok(done <= 4000);
  assert.ok(Math.abs(letterAt(played, 3000, n - 1, n).opacity - 1) < 1e-6 || p.id.includes('out'));
});

test('frameMs steps 30 times a second while moving and holds one moment while still', () => {
  const p = playFor('fade', 'Hello', 4000)!;
  const n = 5;
  const [first] = movingSpans(p, n);
  const inside = (first[0] + first[1]) / 2;
  assert.equal(frameMs(p, inside, n) % MOTION_STEP_MS < 1e-6 || Math.abs((frameMs(p, inside, n) % MOTION_STEP_MS) - MOTION_STEP_MS) < 1e-6, true);
  assert.equal(frameMs(p, 1500, n), frameMs(p, 2000, n));
});

test('word effects settle back to as they were', () => {
  for (const fx of ['pop', 'shake', 'bounce'] as const) {
    const end = wordFxAt(fx, 5000);
    assert.equal(end.sx, 1);
    assert.equal(end.ox, 0);
  }
  assert.deepEqual(wordFxAt('glow', 100), wordFxAt('none', 100));
});

test('a hand-set letter gap, order and curves change how an animation plays', () => {
  const p = PRESETS.find((x) => x.letters && x.family === 'Letters')!;
  const base = playFor(p.id, 'Letters', 6000)!;
  const gap = playFor(p.id, 'Letters', 6000, { speed: 1, out: 'preset', outMs: 250, stepMs: 10 })!;
  assert.equal(gap.letters?.stepMs, 10);
  assert.notEqual(base.letters?.stepMs, 10);
  const back = playFor(p.id, 'Letters', 6000, { speed: 1, out: 'preset', outMs: 250, order: 'rtl' })!;
  assert.equal(back.letters?.order, 'rtl');
  const n = graphemeCount('Letters');
  // From the end: the last letter is further in than the first at the start.
  assert.ok(letterAt(back, 60, n - 1, n).opacity >= letterAt(back, 60, 0, n).opacity);
  const linear = [0, 0, 1, 1] as const;
  const curved = playFor('fade', 'Hello', 4000, { speed: 1, out: 'preset', outMs: 250, easeIn: linear })!;
  for (const t of curved.tracks) for (const k of t.keys.filter((k) => k.ms < 2000)) assert.deepEqual(k.ease, linear);
});

test('letters from the middle and in a shuffle each take every turn once', () => {
  for (const order of ['center', 'random'] as const) {
    const turns = Array.from({ length: 9 }, (_, k) => letterTurn(order, k, 9));
    assert.ok(turns.every((t) => t >= 0 && t < 9), order);
    if (order === 'random') assert.equal(new Set(turns).size, 9);
  }
  assert.equal(letterTurn('center', 4, 9), 0);
  assert.equal(presetInMs('fade') > 0, true);
});
