import test from 'node:test';
import assert from 'node:assert/strict';
import { changeBetween, linePartsOf, pairedWords, putInParts, tokenTimes, wordsOfPart, type TakeChange } from './takeParts.ts';
import type { SyncTake } from './syncTakes.ts';
import { partEnd, type SyncEditPart } from './syncEditModel.ts';

const part = (id: string, start: number, from: number, to: number, extra: Partial<SyncEditPart> = {}): SyncEditPart => ({ id, start, from, to, rate: 1, gainDb: 0, fadeIn: 0, fadeOut: 0, muted: false, ...extra });
/** Six words, 0.4 s each with 0.1 s after: w0 at 0.1, w1 at 0.6 … w5 at 2.6. */
const OLD = Array.from({ length: 6 }, (_, i) => ({ start: 0.1 + i * 0.5, end: 0.5 + i * 0.5 }));
/** Cut after w1 and w3: a says w0 w1, b w2 w3, c w4 w5, each placed apart. */
const PARTS = [part('a', 10, 0, 1.05, { rate: 1.1, gainDb: 2 }), part('b', 12, 1.05, 2.05, { fadeIn: 0.02 }), part('c', 14, 2.05, 3.1, { vol: [{ t: 2.5, db: -6 }] })];
/** Words 2 and 3 (1.05 to 2.05 s) voiced anew, `by` seconds long. */
const change = (by: number): TakeChange => ({ from: 1.05, to: 2.05, newFrom: 1.05, newTo: 1.05 + by });
const newWords = (by: number, count = 2) => {
  const each = by / count;
  return [...OLD.slice(0, 2), ...Array.from({ length: count }, (_, i) => ({ start: 1.05 + i * each + 0.05, end: 1.05 + (i + 1) * each - 0.05 })), ...OLD.slice(4).map((w) => ({ start: w.start + by - 1, end: w.end + by - 1 }))];
};
const near = (a: number, b: number, what = '') => assert.ok(Math.abs(a - b) < 1e-6, `${what} ${a} is ${b}`);
const put = (by: number, extra: Partial<Parameters<typeof putInParts>[0]> = {}) =>
  putInParts({ key: '1', change: change(by), oldParts: PARTS, oldWords: OLD, newWords: newWords(by), takeSeconds: 2.1 + by, prevEnd: 9, nextStart: 16, ...extra });

test('only the picked part is changed: the others keep their samples, place, speed, level and volume line', () => {
  const { parts, retaken } = put(1.3)!;
  assert.deepEqual(retaken, ['b']);
  assert.deepEqual(parts[0], PARTS[0]);
  near(parts[2].start, 14, 'c starts');
  near(parts[2].from, 2.35, 'c from');
  near(parts[2].to, 3.4, 'c to');
  near(parts[2].vol![0].t, 2.8, 'its volume point is on the same sound');
  assert.equal(parts[1].id, 'b');
  assert.equal(parts[1].fadeIn, 0.02);
  // Its first word (at 12.05 before) plays where it did.
  near(parts[1].start + (1.1 - parts[1].from), 12.05, 'b first word');
});

test('a part now too long starts earlier into the room before it, and only then is the next one later', () => {
  const { parts } = put(2.4)!;
  assert.ok(parts[1].start < 12 && partEnd(parts[1]) <= 14 - 0.05 + 1e-6);
  near(parts[2].start, 14, 'c stays');
  assert.deepEqual(parts[0], PARTS[0]);
  const long = put(3.6, { nextStart: 30 })!.parts;
  near(long[1].start, partEnd(PARTS[0]) + 0.05, 'b right after a');
  near(long[2].start, partEnd(long[1]) + 0.05, 'c right after b');
  near(long[2].to - long[2].from, 1.05, 'c whole');
});

test('parts cut with no gap between them stay together, and one the same length moves nothing', () => {
  const tight = [part('a', 10, 0, 1.05), part('b', 11.05, 1.05, 2.05), part('c', 12.05, 2.05, 3.1)];
  const same = put(1, { oldParts: tight, newWords: OLD })!.parts;
  same.forEach((p, i) => {
    near(p.start, tight[i].start, `${p.id} starts`);
    near(p.to - p.from, tight[i].to - tight[i].from, `${p.id} long`);
  });
  // Shorter: what follows is not pulled along.
  near(put(0.6, { oldParts: tight, newWords: newWords(0.6) })!.parts[2].start, 12.05);
});

test('more or fewer words than before go in the same part', () => {
  for (const count of [1, 3, 5]) {
    const { parts, retaken } = put(1.5, { newWords: newWords(1.5, count) })!;
    assert.deepEqual(retaken, ['b'], `${count} words`);
    const words = newWords(1.5, count);
    assert.ok(parts[1].from <= words[2].start && parts[1].to >= words[1 + count].end, `all ${count} are heard`);
    near(parts[2].from, 2.55, 'c from');
    near(parts[2].start, 14, 'c starts');
  }
});

test('with no word times one part goes in at the stretch voiced anew; two can not be told apart', () => {
  const { parts } = put(1.2, { oldWords: null, newWords: null })!;
  near(parts[1].from, 1.05);
  near(parts[1].to, 2.25);
  near(parts[1].start, 12);
  assert.deepEqual(parts[0], PARTS[0]);
  near(parts[2].from, 2.25);
  assert.equal(putInParts({ key: '1', change: { from: 0, to: 2.05, newFrom: 0, newTo: 2.4 }, oldParts: PARTS, oldWords: null, newWords: null, takeSeconds: 3.5 }), null);
});

test('a part cut out of the line stays out; a cut through a word gives the word back to the part that says it', () => {
  const { parts } = put(1.2, { oldParts: [PARTS[1], PARTS[2]] })!;
  assert.deepEqual(parts.map((p) => p.id), ['b', 'c']);
  // a stops inside w1 (0.6 to 1.0), b goes on with its end.
  const through = [part('a', 10, 0, 0.9), part('b', 10.9, 0.9, 2.05), part('c', 14, 2.05, 3.1)];
  const mended = put(1.2, { oldParts: through })!.parts;
  assert.ok(mended[0].to >= OLD[1].end, 'w1 is whole in a');
  assert.ok(mended[1].from >= OLD[1].end, 'and none of it is in b');
  assert.ok(partEnd(mended[0]) <= mended[1].start + 1e-6);
});

const take = (id: string, extra: Partial<SyncTake> = {}): SyncTake => ({ id, kind: 'phrase', bankStart: 0, length: 1, lead: 0, speech: 1, gain: 1, hash: id, cutOff: false, cuts: [], crossfade: 0, dropped: 0, text: '', ...extra });

test('what changed between two takes: forward, back, between two of one take, and over a retake of a retake', () => {
  const b1 = take('b1', { splice: { on: 'sync', ...change(1.5) } });
  const b2 = take('b2', { splice: { on: 'sync', ...change(0.8) } });
  // Made from b1: its last part (2.55 to 3.6 there) read anew, 1.25 s long.
  const c = take('c', { splice: { on: 'b1', from: 2.55, to: 3.6, newFrom: 2.55, newTo: 3.8 } });
  const all = [take('sync', { kind: 'sync' }), b1, b2, c, take('line', { kind: 'line' })];
  const near4 = (got: TakeChange | null, want: number[]) => [got!.from, got!.to, got!.newFrom, got!.newTo].forEach((v, i) => near(v, want[i], `edge ${i}`));
  near4(changeBetween(all, all[0], b1), [1.05, 2.05, 1.05, 2.55]);
  near4(changeBetween(all, b1, all[0]), [1.05, 2.55, 1.05, 2.05]);
  near4(changeBetween(all, b1, b2), [1.05, 2.55, 1.05, 1.85]);
  near4(changeBetween(all, all[0], c), [1.05, 3.1, 1.05, 3.8]);
  near4(changeBetween(all, b2, c), [1.05, 2.9, 1.05, 3.8]);
  assert.equal(changeBetween(all, all[0], all[4]), null);
});

test('words elsewhere that differ are not paired', () => {
  assert.equal(pairedWords(change(1), OLD, OLD.slice(1)), null);
});

test('the window has the letters of the timeline, and each part its words with the marks after them', () => {
  const parts = linePartsOf([part('b', 12, 1.05, 2.05), part('a', 10, 0, 1.05), part('copy', 11, 0, 1, { copy: true }), part('c', 14, 2.05, 3.1)]);
  assert.deepEqual(parts.map((p) => p.id + p.letter), ['aa', 'bc', 'cd']);
  assert.deepEqual(linePartsOf([part('a', 10, 0, 1)]), []);
  const text = 'one two — three four , five six';
  const times = tokenTimes(text, OLD)!;
  assert.deepEqual(parts.map((p) => wordsOfPart(p, times, 8)), [{ from: 0, to: 2 }, { from: 3, to: 5 }, { from: 6, to: 7 }]);
  assert.equal(tokenTimes('one two', OLD), null);
});
