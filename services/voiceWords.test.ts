import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  batchesOf,
  copyCuesOf,
  keptStore,
  lineCuesOf,
  missingLines,
  readWavLayout,
  requestCues,
  segmentsOnVoice,
  takesWav,
  wordsByLine,
  wordsOnTimeline,
  type VoiceWordStore,
} from './voiceWords.ts';
import { anchorCaptions, backOnVoice, captionsOverChangedLines, followDubEdits, voiceOffset } from './captionFollow.ts';
import type { SyncBank, SyncEditPart, SyncEdits } from './syncEditModel.ts';
import type { SyncTakes } from './syncTakes.ts';
import type { AudioSegment } from '../types.ts';

const RATE = 1000;
const line = (key: string, bankStart: number, start: number, length: number, hash = `h${key}`) => ({
  key,
  speaker: 'A',
  bankStart: bankStart * RATE,
  length: length * RATE,
  startSample: start * RATE,
  lead: 0,
  speech: length,
  gain: 1,
  hash,
  cuts: [],
  crossfade: 0,
  dropped: 0,
  locked: false,
});
// Line "L1" (cues 1 and 2) is 4 s of take placed at 10 s; line "L2" (cue 3) is 2 s placed at 20 s.
const bank = { bankId: 'b', sampleRate: RATE, float: false, lines: [line('L1', 0, 10, 4), line('L2', 4, 20, 2)], speakerGains: {} } as unknown as SyncBank;
const units = [
  { key: 'L1', cueIds: [1, 2] },
  { key: 'L2', cueIds: [3] },
];
const seg = (id: number, text: string, start: number, end: number): AudioSegment =>
  ({ id, startTime: start, endTime: end, duration: end - start, textSource: '', textTarget: text, targetText: text }) as AudioSegment;
const segments = [seg(1, 'one two', 10, 12), seg(2, 'three four', 12, 14), seg(3, 'five six', 20, 22)];
const part = (id: string, start: number, from: number, to: number): SyncEditPart => ({ id, start, from, to, rate: 1, gainDb: 0, fadeIn: 0, fadeOut: 0, muted: false });
const w = (text: string, start: number, end: number) => ({ text, start, end });

const list = lineCuesOf(bank, units, segments);
const store: VoiceWordStore = {
  [list[0].key]: [
    [w('one', 0.2, 0.6), w('two', 0.7, 1.2)],
    [w('three', 2.3, 2.8), w('four', 2.9, 3.6)],
  ],
  [list[1].key]: [[w('five', 0.1, 0.5), w('six', 0.6, 1.4)]],
};

test('each line of the bank says its cues, keyed by its take and words', () => {
  assert.equal(list.length, 2);
  assert.deepEqual(list[0].cues, [
    { id: '1', text: 'one two' },
    { id: '2', text: 'three four' },
  ]);
  const reworded = lineCuesOf(bank, units, [seg(1, 'one two', 10, 12), seg(2, 'three five', 12, 14), segments[2]]);
  assert.notEqual(reworded[0].key, list[0].key, 'new words: lined up again');
  assert.equal(reworded[1].key, list[1].key);
  const retaken = lineCuesOf({ ...bank, lines: [line('L1', 0, 10, 4, 'other'), bank.lines[1]] } as unknown as SyncBank, units, segments);
  assert.notEqual(retaken[0].key, list[0].key, 'new take: lined up again');
  assert.deepEqual(missingLines(list, { [list[1].key]: [] }).map((item) => item.line.key), ['L1']);
  assert.deepEqual(Object.keys(keptStore({ ...store, old: [] }, list)).sort(), Object.keys(store).sort());
});

test('words are heard where the line was placed', () => {
  const words = wordsOnTimeline(list, store, null, RATE);
  assert.deepEqual(
    words.get('1')!.map((word) => [word!.text, word!.start, word!.end]),
    [
      ['one', 10.2, 10.6],
      ['two', 10.7, 11.2],
    ]
  );
  assert.deepEqual(words.get('3')!.map((word) => word!.start), [20.1, 20.6]);
});

test('a line cut and its second piece moved: the words go with their piece, no new alignment', () => {
  const edits: SyncEdits = { L1: { parts: [part('a', 10, 0, 2), part('b', 13, 2, 4)], locked: false } };
  const words = wordsOnTimeline(list, store, edits, RATE);
  assert.deepEqual(words.get('1')!.map((word) => word!.start), [10.2, 10.7]);
  assert.deepEqual(words.get('2')!.map((word) => [word!.start, word!.part]), [
    [13.3, 'b'],
    [13.9, 'b'],
  ]);
});

test('a trimmed or muted word is not heard', () => {
  const trimmed: SyncEdits = { L1: { parts: [part('a', 10, 0, 3)], locked: false } };
  const words = wordsOnTimeline(list, store, trimmed, RATE);
  assert.equal(words.get('2')![1], null, '"four" was trimmed away');
  const muted: SyncEdits = { L2: { parts: [{ ...part('m', 20, 0, 2), muted: true }], locked: false } };
  assert.deepEqual(wordsOnTimeline(list, store, muted, RATE).get('3'), [null, null]);
});

test('a pause taken out takes no word with it: one timed a little off, or not timed at all, is still shown', () => {
  const edits: SyncEdits = { L1: { parts: [part('a', 10, 0, 1.25), part('b', 11.5, 2.6, 4)], locked: false } };
  // "three" is said from 2.6, its timing 0.3 s early; its middle is in the pause taken out.
  const early = { ...store, [list[0].key]: [store[list[0].key][0], [w('three', 2.3, 2.8), w('four', 2.9, 3.6)]] };
  assert.deepEqual(segmentsOnVoice(segments, wordsOnTimeline(list, early, edits, RATE)).slice(0, 2).map((s) => s.textTarget), ['one two', 'three four']);
  const untimed = { ...store, [list[0].key]: [[w('one', 0.2, 1.2), w('two', 2, 2)], store[list[0].key][1]] };
  // Only a word between two heard ones: at the end of its cue it is not made up.
  assert.equal(wordsOnTimeline(list, untimed, edits, RATE).get('1')![1], null);
  const three = lineCuesOf(bank, [{ key: 'L1', cueIds: [1] }], [seg(1, 'one two three', 10, 14)]);
  const words = wordsOnTimeline(three, { [three[0].key]: [[w('one', 0.2, 1.2), w('two', 2, 2), w('three', 2.7, 3)]] }, edits, RATE).get('1')!;
  assert.deepEqual(words.map((word) => word?.text), ['one', 'two', 'three']);
});

test('cues are cut where the pieces of a line part: no subtitle runs over the gap', () => {
  const edits: SyncEdits = { L1: { parts: [part('a', 10, 0, 2.6), part('b', 15, 2.6, 4)], locked: false } };
  const words = wordsOnTimeline(list, store, edits, RATE);
  // Cue 2 "three four": "three" (2.3–2.8) is mostly before the cut at 2.6 and goes with piece a; "four" plays in b.
  const out = segmentsOnVoice(segments, words);
  assert.deepEqual(
    out.map((s) => [s.id, s.textTarget, s.startTime, s.endTime]),
    [
      [1, 'one two', 10.2, 11.2],
      [2, 'three', 12.3, 12.6],
      ['2~1', 'four', 15.3, 16],
      [3, 'five six', 20.1, 21.4],
    ]
  );
  assert.equal(out[1].words!.length, 1);
});

test('a cue whose words are not known keeps its estimated place', () => {
  const out = segmentsOnVoice(segments, new Map());
  assert.deepEqual(out, segments);
});

test('takes go out one after another and come back on their own clocks', async () => {
  // A 16-bit mono bank: 6 s at 1 kHz.
  const samples = 6 * RATE;
  const header = new DataView(new ArrayBuffer(44));
  const put = (at: number, s: string) => [...s].forEach((ch, i) => header.setUint8(at + i, ch.charCodeAt(0)));
  put(0, 'RIFF');
  header.setUint32(4, 36 + samples * 2, true);
  put(8, 'WAVE');
  put(12, 'fmt ');
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true);
  header.setUint16(22, 1, true);
  header.setUint32(24, RATE, true);
  header.setUint32(28, RATE * 2, true);
  header.setUint16(32, 2, true);
  header.setUint16(34, 16, true);
  put(36, 'data');
  header.setUint32(40, samples * 2, true);
  const blob = new Blob([header.buffer, new Uint8Array(samples * 2)]);
  const { wav, offsets } = await takesWav(blob, bank, [list[1]]);
  assert.deepEqual(offsets, [0]);
  const layout = readWavLayout(await wav.arrayBuffer());
  assert.equal(layout?.dataBytes, 2 * RATE * 2, 'only L2: 2 s');
  assert.deepEqual(requestCues(list), [
    { id: '0:0', text: 'one two' },
    { id: '0:1', text: 'three four' },
    { id: '1:0', text: 'five six' },
  ]);
  const back = wordsByLine(list, [0, 4], [
    { id: '0:0', words: [w('one', 0.2, 0.6), w('two', 0.7, 1.2)] },
    { id: '0:1', words: [] },
    { id: '1:0', words: [w('five', 4.1, 4.5), w('six', 4.6, 5.4)] },
  ]);
  assert.deepEqual(back[list[1].key][0].map((word) => word.start), [0.1, 0.6]);
  assert.deepEqual(back[list[0].key][1], [], 'a cue the dub said otherwise gets no words');
  // Found by the older matching with a cue left without words: lined up once more, then never again.
  const older = { [list[0].key]: back[list[0].key], [list[1].key]: back[list[1].key] };
  assert.deepEqual(missingLines(list, older).map((item) => item.line.key), ['L1']);
  assert.deepEqual(missingLines(list, back), [], 'lined up since: not asked again');
  assert.deepEqual(Object.keys(keptStore(back, list)).sort(), Object.keys(back).sort(), 'the marks stay with their lines');
  assert.equal(batchesOf(list, RATE).length, 1);
});

test('Link off: a caption keeps where it belongs, says how far off it is, and goes back', () => {
  const cues = [
    { start: 10.2, end: 11.2, text: 'one two' },
    { start: 20.1, end: 21.4, text: 'five six' },
  ];
  const anchored = anchorCaptions(cues, [1], bank, null);
  assert.deepEqual(anchored[1].voice, { line: 'L2', at: 0.1, hash: 'hL2' });
  assert.equal(anchored[0].voice, undefined);
  // The caption was moved 0.5 s later on its own.
  const moved = { ...anchored[1], start: 20.6, end: 21.9 };
  assert.ok(Math.abs(voiceOffset(moved, bank, null)! - 0.5) < 1e-9);
  // Or its line moved 1 s later without it.
  const lineMoved: SyncEdits = { L2: { parts: [part('x', 21, 0, 2)], locked: false } };
  assert.ok(Math.abs(voiceOffset(anchored[1], bank, lineMoved)! + 1) < 1e-9);
  assert.deepEqual(backOnVoice(anchored[1], bank, lineMoved), { start: 21.1, end: 22.4, text: 'five six' });
  // On its voice: nothing to show.
  assert.equal(voiceOffset(anchored[1], bank, null), null);
  // A new take: where it belonged is not known any more.
  const retaken = { ...bank, lines: [bank.lines[0], line('L2', 4, 20, 2, 'new')] } as unknown as SyncBank;
  assert.equal(voiceOffset(moved, retaken, null), null);
  assert.deepEqual(captionsOverChangedLines(cues, bank, null, lineMoved), [1]);
});

test('Link on: a caption moved off its voice keeps its distance when its line moves', () => {
  const cue = { start: 20.6, end: 21.9, text: 'five six', voice: { line: 'L2', at: 0.1, hash: 'hL2' } };
  const after: SyncEdits = { L2: { parts: [part('L2#0', 21, 0, 2)], locked: false } };
  const [next] = followDubEdits([cue], bank, null, after, { maxChars: 40, maxLines: 2 })!;
  assert.equal(next.start, 21.6);
  assert.ok(Math.abs(voiceOffset(next, bank, after)! - 0.5) < 1e-9);
});

test('a word only a copy says is where the copy says it, once', () => {
  // "one two" was copied to 5 s and its own piece taken away; "three four" stays.
  const copy: SyncEditPart = { ...part('c', 5, 0, 2), copy: true };
  const edits: SyncEdits = { L1: { parts: [part('b', 12, 2, 4), copy], locked: false } };
  const heard = segmentsOnVoice(segments, wordsOnTimeline(list, store, edits, RATE));
  assert.deepEqual(heard.map((s) => [s.textTarget, s.startTime]), [['one two', 5.2], ['three four', 12.3], ['five six', 20.1]]);
  // The line says it too: the copy is a repeat, with no caption of its own.
  const repeat: SyncEdits = { L1: { parts: [part('a', 10, 0, 4), copy], locked: false } };
  assert.deepEqual(wordsOnTimeline(list, store, repeat, RATE).get('1')!.map((word) => word!.part), ['a', 'a']);
  assert.deepEqual(copyCuesOf(list, store, repeat, RATE, null), [], 'it plays the line’s own take: nothing to line up');
  // Muted, it is not heard either.
  const muted: SyncEdits = { L1: { parts: [part('b', 12, 2, 4), { ...copy, muted: true }], locked: false } };
  assert.deepEqual(wordsOnTimeline(list, store, muted, RATE).get('1'), [null, null]);
});

test('a copy retaken on its own is lined up on its own take, only when it is needed', () => {
  // Twice as slow a take, 8 s long, at 30 s of the bank.
  const audio = { bankStart: 30 * RATE, length: 8 * RATE, lead: 0, speech: 8, gain: 1 };
  const copy: SyncEditPart = { ...part('c', 5, 0, 4), copy: true, audio };
  const edits: SyncEdits = { L1: { parts: [part('b', 12, 2, 4), copy], locked: false } };
  const takes = { L1: { active: 'x', takes: [{ id: 'y', bankStart: audio.bankStart, length: audio.length, hash: 'slow' }] } } as unknown as SyncTakes;
  const needed = copyCuesOf(list, store, edits, RATE, takes);
  assert.deepEqual(needed.map((item) => [item.line.bankStart, item.line.length, item.key.split(':')[0]]), [[30 * RATE, 8 * RATE, 'slow']]);
  assert.deepEqual(missingLines([...list, ...needed], store).map((item) => item.key), [needed[0].key]);
  // Before that, its words are not left out: the same share of its speech.
  assert.deepEqual(wordsOnTimeline(list, store, edits, RATE, takes).get('1')!.map((word) => word!.start), [5.4, 6.4]);
  const known = { ...store, [needed[0].key]: [[w('one', 0.5, 1.5), w('two', 2, 3)], [w('three', 4.5, 5), w('four', 6, 7)]] };
  assert.deepEqual(wordsOnTimeline(list, known, edits, RATE, takes).get('1')!.map((word) => word!.start), [5.5, 7]);
  // A repeat of words the line still says asks for nothing, but what is known of it is kept.
  const repeat: SyncEdits = { L1: { parts: [part('a', 10, 0, 4), copy], locked: false } };
  assert.deepEqual(copyCuesOf(list, known, repeat, RATE, takes), []);
  assert.equal(copyCuesOf(list, known, repeat, RATE, takes, { needed: false }).length, 1);
});
