import test from 'node:test';
import assert from 'node:assert/strict';
import { fitTakeToTrim, trimDirection, trimLineTo, trimmedKeys, trimRange } from './lineTrim.ts';
import { spokenSpan, type SyncBank, type SyncBankLine } from './syncEditModel.ts';

const RATE = 1000;
const line = (key: string, start: number, extra: Partial<SyncBankLine> = {}): SyncBankLine => ({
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
  ...extra,
});
const bank = (lines: SyncBankLine[]): SyncBank => ({ bankId: 'b', sampleRate: RATE, float: false, lines, speakerGains: {} });
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ≈ ${b}`);

test('trimming a dub line stretches its words into the box at once and marks it', () => {
  const b = bank([line('1', 4)]); // words 4.5 – 6.5
  const edits = trimLineTo(null, '1', { start: 4.5, end: 6.1 }, b)!;
  near(edits['1'].parts[0].rate, 2 / 1.6);
  const span = spokenSpan(b.lines[0], edits['1'].parts)!;
  near(span.start, 4.5);
  near(span.end, 6.1);
  assert.deepEqual(edits['1'].trim, { start: 4.5, end: 6.1 });
  assert.deepEqual(trimmedKeys(edits), ['1']);
});

test('chunks keep their gaps, scaled together; speed stays within limits', () => {
  const b = bank([line('1', 4, { chunks: [{ from: 0, to: 1500, startSample: 4000 }, { from: 1500, to: 3000, startSample: 6000 }] })]);
  const edits = trimLineTo(null, '1', { start: 4.5, end: 7 }, b)!;
  const span = spokenSpan(b.lines[0], edits['1'].parts)!;
  near(span.start, 4.5);
  near(span.end, 7);
  // Far too short: held at the fastest speed.
  const squeezed = trimLineTo(null, '1', { start: 4.5, end: 4.9 }, b)!;
  assert.ok(squeezed['1'].parts.every((p) => p.rate <= 1.3 + 1e-9));
  assert.deepEqual(trimRange(2), { min: 2 / 1.3, max: 2 / 0.7 });
});

test('a new take is stretched to fill the box exactly, and the box is let go', () => {
  const trimmed = trimLineTo(null, '1', { start: 4.5, end: 6.1 }, bank([line('1', 4)]))!;
  // The new take, read a bit faster: words 0.3 – 2.0 of 2.4 s.
  const voiced = bank([line('1', 4, { length: 2400, lead: 0.3, speech: 1.7 })]);
  const fitted = fitTakeToTrim(trimmed, '1', voiced)!;
  const span = spokenSpan(voiced.lines[0], fitted['1'].parts)!;
  near(span.start, 4.5);
  near(span.end, 6.1);
  assert.equal(fitted['1'].trim, undefined);
  assert.equal(fitTakeToTrim(null, '1', voiced), null);
  assert.equal(trimDirection(2, { start: 0, end: 1.6 }), 'faster');
  assert.equal(trimDirection(2, { start: 0, end: 2.5 }), 'slower');
  assert.equal(trimDirection(2, { start: 0, end: 2.02 }), 'same');
});
