import test from 'node:test';
import assert from 'node:assert/strict';
import { joinAt, lineClips, moveClip, nearestJoin, splitLine } from './simpleLineParts.ts';
import { partEnd, type SyncBank, type SyncBankLine, type SyncEdits } from './syncEditModel.ts';

const RATE = 1000;
const line = (key: string, start: number, chunks?: SyncBankLine['chunks']): SyncBankLine => ({
  key,
  speaker: 'A',
  bankStart: 0,
  length: 3 * RATE,
  startSample: start * RATE,
  lead: 0.5,
  speech: 2,
  gain: 1,
  hash: `h${key}`,
  cuts: [],
  crossfade: 0,
  dropped: 0,
  locked: false,
  ...(chunks ? { chunks } : {}),
});
const bank: SyncBank = {
  bankId: 'b',
  sampleRate: RATE,
  float: false,
  // Line 2 was chunk-synced: its pause 1.2–1.6 s cut, the second chunk placed 0.1 s after the first ends.
  lines: [
    line('1', 4),
    line('2', 10, [
      { startSample: 10_000, from: 0, to: 1200 },
      { startSample: 11_300, from: 1600, to: 3000 },
    ]),
  ],
  speakerGains: {},
};

const round = (n: number) => Math.round(n * 1000) / 1000;

test('a split cuts the part under the red line in two, nothing heard differently', () => {
  const edits = splitLine(null, '1', 5.5, bank)!;
  const [a, b] = edits['1'].parts;
  assert.equal(a.start, 4);
  assert.equal(a.to, 1.5);
  assert.equal(b.start, 5.5);
  assert.equal(b.from, 1.5);
  assert.equal(partEnd(b), 7);
  assert.notEqual(a.id, b.id);
  assert.equal(edits['1'].locked, false);
  assert.deepEqual(
    lineClips(edits, '1', bank).map((c) => [c.start, c.end, c.joinNext]),
    [
      [4, 5.5, true],
      [5.5, 7, false],
    ]
  );
});

test('a split needs a part under the red line with room either side', () => {
  assert.equal(splitLine(null, '1', 3, bank), null);
  assert.equal(splitLine(null, '1', 4.01, bank), null);
  assert.equal(splitLine(null, 'missing', 5, bank), null);
});

test('a moved clip moves alone, never over its neighbours or before 0:00', () => {
  const split = splitLine(null, '1', 5.5, bank)!;
  const [left, right] = lineClips(split, '1', bank);
  const moved = moveClip(split, '1', right.id, 2, bank)!;
  assert.equal(moved['1'].parts[0].start, 4);
  assert.equal(moved['1'].parts[1].start, 7.5);
  // Back over the left clip: stops against it.
  const back = moveClip(moved, '1', right.id, -9, bank)!;
  assert.equal(back['1'].parts[1].start, 5.5);
  assert.equal(moveClip(split, '1', left.id, -10, bank)!['1'].parts[0].start, 0);
  assert.equal(moveClip(split, '1', left.id, 1, bank), null);
});

test('join brings a moved clip back after the left one, as voiced', () => {
  const split = splitLine(null, '1', 5.5, bank)!;
  const [left, right] = lineClips(split, '1', bank);
  const moved = moveClip(split, '1', right.id, 1, bank)!;
  assert.equal(nearestJoin(moved, '1', 6, bank), left.id);
  const joined = joinAt(moved, '1', left.id, bank)!;
  assert.equal(joined['1'].parts.length, 1);
  assert.deepEqual([joined['1'].parts[0].start, joined['1'].parts[0].from, joined['1'].parts[0].to], [4, 0, 3]);
  assert.equal(joinAt(joined, '1', left.id, bank), null);
});

test('chunks Chunk sync placed stay one clip; a cut in one splits the line there and joins back with the rest following', () => {
  assert.equal(lineClips(null, '2', bank).length, 1);
  const split = splitLine(null, '2', 10.6, bank)!;
  const clips = lineClips(split, '2', bank);
  assert.deepEqual(
    clips.map((c) => [c.start, c.partIds.length]),
    [
      [10, 1],
      [10.6, 2],
    ]
  );
  const moved = moveClip(split, '2', clips[1].id, 0.5, bank)!;
  assert.deepEqual(
    moved['2'].parts.map((p) => round(p.start)),
    [10, 11.1, 11.8]
  );
  const joined = joinAt(moved, '2', clips[0].id, bank)!;
  assert.deepEqual(
    joined['2'].parts.map((p) => [round(p.start), p.from, p.to]),
    [
      [10, 0, 1.2],
      [11.3, 1.6, 3],
    ]
  );
});

test('clips at different speeds, or one taken out, do not join; copies are left alone', () => {
  const split = splitLine(null, '1', 5.5, bank)!;
  const faster: SyncEdits = { '1': { ...split['1'], parts: split['1'].parts.map((p, i) => (i ? { ...p, rate: 1.1 } : p)) } };
  assert.equal(lineClips(faster, '1', bank)[0].joinNext, false);
  const quiet: SyncEdits = { '1': { ...split['1'], parts: split['1'].parts.map((p, i) => (i ? { ...p, muted: true } : p)) } };
  assert.equal(lineClips(quiet, '1', bank)[0].joinNext, false);
  const copy = { ...split['1'].parts[0], id: 'copy', start: 20, copy: true };
  const withCopy: SyncEdits = { '1': { ...split['1'], parts: [...split['1'].parts, copy] } };
  assert.equal(lineClips(withCopy, '1', bank).length, 2);
  assert.equal(splitLine(withCopy, '1', 21, bank), null);
});
