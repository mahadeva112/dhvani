import { test } from 'node:test';
import assert from 'node:assert/strict';
import { captionsMeant, endedWithShots, joinCaptions, overChanges, recutCaptions, splitCaptionAfter, withOwnLook } from './agentCaptions.ts';
import { fitCaptionsToVoice, holdCaptionGaps } from './videoEdit.ts';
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

test('Captions mostly inside a stretch are meant', () => {
  assert.deepEqual(captionsMeant(cues, { spans: [{ from: 0, to: 4 }] }), [0]);
  assert.deepEqual(captionsMeant(cues, { indexes: [3, 1, 3] }), [0, 2]);
  assert.throws(() => captionsMeant(cues, { indexes: [4] }), /No caption 4/);
  assert.throws(() => captionsMeant(cues, {}), /indexes/);
  assert.throws(() => captionsMeant(cues, { spans: [{ from: 4, to: 4 }] }), /to after from/);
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

const shownAs = (list: EditedSubtitle[], said: { start: number; end: number }[] = []) => holdCaptionGaps(fitCaptionsToVoice(list, said), { mode: 'hold' });

test('Captions end and begin with the shots, on the screen too; one that would be too short stays and is named', () => {
  const spans = [{ from: 8.8, to: 10.44 }, { from: 20.3, to: 30.2 }];
  const list: EditedSubtitle[] = [{ start: 9.6, end: 10.9, text: 'a' }, { start: 20, end: 21, text: 'b' }, { start: 24, end: 25, text: 'd' }, { start: 29.9, end: 30.6, text: 'c' }, { start: 33, end: 34, text: 'e' }];
  const next = endedWithShots(list, spans);
  assert.deepEqual([next[0].end, next[0].endHeld, next[0].placed], [10.4, true, true]);
  assert.deepEqual([next[1].start, next[1].end, next[1].placed], [20.3, 21, true]);
  assert.equal(next[2], list[2]);
  assert.deepEqual([next[3].start, next[3].end], [30.2, 30.6], 'more of it is after the change: it begins there');
  // Its word goes on to 10.9 and the next caption is far: neither takes it into the next shot.
  assert.equal(shownAs(next, [{ start: 9.6, end: 10.9 }])[0].end, 10.4);
  const short: EditedSubtitle[] = [{ start: 10.2, end: 10.7, text: 'x' }];
  assert.equal(endedWithShots(short, spans)[0], short[0]);
  assert.deepEqual(overChanges(short, spans), [{ index: 1, seconds: 0.24 }]);
});

test('The captions of the shots beside do not show over the stretch either', () => {
  const spans = [{ from: 10, to: 20 }];
  const list: EditedSubtitle[] = [{ start: 9, end: 9.7, text: 'before' }, { start: 11, end: 12, text: 'in' }, { start: 19.8, end: 21, text: 'after' }, { start: 22, end: 23, text: 'far' }];
  assert.deepEqual(overChanges(shownAs(list), spans).map((o) => o.index), [1, 3], 'held until the next, or begun too soon');
  const shown = shownAs(endedWithShots(list, spans));
  assert.deepEqual(shown.map((c) => [c.start, c.end]), [[9, 9.7], [11, 20], [20, 22], [22, 23]]);
  assert.deepEqual(overChanges(shown, spans), []);
});

test('Cut again, what was set by hand is kept or the cut is refused, never lost in silence', () => {
  const own: EditedSubtitle[] = [{ ...cues[0], words: { '2': { color: '#ff0000' } } }, { ...cues[1], endHeld: true }, cues[2]];
  const next = recutCaptions(own, ['फिर तो', 'मेरा काम ही चला जाएगा यार!', 'पता है आपको?'], words, { ...limits, maxChars: 40 });
  assert.equal(next[0].words, undefined);
  assert.deepEqual(next[1].words, { '0': { color: '#ff0000' } });
  assert.equal(next[1].endHeld, true);
  const all = ['फिर तो मेरा काम ही चला जाएगा यार!', 'पता है आपको?'];
  assert.throws(() => recutCaptions([cues[0], { ...cues[1], off: true }, cues[2]], all, words, limits), /turned off with one that shows \(captions 1 and 2\)/);
  assert.throws(() => recutCaptions([cues[0], { ...cues[1], voice: { line: 'x', at: 0, hash: 'h' } }, cues[2]], all, words, limits), /moved away from its words/);
  const kept = recutCaptions([cues[0], { ...cues[1], off: true }, cues[2]], ['फिर तो मेरा', 'काम ही चला जाएगा', 'यार!', 'पता है आपको?'], words, limits);
  assert.deepEqual(kept.map((c) => Boolean(c.off)), [false, false, true, false]);
});

test('Marks standing alone keep the time they had', () => {
  const list: EditedSubtitle[] = [{ start: 0, end: 1, text: 'हाँ है ।' }, { start: 1, end: 2, text: '…' }];
  const [one] = recutCaptions(list, ['हाँ है । …'], [], limits);
  assert.deepEqual([one.start, one.end], [0, 2]);
});
