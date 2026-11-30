import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keepCurrentEdits, measureLines, paceCounts, pacedText, pacedVoiceTexts, paceLineKey, sourceRate, speechSeconds, withPaceEdit } from './linePace.ts';

// "one two three four five six" is six syllables.
const SIX = 'one two three four five six';
const seg = (id: string, start: number, end: number, extra: Record<string, unknown> = {}) =>
  ({ id, startTime: start, endTime: end, duration: end - start, textSource: SIX, textTarget: `line ${id}`, ...extra }) as any;

test('rate is syllables a second of speech, too-short lines not judged', () => {
  assert.equal(sourceRate(seg('a', 0, 2)), 3);
  assert.equal(sourceRate(seg('a', 0, 0.5)), null);
  assert.equal(sourceRate(seg('a', 0, 2, { textSource: 'one two' })), null);
});

test('speech time leaves out pauses inside the line', () => {
  const words = [
    { text: 'a', start: 0, end: 0.5 },
    { text: 'b', start: 0.5, end: 1 },
    { text: 'c', start: 2, end: 2.5 },
  ];
  assert.equal(speechSeconds(seg('a', 0, 2.5, { words })), 1.5);
});

test('slow and brisk against the speaker’s usual rate, pauses before the same speaker', () => {
  const lines = measureLines([seg('1', 0, 2), seg('2', 2.6, 4.6), seg('3', 5, 8), seg('4', 8.1, 9.5), seg('5', 9.5, 11.5)]);
  assert.equal(lines.get('1')!.pace, 'natural');
  assert.equal(lines.get('3')!.pace, 'slow');
  assert.equal(lines.get('4')!.pace, 'brisk');
  assert.equal(lines.get('1')!.pause, 0.6);
  assert.equal(lines.get('2')!.pause, 0.4);
  assert.equal(lines.get('3')!.pause, 0);
  assert.equal(lines.get('5')!.pause, 0);
  assert.equal(lines.get('1')!.usualRate, 3);
});

test('no pause where the next line is another speaker', () => {
  const lines = measureLines([seg('1', 0, 2, { speaker: 'A' }), seg('2', 3, 5, { speaker: 'B' })]);
  assert.equal(lines.get('1')!.pause, 0);
});

test('hand changes win, and going back to the measured value drops them', () => {
  const segments = [seg('1', 0, 2), seg('2', 2.6, 4.6), seg('3', 5, 8)];
  const measured = measureLines(segments).get('1')!;
  let edits = withPaceEdit({}, segments[0], measured, { pace: 'slow' });
  assert.deepEqual(edits, { [paceLineKey(segments[0])]: { pace: 'slow' } });
  const changed = measureLines(segments, edits).get('1')!;
  assert.equal(changed.pace, 'slow');
  assert.equal(changed.mine, true);
  edits = withPaceEdit(edits, segments[0], changed, { pace: 'natural' });
  assert.deepEqual(edits, {});
  edits = withPaceEdit(edits, segments[0], measured, { pause: 0 });
  assert.equal(measureLines(segments, edits).get('1')!.pause, 0);
  assert.deepEqual(keepCurrentEdits(edits, [seg('1', 0, 2.1)]), {});
});

test('pace joins the opening delivery tag, its own pace giving way; pause at the end', () => {
  assert.equal(pacedText('word one', 'slow', 0.6), '[slow] word one [pause 0.6s]');
  assert.equal(pacedText('[explaining, fast, calm] word one', 'slow', 0), '[slow, explaining, calm] word one');
  assert.equal(pacedText('[slow] word one', 'natural', 0), 'word one');
  assert.equal(pacedText('word [pause 0.4s] one', 'brisk', 0.5, { pauses: false }), '[fast] word [pause 0.4s] one');
});

test('voice texts sit over Natural tags, else kept pauses, else words', () => {
  const segments = [seg('1', 0, 2, { textTarget: 'a b', pausedTarget: 'a [pause 0.5s] b' }), seg('2', 2.6, 4.6), seg('3', 5, 8, { textTarget: '' })];
  const texts = pacedVoiceTexts(segments, null, { 2: '[calm] line 2' });
  assert.deepEqual(texts, { 1: 'a [pause 0.5s] b [pause 0.6s]', 2: '[calm] line 2 [pause 0.4s]' });
  assert.deepEqual(paceCounts(measureLines(segments).values()), { slow: 1, brisk: 0, natural: 2, pauses: 2, mine: 0 });
});
