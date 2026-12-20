import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addTagOnce, dropAllTags, dropRepeats, dropTagPart, keepFirstTags, tagIssues, tagParts, tagTally } from './tagCheck.ts';

const LINE = 'वे एक विचार थे, इस बात का विचार कि इंसान क्या बन सकता है।';
const wordsOf = (text: string) => text.replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();

test('parts split combined tags and leave pauses out', () => {
  assert.deepEqual(tagParts(`[Explaining,  calm] ${LINE} [sentence-build pause] [rising_pitch]`), ['explaining', 'calm', 'rising pitch']);
});

test('a clean line has no issue', () => {
  assert.deepEqual(tagIssues(`[explaining, calm] वे एक विचार थे, [sharp pause] इस बात का विचार`), []);
  assert.deepEqual(tagIssues(LINE), []);
});

test('opposite tags clash, in the order they come', () => {
  assert.deepEqual(tagIssues(`[whispers] [shouting] ${LINE}`), [{ kind: 'clash', a: 'whispers', b: 'shouting' }]);
  assert.deepEqual(tagIssues(`[slow, calm] वे एक [fast] विचार थे`), [{ kind: 'clash', a: 'slow', b: 'fast' }]);
  // Same side never clashes.
  assert.deepEqual(tagIssues(`[slow] [decelerating] ${LINE}`), []);
});

test('a repeat is told once, and more than three different tags is too many', () => {
  assert.deepEqual(tagIssues(`[calm] वे [calm] एक [calm] विचार`), [{ kind: 'repeat', tag: 'calm' }]);
  assert.deepEqual(tagIssues(`[explaining, calm] [focused] [clear] ${LINE}`), [{ kind: 'many', count: 4 }]);
});

test('dropping a part keeps the rest of its bracket, and the words exactly', () => {
  const text = `[whispers, calm] वे एक विचार थे, [shouting] इस बात का विचार कि इंसान क्या बन सकता है।`;
  const fixed = dropTagPart(text, 'Shouting');
  assert.equal(fixed, '[whispers, calm] वे एक विचार थे, इस बात का विचार कि इंसान क्या बन सकता है।');
  assert.equal(dropTagPart(text, 'whispers'), '[calm] वे एक विचार थे, [shouting] इस बात का विचार कि इंसान क्या बन सकता है।');
  assert.equal(wordsOf(fixed), LINE);
});

test('repeats go after their first time; pauses are never touched', () => {
  assert.equal(dropRepeats('[calm] वे [sharp pause] [calm] एक [sharp pause] विचार'), '[calm] वे [sharp pause] एक [sharp pause] विचार');
});

test('keeping the first three drops the rest and the repeats', () => {
  const text = `[explaining, calm] वे एक [focused] विचार [calm] थे, [sharp pause] [clear] इस बात का`;
  const fixed = keepFirstTags(text);
  assert.equal(fixed, '[explaining, calm] वे एक [focused] विचार थे, [sharp pause] इस बात का');
  assert.deepEqual(tagIssues(fixed), []);
});

test('a tag is added to the start once, never twice', () => {
  assert.equal(addTagOnce(LINE, 'warmly'), `[warmly] ${LINE}`);
  assert.equal(addTagOnce(`[calm, warmly] ${LINE}`, 'Warmly'), `[calm, warmly] ${LINE}`);
  assert.equal(addTagOnce(LINE, '  '), LINE);
});

test('all delivery tags go, pauses and words stay', () => {
  const text = `[explaining, calm] वे एक विचार थे, [sharp pause] [soft] इस बात का`;
  assert.equal(dropAllTags(text), 'वे एक विचार थे, [sharp pause] इस बात का');
});

test('the tally counts each tag once a line, most first', () => {
  assert.deepEqual(tagTally(['[calm] a [calm] b', '[calm, firm] c', 'd [sharp pause]']), [
    { tag: 'calm', lines: 2 },
    { tag: 'firm', lines: 1 },
  ]);
});
