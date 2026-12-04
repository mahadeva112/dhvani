import test from 'node:test';
import assert from 'node:assert/strict';
import { LINE_GAIN_MAX, LINE_GAIN_MIN, lineGainDb, lineMuted, mutedLineKeys, setLineGain, setLineMuted } from './simpleLineEdits.ts';
import type { SyncBank, SyncBankLine } from './syncEditModel.ts';

const RATE = 1000;
const line = (key: string, start: number): SyncBankLine => ({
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
});
const bank: SyncBank = { bankId: 'b', sampleRate: RATE, float: false, lines: [line('1', 4), line('2', 9)], speakerGains: {} };

test('a line untouched plays at 0 dB and is in the dub', () => {
  assert.equal(lineGainDb(null, '1'), 0);
  assert.equal(lineMuted(null, '1'), false);
  assert.deepEqual(mutedLineKeys(null), []);
});

test('setting a line volume changes only that line, held to its range, and keeps its place and lock', () => {
  const locked = { '1': { parts: [{ id: 'p', start: 4, from: 0, to: 3, rate: 1, gainDb: 0, fadeIn: 0, fadeOut: 0, muted: false }], locked: true } };
  const edits = setLineGain(locked, '1', -4.26, bank)!;
  assert.equal(lineGainDb(edits, '1'), -4.3);
  assert.equal(edits['1'].locked, true);
  assert.equal(edits['1'].parts[0].start, 4);
  assert.equal(edits['2'], undefined);
  assert.equal(lineGainDb(setLineGain(null, '2', 40, bank), '2'), LINE_GAIN_MAX);
  assert.equal(lineGainDb(setLineGain(null, '2', -99, bank), '2'), LINE_GAIN_MIN);
  assert.equal(setLineGain(null, 'missing', 0, bank), null);
});

test('a line taken out of the dub can be put back; copies are left alone', () => {
  const withCopy = {
    '1': {
      parts: [
        { id: 'p', start: 4, from: 0, to: 3, rate: 1, gainDb: 0, fadeIn: 0, fadeOut: 0, muted: false },
        { id: 'c', start: 20, from: 0, to: 3, rate: 1, gainDb: 0, fadeIn: 0, fadeOut: 0, muted: false, copy: true },
      ],
      locked: false,
    },
  };
  const out = setLineMuted(withCopy, '1', true, bank)!;
  assert.equal(lineMuted(out, '1'), true);
  assert.equal(out['1'].parts[1].muted, false);
  assert.deepEqual(mutedLineKeys(out), ['1']);
  const back = setLineMuted(out, '1', false, bank)!;
  assert.equal(lineMuted(back, '1'), false);
});
