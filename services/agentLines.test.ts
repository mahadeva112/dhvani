import { test } from 'node:test';
import assert from 'node:assert/strict';
import { movedLines, notePushed, putOthersBack, type Pushed } from './agentLines.ts';
import { partsOf, type SyncBank, type SyncEdits } from './syncEditModel.ts';
import type { SyncReport } from './syncService.ts';

const rate = 1000;
const line = (key: string, start: number, seconds: number) => ({ key, speaker: 'S', offset: 0, length: seconds * rate, startSample: start * rate, rate: 1, gain: 1 });
const ctx = (lines: ReturnType<typeof line>[], edits: SyncEdits = {}) => ({ bank: { bankId: 'b', sampleRate: rate, lines } as unknown as SyncBank, report: { units: lines.map(({ key }) => ({ key })) } as unknown as SyncReport, edits, sourceSeconds: 60 });
/** A line put at `start` by hand. */
const at = (c: ReturnType<typeof ctx>, key: string, start: number) => ({ [key]: { locked: true, parts: partsOf({}, c.bank.lines.find((l) => l.key === key)!, rate).map((p) => ({ ...p, start })) } });
const startOf = (c: ReturnType<typeof ctx>, edits: SyncEdits, key: string) => partsOf(edits, c.bank.lines.find((l) => l.key === key)!, rate)[0].start;

/** What the retake of `retaken` pushed, as the app notes it: from `was` to `now`. */
const pushedBy = (before: ReturnType<typeof ctx>, after: ReturnType<typeof ctx>, retaken: string[], pushed: Pushed = new Map()) => (notePushed(pushed, before, after, new Set(retaken)), pushed);

const base = ctx([line('a', 0, 2), line('b', 3, 2), line('c', 6, 2), line('d', 10, 2)]);
const was = { ...base, edits: { ...at(base, 'a', 0), ...at(base, 'b', 3), ...at(base, 'c', 6.2), ...at(base, 'd', 10) } };

test('Lines a new take pushed go back where the user had them, where there is room', () => {
  // b read again, 3 s long now: c and d were pushed.
  const now = ctx([line('a', 0, 2), line('b', 3, 3), line('c', 6, 2), line('d', 10, 2)]);
  const pushed = { ...now, edits: { ...at(now, 'a', 0), ...at(now, 'b', 3), ...at(now, 'c', 6.9), ...at(now, 'd', 10.5) } };
  assert.deepEqual(movedLines(was, pushed, new Set(['b'])), [{ line: 3, from: 6.2, to: 6.9 }, { line: 4, from: 10, to: 10.5 }]);
  const put = putOthersBack(was, pushed, new Set(['b']), pushedBy(was, pushed, ['b']));
  assert.deepEqual([startOf(now, put.edits, 'c'), startOf(now, put.edits, 'd')], [6.2, 10]);
  assert.deepEqual([put.back, put.moved], [[3, 4], []]);
});

test('One whose old place the take needs stays pushed, and is named; the rest go back', () => {
  const now = ctx([line('a', 0, 2), line('b', 3, 4), line('c', 6, 2), line('d', 10, 2)]);
  const pushed = { ...now, edits: { ...at(now, 'a', 0), ...at(now, 'b', 3), ...at(now, 'c', 7.1), ...at(now, 'd', 10.4) } };
  const put = putOthersBack(was, pushed, new Set(['b']), pushedBy(was, pushed, ['b']));
  assert.equal(startOf(now, put.edits, 'c'), 7.1);
  assert.equal(startOf(now, put.edits, 'd'), 10);
  assert.deepEqual([put.back, put.moved], [[4], [{ line: 3, from: 6.2, to: 7.1 }]]);
});

test('Nothing moved: nothing is changed', () => {
  const put = putOthersBack(was, was, new Set(['b']), new Map());
  assert.deepEqual([put.edits, put.back, put.moved], [was.edits, [], []]);
});

test('What the user did to a pushed line meanwhile stays, and a line they moved themselves is not touched', () => {
  const now = ctx([line('a', 0, 2), line('b', 3, 3), line('c', 6, 2), line('d', 10, 2)]);
  const pushed = { ...now, edits: { ...at(now, 'a', 0), ...at(now, 'b', 3), ...at(now, 'c', 6.9), ...at(now, 'd', 10) } };
  const list = pushedBy(was, pushed, ['b']);
  const byHand = { ...now, edits: { ...pushed.edits, ...at(now, 'c', 7.5), ...at(now, 'd', 12) } };
  const put = putOthersBack(was, byHand, new Set(['b']), list);
  assert.deepEqual([startOf(now, put.edits, 'c'), startOf(now, put.edits, 'd'), put.back, put.moved], [7.5, 12, [], []]);
  // Moved by hand between two takes: that is where it goes back to.
  const again = { ...now, edits: { ...byHand.edits, ...at(now, 'c', 8) } };
  pushedBy(byHand, again, ['b'], list);
  assert.equal(startOf(now, putOthersBack(was, again, new Set(['b']), list).edits, 'c'), 7.5);
});

test('A line that was as Sync placed it has no edit again, so it does not count as placed by hand', () => {
  const plain = { ...base, edits: {} };
  const now = { ...base, edits: at(base, 'c', 6.5) };
  const put = putOthersBack(plain, now, new Set(['b']), pushedBy(plain, now, ['b']));
  assert.deepEqual([put.edits, put.back], [{}, [3]]);
});

test('A thousand pushed lines that all clash are settled at once', () => {
  const many = (shift: number) => ctx(Array.from({ length: 1000 }, (_, i) => line(`l${i}`, i * 2 + shift, i === 0 && shift ? 2000 : 1.9)));
  const [before, after] = [many(0), many(0.5)];
  const t = performance.now();
  const put = putOthersBack(before, after, new Set(['l0']), pushedBy(before, after, ['l0']));
  assert.equal(put.back.length, 0);
  assert.ok(performance.now() - t < 1500, `${performance.now() - t} ms`);
});
