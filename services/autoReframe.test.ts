import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reframeKeys, sampleTimes, simplifyLine, subjectIn, trackKeys } from './autoReframe.ts';

/** A cut-out `w`×`h` with people as boxes of full confidence. */
const maskOf = (w: number, h: number, boxes: { x0: number; x1: number; y0: number; y1: number }[]) => {
  const data = new Uint8Array(w * h);
  for (const b of boxes) for (let y = b.y0; y < b.y1; y++) for (let x = b.x0; x < b.x1; x++) data[y * w + x] = 255;
  return { width: w, height: h, data };
};

test('subject: head and shoulders of the one person, null for nobody', () => {
  assert.equal(subjectIn(maskOf(160, 90, [])), null, 'nobody');
  const one = subjectIn(maskOf(160, 90, [{ x0: 110, x1: 140, y0: 20, y1: 90 }]), 0.32)!;
  assert.ok(Math.abs(one.x - 125 / 160) < 0.01, `across ${one.x}`);
  assert.ok(one.y < 0.45, `the head band, high up: ${one.y}`);
});

test('subject: with two people, the bigger one inside the window', () => {
  const two = subjectIn(
    maskOf(160, 90, [
      { x0: 10, x1: 25, y0: 40, y1: 90 },
      { x0: 100, x1: 140, y0: 10, y1: 90 },
    ]),
    0.32
  )!;
  assert.ok(two.x > 0.6, `the big one on the right, not between them: ${two.x}`);
});

test('reframe: a still shot holds one place, a shot change jumps', () => {
  const samples = [
    ...[0.25, 0.75, 1.25, 1.75].map((t) => ({ t, x: 0.7 + (t % 0.5) * 0.02, y: 0.4 })),
    ...[2.25, 2.75, 3.25, 3.75].map((t) => ({ t, x: 0.2, y: 0.4 })),
  ];
  const keys = reframeKeys(samples, [2], { across: 0.3164, down: 1 }, { start: 0, end: 4 });
  assert.deepEqual(
    keys.map((k) => k.t),
    [0, 1.999, 2, 4],
    'held to the change, jumped at it'
  );
  assert.ok(Math.abs(keys[0].x - 0.7) < 0.02 && keys[0].x === keys[1].x, 'first shot still');
  assert.equal(keys[2].x, 0.2, 'second shot at the speaker');
  assert.ok(keys.every((k) => k.y === 0.5), 'nothing to move down: centred');
});

test('reframe: the window stays inside the picture, and a moving speaker is followed', () => {
  const samples = Array.from({ length: 20 }, (_, n) => ({ t: n * 0.5 + 0.25, x: 0.05 + n * 0.045, y: 0.5 }));
  const keys = reframeKeys(samples, [], { across: 0.3164, down: 1 }, { start: 0, end: 10 });
  assert.ok(keys.length >= 2, `several keys: ${keys.length}`);
  assert.ok(keys.every((k) => k.x >= 0.3164 / 2 - 1e-3 && k.x <= 1 - 0.3164 / 2 + 1e-3), 'kept inside');
  assert.ok(keys[keys.length - 1].x > keys[0].x + 0.3, 'went right with them');
});

test('reframe: a shot with nobody keeps the place of the shot before', () => {
  const samples = [
    { t: 0.5, x: 0.8, y: 0.5 },
    { t: 1.5, x: 0.8, y: 0.5 },
    { t: 2.5, x: null, y: null },
  ];
  const keys = reframeKeys(samples, [2], { across: 0.3164, down: 1 }, { start: 0, end: 3 });
  assert.ok(keys.every((k) => Math.abs(k.x - 0.8) < 1e-9), JSON.stringify(keys));
});

test('reframe: simplify keeps a straight line as its ends', () => {
  const line = Array.from({ length: 10 }, (_, n) => ({ t: n, v: n * 0.1 }));
  assert.deepEqual(simplifyLine(line, 0.01), [line[0], line[9]]);
});

test('reframe: frames looked at skip removed pieces', () => {
  assert.deepEqual(sampleTimes({ start: 0, end: 3 }, [{ start: 1, end: 2 }], 0.5), [0.25, 0.75, 2.25, 2.75]);
});

test('track: the text keeps where it sits from the person, holds where nobody is, few keys', () => {
  const samples = [0, 0.1, 0.2, 0.3, 0.4, 0.5].map((t, n) => ({ t: 3 + t, x: n === 3 ? null : 0.3 + n * 0.02, y: 0.4 }));
  const keys = trackKeys(samples, 3, { x: 0.5, y: 0.2 })!;
  assert.ok(keys.x.length >= 2 && keys.x.length <= 6);
  assert.equal(keys.x[0].t, 0);
  assert.ok(Math.abs(keys.y[0].v - 0.2) < 1e-6);
  assert.ok(keys.x[keys.x.length - 1].v > 0.55);
  assert.equal(trackKeys([{ t: 0, x: null, y: null }], 0, { x: 0.5, y: 0.5 }), null);
});
