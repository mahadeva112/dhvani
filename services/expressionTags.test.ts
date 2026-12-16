import test from 'node:test';
import assert from 'node:assert/strict';
import { addTag, expressionLineKey, expressionOf, keepCurrent, oldExpressionOf, planExpression, removeTag, taggedSegments, tagsInLine } from './expressionTags.ts';
import type { AudioSegment } from '../types';

const cue = (id: number, start: number, end: number, text: string) =>
  ({ id, startTime: start, endTime: end, duration: end - start, textTarget: text }) as AudioSegment;

// Three sections: 0–80 s, 100–170 s, 200–260 s (each under 90 s of audio).
const script = [
  cue(1, 0, 40, 'जब आप किसी चीज़ को समझना चाहते हैं'),
  cue(2, 40, 80, 'तो पहले आपको उसे ध्यान से देखना होगा'),
  cue(3, 100, 170, 'यह कोई विचार नहीं है, यह अनुभव है'),
  cue(4, 200, 260, 'क्या आपने कभी इस पर ध्यान दिया है?'),
];

const heardAll = (segments: AudioSegment[], language: string) =>
  Object.fromEntries(segments.map((s) => [expressionLineKey(language, s), { text: `[calm] ${s.textTarget}` }]));

test('nothing heard: every section is to hear', () => {
  const plan = planExpression(script, 'hi', {});
  assert.equal(plan.sections.length, 3);
  assert.equal(plan.toHear.length, 3);
});

test('a heard script needs no listening, and the voice reads its tags', () => {
  const tags = heardAll(script, 'hi');
  assert.equal(planExpression(script, 'hi', tags).toHear.length, 0);
  assert.equal(taggedSegments(script, 'hi', tags)[2].textTarget, `[calm] ${script[2].textTarget}`);
});

test('an edited line sends only its own section to be heard again', () => {
  const tags = heardAll(script, 'hi');
  const edited = script.map((s) => (s.id === 3 ? { ...s, textTarget: 'यह विचार नहीं, यह अनुभव है' } : s));
  const plan = planExpression(edited, 'hi', tags);
  assert.deepEqual(plan.toHear.map((section) => section.indexes), [[2]]);
  // Until then the edited line is voiced as written.
  assert.equal(taggedSegments(edited, 'hi', tags)[2].textTarget, 'यह विचार नहीं, यह अनुभव है');
});

test('another language or moved times are not the same line', () => {
  const tags = heardAll(script, 'hi');
  assert.equal(planExpression(script, 'bn', tags).toHear.length, 3);
  const moved = script.map((s) => (s.id === 1 ? { ...s, endTime: 41 } : s));
  assert.equal(planExpression(moved, 'hi', tags).toHear.length, 1);
});

test('tags whose words are not the line are never used', () => {
  const tags = { [expressionLineKey('hi', script[0])]: { text: '[calm] कुछ और ही शब्द' } };
  assert.equal(expressionOf(tags, 'hi', script[0]), null);
});

test('wordings edited away are dropped from what is kept', () => {
  const tags = heardAll(script, 'hi');
  const kept = keepCurrent(tags, script.slice(0, 2), 'hi');
  assert.equal(Object.keys(kept).length, 2);
});

test('a line\'s tags as chips, removed and added', () => {
  const text = '[explaining, calm] तो पहले आपको उसे ... [sentence-build pause] ध्यान से देखना होगा';
  assert.deepEqual(tagsInLine(text), [
    { tag: 'explaining, calm', before: 'तो' },
    { tag: 'sentence-build pause', before: 'ध्यान' },
  ]);
  assert.equal(removeTag(text, 1), '[explaining, calm] तो पहले आपको उसे ... ध्यान से देखना होगा');
  assert.equal(addTag('तो पहले', 'slow'), '[slow] तो पहले');
});

test('tags heard with older rules are heard again; the user\'s own and unknown rules are kept', () => {
  const key = (i: number) => expressionLineKey('hi', script[i]);
  const tags = {
    [key(0)]: { text: `[calm] ${script[0].textTarget}`, rules: 'r1' },
    [key(1)]: { text: `[calm] ${script[1].textTarget}`, rules: 'r2' },
    [key(2)]: { text: `[slow] ${script[2].textTarget}`, mine: true },
    [key(3)]: { text: `[calm] ${script[3].textTarget}` },
  };
  // Rules not known yet (an older server): nothing is old.
  assert.equal(planExpression(script, 'hi', tags).toHear.length, 0);
  // With rules r2: line 1 (r1) and line 4 (no rules) are old; line 3 is the user's and stays.
  const plan = planExpression(script, 'hi', tags, 'r2');
  assert.deepEqual(plan.toHear.map((s) => s.indexes), [[0, 1], [3]]);
  assert.equal(expressionOf(tags, 'hi', script[0], 'r2'), null);
  assert.equal(oldExpressionOf(tags, 'hi', script[0], 'r2')?.text, `[calm] ${script[0].textTarget}`);
  assert.equal(oldExpressionOf(tags, 'hi', script[1], 'r2'), null);
  assert.equal(expressionOf(tags, 'hi', script[2], 'r2')?.mine, true);
  // Dub never voices old tags: the line is read as written until heard again.
  assert.equal(taggedSegments(script, 'hi', tags, 'r2')[0].textTarget, script[0].textTarget);
  assert.equal(taggedSegments(script, 'hi', tags, 'r2')[2].textTarget, `[slow] ${script[2].textTarget}`);
});

test('tagsOffOf: new projects start with Tags off, older ones keep them on, the switch wins', async () => {
  const { tagsOffOf, TAGS_OFF_FROM } = await import('./expressionTags.ts');
  assert.equal(tagsOffOf({ createdAt: TAGS_OFF_FROM + 1000 }), true);
  assert.equal(tagsOffOf({ createdAt: TAGS_OFF_FROM - 1000 }), false);
  assert.equal(tagsOffOf({}), false);
  assert.equal(tagsOffOf({ createdAt: TAGS_OFF_FROM + 1000, tagsOff: false }), false);
  assert.equal(tagsOffOf({ createdAt: TAGS_OFF_FROM - 1000, tagsOff: true }), true);
});
