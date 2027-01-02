import { test } from 'node:test';
import assert from 'node:assert/strict';
import { followDubEdits, captionsReshaped, rewordCaptions } from './captionFollow.ts';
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

test('a retake with longer audio carries its captions by where they sat in the speech', () => {
  // Line 2 is retaken: 3 s of speech becomes 4.5 s, placed at the same start.
  const longer = { ...bank, lines: [bank.lines[0], { ...bank.lines[1], hash: 'new', bankStart: 9000, length: 4.5 * RATE, speech: 4.5 }] } as unknown as SyncBank;
  const split = [captions[0], { start: 6, end: 7.5, text: 'five' }, { start: 7.5, end: 9, text: 'six' }];
  const next = followDubEdits(split, bank, null, null, limits, longer)!;
  assert.deepEqual(next.map((c) => [c.start, c.end, c.text]), [
    [0, 4, 'one two three four'],
    [6, 8.25, 'five'],
    [8.25, 10.5, 'six'],
  ]);
});

test('a retake placed in two parts keeps each caption whole, not cut at the new parts', () => {
  const longer = { ...bank, lines: [bank.lines[0], { ...bank.lines[1], hash: 'new', bankStart: 9000, length: 4 * RATE, speech: 4 }] } as unknown as SyncBank;
  const after: SyncEdits = { '2': { parts: [part('2#x', 6, 0, 1), part('2#y', 7, 1, 4)], locked: false } };
  const next = followDubEdits(captions, bank, null, after, limits, longer)!;
  assert.deepEqual(next[1], { start: 6, end: 10, text: 'five six' });
});

test('another Sync on a new bank keeps captions of a line it no longer has', () => {
  const fresh = { ...bank, bankId: 'c', lines: [{ ...bank.lines[0], hash: 'n', startSample: 1 * RATE }] } as unknown as SyncBank;
  const next = followDubEdits(captions, bank, null, null, limits, fresh)!;
  assert.deepEqual(next.map((c) => [c.start, c.end, c.text]), [
    [1, 5, 'one two three four'],
    [6, 9, 'five six'],
  ]);
});

const copyOf = (id: string, start: number, from: number, to: number, audio?: SyncEditPart['audio']): SyncEditPart => ({ ...part(id, start, from, to), copy: true, ...(audio && { audio }) });
const rows = [
  { start: 0, end: 2, text: 'one two' },
  { start: 2, end: 4, text: 'three four' },
  { start: 6, end: 9, text: 'five six' },
];

test('the piece a copy was made of goes: its caption moves to the copy, and goes with it from there', () => {
  const copied: SyncEdits = { '1': { locked: false, parts: [part('a', 0, 0, 2), part('b', 2, 2, 4), copyOf('c', 12, 0, 2)] } };
  assert.equal(followDubEdits(rows, bank, null, copied, limits), null, 'a copy alone changes no caption');
  const left: SyncEdits = { '1': { locked: false, parts: [part('b', 2, 2, 4), copyOf('c', 12, 0, 2)] } };
  const next = followDubEdits(rows, bank, copied, left, limits)!;
  assert.deepEqual(next.map((c) => [c.text, c.start, c.end]), [['three four', 2, 4], ['five six', 6, 9], ['one two', 12, 14]]);
  const moved: SyncEdits = { '1': { locked: false, parts: [part('b', 2, 2, 4), copyOf('c', 15, 0, 2)] } };
  assert.deepEqual(followDubEdits(next, bank, left, moved, limits)!.map((c) => c.start), [2, 6, 15]);
  // Retaken on its own, half as long again: the caption stays on it.
  const retaken: SyncEdits = { '1': { locked: false, parts: [part('b', 2, 2, 4), copyOf('c', 12, 0, 3, { bankStart: 9000, length: 6000, lead: 0, speech: 6, gain: 1 })] } };
  assert.deepEqual(followDubEdits(next, bank, left, retaken, limits)!.map((c) => [c.text, c.start, c.end]).at(-1), ['one two', 12, 15]);
  // The copy goes: so does its caption.
  const gone: SyncEdits = { '1': { locked: false, parts: [part('b', 2, 2, 4)] } };
  assert.deepEqual(followDubEdits(next, bank, left, gone, limits)!.map((c) => c.text), ['three four', 'five six']);
});

test('a change to one line leaves the captions of the others alone, even over pieces that overlap', () => {
  // Line 2's second piece starts before its first ends; its first caption stops where the second one starts.
  const two = [part('2a', 6, 0, 1.6), part('2b', 7.4, 1.5, 3)];
  const list = [captions[0], { start: 6, end: 7.45, text: 'five' }, { start: 7.45, end: 8.9, text: 'six' }];
  const next = followDubEdits(list, bank, { '2': { locked: false, parts: two } }, { '1': { locked: false, parts: [part('1#0', 1, 0, 4)] }, '2': { locked: false, parts: two } }, limits)!;
  assert.deepEqual(next, [{ start: 1, end: 5, text: 'one two three four' }, list[1], list[2]]);
});

test('a caption held after its audio stops at the next one', () => {
  const held = [{ start: 0, end: 5.8, text: 'one two three four' }, { start: 6, end: 9, text: 'five six' }];
  const moved: SyncEdits = { '1': { locked: false, parts: [part('1#0', 1, 0, 4)] } };
  assert.deepEqual(followDubEdits(held, bank, null, moved, limits)!.map((c) => [c.start, c.end]), [[1, 6], [6, 9]]);
});

test('a retake in other words: the captions say them, where the take says them', () => {
  const said = [0.1, 1, 1.5, 2.5].map((start) => ({ start, end: start + 0.4 }));
  const hand = [{ ...rows[0], text: 'ONE\ntwo', auto: 'one two' }, { ...rows[1], auto: 'three four' }, rows[2]];
  const next = rewordCaptions(hand, bank, null, '1', { from: 'one two three four.', to: 'one two seven four.', said }, { ...limits, punctuation: false })!;
  assert.deepEqual(next.cues, [hand[0], { ...rows[1], text: 'seven four', auto: 'seven four' }, rows[2]]);
  const taken = { ...bank, lines: [{ ...bank.lines[0], bankStart: 5000, length: 3000, speech: 3, hash: 'new' }, bank.lines[1]] } as unknown as SyncBank;
  const followed = followDubEdits(next.cues, bank, null, null, limits, taken, next.times)!;
  assert.deepEqual(followed.map((c) => [c.text, c.start, c.end]), [['ONE\ntwo', 0.1, 1.5], ['seven four', 1.5, 2.9], ['five six', 6, 9]]);
  // The same words again, or another line's: nothing to change.
  assert.equal(rewordCaptions(next.cues, bank, null, '1', { from: 'one two three four.', to: 'one two seven four.' }, limits), null);
  assert.equal(rewordCaptions(rows, bank, null, 'nope', { from: 'one', to: 'two' }, limits), null);
});

test('a retake with more or fewer words: a caption too full is cut, one left empty goes', () => {
  const tight = { maxChars: 12, maxLines: 1 };
  const more = rewordCaptions(rows, bank, null, '1', { from: 'one two three four', to: 'one two three big round red four' }, tight)!;
  assert.equal(more.cues.map((c) => c.text).join(' '), 'one two three big round red four five six');
  assert.ok(more.cues.every((c) => c.text.length <= 12 && c.end > c.start), JSON.stringify(more.cues));
  const fewer = rewordCaptions(rows, bank, null, '1', { from: 'one two three four', to: 'one two' }, limits)!;
  assert.deepEqual(fewer.cues, [{ start: 0, end: 4, text: 'one two' }, rows[2]]);
});

test('a word whose piece was taken out comes back with a retake: the captions say it again', () => {
  const held = [{ start: 0, end: 1, text: 'one' }, { start: 1, end: 2, text: 'four' }, rows[2]];
  const next = rewordCaptions(held, bank, null, '1', { from: 'one four', to: 'one two three four' }, limits)!;
  assert.equal(next.cues.map((c) => c.text).join(' '), 'one two three four five six');
  // Captions that show it already stay as they are.
  assert.equal(rewordCaptions(rows, bank, null, '1', { from: 'one four', to: 'one two three four' }, limits), null);
});

test('a caption trimmed by hand stays so when its take only moves in the bank, and goes by its words in a new take', () => {
  const mine = [{ start: 6, end: 8.8, text: 'by hand', placed: true, endHeld: true }];
  const again = { ...bank, lines: [bank.lines[0], { ...bank.lines[1], bankStart: 9000 }] } as unknown as SyncBank;
  const moved = followDubEdits(mine, bank, null, null, limits, again);
  assert.deepEqual(moved ?? mine, mine);
  const taken = { ...bank, lines: [bank.lines[0], { ...bank.lines[1], bankStart: 9000, hash: 'new', length: 2 * RATE, speech: 2 }] } as unknown as SyncBank;
  const [cue] = followDubEdits(mine, bank, null, null, limits, taken)!;
  assert.equal(cue.placed, undefined);
  assert.equal(cue.endHeld, undefined);
});
