import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copiedText, copyLanes, inTrace, matchMotion, presetTrace, scoreOf, traceError, traceFrameOf, trimTrace, type MotionTrace } from './motionCopy.ts';
import { DEFAULT_MOTION_SETTINGS } from './motion/play.ts';
import { normalizeTextItems } from './textOverlay.ts';

const box = { aspect: 16 / 9, boxH: 0.08, boxW: 0.4, letters: 11 };
const traceOf = (frames: MotionTrace['frames'], step = 1 / 30): MotionTrace => ({ step, frames, ...box });

test('a measured frame against the text all there', () => {
  const full = { n: 1000, x0: 100, x1: 299, y0: 50, y1: 89, cx: 200, cy: 70 };
  assert.deepEqual(traceFrameOf(full, full), { ink: 1, dx: 0, dy: 0, scale: 1, left: 0, right: 0, tall: 1 });
  // Half typed: the left edge in place, the right half still to come.
  const half = traceFrameOf({ n: 500, x0: 100, x1: 199, y0: 50, y1: 89, cx: 150, cy: 70 }, full);
  assert.equal(half.ink, 0.5);
  assert.equal(half.left, 0);
  assert.equal(half.right, 0.5);
  // Nothing there yet.
  assert.equal(traceFrameOf({ n: 0, x0: 0, x1: -1, y0: 0, y1: -1, cx: 0, cy: 0 }, full).ink, 0);
});

test('trimming: from just before it shows to when it has settled', () => {
  const empty = { ink: 0, dx: 0, dy: 0, scale: 0, left: 1, right: 1 };
  const all = { ink: 1, dx: 0, dy: 0, scale: 1, left: 0, right: 0 };
  const mid = { ink: 0.5, dx: 0, dy: 0.4, scale: 1, left: 0, right: 0 };
  const t = trimTrace([empty, empty, empty, mid, all, all, all, all, all, all]);
  assert.equal(t[0].ink, 0);
  assert.equal(t[1].ink, 0.5);
  assert.ok(t.length <= 5);
});

test('a preset finds itself among all the animations', () => {
  const step = 1 / 30;
  const own = presetTrace('letterRise', DEFAULT_MOTION_SETTINGS, box, step, 75);
  assert.equal(traceError(own, own), 0);
  const found = matchMotion(traceOf(own));
  assert.ok(found.length > 0);
  assert.ok(found[0].score >= 95, `best ${found[0].name} ${found[0].score}`);
  // The best ones all move as it does: itself is among them, or as alike.
  const self = found.find((m) => m.id === 'letterRise');
  assert.ok(!self || self.score >= found[0].score - 2);
});

test('a slowed preset is found at its speed', () => {
  const own = presetTrace('rise', { ...DEFAULT_MOTION_SETTINGS, speed: 0.5 }, box, 1 / 30, 75);
  const found = matchMotion(traceOf(own));
  assert.ok(found[0].score >= 92, `best ${found[0].name} ${found[0].score}`);
  const rise = found.find((m) => m.id === 'rise');
  if (rise) assert.equal(rise.speed, 0.5);
});

test('typed in letter by letter is matched as typing, not a fade', () => {
  const typed = inTrace('typewriter', 1.1, box, 1 / 30, 60);
  const found = matchMotion(traceOf(typed));
  assert.ok(found[0].score >= 85, `best ${found[0].name} ${found[0].score}`);
  assert.ok(/type|cascade|letter/i.test(found[0].name), found[0].name);
  const fade = matchMotion(traceOf(inTrace('fade', 0.4, box, 1 / 30, 40)));
  assert.ok(!/type/i.test(fade[0].name), fade[0].name);
});

test('matching all of them is quick', () => {
  const own = presetTrace('pop', DEFAULT_MOTION_SETTINGS, box, 1 / 30, 75);
  const t0 = Date.now();
  matchMotion(traceOf(own));
  assert.ok(Date.now() - t0 < 4000, `${Date.now() - t0} ms`);
});

test('alike-ness from error', () => {
  assert.equal(scoreOf(0), 100);
  assert.ok(scoreOf(0.3) < 60);
});

test('the copy: the user words, the preset fitted, on its language lane', () => {
  const look = { box: { x: 0.1, y: 0.6, w: 0.4, h: 0.08 }, textColor: '#ffeeaa', bandColor: '#101010', out: { kind: 'fade' as const, seconds: 0.3 } };
  const item = copiedText({
    id: 't1',
    text: 'অন্তরের শান্তি',
    lane: 'Bengali',
    match: { key: 'preset:letterRise', kind: 'preset', id: 'letterRise', name: 'Letter Rise', family: 'Cinematic', score: 92, speed: 1.25, stepMs: 60 },
    look,
    from: 'INNER PEACE',
    refLetters: 11,
    refLines: 1,
    start: 12,
    end: 16,
  });
  assert.equal(item.preset, 'letterRise');
  assert.equal(item.tune?.speed, 1.25);
  // 10 gaps over the reference's letters, the same time over this text's fewer letters.
  assert.ok((item.tune?.stepMs ?? 0) > 60);
  assert.equal(item.tune?.out, 'fade');
  assert.equal(item.color, '#ffeeaa');
  assert.equal(item.copy?.lane, 'Bengali');
  assert.equal(item.cover, undefined);
  assert.equal(item.behind, false);
  // Kept when saved and read back.
  const [back] = normalizeTextItems([item]);
  assert.deepEqual(back.copy, item.copy);
  // An In motion of Video edit's own, and the old words hidden.
  const native = copiedText({ id: 't2', text: 'शांति', lane: 'Hindi', match: { key: 'in:fade', kind: 'in', id: 'fade', name: 'Fade', family: 'Basic', score: 80, seconds: 0.6 }, look, from: 'PEACE', refLetters: 5, refLines: 1, start: 1, end: 3, hide: true });
  assert.equal(native.animIn, 'fade');
  assert.equal(native.animSeconds, 0.6);
  assert.equal(native.animOut, 'fade');
  assert.equal(native.preset, undefined);
  assert.equal(native.cover?.kind, 'band');
  assert.equal(native.cover?.color, '#101010');
});

test('copied lanes in a fixed order after T1 and T2', () => {
  const lanes = copyLanes([{ copy: { lane: 'Hindi', from: 'a' } }, {}, { copy: { lane: 'Bengali', from: 'b' } }, { copy: { lane: 'Hindi', from: 'c' } }]);
  assert.deepEqual(lanes, [
    { lane: 'Bengali', label: 'T3' },
    { lane: 'Hindi', label: 'T4' },
  ]);
});

test('the exact motion: a bounce no animation makes is kept as keyframes, and settles where the reference does', async () => {
  const { exactMatch, traceKeys } = await import('./motionCopy.ts');
  const empty = { ink: 0, dx: 0, dy: 0, scale: 0, left: 1, right: 1 };
  // Drops in from above, over-shoots below, comes back up; fades in on the way.
  const path = [-2, -1, 0.6, 0.3, -0.2, 0];
  const frames = [empty, ...path.map((dy, i) => ({ ink: Math.min(1, (i + 1) / 3), dx: 0, dy, scale: 1, left: 0, right: 0 })), ...Array(6).fill({ ink: 1, dx: 0, dy: 0, scale: 1, left: 0, right: 0 })];
  const trace = traceOf(frames);
  const keys = traceKeys(trace, { x: 0.5, y: 0.5 })!;
  assert.ok(keys.y && keys.y.length >= 4, 'every turn of the bounce kept');
  assert.ok(keys.y!.some((k) => k.v > 0.5) && keys.y!.some((k) => k.v < 0.5), 'above and below where it lands');
  assert.equal(keys.y!.at(-1)!.v, 0.5, 'lands where it settles');
  assert.equal(keys.x, undefined, 'no sideways move: no keys for it');
  assert.equal(keys.opacity!.at(-1)!.v, 1);
  const match = exactMatch(trace)!;
  assert.ok(match.score > 85, `measured, not given: ${match.score}`);
  const look = { box: { x: 0.3, y: 0.46, w: 0.4, h: 0.08 }, textColor: '#ffffff', bandColor: '#000000', out: { kind: 'fade' as const, seconds: 0.3 } };
  const t = copiedText({ id: 'e', text: 'नमस्ते', lane: 'hi', match, look, from: 'hello', refLetters: 5, refLines: 1, start: 2, end: 5, trace });
  assert.ok(t.keys?.y, 'the copy moves by the keys');
  assert.equal(t.preset, undefined);
  assert.equal(t.animIn, 'none');
  assert.deepEqual(normalizeTextItems([t])[0].keys, t.keys);
});

test('the exact motion\'s likeness is measured: a text typed on is not what keys that move it whole can do', async () => {
  const { exactMatch } = await import('./motionCopy.ts');
  const typed = Array.from({ length: 12 }, (_, i) => ({ ink: i / 11, dx: 0, dy: 0, scale: i / 11, left: 0, right: 1 - i / 11, tall: 1 })).map((f) => ({ ...f, dx: ((f.scale - 1) * 8) / 2 }));
  const match = exactMatch(traceOf([...typed, ...Array(6).fill({ ink: 1, dx: 0, dy: 0, scale: 1, left: 0, right: 0, tall: 1 })]))!;
  assert.ok(match.score < 80, String(match.score));
});

test('the reference\'s kind of face from its letters\' width', async () => {
  const { guessFontKind } = await import('./motionCopy.ts');
  // 9:16 frame; one line 6 % tall.
  const narrow = guessFontKind({ x: 0.1, y: 0.4, w: 0.3, h: 0.06 }, 'CREATORS', 9 / 16);
  const plain = guessFontKind({ x: 0.1, y: 0.4, w: 0.6, h: 0.06 }, 'CREATORS', 9 / 16);
  const wide = guessFontKind({ x: 0.0, y: 0.4, w: 1, h: 0.05 }, 'CREATORS', 9 / 16);
  assert.equal(narrow, 'condensed');
  assert.equal(plain, 'sans');
  assert.equal(wide, 'display');
});
