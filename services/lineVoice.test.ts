import { test } from 'node:test';
import assert from 'node:assert/strict';
import { followDubEdits, settleCaptions } from './captionFollow.ts';
import { carryStretch, lineVoices, withTakeWords, type SaidWords } from './lineVoice.ts';
import { lineCuesOf, segmentsOnVoice, wordsOnTimeline } from './voiceWords.ts';
import { amendProjectStep, isAt, recordProjectStep, stateAt, type HistoryState } from './projectHistory.ts';
import type { SyncBank, SyncEditPart, SyncEdits } from './syncEditModel.ts';
import type { SyncUnitReport } from './syncService';
import type { SyncTakes } from './syncTakes.ts';
import type { AudioSegment, EditedSubtitle } from '../types.ts';

const RATE = 1000;
const line = (o: object = {}) => ({ key: '1', speaker: 'A', bankStart: 0, length: 6 * RATE, startSample: 10 * RATE, lead: 0, speech: 6, gain: 1, hash: 'old', cuts: [], crossfade: 0, dropped: 0, ...o });
const bankOf = (l: object) => ({ bankId: 'b', sampleRate: RATE, float: true, lines: [l], speakerGains: {} }) as unknown as SyncBank;
const part = (id: string, start: number, from: number, to: number): SyncEditPart => ({ id, start, from, to, rate: 1, gainDb: 0, fadeIn: 0, fadeOut: 0, muted: false });
const said = (text: string, times: [number, number][]): SaidWords => ({ tokens: text.split(' '), words: times.map(([start, end]) => ({ start, end })) });
const limits = { maxChars: 40, maxLines: 2 };

// The same four words: the old take pauses after the second, the new one after the third.
const oldSaid = said('one two three four', [[0, 1], [1, 2], [4, 5], [5, 6]]);
const newSaid = said('one two three four', [[0, 0.8], [0.8, 1.6], [1.6, 2.4], [5, 6]]);
const was = bankOf(line());
const now = bankOf(line({ bankStart: 6 * RATE, hash: 'new' }));
const captions: EditedSubtitle[] = [{ start: 10, end: 12, text: 'one two' }, { start: 14, end: 16, text: 'three four' }];
const voices = (a: SaidWords | null, b: SaidWords | null) => ({ was: () => a, now: () => b });
const at = (cues: { start: number; end: number }[]) => cues.map((c) => [Math.round(c.start * 1000) / 1000, Math.round(c.end * 1000) / 1000]);

test('the same words retaken with the pause elsewhere: each caption is on its own words', () => {
  const next = followDubEdits(captions, was, null, null, limits, now, null, voices(oldSaid, newSaid))!;
  assert.deepEqual(at(next), [[10, 11.6], [11.6, 16]]);
  assert.deepEqual(next.map((c) => c.text), ['one two', 'three four']);
});

test('a take whose words are not timed yet: captions wait, and go on their words once it is', () => {
  const guess = followDubEdits(captions, was, null, null, limits, now, null, voices(oldSaid, null))!;
  assert.ok(guess.every((c) => c.awaits?.hash === 'new'));
  assert.equal(settleCaptions(guess, now, null, () => null), null);
  const settled = settleCaptions(guess, now, null, () => newSaid)!;
  assert.deepEqual(at(settled), [[10, 11.6], [11.6, 16]]);
  assert.ok(settled.every((c) => !('awaits' in c)));
});

test('waiting captions go with their line, and one moved by hand stays where it was put', () => {
  const guess = followDubEdits(captions, was, null, null, limits, now, null, voices(oldSaid, null))!;
  const moved: SyncEdits = { '1': { parts: [part('1#0', 12, 0, 6)], locked: false } };
  const along = followDubEdits(guess, now, null, moved, limits, now, null, voices(null, null))!;
  assert.deepEqual(at(settleCaptions(along, now, moved, () => newSaid)!), [[12, 13.6], [13.6, 18]]);
  const hand = [guess[0], { ...guess[1], start: 14.5 }];
  assert.deepEqual(at(settleCaptions(hand, now, null, () => newSaid)!), [[10, 11.6], [14.5, 16]]);
});

test('waiting captions: another take used meanwhile is timed by the same words', () => {
  const guess = followDubEdits(captions, was, null, null, limits, now, null, voices(oldSaid, null))!;
  const third = bankOf(line({ bankStart: 12 * RATE, hash: 'third', length: 5 * RATE, speech: 5 }));
  const next = followDubEdits(guess, now, null, null, limits, third, null, voices(null, said('one two three four', [[0, 1], [1, 2], [2, 3], [3, 5]])))!;
  assert.deepEqual(at(next), [[10, 12], [12, 15]]);
  assert.ok(next.every((c) => !c.awaits));
});

test('a take in two pieces apart: a caption held to the next word is not stretched over the gap', () => {
  const pieces: SyncEdits = { '1': { parts: [part('1#a', 10, 0, 1.55), part('1#b', 20, 1.55, 6)], locked: false } };
  const cutSaid = said('one two three four', [[0, 0.8], [0.8, 1.5], [1.6, 2.4], [5, 6]]);
  const next = followDubEdits(captions, was, null, pieces, limits, now, null, voices(oldSaid, cutSaid))!;
  assert.deepEqual(at(next), [[10, 11.55], [20.05, 24.45]]);
});

test('a voice-changed take is the same reading: its captions stay to the millisecond', () => {
  const hand = [{ start: 9.9, end: 12.3, text: 'one two' }];
  const close = said('one two three four', [[0.02, 1], [1, 2], [4.03, 5], [5, 6]]);
  assert.equal(followDubEdits(hand, was, null, null, limits, now, null, voices(oldSaid, close)), null);
});

test('a caption set a little off its word by hand stays so, never into another word', () => {
  const early = carryStretch(oldSaid, newSaid, 3.7, 6)!;
  assert.deepEqual([early.from, early.to], [1.6, 6]);
  const late = carryStretch(oldSaid, newSaid, 0.2, 2)!;
  assert.deepEqual([late.from, late.to], [0.2, 1.6]);
});

test('a line cut and pulled apart: its caption is shared by the words said on each side', () => {
  const one = [{ start: 10, end: 16, text: 'one two three four' }];
  const cut: SyncEdits = { '1': { parts: [part('1#a', 10, 0, 3), part('1#b', 13, 3, 6)], locked: false } };
  const next = followDubEdits(one, now, null, cut, limits, now, null, voices(newSaid, newSaid))!;
  assert.deepEqual(next.map((c) => c.text), ['one two three', 'four']);
});

const segments = [
  { id: 1, startTime: 10, endTime: 13, textTarget: 'One two —' },
  { id: 2, startTime: 13, endTime: 16, textTarget: 'three four.' },
] as unknown as AudioSegment[];
const units = [{ key: '1', cueIds: [1, 2], text: 'One two — three four.' }] as unknown as SyncUnitReport[];
const takes = (words?: [number, number][], text = 'One two — three four.') =>
  ({ '1': { active: 'n', takes: [{ id: 'n', kind: 'line', bankStart: 6 * RATE, length: 6 * RATE, lead: 0, speech: 6, hash: 'new', text, ...(words && { words }) }] } }) as unknown as SyncTakes;
const pairs = newSaid.words.map((w): [number, number] => [w.start, w.end]);

test('automatic captions are on a new take at once, by the words it came with', () => {
  const list = lineCuesOf(now, units, segments);
  const store = withTakeWords(null, list, units, takes(pairs), RATE);
  const cues = segmentsOnVoice(segments, wordsOnTimeline(list, store, null, RATE));
  assert.deepEqual(cues.map((c) => [c.startTime, c.endTime, c.words?.length]), [[10, 11.6, 3], [11.6, 16, 2]]);
  // Measured on the voice already: that stays.
  const measured = { [list[0].key]: [[], []] };
  assert.deepEqual(withTakeWords(measured, list, units, takes(pairs), RATE), measured);
  // No times with the take, or other words than the captions show: nothing is made up.
  assert.deepEqual(withTakeWords(null, list, units, takes(), RATE), {});
  assert.deepEqual(withTakeWords(null, list, units, takes(pairs, 'One two — seven four.'), RATE), {});
});

test('a line’s words: measured on the voice first, else as its take came', () => {
  const source = { bank: now, units, takes: takes(pairs), segments };
  assert.deepEqual(lineVoices({ ...source, store: null })('1')?.words, newSaid.words);
  const key = lineCuesOf(now, units, segments)[0].key;
  const w = (text: string, start: number, end: number) => ({ text, start, end });
  const store = { [key]: [[w('One', 0.1, 0.7), w('two', 0.8, 1.5), w('—', 1.5, 1.5)], [w('three', 1.7, 2.4), w('four.', 5, 6)]] };
  const measured = lineVoices({ ...source, store })('1')!;
  assert.deepEqual([measured.tokens.length, measured.words[0].start], [4, 0.1]);
  assert.equal(lineVoices({ ...source, takes: takes(), store: null })('1'), null);
  assert.equal(lineVoices({ ...source, store: null })('nope'), null);
});

test('settled captions join the step they waited in: one Undo, and Redo stays', () => {
  const state = (start: number) => ({ segments, subtitleEdits: { k: { basis: '', cues: [{ start, end: 20, text: 'a' }] } } }) as unknown as HistoryState;
  let history = recordProjectStep(null, state(1), state(2), { label: 'Retake' });
  history = recordProjectStep(history, state(2), state(3), { label: 'After' });
  const back = { ...history, at: 1 };
  assert.ok(isAt(back, state(2)));
  const amended = amendProjectStep(back, state(2.5));
  assert.deepEqual([amended.at, amended.steps.length, amended.steps[1].label], [1, 3, 'Retake']);
  assert.ok(isAt(amended, state(2.5)));
  assert.deepEqual((stateAt(amended, 2).state.subtitleEdits as any).k.cues[0].start, 3);
});
