import test from 'node:test';
import assert from 'node:assert/strict';
import { jamPlans, nonDecreasing, type JamLine } from './lineJams.ts';

/** A line of `length` seconds that wants to start at `src`. */
const line = (src: number, length: number, over: Partial<JamLine> = {}): JamLine => ({ src, want: src, step: (close, rate) => (length - close) / rate, maxClose: 0, maxRate: 1.05, ...over });

test('a miss is shared by squares, and kept on as few lines as can be by distance', () => {
  assert.deepEqual(nonDecreasing([3, 0, 0], 'squares'), [1, 1, 1]);
  assert.deepEqual(nonDecreasing([3, 0, 0], 'distance'), [0, 0, 0]);
  assert.deepEqual(nonDecreasing([0, 1, 2], 'distance'), [0, 1, 2]);
});

test('no plan ever puts a line closer than its step, before the wall or past the next one', () => {
  const lines = [line(1, 3, { maxClose: 0.3 }), line(3, 2), line(5, 2)];
  const plans = jamPlans(lines, { from: 0.9, to: 7.6, tolerance: 0.1 });
  assert.ok(plans.length > 0);
  for (const { at, close, rate } of plans) {
    assert.ok(at[0] >= 0.9 - 1e-9);
    at.forEach((t, i) => assert.ok(t + lines[i].step(close[i], rate[i]) <= (at[i + 1] ?? 7.6) + 1e-9));
    close.forEach((c, i) => assert.ok(c <= lines[i].maxClose + 1e-9));
    rate.forEach((r) => assert.ok(r >= 1 && r <= 1.05 + 1e-9));
  }
});

test('the line that takes more than its time is shortened, its pauses before its speed, and the others only after it', () => {
  const plans = jamPlans([line(1, 2.6, { maxClose: 0.4 }), line(3, 2), line(5, 2)], { from: 0, to: Infinity, tolerance: 0.05 });
  assert.ok(plans.at(-1)!.close[0] > 0);
  for (const plan of plans) if (plan.rate[1] > 1 || plan.rate[2] > 1) assert.equal(plan.rate[0], 1.05);
  assert.ok(plans.findIndex((p) => p.rate[0] > 1) > plans.findIndex((p) => p.close[0] > 0));
});
