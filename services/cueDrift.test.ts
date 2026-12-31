import test from 'node:test';
import assert from 'node:assert/strict';
import { measureEdits, syncedParts, type SyncBank, type SyncBankLine } from './syncEditModel.ts';
import { syncForAi } from './appBridge.ts';
import type { SyncReport, SyncUnitReport } from './syncService';
import type { BatchJob } from '../types';

const RATE = 1000;
/** A line of two cues, each a chunk of one second: said at 10 and 12 s in the dub. */
const line = (key: string, starts: number[]): SyncBankLine => ({
  key, speaker: '', bankStart: 0, length: 2000, startSample: starts[0] * RATE, lead: 0, speech: 2, gain: 1, hash: key, cuts: [], crossfade: 0, dropped: 0, locked: false,
  chunks: starts.map((start, n) => ({ from: n * 1000, to: (n + 1) * 1000, startSample: start * RATE })),
});
const unit = (key: string, cueIds: string[], srcStart: number, starts: number[], cueOffsets: SyncUnitReport['cueOffsets']) =>
  ({ key, index: 0, cueIds, text: key, sourceText: key, srcStart, srcEnd: srcStart + 3, placedStart: starts[0], placedEnd: starts[1] + 1, offset: starts[0] - srcStart, overrun: 0, inSync: true, silent: false, exceeded: false, exceededBy: 0, short: false, shortBy: 0, speech: 2, targetChars: null, suggestion: null, pauseTrimmed: 0, late: false, joinAfter: null, tightJoin: false, cueOffsets }) as unknown as SyncUnitReport;

const bank = { bankId: 'b', sampleRate: RATE, float: false, lines: [line('1', [10, 12]), line('3', [20, 22])], speakerGains: {} } as SyncBank;
const drift = { cues: 4, timed: 4, untimed: 0, onTime: 2, median: 1, p90: 1, max: 1, overHalf: 2, overOne: 0, overTwo: 0, cost: 0.5 };
/** Line 1 is a second late throughout; line 3 is on time. `places` off: a dub that does not say where its cues are in the line. */
const base = (places = true): SyncReport => {
  const at = (n: number) => (places ? { from: n + 0.1, to: n + 0.9 } : {});
  return {
    tolerance: 0.15, join: { maxLateStart: 0.25, flagJoin: 0 }, duration: 30,
    units: [
      unit('1', ['1', '2'], 9, [10, 12], [{ id: '1', start: 1, end: 1, ...at(0) }, { id: '2', start: 1, end: 1, ...at(1) }]),
      unit('3', ['3', '4'], 20, [20, 22], [{ id: '3', start: 0, end: 0, ...at(0) }, { id: '4', start: 0, end: 0, ...at(1) }]),
    ],
    summary: { lines: 2, inSync: 1, exceeded: 0, short: 0, late: 1, silent: 0, tightJoins: 0, medianError: 0, p90Error: 0, maxError: 1, overlaps: 0, drift },
  } as unknown as SyncReport;
};
const moved = (key: string, by: number[]) => {
  const own = bank.lines.find((l) => l.key === key)!;
  return { [key]: { locked: true, parts: syncedParts(own, RATE).map((part, n) => ({ ...part, start: part.start + by[n] })) } };
};

test('the cues are counted where the line is now, not where Sync left it', () => {
  for (const places of [true, false]) {
    const report = measureEdits(base(places), bank, moved('1', [-1, -1]));
    assert.deepEqual(report.units[0].cueOffsets?.map((cue) => cue.start), [0, 0]);
    assert.equal(report.summary.drift?.onTime, 4);
    assert.equal(report.summary.drift?.overHalf, 0);
  }
});

test('a part moved on its own moves only its own cue, and a stretched one goes by its speed', () => {
  const split = measureEdits(base(), bank, moved('3', [0, 0.7]));
  assert.deepEqual(split.units[1].cueOffsets?.map((cue) => cue.start), [0, 0.7]);
  assert.equal(split.summary.drift?.overHalf, 3);
  const whole = syncedParts(bank.lines[1], RATE);
  const slow = measureEdits(base(), bank, { 3: { locked: false, parts: [{ ...whole[0], rate: 0.8 }, whole[1]] } });
  const [first] = slow.units[1].cueOffsets!;
  assert.deepEqual([first.start, first.end], [0.025, 0.225]);
});

test('a cue no longer heard is not measured, never on time', () => {
  const whole = syncedParts(bank.lines[1], RATE);
  const muted = measureEdits(base(), bank, { 3: { locked: false, parts: [whole[0], { ...whole[1], muted: true }] } });
  assert.deepEqual(muted.units[1].cueOffsets?.map((cue) => cue.id), ['3']);
  assert.equal(muted.summary.drift?.untimed, 1);
  const gone = measureEdits(base(), bank, { 3: { locked: false, parts: [] } });
  assert.deepEqual([gone.summary.drift?.untimed, gone.summary.drift?.onTime], [2, 0]);
});

test('measured again with nothing moved, the count is the same, and a dub without one gets none', () => {
  const again = measureEdits(base(), bank, null, ['1', '3']);
  assert.deepEqual(again.units.map((u) => u.cueOffsets), base().units.map((u) => u.cueOffsets));
  const old = base();
  delete (old.summary as { drift?: unknown }).drift;
  assert.equal(measureEdits(old, bank, moved('1', [-1, -1])).summary.drift, undefined);
});

test('an original moved without its dub leaves the cues as far off as it went; moved with it, they stay', () => {
  for (const places of [true, false]) {
    const later = base(places);
    later.units[1] = { ...later.units[1], srcStart: 22, srcEnd: 25 };
    assert.deepEqual(measureEdits(later, bank, null, ['1', '3']).units[1].cueOffsets?.map((cue) => cue.start), [-2, -2]);
    const both = { ...bank, lines: [bank.lines[0], line('3', [22, 24])] };
    assert.deepEqual(measureEdits(later, both, null, ['1', '3']).units[1].cueOffsets?.map((cue) => cue.start), [0, 0]);
  }
});

test('an AI app reads the count as the dub is now, also from a report kept from before', () => {
  const segments = ['1', '2', '3', '4'].map((id) => ({ id, startTime: 0, endTime: 1, textSource: id, textTarget: id }));
  const job = { id: 'p', segments, syncBank: bank, syncBaseReport: base(), syncEdits: moved('1', [-1, -1]), syncReport: base() } as unknown as BatchJob;
  const report = syncForAi(job, { only: 'all' });
  assert.equal(report.summary.cues?.onTime, '4 of 4');
  assert.ok(report.lines.every((l) => !l.problems.includes('drifts_inside')));
  const untouched = syncForAi({ ...job, syncEdits: null } as BatchJob, { only: 'all' });
  assert.deepEqual(untouched.lines[0].cuesOff, [{ line: 1, off: 1 }, { line: 2, off: 1 }]);
});
