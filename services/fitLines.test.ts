import test from 'node:test';
import assert from 'node:assert/strict';
import { applyFit, planFit, speedFor, speedOfWording } from './fitLines.ts';
import type { AudioSegment } from '../types';
import type { SyncPreviewUnit } from './syncService';

const unit = (over: Partial<SyncPreviewUnit> = {}): SyncPreviewUnit => ({
  index: 0, key: 'cue-1', cueIds: ['1', '2'], text: 'एक दो तीन चार पाँच छह सात आठ नौ दस', sourceText: 'one to ten', srcStart: 0, srcEnd: 4, nextStart: 4,
  slot: 4, spoken: 4, read: 4.4, estimate: 4.4, overflow: 0.4, underflow: 0, status: 'long', targetChars: 20, ...over,
});
const cue = (id: string, textTarget: string, over: Partial<AudioSegment> = {}) => ({ id, startTime: 0, endTime: 2, duration: 2, speaker: 'A', textTarget, targetText: textTarget, ...over }) as AudioSegment;

test('own words first: a line is reworded only when reading it up to 1.15× is not enough', () => {
  const plan = planFit([unit(), unit({ key: 'b', status: 'tight' }), unit({ key: 'c', estimate: 4.9 }), unit({ key: 'd', estimate: 5.6 }), unit({ key: 'e', estimate: 9 })], 0.3);
  assert.deepEqual(plan.map((p) => [p.unit.key, p.kind, p.rate]), [['cue-1', 'speed', 1.1], ['c', 'speed', 1.15], ['d', 'wording', 1.15], ['e', 'stuck', 1.15]]);
  assert.equal(plan[0].over, 0);
  assert.ok(plan[1].over > 0 && plan[1].over <= 0.3);
  assert.ok(plan[3].over > 0.3);
});

test('a tighter precision asks for a wording sooner', () => {
  assert.equal(planFit([unit({ estimate: 4.9 })], 0.15)[0].kind, 'wording');
});

test('a speed ends the line inside its place, never past 1.15×, and a line already stretched is judged at 1×', () => {
  assert.deepEqual(speedFor(3, 4), { rate: 1, over: 0 });
  assert.equal(speedFor(4.33, 4).over, 0);
  assert.equal(speedFor(9, 4).rate, 1.15);
  assert.equal(planFit([unit({ estimate: 4.4, rate: 1.1 })], 0.3)[0].rate, 1.15);
});

test('a new wording is judged by what it takes to say; one that still does not fit is refused', () => {
  const line = unit({ estimate: 5.6 });
  assert.equal(speedOfWording(line, line.text, 0.3), null);
  assert.ok(speedOfWording(line, 'एक दो तीन चार पाँच छह सात आठ', 0.3)!.over <= 0.3);
});

test('a speed changes no word; a wording is spread and its speed is kept with the words Sync will join', () => {
  const segments = [cue('1', 'एक दो'), cue('2', 'तीन चार'), cue('3', 'बाकी')];
  const spread = (text: string) => { const [a, ...b] = text.split(' '); return [a, b.join(' ')]; };
  const sped = applyFit(segments, [{ unit: unit({ text: 'एक दो तीन चार' }), rate: 1.08 }], spread);
  assert.deepEqual(sped.map((s) => s.textTarget), ['एक दो', 'तीन चार', 'बाकी']);
  assert.deepEqual(sped[0].dubPlace, { text: 'एक दो तीन चार', rate: 1.08 });
  const worded = applyFit(segments, [{ unit: unit(), text: 'एक दो चार', rate: 1.03 }], spread);
  assert.deepEqual(worded.map((s) => s.textTarget), ['एक', 'दो चार', 'बाकी']);
  assert.deepEqual(worded[0].dubPlace, { text: 'एक दो चार', rate: 1.03 });
  assert.equal(worded[2], segments[2]);
  // No speed needed: no place is left behind.
  assert.equal(applyFit(segments, [{ unit: unit(), text: 'एक दो', rate: 1 }], spread)[0].dubPlace, undefined);
});
