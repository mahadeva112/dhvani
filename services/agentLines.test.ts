import { test } from 'node:test';
import assert from 'node:assert/strict';
import { movedLines, putOthersBack } from './agentLines.ts';
import { partsOf, type SyncBank, type SyncEdits } from './syncEditModel.ts';
import type { SyncReport } from './syncService.ts';

const rate = 1000;
const line = (key: string, start: number, seconds: number) => ({ key, speaker: 'S', offset: 0, length: seconds * rate, startAt: start, rate: 1, gain: 1 });
const ctx = (lines: ReturnType<typeof line>[], edits: SyncEdits = {}) => ({ bank: { bankId: 'b', sampleRate: rate, lines } as unknown as SyncBank, report: { units: lines.map(({ key }) => ({ key })) } as unknown as SyncReport, edits, sourceSeconds: 60 });
/** A line put at `start` by hand. */
const at = (c: ReturnType<typeof ctx>, key: string, start: number) => ({ [key]: { locked: true, parts: partsOf({}, c.bank.lines.find((l) => l.key === key)!, rate).map((p) => ({ ...p, start })) } });
const startOf = (c: ReturnType<typeof ctx>, edits: SyncEdits, key: string) => partsOf(edits, c.bank.lines.find((l) => l.key === key)!, rate)[0].start;

const base = ctx([line('a', 0, 2), line('b', 3, 2), line('c', 6, 2), line('d', 10, 2)]);
const was = { ...base, edits: { ...at(base, 'a', 0), ...at(base, 'b', 3), ...at(base, 'c', 6.2), ...at(base, 'd', 10) } };

test('Lines a new take pushed go back where the user had them, where there is room', () => {
  // b read again, 3 s long now: c and d were pushed.
  const now = ctx([line('a', 0, 2), line('b', 3, 3), line('c', 6, 2), line('d', 10, 2)]);
  const pushed = { ...now, edits: { ...at(now, 'a', 0), ...at(now, 'b', 3), ...at(now, 'c', 6.9), ...at(now, 'd', 10.5) } };
  assert.deepEqual(movedLines(was, pushed, new Set(['b'])), [{ line: 3, from: 6.2, to: 6.9 }, { line: 4, from: 10, to: 10.5 }]);
  const put = putOthersBack(was, pushed, new Set(['b']));
  assert.deepEqual([startOf(now, put.edits, 'c'), startOf(now, put.edits, 'd')], [6.2, 10]);
  assert.deepEqual([put.back, put.moved], [[3, 4], []]);
});

test('One whose old place the take needs stays pushed, and is named; the rest go back', () => {
  const now = ctx([line('a', 0, 2), line('b', 3, 4), line('c', 6, 2), line('d', 10, 2)]);
  const pushed = { ...now, edits: { ...at(now, 'a', 0), ...at(now, 'b', 3), ...at(now, 'c', 7.1), ...at(now, 'd', 10.4) } };
  const put = putOthersBack(was, pushed, new Set(['b']));
  assert.equal(startOf(now, put.edits, 'c'), 7.1);
  assert.equal(startOf(now, put.edits, 'd'), 10);
  assert.deepEqual([put.back, put.moved], [[4], [{ line: 3, from: 6.2, to: 7.1 }]]);
});

test('Nothing moved: nothing is changed', () => {
  const put = putOthersBack(was, was, new Set(['b']));
  assert.deepEqual([put.edits, put.back, put.moved], [was.edits, [], []]);
});
