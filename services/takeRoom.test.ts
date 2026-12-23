import test from 'node:test';
import assert from 'node:assert/strict';
import { roomForTake } from './takeRoom.ts';
import { autoMark, isAutoEdit, partEnd, partsOf, type SyncBank, type SyncEdits } from './syncEditModel.ts';
import type { SyncReport } from './syncService.ts';

const RATE = 1000;
/** Lines [start, seconds], one speaker, each in one part. */
const dub = (lines: [number, number][]) => {
  const bank = {
    bankId: 'b',
    sampleRate: RATE,
    lines: lines.map(([start, seconds], n) => ({ key: String(n + 1), bankStart: n * 100000, length: seconds * RATE, startSample: start * RATE, lead: 0, speech: seconds, gain: 1, hash: `h${n}`, speaker: 'A' })),
  } as unknown as SyncBank;
  const report = {
    tolerance: 0.15,
    join: { flagJoin: 0.2, stopGap: 0.2 },
    units: lines.map(([start, seconds], n) => ({ key: String(n + 1), cueIds: [n + 1], text: 'x', speaker: 'A', srcStart: start, srcEnd: start + seconds })),
  } as unknown as SyncReport;
  return { bank, report };
};
const spans = (bank: SyncBank, edits: SyncEdits | null) =>
  bank.lines.map((line) => {
    const parts = partsOf(edits, line, RATE);
    return { start: Math.min(...parts.map((p) => p.start)), end: Math.max(...parts.map(partEnd)) };
  });
const clear = (list: { start: number; end: number }[]) => list.every((s, i) => i === 0 || s.start >= list[i - 1].end - 1e-6);

test('a take that fits changes nothing', () => {
  const { bank, report } = dub([[0, 2], [3, 2], [6, 2]]);
  const room = roomForTake({ bank, report, edits: null, key: '2', maxStretch: 0.08 });
  assert.equal(room.edits, null);
});

test('the silence before it is used first, and nothing else changes', () => {
  const { bank, report } = dub([[0, 2], [3, 3.3], [6, 2]]);
  const room = roomForTake({ bank, report, edits: null, key: '2', maxStretch: 0.08 });
  assert.ok(Math.abs(room.earlier - 0.5) < 1e-6);
  assert.equal(room.rate, 1);
  assert.deepEqual(room.pushed, []);
  assert.ok(clear(spans(bank, room.edits)));
});

test('then it plays faster within the limit, then the lines after it move, only as far as the first silence', () => {
  const { bank, report } = dub([[0, 2], [2.2, 5], [6, 2], [8.3, 2], [12, 2]]);
  const room = roomForTake({ bank, report, edits: null, key: '2', maxStretch: 0.08 });
  assert.equal(room.rate, 1.08);
  assert.deepEqual(room.pushed, [2, 3]);
  const now = spans(bank, room.edits);
  assert.ok(clear(now));
  assert.equal(now[4].start, 12, 'the silence before line 5 took the delay');
  assert.ok(isAutoEdit(room.edits!['3']), 'a moved line is not a hand edit: Auto-fix and Sync may place it again');
});

test('with no stretch allowed the speed stays as voiced', () => {
  const { bank, report } = dub([[0, 2], [2.2, 5], [6, 2], [12, 2]]);
  const room = roomForTake({ bank, report, edits: null, key: '2', maxStretch: 0 });
  assert.equal(room.rate, 1);
  assert.ok(clear(spans(bank, room.edits)));
});

test('a line placed by hand moves only when nothing else is left to give, and keeps its lock', () => {
  const { bank, report } = dub([[0, 2], [2.2, 5], [6, 2]]);
  const mine = { '3': { locked: true, parts: partsOf(null, bank.lines[2], RATE) } } as SyncEdits;
  const room = roomForTake({ bank, report, edits: mine, key: '2', maxStretch: 0.08 });
  assert.equal(room.pushedByHand, 1);
  assert.equal(room.edits!['3'].locked, true);
  assert.equal(room.edits!['3'].auto, undefined);
  assert.ok(clear(spans(bank, room.edits)));
  const enough = dub([[0, 2], [3, 3.3], [6, 2]]);
  assert.equal(roomForTake({ ...enough, edits: mine, key: '2', maxStretch: 0.08 }).edits!['3'], mine['3'], 'room before it was enough');
});

test('lines never overlap even at the end of the video: the dub ends later, and that is told', () => {
  const { bank, report } = dub([[0, 2], [2.2, 5], [6, 2]]);
  const room = roomForTake({ bank, report, edits: null, key: '2', maxStretch: 0, endLimit: 8.5 });
  const now = spans(bank, room.edits);
  assert.ok(clear(now));
  assert.ok(Math.abs(room.pastEnd - (now[2].end - 8.5)) < 1e-6 && room.pastEnd > 0);
  assert.ok(roomForTake({ bank, report, edits: null, key: '3', maxStretch: 0, endLimit: 7 }).pastEnd > 0);
});

test('two speakers who talk at once in the original overlap as long as they do there, no longer; one speaker never', () => {
  const talk = (speaker: string) => {
    const { bank, report } = dub([[0, 2], [2.2, 5], [6, 2]]);
    report.units[2].speaker = speaker;
    report.units[1].srcEnd = 6.5; // the original's line 3 starts at 6.0, half a second before line 2 ends
    return spans(bank, roomForTake({ bank, report, edits: null, key: '2', maxStretch: 0 }).edits);
  };
  const two = talk('B');
  assert.ok(Math.abs(two[1].end - two[2].start - 0.5) < 1e-6, `overlap ${two[1].end - two[2].start}`);
  assert.ok(clear(talk('A')));
});

test('a take that starts over the end of the line before it moves off it', () => {
  const { bank, report } = dub([[0, 3], [2.8, 2], [6, 2]]);
  const room = roomForTake({ bank, report, edits: null, key: '2', maxStretch: 0.08 });
  assert.ok(room.delayed > 0.2);
  assert.ok(clear(spans(bank, room.edits)));
});

test('a line an earlier take moved is Auto-fix’s own, so it can move again', () => {
  const { bank, report } = dub([[0, 2], [2.2, 5], [6, 2]]);
  const parts = partsOf(null, bank.lines[2], RATE).map((p) => ({ ...p, start: 6.1 }));
  const edits = { '3': { locked: false, parts, auto: autoMark(parts) } } as SyncEdits;
  const room = roomForTake({ bank, report, edits, key: '2', maxStretch: 0 });
  assert.deepEqual(room.pushed, [2]);
});

test('late lines before it move back towards the original, never past it, before anything is sped up', () => {
  const { bank, report } = dub([[0, 2], [4, 2], [6.2, 2], [8.4, 3]]);
  report.units[1].srcStart = 3.4;
  report.units[2].srcStart = 5;
  const room = roomForTake({ bank, report, edits: null, key: '4', maxStretch: 0.08, endLimit: 10.9 });
  assert.deepEqual(room.pulled, [1, 2]);
  assert.equal(room.rate, 1);
  const now = spans(bank, room.edits);
  assert.ok(clear(now));
  assert.ok(Math.abs(now[1].start - 3.5) < 1e-6);
  const more = roomForTake({ bank, report, edits: null, key: '4', maxStretch: 0, endLimit: 10 });
  assert.ok(spans(bank, more.edits)[1].start >= 3.4 - 1e-6, 'not before the original says it');
  assert.ok(more.pastEnd > 0);
});
