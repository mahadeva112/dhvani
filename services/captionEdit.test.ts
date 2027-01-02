import assert from 'node:assert/strict';
import { test } from 'node:test';
import { captionGripAt, captionsMeet, joinCaptions, MIN_CAPTION, moveCaptions, onItsWords, pickedAgain, rollCaptions, splitCaptionAt, trimCaption } from './captionEdit.ts';
import { backOnVoice } from './captionFollow.ts';
import { fitCaptionsToVoice } from './videoEdit.ts';
import type { EditedSubtitle } from '../types.ts';

const LIMITS = { maxChars: 40, maxLines: 1, maxCps: 0 };
/** a and b meet at 2; a gap of a second; c; d meets c. */
const CUES: EditedSubtitle[] = [
  { start: 0, end: 2, text: 'a a' },
  { start: 2, end: 4, text: 'b b' },
  { start: 5, end: 7, text: 'c c' },
  { start: 7, end: 9, text: 'd d' },
];
const times = (cues: EditedSubtitle[]) => cues.map((c) => `${c.text[0]}${c.start}-${c.end}`).join(' ');

test('a press: an edge trims, the middle of a cut moves the cut, its sides trim, a thin caption only moves', () => {
  const alone = { before: false, after: false };
  const cut = { before: true, after: true };
  assert.equal(captionGripAt(3, 200, alone), 'start');
  assert.equal(captionGripAt(195, 200, alone), 'end');
  assert.equal(captionGripAt(100, 200, alone), 'move');
  assert.equal(captionGripAt(2, 200, cut), 'rollStart');
  assert.equal(captionGripAt(198, 200, cut), 'rollEnd');
  assert.equal(captionGripAt(9, 200, cut), 'start');
  assert.equal(captionGripAt(191, 200, cut), 'end');
  assert.equal(captionGripAt(20, 200, cut), 'move');
  assert.equal(captionGripAt(1, 6, cut), 'move');
  assert.equal(captionGripAt(8, 16, cut), 'move');
});

test('an edge goes where it is put, that caption alone, and stays there', () => {
  const out = trimCaption(CUES, 1, 'end', 3.48);
  assert.equal(times(out.cues), 'a0-2 b2-3.48 c5-7 d7-9');
  assert.equal(out.cues[1].placed, true);
  assert.equal(out.cues[1].endHeld, true);
  assert.equal(out.cues[0], CUES[0]);
  assert.equal(times(trimCaption(CUES, 2, 'start', 4.2).cues), 'a0-2 b2-4 c4.2-7 d7-9');
  // A start pulled in leaves the one before it.
  assert.equal(times(trimCaption(CUES, 1, 'start', 2.6).cues), 'a0-2 b2.6-4 c5-7 d7-9');
});

test('an edge stops at the next caption, at the timeline\'s ends, and at the least length', () => {
  assert.equal(trimCaption(CUES, 1, 'end', 6).at, 5);
  assert.equal(trimCaption(CUES, 2, 'start', 1).at, 4);
  assert.equal(trimCaption(CUES, 3, 'end', 20, 12).at, 12);
  assert.equal(trimCaption(CUES, 0, 'end', -3).at, MIN_CAPTION);
  assert.equal(trimCaption(CUES, 1, 'end', 4).cues, CUES);
  assert.equal(trimCaption(CUES, 9, 'end', 4).cues, CUES);
});

test('a cut moves as one, both ways, and a side pulled over its neighbour takes the cut along', () => {
  assert.equal(times(rollCaptions(CUES, 0, 1.5)!.cues), 'a0-1.5 b1.5-4 c5-7 d7-9');
  assert.equal(times(trimCaption(CUES, 0, 'end', 2.5).cues), 'a0-2.5 b2.5-4 c5-7 d7-9');
  assert.equal(times(trimCaption(CUES, 1, 'start', 1.2).cues), 'a0-1.2 b1.2-4 c5-7 d7-9');
  assert.equal(rollCaptions(CUES, 0, 99)!.at, 4 - MIN_CAPTION);
  assert.equal(rollCaptions(CUES, 0, -99)!.at, MIN_CAPTION);
  assert.equal(rollCaptions(CUES, 1, 4.5), null);
  assert.equal(captionsMeet(CUES, 1), false);
});

test('captions that overlap already do not jump when an edge is touched', () => {
  const over: EditedSubtitle[] = [{ start: 0, end: 3, text: 'a' }, { start: 2, end: 4, text: 'b' }];
  assert.equal(trimCaption(over, 0, 'end', 3.5).cues, over);
  assert.equal(trimCaption(over, 0, 'end', 2.9).at, 2.9);
});

test('a caption moved leaves its place empty and trims what it is put over', () => {
  const into = moveCaptions(CUES, [1], 0.5);
  assert.equal(times(into.cues), 'a0-2 b2.5-4.5 c5-7 d7-9');
  assert.equal(into.cues[0], CUES[0]);
  const over = moveCaptions(CUES, [1], 2);
  assert.equal(times(over.cues), 'a0-2 b4-6 c6-7 d7-9');
  assert.equal(over.covered, 0);
  const back = moveCaptions(CUES, [1], -1);
  assert.equal(times(back.cues), 'a0-1 b1-3 c5-7 d7-9');
  assert.equal(moveCaptions(CUES, [0], -3).cues, CUES);
});

test('a caption covered whole goes, and the one moved is found at its new place', () => {
  const on = moveCaptions(CUES, [0], 5);
  assert.equal(times(on.cues), 'b2-4 a5-7 d7-9');
  assert.equal(on.covered, 1);
  assert.deepEqual(on.moved, [1]);
});

test('a caption put inside a longer one cuts it in two around it, no word lost', () => {
  const list: EditedSubtitle[] = [{ start: 0, end: 1, text: 'x' }, { start: 2, end: 8, text: 'one two three four' }];
  const out = moveCaptions(list, [0], 4.5).cues;
  assert.deepEqual(out.map((c) => [c.start, c.end, c.text]), [[2, 4.5, 'one two'], [4.5, 5.5, 'x'], [5.5, 8, 'three four']]);
});

test('several move together, a copy stays behind, and a copy is not tied to the voice', () => {
  assert.equal(times(moveCaptions(CUES, [2, 3], 1).cues), 'a0-2 b2-4 c6-8 d8-10');
  const made = moveCaptions([{ ...CUES[0], voice: { line: 'u1', at: 0, hash: 'h' } }, ...CUES.slice(1)], [0], 10, { copy: true });
  assert.equal(times(made.cues), 'a0-2 b2-4 c5-7 d7-9 a10-12');
  assert.equal(made.cues[4].voice, undefined);
  assert.equal(made.cues[4].placed, true);
  assert.deepEqual(made.cues[0].voice, { line: 'u1', at: 0, hash: 'h' });
});

test('the cut is where the Blade is, each word on the side it is said on', () => {
  const cue: EditedSubtitle = { start: 0, end: 4, text: 'one two three four', auto: 'one two three four', look: { size: 9 } as never, words: { 0: { color: '#f00' } as never, 3: { color: '#0f0' } as never } };
  const said = [{ start: 0, end: 0.4 }, { start: 0.5, end: 0.9 }, { start: 1, end: 1.4 }, { start: 3, end: 4 }];
  const [a, b] = splitCaptionAt(cue, 2.04, LIMITS, said)!;
  assert.deepEqual([a.start, a.end, a.text], [0, 2.04, 'one two three']);
  assert.deepEqual([b.start, b.end, b.text], [2.04, 4, 'four']);
  assert.deepEqual([a.look, b.look], [cue.look, cue.look]);
  assert.deepEqual([a.words, b.words], [{ 0: { color: '#f00' } }, { 0: { color: '#0f0' } }]);
  assert.equal(a.auto, undefined);
  // No words timed: shared out by time.
  assert.equal(splitCaptionAt(cue, 1, LIMITS, [])![0].text, 'one');
  // Put on its words again it stays cut where it was cut.
  assert.deepEqual(fitCaptionsToVoice([a, b], said), [a, b]);
});

test('a cut keeps a word on each side; one word is said on both, and joining gives it back', () => {
  const cue: EditedSubtitle = { start: 0, end: 4, text: 'one two' };
  assert.deepEqual(splitCaptionAt(cue, 0.2, LIMITS, [])!.map((c) => c.text), ['one', 'two']);
  const one: EditedSubtitle = { start: 0, end: 2, text: 'yes' };
  const halves = splitCaptionAt(one, 1, LIMITS, [])!;
  assert.deepEqual(halves.map((c) => c.text), ['yes', 'yes']);
  assert.equal(joinCaptions(...halves, LIMITS).text, 'yes');
  assert.equal(splitCaptionAt(cue, 0.05, LIMITS, []), null);
  assert.equal(splitCaptionAt(cue, 3.97, LIMITS, []), null);
});

test('a split joined again is the caption it was, with its words\' looks', () => {
  const cue: EditedSubtitle = { start: 1, end: 4, text: 'one two three', off: true, endHeld: true, words: { 2: { color: '#0f0' } as never } };
  const { placed, ...back } = joinCaptions(...splitCaptionAt(cue, 2, LIMITS, [])!, LIMITS);
  assert.equal(placed, true);
  assert.deepEqual(back, cue);
});

test('a trimmed caption is not put back on its words, one not touched is', () => {
  const words = [{ start: 0.2, end: 1 }, { start: 1, end: 1.8 }];
  assert.deepEqual(fitCaptionsToVoice([{ start: 0, end: 2, text: 'a a' }], words)[0], { start: 0.2, end: 1.8, text: 'a a' });
  const trimmed = trimCaption([{ start: 0.2, end: 1.8, text: 'a a' }], 0, 'end', 1.7).cues;
  assert.equal(fitCaptionsToVoice(trimmed, words), trimmed);
});

test('a caption put back on its voice goes by its words again', () => {
  const bank = { sampleRate: 1000, lines: [{ key: 'u1', hash: 'h', bankStart: 0, length: 4000, lead: 0, speech: 4, start: 0, rate: 1 }] } as never;
  const back = backOnVoice({ start: 9, end: 10, text: 'a', placed: true, voice: { line: 'u1', at: 0, hash: 'h' } }, bank, null);
  assert.ok(back);
  assert.equal(back!.placed, undefined);
});

test('joining: one turned off does not hide the other, and two real words stay two', () => {
  const [a, b]: EditedSubtitle[] = [{ start: 0, end: 1, text: 'yes', off: true }, { start: 1, end: 2, text: 'yes' }];
  const rolled = rollCaptions([a, b], 0, 1.2)!.cues;
  const one = joinCaptions(rolled[0], rolled[1], LIMITS);
  assert.equal(one.text, 'yes yes');
  assert.equal(one.off, undefined);
});

test('a caption put inside one of two lines leaves its lines as they were', () => {
  const out = moveCaptions([{ start: 0, end: 1, text: 'x' }, { start: 2, end: 10, text: 'a b c\nd e f\ng h' }], [0], 4).cues;
  assert.deepEqual(out.map((c) => c.text), ['a b c', 'x', 'd e f\ng h']);
});

test('what was picked is found again after Undo, a cut elsewhere, and a cut of itself', () => {
  assert.equal(pickedAgain(CUES, { start: 4.5, end: 6.5, text: 'd d' }, 2), 3);
  assert.equal(pickedAgain([{ start: -2, end: -1, text: 'new' }, ...CUES], CUES[1], 1), 2);
  assert.equal(pickedAgain(CUES, { ...CUES[1], start: 2.4, end: 4.4 }, 1), 1);
  assert.equal(pickedAgain(CUES, { ...CUES[1], text: 'other words' }, 1), 1);
  assert.equal(pickedAgain(CUES, { start: 5, end: 7.5, text: 'c c and more' }, 2), 2);
  assert.equal(pickedAgain(CUES, { start: 4.2, end: 4.6, text: 'gone' }, 2), -1);
});

test('back on its words, also when a word was trimmed off it', () => {
  const words = [0, 1, 2, 3].map((n) => ({ start: n + 0.1, end: n + 0.9 }));
  const list: EditedSubtitle[] = [{ start: 0.1, end: 0.6, text: 'a a', placed: true, endHeld: true }, { start: 2.1, end: 3.9, text: 'b b' }];
  assert.deepEqual(onItsWords(list, 0, words), { start: 0.1, end: 1.9, text: 'a a' });
  assert.equal(onItsWords(list, 1, words), null);
  // Put past the other, it does not take that one's words.
  assert.equal(onItsWords([{ ...list[0], start: 6, end: 7 }, { ...list[1], start: 8, end: 9 }], 0, words), null);
  assert.equal(onItsWords([{ ...list[0], start: 0.1, end: 1.9 }, list[1]], 0, words), null);
});
