import test from 'node:test';
import assert from 'node:assert/strict';
import { cueOffsets, driftCost, driftSummary } from './syncDrift.js';
import { wordsAfterCuts, wordsBeforeCuts } from './cutWords.js';

test('a line on time at its first word still shows the cue inside it that drifted', () => {
  const words = [
    { text: 'साल', start: 10, end: 10.4 },
    { text: 'की,', start: 10.4, end: 10.6 },
    { text: 'आधी', start: 10.7, end: 11 },
    { text: 'रात।', start: 11, end: 11.4 },
  ];
  const cues = [
    { id: 1, startTime: 10, endTime: 11, textTarget: 'साल की,' },
    { id: 2, startTime: 13, endTime: 14, textTarget: 'आधी रात।' },
  ];
  const offsets = cueOffsets(words, cues);
  assert.deepEqual(offsets, [{ id: '1', start: 0, end: -0.4 }, { id: '2', start: -2.3, end: -2.6 }]);
  const summary = driftSummary([{ cueIds: [1, 2], cueOffsets: offsets }]);
  assert.deepEqual([summary.cues, summary.onTime, summary.overTwo, summary.untimed], [2, 1, 1, 0]);
});

test('cues whose words are not timed are counted as untimed, never as on time', () => {
  const summary = driftSummary([{ cueIds: [1, 2] }, { cueIds: [3], cueOffsets: [{ id: '3', start: 0.05, end: 0 }] }]);
  assert.deepEqual([summary.cues, summary.timed, summary.untimed, summary.onTime], [3, 1, 2, 1]);
  assert.equal(driftSummary([]).cost, 0);
});

test('late costs a little more than early, and far off no more than very far', () => {
  assert.equal(driftCost(0.1), 0);
  assert.ok(driftCost(1) > driftCost(-1));
  assert.equal(driftCost(9), driftCost(5));
});

test('word times go through pause cuts and back', () => {
  const rate = 1000;
  const voiced = [{ text: 'a', start: 0.1, end: 0.5 }, { text: 'b', start: 1.5, end: 2 }, { text: 'c', start: 3, end: 3.4 }];
  const cuts = [{ start: 700, end: 1300 }, { start: 2200, end: 2700 }];
  const cut = wordsAfterCuts(voiced, cuts, rate);
  assert.deepEqual(cut.map((w) => [w.start, w.end].map((t) => Math.round(t * 1000))), [[100, 500], [900, 1400], [1900, 2300]]);
  assert.deepEqual(wordsBeforeCuts(cut, cuts, rate).map((w) => [w.start, w.end].map((t) => Math.round(t * 1000))), [[100, 500], [1500, 2000], [3000, 3400]]);
  // Words right up against a join stay on their own side of it.
  const tight = [{ text: 'a', start: 0, end: 0.7 }, { text: 'b', start: 1.3, end: 2 }];
  const back = wordsBeforeCuts(wordsAfterCuts(tight, cuts, rate), cuts, rate);
  assert.deepEqual(back.map((w) => [w.start, w.end].map((t) => Math.round(t * 1000))), [[0, 700], [1300, 2000]]);
  assert.equal(wordsAfterCuts([{ text: 'a', start: 0.5, end: 1.2 }], cuts, rate), null, 'a cut through a word is not worked out');
});

test('a cut in the space between two words leaves the words timed: ElevenLabs lists the space as a word', () => {
  const rate = 1000;
  const times = (words) => words.map((w) => [w.text, ...[w.start, w.end].map((t) => Math.round(t * 1000))]);
  const voiced = [{ text: 'a,', start: 0.1, end: 0.5 }, { text: ' ', start: 0.5, end: 1.5 }, { text: 'b', start: 1.5, end: 2 }];
  assert.deepEqual(times(wordsAfterCuts(voiced, [{ start: 700, end: 1300 }], rate)), [['a,', 100, 500], [' ', 500, 900], ['b', 900, 1400]]);
  // All of the space cut out: it is left out, and the words stay.
  assert.deepEqual(times(wordsAfterCuts(voiced, [{ start: 500, end: 1500 }], rate)), [['a,', 100, 500], ['b', 500, 1000]]);
  assert.equal(wordsAfterCuts(voiced, [{ start: 200, end: 900 }], rate), null, 'a cut that goes on into a word is not worked out');
});

test('a cue says where its words are in the line, when they do', () => {
  const words = [{ text: 'एक', start: 10, end: 10.4, from: 0.1, to: 0.5 }, { text: 'दो', start: 12, end: 12.5, from: 0.9, to: 1.4 }];
  const cues = [{ id: 1, startTime: 10, endTime: 11, textTarget: 'एक' }, { id: 2, startTime: 12, endTime: 13, textTarget: 'दो' }];
  assert.deepEqual(cueOffsets(words, cues).map(({ from, to }) => [from, to]), [[0.1, 0.5], [0.9, 1.4]]);
});
