import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autoCommasOf, commaGapsOf, ownCommas, voiceCommasOf, withCommasIn, type CommaInputs } from './voiceCommas.ts';
import { withRealLengths } from './realLengths.ts';
import { withLinePlaces } from './linePlaces.ts';
import { timeLine } from './speechTiming.ts';
import type { SyncJoinSettings, SyncPreview, SyncReport } from './syncService.ts';
import { changedSyncLineKinds } from './syncPending.ts';
import { planRetakes } from './autoRetake.ts';
import { paceSamplesOf } from './voicePace.ts';
import { DEFAULT_JOIN_SETTINGS } from '../server/lib/syncSettings.js';
import type { AudioSegment } from '../types';

const TEXT = 'और मार्गली शरीर में वो स्थिरता लाने का शानदार समय है।';
const letters = (text: string) => text.replace(/[^\p{L}\p{N}]/gu, '').length;
const AFTER = letters('और मार्गली');
const segment = (extra: Partial<AudioSegment> = {}): AudioSegment =>
  ({
    id: 'a', startTime: 0, endTime: 5.23, duration: 5.23, textTarget: TEXT, textSource: 'x',
    pausedTarget: 'और मार्गली [pause 0.5s] शरीर में वो स्थिरता लाने का शानदार समय है।',
    words: [{ text: 'a', start: 0, end: 1.03 }, { text: 'b', start: 1.57, end: 5.23 }],
    ...extra,
  }) as AudioSegment;
const join = DEFAULT_JOIN_SETTINGS as unknown as SyncJoinSettings;
/** 7 syllables a second: well short of 5.23 s. */
const inputs = (over: Partial<CommaInputs> = {}): CommaInputs => ({ segments: [segment()], join, language: 'Hindi', auto: true, paceOf: () => ({ rate: 7 }), voiceOf: () => ({ voiceId: 'v' }), ...over });
const report = (extra: object = {}, readAs?: Record<string, string>) =>
  ({ units: [{ key: 'a', cueIds: ['a'], text: TEXT, voiceId: 'v', silent: false, cutOff: false, ...extra }], readAs }) as unknown as SyncReport;

test('the app puts commas on a short line by itself, and none when it is turned off or the pace is not known', () => {
  assert.ok(voiceCommasOf(inputs()).get('a')!.includes(AFTER));
  assert.equal(voiceCommasOf(inputs({ auto: false })).size, 0);
  assert.equal(voiceCommasOf(inputs({ paceOf: () => null })).size, 0);
  assert.equal(voiceCommasOf(inputs({ paceOf: () => ({ rate: 3.2 }) })).size, 0, 'a slow voice fills the line');
});

test('a line already voiced keeps what it was voiced with: Sync again reads nothing anew for a comma', () => {
  assert.equal(voiceCommasOf(inputs({ report: report() })).size, 0, 'dubbed before there were voice commas');
  assert.deepEqual(voiceCommasOf(inputs({ report: report({ voiceCommas: [2] }) })).get('a'), [2]);
  assert.deepEqual(voiceCommasOf(inputs({ report: report({ voiceCommas: [2] }), auto: false })).get('a'), [2], 'turned off later');
  assert.equal(voiceCommasOf(inputs({ dubCues: [{ id: 'a', text: TEXT }] })).size, 0, 'cut from the last read again');
  // Read anew anyway: new words, another voice or speed, or from scratch.
  assert.ok(voiceCommasOf(inputs({ report: report({ text: 'कुछ और' }) })).has('a'));
  assert.ok(voiceCommasOf(inputs({ report: report({ voiceId: 'w' }) })).has('a'));
  assert.ok(voiceCommasOf(inputs({ report: report({}, { v: 'slow' }), voiceOf: () => ({ voiceId: 'v', readAs: 'fast' }) })).has('a'));
  assert.ok(voiceCommasOf(inputs({ report: report(), fresh: true })).has('a'));
});

test("the user's own commas win, also none, until the line's words change; a run that voices nothing leaves them out", () => {
  const own = (at: number[], text = TEXT) => [segment({ voiceCommas: { text, at } })];
  assert.deepEqual(voiceCommasOf(inputs({ segments: own([2, 5]) })).get('a'), cleaned([2, 5]));
  assert.equal(voiceCommasOf(inputs({ segments: own([]) })).size, 0);
  assert.deepEqual(voiceCommasOf(inputs({ segments: own([2]), report: report() })).get('a'), [2]);
  assert.equal(ownCommas(own([2], 'पुराने शब्द')[0]), null);
  assert.equal(voiceCommasOf(inputs({ segments: own([2]), report: report(), asVoiced: true })).size, 0);
  assert.ok(autoCommasOf(inputs({ segments: own([]) })).get('a')!.includes(AFTER), 'Auto is still known');
});
const cleaned = (at: number[]) => at;

const preview = (): SyncPreview =>
  ({
    precision: 'phrase', charsPerSecond: 15, placedShare: 1,
    units: [{ index: 0, key: 'a', cueIds: ['a'], text: TEXT, sourceText: '', srcStart: 0, srcEnd: 5.23, nextStart: null, slot: 5.7, spoken: 5.23, read: 3.6, estimate: 3.6, overflow: 0, underflow: 0, status: 'fits', targetChars: 10 }],
    summary: { lines: 1, fits: 1, tight: 0, long: 0, short: 0, maxOverflow: 0 },
  }) as unknown as SyncPreview;

/** Timed word by word, as the Expert estimate times the line the voice gets (expertPreview). */
const expertPreview = (p: SyncPreview, _segments: AudioSegment[], rate: number): SyncPreview => ({
  ...p,
  units: p.units.map((unit) => {
    const timed = timeLine(unit.spokenText ?? unit.text, rate);
    return { ...unit, read: timed.seconds, estimate: timed.seconds, expert: { words: timed.words, dubLips: [], sourceLips: [] } };
  }) as unknown as SyncPreview['units'],
});

test('Review shows the line longer, cut where the comma is, and its words with the comma; its text is the script', () => {
  const commas = new Map([['a', [AFTER]]]);
  const seg = segment();
  const quick = withCommasIn(preview(), [seg], commas)!;
  assert.ok(quick.units[0].read > 3.6);
  assert.equal(quick.units[0].text, TEXT);
  assert.match(quick.units[0].spokenText!, /मार्गली, शरीर/);
  const expert = expertPreview(quick, [seg], 7);
  assert.ok(expert.units[0].expert!.words.some((w) => w.text === 'मार्गली,'));
  const cuts = { minPause: 0.3, maxInsert: 0.7 };
  assert.equal(withLinePlaces(expertPreview(preview(), [seg], 7), [seg], null, cuts)!.units[0].pauseMarks![0].state, 'maybe');
  const placed = withLinePlaces(expert, [seg], null, cuts)!.units[0];
  assert.equal(placed.pauseMarks![0].state, 'cut');
  assert.equal(placed.parts!.length, 2);
  // Early, it may open its pause further, as Sync will.
  const wide = withLinePlaces(expert, [seg], null, { ...cuts, maxInsert: 0.1, early: { under: 0.85, maxInsert: 1 } })!.units[0];
  assert.ok(Math.abs(wide.parts![1].start - 1.57) < 1e-6);
  assert.equal(withCommasIn(preview(), [seg], new Map())!.units[0].voiceCommas, undefined);
});

test('a real length counts only with the commas it was read with', () => {
  const said = report({ speech: 4, read: 4, placedStart: 0, placedEnd: 4, voiceCommas: [AFTER] });
  const now = () => ({ voiceId: 'v' });
  assert.equal(withRealLengths(withCommasIn(preview(), [segment()], new Map([['a', [AFTER]]])), said, now)!.units[0].real, true);
  assert.equal(withRealLengths(preview(), said, now)!.units[0].real, undefined);
});

test('a comma changed by hand waits for the next Sync as a change of words does; one left over from other words does not', () => {
  const lines = { units: [{ key: 'a', cueIds: ['a'] }] };
  const kinds = (after: AudioSegment) => [...changedSyncLineKinds([segment()], [after], lines)];
  assert.deepEqual(kinds(segment({ voiceCommas: { text: TEXT, at: [2] } })), [['a', 'words']]);
  assert.deepEqual(kinds(segment({ voiceCommas: { text: 'और', at: [2] } })), []);
});

test("Auto-fix's retakes of a line read with voice commas never put them in the script", () => {
  const left = [{ key: 'a', cueIds: ['a'], text: '', reason: 'too_short' as const, label: '', why: '' }];
  const [plan] = planRetakes(left, report({ voiceCommas: [AFTER] }), { perLine: 3, ceiling: 1000 }, 1, [segment()]);
  assert.deepEqual(plan.asks, [{ direction: 'slower' }, { direction: 'slower' }, { direction: 'slower' }]);
});

test("a voice's pause at such a comma is learned as a comma's", () => {
  const units = [{ text: 'कमल नया', voiceId: 'v', silent: false, cutOff: false, voiceCommas: [letters('कमल')], readWords: [['कमल', 0, 0.4], ['नया', 0.7, 1]] }];
  const sample = paceSamplesOf({ units } as unknown as SyncReport).get('v')!;
  assert.equal(sample.comma.length, 1);
  assert.equal(sample.gap.length, 0);
});

test('the card has a place after every word the script leaves free', () => {
  const gaps = commaGapsOf('एक, दो तीन।');
  assert.deepEqual(gaps.map((g) => [g.word, g.marked]), [['एक,', true], ['दो', false], ['तीन।', true]]);
  assert.equal(gaps[1].letters, letters('एक दो'));
});
