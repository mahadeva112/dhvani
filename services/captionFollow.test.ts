import { test } from 'node:test';
import assert from 'node:assert/strict';
import { followDubEdits, captionsReshaped } from './captionFollow.ts';
import type { SyncBank, SyncEditPart, SyncEdits } from './syncEditModel.ts';

const RATE = 1000;
const line = (key: string, start: number, length: number) => ({
  key,
  speaker: 'A',
  bankStart: 0,
  length: length * RATE,
  startSample: start * RATE,
  lead: 0,
  speech: length,
  gain: 1,
});
// Two lines: "1" plays 0–4 s, "2" plays 6–9 s.
const bank = { bankId: 'b', sampleRate: RATE, float: true, lines: [line('1', 0, 4), line('2', 6, 3)], speakerGains: {} } as unknown as SyncBank;
const part = (id: string, start: number, from: number, to: number): SyncEditPart => ({ id, start, from, to, rate: 1, gainDb: 0, fadeIn: 0, fadeOut: 0, muted: false });
const limits = { maxChars: 40, maxLines: 2 };
const captions = [
  { start: 0, end: 4, text: 'one two three four' },
  { start: 6, end: 9, text: 'five six' },
];

test('nothing changed: no new captions', () => {
  assert.equal(followDubEdits(captions, bank, null, null, limits), null);
});

test('a moved line takes its caption along', () => {
  const after: SyncEdits = { '2': { parts: [part('2#a', 7.5, 0, 3)], locked: false } };
  const before: SyncEdits = { '2': { parts: [part('2#a', 6, 0, 3)], locked: false } };
  const next = followDubEdits(captions, bank, before, after, limits)!;
  assert.deepEqual(next[1], { start: 7.5, end: 10.5, text: 'five six' });
  assert.deepEqual(next[0], captions[0]);
  assert.equal(captionsReshaped(captions, next), false);
});

test('a cut line cuts its caption, and moving the piece moves its words', () => {
  const before: SyncEdits = { '1': { parts: [part('1#a', 0, 0, 4)], locked: false } };
  const cut: SyncEdits = { '1': { parts: [part('1#a', 0, 0, 2), part('1#b', 2, 2, 4)], locked: false } };
  const split = followDubEdits(captions, bank, before, cut, limits)!;
  assert.equal(split.length, 3);
  assert.deepEqual(split.slice(0, 2).map((c) => [c.start, c.end, c.text]), [
    [0, 2, 'one two'],
    [2, 4, 'three four'],
  ]);
  assert.equal(captionsReshaped(captions, split), true);
  const moved: SyncEdits = { '1': { parts: [part('1#a', 0, 0, 2), part('1#b', 3, 2, 4)], locked: false } };
  const after = followDubEdits(split, bank, cut, moved, limits)!;
  assert.deepEqual(after.slice(0, 2).map((c) => [c.start, c.end, c.text]), [
    [0, 2, 'one two'],
    [3, 5, 'three four'],
  ]);
});

test('joined parts join their captions again', () => {
  const cut: SyncEdits = { '1': { parts: [part('1#a', 0, 0, 2), part('1#b', 2, 2, 4)], locked: false } };
  const joined: SyncEdits = { '1': { parts: [part('1#a', 0, 0, 4)], locked: false } };
  const split = [{ start: 0, end: 2, text: 'one two' }, { start: 2, end: 4, text: 'three four' }, captions[1]];
  const next = followDubEdits(split, bank, cut, joined, limits)!;
  // Wrapped again to the limits, as Merge does.
  assert.deepEqual(next.map((c) => [c.start, c.end, c.text.replace(/\s+/g, ' ')]), [
    [0, 4, 'one two three four'],
    [6, 9, 'five six'],
  ]);
});

test('a removed line takes its captions with it', () => {
  const removed: SyncEdits = { '2': { parts: [], locked: false } };
  const next = followDubEdits(captions, bank, null, removed, limits)!;
  assert.deepEqual(next, [captions[0]]);
});

test('a trimmed start moves the caption start with the audio', () => {
  const trimmed: SyncEdits = { '2': { parts: [part('2#a', 7, 1, 3)], locked: false } };
  const next = followDubEdits(captions, bank, null, trimmed, limits)!;
  assert.deepEqual([next[1].start, next[1].end], [7, 9]);
});

test('a piece moved away from its line takes its caption with it, not stretched over the gap', () => {
  const cut: SyncEdits = { '1': { parts: [part('1#a', 0, 0, 2), part('1#b', 2, 2, 4)], locked: false } };
  const moved: SyncEdits = { '1': { parts: [part('1#a', 0, 0, 2), part('1#b', 3.5, 2, 4)], locked: false } };
  // The caption starts a little before the cut: it just touches the end of the first piece.
  const split = [{ start: 0, end: 1.9, text: 'one two' }, { start: 1.9, end: 4, text: 'three four' }, captions[1]];
  const next = followDubEdits(split, bank, cut, moved, limits)!;
  assert.deepEqual(next.slice(0, 2).map((c) => [c.start, c.end, c.text]), [
    [0, 1.9, 'one two'],
    [3.5, 5.5, 'three four'],
  ]);
});

test('one caption over both pieces is shared out when they move apart', () => {
  const cut: SyncEdits = { '1': { parts: [part('1#a', 0, 0, 2), part('1#b', 2, 2, 4)], locked: false } };
  const moved: SyncEdits = { '1': { parts: [part('1#a', 0, 0, 2), part('1#b', 3, 2, 4)], locked: false } };
  const next = followDubEdits(captions, bank, cut, moved, limits)!;
  assert.deepEqual(next.slice(0, 2).map((c) => [c.start, c.end, c.text]), [
    [0, 2, 'one two'],
    [3, 5, 'three four'],
  ]);
});

test('a one-word caption over pieces pulled apart goes with the bigger one', () => {
  const cut: SyncEdits = { '1': { parts: [part('1#a', 0, 0, 1), part('1#b', 1, 1, 4)], locked: false } };
  const moved: SyncEdits = { '1': { parts: [part('1#a', 0, 0, 1), part('1#b', 2, 1, 4)], locked: false } };
  const next = followDubEdits([{ start: 0, end: 4, text: 'hello' }, captions[1]], bank, cut, moved, limits)!;
  assert.deepEqual([next[0].start, next[0].end, next[0].text], [2, 5, 'hello']);
});
