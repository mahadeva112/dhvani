import assert from 'node:assert/strict';
import { test } from 'node:test';
import { splitText } from './clipEdit.ts';
import { joinTexts, MIN_TEXT, moveText, putTexts, secondRoom, rollTexts, textMeeting, textRow, trimText } from './textEdit.ts';
import { lookOfText } from './secondSubtitles.ts';
import type { TextItem } from './textOverlay.ts';

const text = (id: string, start: number, end: number, more: Partial<TextItem> = {}): TextItem => ({ id, text: id, start, end, animIn: 'fade', animOut: 'fade', behind: false, ...more }) as TextItem;
const times = (list: TextItem[]) => list.map((t) => `${t.id}${t.start}-${t.end}`).join(' ');
const second = (id: string, start: number, end: number, more: Partial<TextItem> = {}) => text(id, start, end, { sub2: true, ...more });

test('each track is its own: front, behind, second subtitles, a copied lane, a kinetic row', () => {
  const rows = [text('a', 0, 1), text('b', 0, 1, { behind: true }), second('c', 0, 1), text('d', 0, 1, { screen: { from: 'x' } }), text('e', 0, 1, { copy: { lane: 'Hindi', from: 'x', part: 'p' } }), text('f', 0, 1, { kinetic: { row: 2 } as never })].map(textRow);
  assert.equal(new Set(rows).size, rows.length);
});

test('two texts meet at a cut on one track only, and a pile of them does not, unless they are halves', () => {
  const list = [text('a', 0, 2), text('b', 2, 4), text('c', 2, 4, { behind: true })];
  assert.equal(textMeeting(list, list[0], 'end')?.id, 'b');
  assert.equal(textMeeting(list, list[1], 'start')?.id, 'a');
  assert.equal(textMeeting(list, list[2], 'start'), null);
  const pile = [text('a', 0, 2), text('x', 1, 2), text('b', 2, 4), text('half', 2, 5, { text: 'a' })];
  assert.equal(textMeeting(pile, pile[0], 'end')?.id, 'half');
  assert.equal(textMeeting(pile, pile[1], 'end'), null);
});

test('an edge goes where it is put, over other texts of T1, and takes what it is stuck to along', () => {
  const list = [text('a', 1, 3), text('b', 4, 6)];
  assert.equal(times(trimText(list, 'a', 'end', 5).texts), 'a1-5 b4-6');
  assert.equal(times(trimText(list, 'a', 'start', -4).texts), 'a0-3 b4-6');
  assert.equal(trimText(list, 'a', 'end', 0).at, 1 + MIN_TEXT);
  assert.equal(trimText(list, 'a', 'end', 3).texts, list);
});

test('a second subtitle stops at the next one, and gives way at a cut', () => {
  const list = [second('a', 0, 2), second('b', 2, 4), second('c', 5, 7)];
  assert.equal(trimText(list, 'b', 'end', 9).at, 5);
  assert.equal(trimText(list, 'c', 'start', 1).at, 4);
  assert.equal(times(trimText(list, 'a', 'end', 3).texts), 'a0-3 b3-4 c5-7');
  assert.equal(times(trimText(list, 'a', 'end', 1).texts), 'a0-1 b2-4 c5-7');
  assert.equal(times(rollTexts(list, list[0], list[1], 1).texts), 'a0-1 b1-4 c5-7');
  assert.equal(rollTexts(list, list[0], list[1], 9).at, 4 - MIN_TEXT);
});

test('a text moved covers nothing on T1; on ST2 it trims, cuts and replaces', () => {
  const front = [text('a', 0, 2), text('b', 3, 5)];
  assert.equal(times(moveText(front, 'a', 2.5).texts), 'a2.5-4.5 b3-5');
  const list = [second('a', 0, 2), second('b', 2, 4), second('c', 5, 7)];
  const over = moveText(list, 'a', 3);
  assert.equal(times(over.texts), 'b2-3 a3-5 c5-7');
  const whole = moveText(list, 'a', 5);
  assert.equal(times(whole.texts), 'b2-4 a5-7');
  assert.equal(whole.covered, 1);
  const long = [second('x', 0, 1), second('y', 2, 8, { text: 'one two three four' })];
  const inside = moveText(long, 'x', 4.5, { newId: () => 'z' }).texts;
  assert.deepEqual(inside.map((t) => [t.id, t.start, t.end, t.text]), [['y', 2, 4.5, 'one two'], ['x', 4.5, 5.5, 'x'], ['z', 5.5, 8, 'three four']]);
});

test('a copy stays apart, and a text goes to the other track', () => {
  const list = [text('a', 0, 2)];
  assert.equal(times(moveText(list, 'a', 3, { copy: 'k' }).texts), 'a0-2 k3-5');
  assert.equal(moveText(list, 'a', 0, { behind: true }).texts[0].behind, true);
  assert.equal(moveText(list, 'a', 0).texts, list);
});

test('a second subtitle is cut with its words shared out; joined it is whole again', () => {
  const item = second('a', 0, 4, { text: 'one two three four', words: { 3: { color: '#f00' } as never } });
  const [l, r] = splitText(item, 2, 'b')!;
  assert.deepEqual([l.text, l.end, r.text, r.start, r.id], ['one two', 2, 'three four', 2, 'b']);
  assert.deepEqual(r.words, { 1: { color: '#f00' } });
  const back = joinTexts([l, r], 'a')!;
  assert.deepEqual([back.length, back[0].text, back[0].end, back[0].animOut, back[0].words], [1, item.text, 4, 'fade', item.words]);
  const one = splitText(second('a', 0, 2, { text: 'yes' }), 1, 'b')!;
  assert.deepEqual(one.map((t) => t.text), ['yes', 'yes']);
  assert.equal(joinTexts(one, 'a')![0].text, 'yes');
  assert.equal(joinTexts([second('a', 0, 1, { text: 'yes' }), second('b', 1, 2, { text: 'yes' })], 'a')![0].text, 'yes yes');
});

test('the halves of a cut text join, two different texts do not', () => {
  const halves = splitText(text('a', 0, 4), 2, 'b')!;
  assert.deepEqual(joinTexts(halves, 'a'), [text('a', 0, 4)]);
  assert.equal(joinTexts([halves[0], { ...halves[1], text: 'other' }], 'a'), null);
  assert.equal(joinTexts(halves, 'b'), null);
});

test('a T1 edge goes over a text that only touches it, and takes along the other half of its cut', () => {
  assert.equal(times(trimText([text('a', 0, 4), text('b', 4, 9)], 'a', 'end', 8).texts), 'a0-8 b4-9');
  assert.equal(times(trimText(splitText(text('a', 0, 8), 4, 'b')!, 'a', 'end', 6).texts), 'a0-6 b6-8');
});

test('second subtitles moved together stop at the others, and a copy put in makes its own room', () => {
  const list = [second('a', 0, 2), second('b', 2, 4), second('c', 5, 7), text('t', 3, 9)];
  assert.deepEqual(secondRoom(list, new Set(['a'])), { lo: -Infinity, hi: 0 });
  assert.deepEqual(secondRoom(list, new Set(['a', 'b', 't'])), { lo: -Infinity, hi: 1 });
  assert.deepEqual(secondRoom(list, new Set(['t'])), { lo: -Infinity, hi: Infinity });
  assert.equal(times(putTexts(list, [second('k', 2, 3)])), 'a0-2 k2-3 b3-4 t3-9 c5-7');
});

test('two texts alike but stuck to different things do not join; halves of a stuck one do', () => {
  const follow = (from: number, ref: number) => ({ fps: 25, from, ref, aspect: 1, path: [] }) as unknown as TextItem['follow'];
  assert.equal(joinTexts([text('a', 0, 2, { text: 'x', follow: follow(0, 1) }), text('b', 2, 4, { text: 'x', follow: follow(-2, 2) })], 'a'), null);
  const whole = text('a', 1, 5, { follow: follow(0, 1) });
  assert.deepEqual(joinTexts(splitText(whole, 3, 'b')!, 'a'), [whole]);
});

test('an animated second subtitle is not cut around another: it keeps its longer side', () => {
  const out = putTexts([second('y', 2, 8, { preset: 'x' })], [second('x', 3, 4)]);
  assert.equal(times(out), 'x3-4 y4-8');
});

test('a long second subtitle joined again is in two lines, and a half\'s look makes no other a half', () => {
  const item = second('a', 0, 4, { text: 'the first line is about this long\nand the second one is the same' });
  const back = joinTexts(splitText(item, 2, 'b')!, 'a')!;
  assert.equal(back[0].text.split('\n').length, 2);
  assert.equal(back[0].text.replace(/\s+/g, ' '), item.text.replace(/\s+/g, ' '));
  assert.equal('twin' in lookOfText({ ...item, twin: true }), false);
});
