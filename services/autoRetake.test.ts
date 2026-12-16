import test from 'node:test';
import assert from 'node:assert/strict';
import { autoRetakeLimitsOf, creditsFor, DEFAULT_AUTO_RETAKE, notSameRead, planRetakes, retakeAsks, retakeEstimate, takeSamples, withInnerPauses } from './autoRetake.ts';
import { sameWords, type AutoFixLeft } from './autoDirector.ts';
import type { SyncReport } from './syncService.ts';

const left = (key: string, reason: AutoFixLeft['reason']): AutoFixLeft => ({ key, cueIds: [key], text: '', reason, label: '', why: '' });
const report = (texts: Record<string, string>) =>
  ({ units: Object.entries(texts).map(([key, text]) => ({ key, text, cueIds: [key] })) }) as unknown as SyncReport;

test('the limits are taken only from the choices offered', () => {
  assert.deepEqual(autoRetakeLimitsOf(undefined), DEFAULT_AUTO_RETAKE);
  assert.deepEqual(autoRetakeLimitsOf({ autoFixRetakes: 3, autoFixCredits: 5000 }), { perLine: 3, ceiling: 5000 });
  assert.deepEqual(autoRetakeLimitsOf({ autoFixRetakes: 9, autoFixCredits: 7 }), DEFAULT_AUTO_RETAKE);
});

test('pause marks go after a comma or sentence end inside the line, never after its last word, and the words stay', () => {
  const text = 'रुको, क्या तुम्हें वह सुनाई दे रहा है? मुझे डर लग रहा है।';
  const paused = withInnerPauses(text)!;
  assert.equal(paused, 'रुको, [pause 0.3s] क्या तुम्हें वह सुनाई दे रहा है? [pause 0.3s] मुझे डर लग रहा है।');
  assert.equal(sameWords(paused, text), true);
  assert.equal(withInnerPauses('तो चलो।'), null);
});

test('each line is asked for what can fix it: faster if long, slower if short, the same if silent; timing lines not at all', () => {
  assert.deepEqual(retakeAsks(left('1', 'too_long'), 'एक दो', 2), [{ direction: 'faster' }, { direction: 'faster' }]);
  assert.deepEqual(retakeAsks(left('1', 'too_short'), 'एक, दो तीन', 2), [{ direction: 'slower' }, { direction: 'slower', text: 'एक, [pause 0.3s] दो तीन' }]);
  assert.deepEqual(retakeAsks(left('1', 'needs_retake'), 'एक दो', 1), [{ direction: 'same' }]);
  assert.deepEqual(retakeAsks(left('1', 'off_sync'), 'एक दो', 3), []);
  assert.deepEqual(retakeAsks(left('1', 'tight_join'), 'एक दो', 3), []);
  assert.deepEqual(retakeAsks(left('1', 'by_hand'), 'एक दो', 3), []);
  assert.deepEqual(retakeAsks(left('1', 'changed'), 'एक दो', 3), []);
});

test('the plan says what each read costs, and the estimate never goes past the ceiling', () => {
  const plans = planRetakes(
    [left('1', 'too_long'), left('2', 'off_sync'), left('3', 'too_short'), left('4', 'by_hand')],
    report({ '1': 'x'.repeat(80), '2': 'x'.repeat(10), '3': 'x'.repeat(40), '4': 'x'.repeat(30) }),
    { perLine: 2, ceiling: 1000 },
    0.5
  );
  assert.deepEqual(plans.map((p) => p.key), ['1', '3']);
  assert.equal(plans[0].creditsEach, 40);
  assert.equal(plans[1].creditsEach, 20);
  assert.deepEqual(retakeEstimate(plans, 1000), { least: 60, most: 120, lines: 2 });
  assert.deepEqual(retakeEstimate(plans, 100), { least: 60, most: 100, lines: 2 });
  assert.equal(creditsFor('abc', 0), 3);
});

/** A 16-bit bank: the 44-byte header, then the samples. */
const bank = (values: number[]) => {
  const view = new DataView(new ArrayBuffer(44 + values.length * 2));
  values.forEach((v, i) => view.setInt16(44 + i * 2, Math.round(v * 32767), true));
  return new Blob([view.buffer]);
};

test('a take is read out of the bank as floats', async () => {
  const samples = await takeSamples(bank([0, 0.5, -0.5, 0.25]), { bankStart: 1, length: 2 }, false);
  assert.equal(samples.length, 2);
  assert.ok(Math.abs(samples[0] - 0.5) < 1e-3 && Math.abs(samples[1] + 0.5) < 1e-3);
});

test('a new take that comes out louder than the line’s own is not the same read', () => {
  const RATE = 8000;
  const tone = (gain: number, hz = 160) => Float32Array.from({ length: RATE }, (_, i) => gain * Math.sin((2 * Math.PI * hz * i) / RATE));
  assert.equal(notSameRead(tone(0.2), tone(0.2), RATE), null);
  assert.match(notSameRead(tone(0.2), tone(0.6), RATE) ?? '', /louder/);
  // Evened out afterwards: the level doesn't count, the pitch still does.
  assert.equal(notSameRead(tone(0.2), tone(0.6), RATE, { level: false }), null);
  assert.match(notSameRead(tone(0.2, 160), tone(0.2, 200), RATE, { level: false }) ?? '', /higher/);
});
