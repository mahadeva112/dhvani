import { test } from 'node:test';
import assert from 'node:assert/strict';
import { captionsMeant, joinCaptions, recutCaptions, splitCaptionAfter, trimmedToSpans, withOwnLook } from './agentCaptions.ts';
import type { EditedSubtitle } from '../types.ts';

const limits = { maxChars: 20, maxLines: 1, maxCps: 0 };
// "फिर तो मेरा काम ही चला जाएगा | यार! | पता है आपको?", half a second a word, a silence before पता.
const texts = ['फिर तो मेरा काम ही चला जाएगा', 'यार!', 'पता है आपको?'];
const words: { start: number; end: number }[] = [];
let t = 1;
const cues: EditedSubtitle[] = texts.map((text, n) => {
  if (n === 2) t += 1;
  const start = t;
  for (const _ of text.split(' ')) { words.push({ start: t, end: t + 0.45 }); t += 0.5; }
  return { start, end: t - 0.05, text, auto: text };
});
const said = (list: EditedSubtitle[]) => list.map((c) => c.text).join(' ');

test('Cut again, the words are the same and each caption goes from its first word to its last', () => {
  const next = recutCaptions(cues, ['फिर तो मेरा काम ही', 'चला जाएगा यार!', 'पता है आपको?'], words, limits);
  assert.equal(said(next), said(cues));
  assert.deepEqual(next.map((c) => c.text), ['फिर तो मेरा काम ही', 'चला जाएगा यार!', 'पता है आपको?']);
  assert.equal(next[1].start, 3.5);
  assert.equal(next[1].end, cues[1].end);
  assert.equal(next[0].end, 3.499, 'a tiny silence between two of them is closed');
  assert.equal(next[2], cues[2], 'one left as it was is untouched');
  for (let i = 1; i < next.length; i++) assert.ok(next[i].start >= next[i - 1].end);
});

test('Other words, a word left out or one too many are refused, and it says where', () => {
  assert.throws(() => recutCaptions(cues, ['फिर तो तेरा काम ही चला जाएगा यार!', 'पता है आपको?'], words, limits), /word 3 \("तेरा"\)/);
  assert.throws(() => recutCaptions(cues, ['फिर तो मेरा काम ही चला जाएगा यार!', 'पता है'], words, limits), /where yours end/);
  assert.throws(() => recutCaptions(cues, [...texts, 'और'], words, limits), /word 12/);
  assert.throws(() => recutCaptions(cues, ['यार!'], words, limits, 2, 9), /There are 3 captions/);
});

test('Punctuation may be put in or left out; a word may not change', () => {
  const plain = cues.map((c) => ({ ...c, text: c.text.replace(/[!?]/g, '') }));
  const next = recutCaptions(plain, ['फिर तो, मेरा काम ही', 'चला जाएगा यार!', 'पता है आपको?'], words, limits);
  assert.equal(next[1].text, 'चला जाएगा यार!');
  assert.equal(next[2].text, 'पता है आपको?');
  assert.deepEqual([next[2].start, next[2].end], [cues[2].start, cues[2].end]);
});

test('A hyphened word that was cut as two is one again, with the time of both', () => {
  const two: EditedSubtitle[] = [{ start: 0, end: 1.95, text: 'एक मजबूरी सी है' }];
  const times = [0, 0.5, 1, 1.5].map((start) => ({ start, end: start + 0.45 }));
  const next = recutCaptions(two, ['एक मजबूरी-सी', 'है।'], times, limits);
  assert.deepEqual(next.map(({ start, end, text }) => [start, end, text]), [[0, 1.499, 'एक मजबूरी-सी'], [1.5, 1.95, 'है।']]);
});

test('A part of the list is cut and the rest stays', () => {
  const next = recutCaptions(cues, ['पता है', 'आपको?'], words, limits, 3, 3);
  assert.equal(next.length, 4);
  assert.equal(next[0], cues[0]);
  assert.equal(next[3].start, 7.0);
});

test('Joined and split back, the words and the outer edges are as before', () => {
  const one = joinCaptions(cues, words, { ...limits, maxChars: 40 }, 1);
  assert.equal(one.length, 2);
  assert.deepEqual([one[0].start, one[0].end], [cues[0].start, cues[1].end]);
  const two = splitCaptionAfter(one, words, limits, 1, 7);
  assert.deepEqual(two.map((c) => c.text.replace(/\n/g, ' ')), texts);
  assert.throws(() => splitCaptionAfter(cues, words, limits, 2, 1), /has 1 word:/);
  assert.throws(() => joinCaptions(cues, words, limits, 3), /There are 3/);
  assert.throws(() => joinCaptions(cues, words, limits, undefined), /There are 3/);
});

test('Captions mostly inside a stretch are meant, and those that run out of it are named', () => {
  const { which, over } = captionsMeant(cues, { spans: [{ from: 0, to: 4 }] });
  assert.deepEqual(which, [0]);
  assert.deepEqual(over, [{ index: 1, seconds: 0.45 }]);
  assert.deepEqual(captionsMeant(cues, { indexes: [3, 1, 3] }).which, [0, 2]);
  assert.throws(() => captionsMeant(cues, { indexes: [4] }), /No caption 4/);
  assert.throws(() => captionsMeant(cues, {}), /indexes/);
});

test('A place for some captions leaves the others, and a cut later keeps it', () => {
  const placed = withOwnLook(cues, [0], { place: 'top', margin: 40 });
  assert.deepEqual(placed[0].look, { place: 'top', margin: 40 });
  assert.equal(placed[1], cues[1]);
  assert.deepEqual(withOwnLook(placed, [0], { size: 5 })[0].look, { place: 'top', margin: 40, size: 5 });
  const cut = splitCaptionAfter(placed, words, limits, 1, 5);
  assert.deepEqual([cut[0].look, cut[1].look], [placed[0].look, placed[0].look]);
  assert.equal(withOwnLook(placed, [0], null)[0].look, undefined);
  assert.throws(() => withOwnLook(cues, [0], { nothing: 1 }), /look needs/);
});

test('Words with no measured times are shared out by length, and say so', () => {
  const next = recutCaptions(cues, ['फिर तो मेरा काम ही', 'चला जाएगा यार!', 'पता है आपको?'], [], limits);
  assert.ok(next[0].estimated && next[0].end <= next[1].start);
});

test('A caption ends and begins with its shot, unless it would be too short to read', () => {
  const list: EditedSubtitle[] = [{ start: 9.6, end: 10.9, text: 'a' }, { start: 20, end: 21, text: 'b' }, { start: 29.9, end: 30.6, text: 'c' }, { start: 24, end: 25, text: 'd' }];
  const next = trimmedToSpans(list, [0, 1, 2, 3], [{ from: 8.8, to: 10.44 }, { from: 20.3, to: 30.2 }]);
  assert.deepEqual([next[0].start, next[0].end, next[0].endHeld], [9.6, 10.4, true]);
  assert.deepEqual([next[1].start, next[1].end, next[1].endHeld], [20.3, 21, undefined]);
  assert.equal(next[2], list[2]);
  assert.equal(next[3], list[3]);
});
