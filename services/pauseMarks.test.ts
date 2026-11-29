import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guessMissingMarks, needsPauseMarks, withPauseMarks } from './pauseMarks.ts';
import type { AudioSegment } from '../types';

const words = [
  { text: 'But', start: 0.3, end: 0.5 }, { text: 'these', start: 0.55, end: 0.8 }, { text: 'beings,', start: 0.85, end: 1.3 },
  { text: 'being', start: 1.8, end: 2.1 }, { text: 'here', start: 2.15, end: 2.4 },
];
const seg = (extra: Partial<AudioSegment> = {}): AudioSegment =>
  ({ id: 'c1', startTime: 0, endTime: 3, duration: 3, textSource: 'But these beings, being here', textTarget: 'लेकिन ये विभूतियाँ, यहाँ आकर', words, ...extra }) as AudioSegment;

test('a cue needs marks when its original pauses inside it and its line has none for that', () => {
  assert.equal(needsPauseMarks(seg()), true);
  assert.equal(needsPauseMarks(seg({ pausedTarget: 'लेकिन ये विभूतियाँ, [pause 0.5s] यहाँ आकर' })), false);
  // Marks for some of its pauses: Mark pauses found no place for the rest, so asking again won't either.
  const three = seg({ words: [...words, { text: 'now', start: 2.9, end: 3 }], textSource: 'But these beings, being here now' });
  assert.equal(needsPauseMarks(three), true);
  assert.equal(needsPauseMarks({ ...three, pausedTarget: 'लेकिन ये विभूतियाँ, [pause 0.5s] यहाँ आकर' }), false);
  // Marks from an older wording no longer count.
  assert.equal(needsPauseMarks(seg({ pausedTarget: 'लेकिन ये लोग, [pause 0.5s] यहाँ आकर' })), true);
  // No pause, no dub line, or words that don't match the original: nothing to mark.
  assert.equal(needsPauseMarks(seg({ words: words.map((w, i) => (i >= 3 ? { ...w, start: w.start - 0.3, end: w.end - 0.3 } : w)) })), false);
  assert.equal(needsPauseMarks(seg({ textTarget: '' })), false);
  assert.equal(needsPauseMarks(seg({ textSource: 'But these beings' })), false);
});

test('marks go only on a cue that still says the line they were made for', () => {
  const marked = [{ id: 'c1', line: 'लेकिन ये विभूतियाँ, यहाँ आकर', pausedTarget: 'लेकिन ये विभूतियाँ, [pause 0.5s] यहाँ आकर' }];
  assert.equal(withPauseMarks([seg()], marked)?.[0].pausedTarget, marked[0].pausedTarget);
  assert.equal(withPauseMarks([seg({ textTarget: 'बदली हुई लाइन' })], marked), null);
});

test('a pause with no place in the line is marked by estimate, at the nearest comma as far through as the speaker is', () => {
  const guess = guessMissingMarks(seg());
  assert.deepEqual(guess, { pausedTarget: 'लेकिन ये विभूतियाँ, [pause 0.5s] यहाँ आकर', guessed: [0] });
  // Already marked, or no pause: nothing to guess.
  assert.equal(guessMissingMarks(seg({ pausedTarget: guess!.pausedTarget })), null);
  assert.equal(guessMissingMarks(seg({ words: words.map((w, i) => (i >= 3 ? { ...w, start: w.start - 0.3, end: w.end - 0.3 } : w)) })), null);
});

test('marks the line has stay as they are; only the missing ones are guessed, in order, words unchanged', () => {
  // Three pauses: after "one" (0.5 s), "two" (0.8 s) and "four" (0.4 s).
  const timed = [
    { text: 'one', start: 0, end: 0.5 }, { text: 'two', start: 1, end: 1.5 }, { text: 'three', start: 2.3, end: 2.8 },
    { text: 'four', start: 2.85, end: 3.3 }, { text: 'five', start: 3.7, end: 4.2 },
  ];
  const line = 'एक दो, तीन चार पाँच छह';
  const three = seg({ textSource: 'one two three four five', textTarget: line, words: timed, pausedTarget: 'एक दो, [pause 0.8s] तीन चार पाँच छह' });
  const guess = guessMissingMarks(three)!;
  assert.ok(guess);
  const tags = [...guess.pausedTarget.matchAll(/\[pause ([\d.]+)s\]/g)].map((m) => m[1]);
  assert.deepEqual(tags, ['0.5', '0.8', '0.4']);
  assert.deepEqual(guess.guessed, [0, 2]);
  assert.equal(guess.pausedTarget.replace(/ \[pause [\d.]+s\]/g, ''), line);
  assert.ok(guess.pausedTarget.includes('दो, [pause 0.8s] तीन'), 'the mark it had stays where it was');
});
