import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withRealLengths } from './realLengths.ts';
import { withLineRates } from './linePlaces.ts';
import { timeLine } from './speechTiming.ts';
import type { AudioSegment } from '../types';
import type { SyncPreview, SyncPreviewUnit, SyncReport, SyncUnitReport } from './syncService.ts';

const TEXT = 'कमल नया, और घर';
/** A line guessed at 3 s in a 2.5 s slot: long. */
const guess = (over: Partial<SyncPreviewUnit> = {}): SyncPreviewUnit =>
  ({ index: 0, key: '1', cueIds: [1], text: TEXT, sourceText: '', srcStart: 10, srcEnd: 12, nextStart: 13, slot: 2.5, spoken: 2, read: 3, estimate: 3, overflow: 0.5, underflow: 0, status: 'long', targetChars: 10, ...over }) as SyncPreviewUnit;
const preview = (...units: SyncPreviewUnit[]): SyncPreview =>
  ({ precision: 'phrase', charsPerSecond: 14, placedShare: 1, units, summary: { lines: units.length, fits: 0, tight: 0, long: units.length, short: 0, maxOverflow: 0.5 } }) as SyncPreview;
/** The same line as Sync voiced it: 2 s, 0.2 s of pauses cut from a 2.2 s read. */
const said = (over: Partial<SyncUnitReport> = {}): SyncUnitReport =>
  ({ key: '1', cueIds: ['1'], text: TEXT, voiceId: 'v', silent: false, cutOff: false, speech: 2, read: 2.2, placedStart: 10, placedEnd: 12, ...over }) as SyncUnitReport;
const report = (unit: SyncUnitReport, readAs?: Record<string, string>) => ({ units: [unit], readAs }) as Pick<SyncReport, 'units' | 'readAs'>;
const voice = () => ({ voiceId: 'v', readAs: 'v at 1x' });

test('a line voiced and unchanged is as long as the voice read it, and judged at that', () => {
  const out = withRealLengths(preview(guess(), guess({ key: '2', cueIds: [2] })), report(said()), voice)!;
  assert.equal(out.units[0].real, true);
  assert.deepEqual([out.units[0].estimate, out.units[0].read, out.units[0].status, out.units[0].overflow], [2, 2.2, 'fits', 0]);
  assert.equal(out.units[1].real, undefined, 'a line never voiced keeps its estimate');
  assert.equal(out.units[1].estimate, 3);
  assert.deepEqual([out.summary.fits, out.summary.long, out.summary.maxOverflow], [1, 1, 0.5]);
});

test('new words, other cues, another voice or pace, and a line that failed are estimated again', () => {
  const same = preview(guess());
  for (const [why, unit, now] of [
    ['new words', said({ text: 'कमल नया' }), voice],
    ['other cues', said({ cueIds: ['1', '2'] }), voice],
    ['another voice', said(), () => ({ voiceId: 'w' })],
    ['cut off', said({ cutOff: true }), voice],
    ['silent', said({ silent: true, speech: 0, placedStart: null, placedEnd: null }), voice],
  ] as const)
    assert.equal(withRealLengths(same, report(unit), now), same, why);
  assert.equal(withRealLengths(same, report(said(), { v: 'v at 1.1x' }), voice), same, 'read at another speed');
  assert.notEqual(withRealLengths(same, report(said(), { v: 'v at 1x' }), voice), same);
  assert.equal(withRealLengths(same, null, voice), same);
});

test('cuts opened up are not its length, and pieces closed up are', () => {
  const length = (unit: SyncUnitReport) => withRealLengths(preview(guess()), report(unit), voice)!.units[0].estimate;
  assert.equal(length(said({ placedEnd: 12.8 })), 2, 'two parts 0.8 s apart');
  assert.equal(length(said({ placedEnd: 11.7 })), 11.7 - 10);
});

test('a stretched line keeps its stretch once, not twice', () => {
  const segments = [{ id: 1, dubPlace: { text: TEXT, rate: 1.25 } }] as unknown as AudioSegment[];
  const real = withRealLengths(preview(guess()), report(said({ speech: 1.6, placedEnd: 11.6, stretched: 1.25 })), voice);
  const unit = withLineRates(real, segments)!.units[0];
  assert.ok(Math.abs(unit.estimate - 1.6) < 1e-9);
});

test('the Expert line has its words where they were heard', () => {
  const timed = timeLine(TEXT, 4);
  const expert = { rate: 4, syllables: timed.syllables, low: 2.7, high: 3.3, words: timed.words, dubLips: [1.5], sourceLips: [], lipsMatched: 0, cut: 2, room: 0 };
  // The voice split नया in two, and began 0.1 s into its take; 2.2 s read, 2 s once placed.
  const readWords: [string, number, number][] = [['कमल', 0.1, 0.65], ['न', 0.7, 0.9], ['या', 0.9, 1.2], ['और', 1.75, 1.97], ['घर', 2, 2.3]];
  const [unit] = withRealLengths(preview(guess({ expert })), report(said({ readWords })), voice)!.units;
  const starts = unit.expert!.words.map((w) => Math.round(w.start * 1000) / 1000);
  assert.deepEqual(starts, [0, 0.545, 1.5, 1.727]);
  assert.ok(Math.abs(unit.expert!.words[3].end - 2) < 1e-9);
  assert.deepEqual([unit.expert!.low, unit.expert!.high, unit.expert!.cut], [2, 2, 0]);
  // Words that aren't the script's leave the estimate's, at the real length.
  const [other] = withRealLengths(preview(guess({ expert, estimate: timed.seconds })), report(said({ readWords: [['कमल', 0, 2.2]] })), voice)!.units;
  assert.ok(Math.abs(other.expert!.words[3].end - 2) < 1e-9);
});
