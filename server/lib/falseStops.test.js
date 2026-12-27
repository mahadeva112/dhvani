import test from 'node:test';
import assert from 'node:assert/strict';
import { findFalseStops, runOnStops, stopPieces, withoutStops } from './falseStops.js';

const cue = (id, text) => ({ id, text });
const slow = [cue('1', 'If you do not know.'), cue('2', 'How to handle your own mind.'), cue('3', 'You will suffer. This is it.'), cue('4', 'Is it not?')];

test('the transcript is read in pieces that end at its stops, and only a full stop with more after it is in doubt', () => {
  assert.deepEqual(stopPieces(slow).map(({ text, stop }) => [text, stop]), [
    ['If you do not know.', ['1', 4]],
    ['How to handle your own mind.', ['2', 5]],
    ['You will suffer.', ['3', 2]],
    ['This is it.', ['3', 5]],
    ['Is it not?', null],
  ]);
  const twoPeople = stopPieces([cue('1', 'I was thinking.'), cue('2', 'About what?')], () => true);
  assert.deepEqual(twoPeople.map((p) => p.stop), [null, null]);
});

test('a found stop is taken out of what the translator reads, quotes and every other word kept', () => {
  const read = withoutStops([cue('1', 'He said "you do not know."'), cue('2', 'How to sit.')], [['1', 5]]);
  assert.deepEqual(read.map((c) => c.text), ['He said "you do not know"', 'How to sit.']);
  assert.equal(withoutStops(slow, []), slow);
});

test('a small letter after a stop goes on with the sentence, but not in a transcript without capitals', () => {
  assert.deepEqual(runOnStops([cue('1', 'If you do not know...'), cue('2', 'how to sit.'), cue('3', 'You suffer.')]), [['1', 4]]);
  assert.deepEqual(runOnStops([cue('1', 'this is it. we go now. I said so. then we stop.'), cue('2', 'that is all.')]), []);
  // Inside a cue a "…" parts nothing, so it is left as the speaker's hesitation.
  assert.deepEqual(runOnStops([cue('1', 'Well… you see it.'), cue('2', 'Good.')]), []);
});

test('the model is asked once, sees text only, and only real stops of its answer count', async () => {
  const prompts = [];
  const stops = await findFalseStops(slow, { ask: async (prompt) => (prompts.push(prompt), { falseStops: [1, '2', 5, 99, null] }) });
  assert.deepEqual(stops, [['1', 4], ['2', 5]]);
  assert.equal(prompts.length, 1);
  assert.ok(!/startTime|endTime/.test(prompts[0]));
  assert.deepEqual(await findFalseStops([cue('1', 'Is it so?')], { ask: () => assert.fail('nothing to ask') }), []);
});

test('a read that fails, or doubts most of the talk, changes nothing; a stopped translation stops', async () => {
  const fail = (code) => async () => { throw Object.assign(new Error('down'), { code }); };
  assert.deepEqual(await findFalseStops(slow, { ask: fail('timeout') }), []);
  assert.deepEqual(await findFalseStops(slow, { ask: async () => null }), []);
  await assert.rejects(findFalseStops(slow, { ask: fail('translation_cancelled'), fatal: (err) => err.code === 'translation_cancelled' }));
  const talk = Array.from({ length: 12 }, (_, i) => cue(`${i}`, `Sentence ${i} is here.`));
  assert.deepEqual(await findFalseStops(talk, { ask: async () => ({ falseStops: [1, 2, 3, 4, 5, 6, 7, 8] }) }), []);
});

test('a long talk is read in parts, and a stop where two parts meet is judged once, with what follows it', async () => {
  const talk = Array.from({ length: 900 }, (_, i) => cue(`${i}`, `This is sentence number ${i} of a very long talk here.`));
  const seen = [];
  const stops = await findFalseStops(talk, {
    ask: async (prompt) => {
      const lines = JSON.parse(prompt.split('LINES (JSON):')[1].split('Respond with ONLY')[0]);
      seen.push(lines.map((l) => l.n));
      return { falseStops: [lines[0].n, lines.at(-1).n] };
    },
  });
  assert.ok(seen.length > 1);
  for (let i = 1; i < seen.length; i++) assert.equal(seen[i][0], seen[i - 1].at(-1), 'the parts share one line');
  assert.equal(new Set(stops.map(([id]) => id)).size, stops.length);
  assert.equal(stops.length, seen.length, 'the first line of each part; the shared last line is judged in the next part only');
});
