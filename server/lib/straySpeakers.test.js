import { test } from 'node:test';
import assert from 'node:assert/strict';
import { foldStraySpeakers } from './straySpeakers.js';

const w = (start, end, speaker_id, type = 'word') => ({ text: 'x', start, end, speaker_id, type });

test('a speaker heard for one word in a long talk is folded into the speaker around it', () => {
  const words = [];
  for (let t = 0; t < 60; t += 1) words.push(w(t, t + 0.8, 'speaker_0'));
  words.splice(30, 0, w(30.85, 31.2, 'speaker_1'));
  const { words: out, folded } = foldStraySpeakers(words);
  assert.deepEqual(folded, ['speaker_1']);
  assert.equal(new Set(out.map((x) => x.speaker_id)).size, 1);
});

test('two real speakers are both kept', () => {
  const words = [];
  for (let t = 0; t < 30; t += 1) words.push(w(t, t + 0.8, 'speaker_0'));
  for (let t = 30; t < 50; t += 1) words.push(w(t, t + 0.8, 'speaker_1'));
  const { words: out, folded } = foldStraySpeakers(words);
  assert.deepEqual(folded, []);
  assert.equal(out, words);
});

test('a short real answer over 4 seconds is kept even when it is a small share', () => {
  const words = [];
  for (let t = 0; t < 300; t += 1) words.push(w(t, t + 0.9, 'speaker_0'));
  for (let t = 300; t < 306; t += 1) words.push(w(t, t + 0.9, 'speaker_1'));
  assert.deepEqual(foldStraySpeakers(words).folded, []);
});

test('a stray speaker at the very start goes to the speaker after it', () => {
  const words = [w(0, 0.3, 'speaker_2')];
  for (let t = 1; t < 40; t += 1) words.push(w(t, t + 0.8, 'speaker_0'));
  const { words: out } = foldStraySpeakers(words);
  assert.equal(out[0].speaker_id, 'speaker_0');
});

test('spacing and sound tags do not count as speech', () => {
  const words = [w(0, 50, 'speaker_1', 'spacing')];
  for (let t = 0; t < 40; t += 1) words.push(w(t, t + 0.8, 'speaker_0'));
  words.push(w(40.9, 41.1, 'speaker_1'));
  const { words: out, folded } = foldStraySpeakers(words);
  assert.deepEqual(folded, ['speaker_1']);
  assert.equal(out.at(-1).speaker_id, 'speaker_0');
});

test('one speaker or no speaker ids: nothing changes', () => {
  const one = [w(0, 1, 'speaker_0'), w(1, 2, 'speaker_0')];
  assert.equal(foldStraySpeakers(one).words, one);
  const none = [{ text: 'a', start: 0, end: 1, type: 'word' }];
  assert.equal(foldStraySpeakers(none).words, none);
});
