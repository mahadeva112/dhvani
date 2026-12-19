import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lottieFrame, normalizeLottie, readLottie } from './lottieLayer.ts';

test('lottie: a Bodymovin file is read with its size, rate and length; frames loop or hold', () => {
  const l = readLottie({ w: 200, h: 100, fr: 30, ip: 0, op: 60, layers: [] }, 'x')!;
  assert.deepEqual([l.w, l.h, l.fps, l.frames, l.loop], [200, 100, 30, 60, true]);
  assert.equal(readLottie({ w: 1 }), null);
  assert.equal(lottieFrame(l, 2500), 15);
  assert.ok(Math.abs(lottieFrame({ ...l, loop: false }, 5000) - 59.999) < 1e-6);
  assert.equal(normalizeLottie({ data: { w: 1 } }), undefined);
  assert.equal(normalizeLottie({ data: { w: 10, h: 10, fr: 25, ip: 0, op: 25, layers: [] }, loop: false })?.loop, false);
  const safe = readLottie({ w: 10, h: 10, fr: 25, ip: 0, op: 25, layers: [{ ks: { p: { a: 1, x: 'alert(1)', k: [{ i: { x: [0.5] } }] } } }] })!;
  const p = (safe.data.layers as { ks: { p: Record<string, unknown> } }[])[0].ks.p;
  assert.equal(p.x, undefined);
  assert.deepEqual((p.k as { i: { x: number[] } }[])[0].i.x, [0.5]);
});
