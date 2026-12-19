import test from 'node:test';
import assert from 'node:assert/strict';
import { describeRefsPrompt, planLines, readRefNotes, readTitles, readVisualPlan, visualPlanPrompt } from './visualDirector.js';

const lines = planLines([
  { start: 10, end: 14, text: 'हर साल 40 लाख टन प्लास्टिक' },
  { start: 0, end: 4, text: 'आज हम सुंदरबन की कहानी सुनेंगे' },
  { start: 4, end: 9, text: '' },
  { start: 20, end: 30, text: 'Report बटन दबाइए' },
]);

test('lines are sorted and empty ones dropped', () => {
  assert.deepEqual(lines.map((l) => l.start), [0, 10, 20]);
});

test('the prompt carries the rows, the look, and the non-style references', () => {
  const prompt = visualPlanPrompt({ lines, language: 'Hindi', bible: 'warm amber', refs: [{ id: 'r1', role: 'asis', note: 'report screen' }, { id: 'r2', role: 'style', note: 'film' }] });
  assert.match(prompt, /1\t0\.00-4\.00\tआज हम/);
  assert.match(prompt, /warm amber/);
  assert.match(prompt, /r1 \(use this very picture\): report screen/);
  assert.doesNotMatch(prompt, /r2 \(/);
});

test('spots are kept in time, made long enough, never overlap, and refs must exist', () => {
  const spots = readVisualPlan(
    {
      spots: [
        { line: 2, start: 11, end: 15, kind: 'image', placement: 'pip', prompt: 'river with plastic', reason: 'number', ref: 'nope' },
        { line: 2, start: 12, end: 13, kind: 'video', prompt: 'overlapping, dropped' },
        { line: 1, start: -3, end: 0.5, kind: 'gif', placement: 'side', prompt: 'mangroves at dawn' },
        { line: 3, kind: 'image', prompt: 'the report screen', ref: 'r1' },
        { line: 9, prompt: 'no such line and no times' },
        { start: 1, end: 3, prompt: '' },
      ],
    },
    { lines, refs: [{ id: 'r1', role: 'asis', note: '' }], limit: 28 }
  );
  assert.deepEqual(
    spots.map(({ start, end, kind, placement, ref }) => ({ start, end, kind, placement, ref })),
    [
      { start: 0, end: 1.5, kind: 'image', placement: 'full', ref: undefined },
      { start: 11, end: 15, kind: 'image', placement: 'pip', ref: undefined },
      { start: 20, end: 28, kind: 'image', placement: 'full', ref: 'r1' },
    ]
  );
});

test('reference notes keep only known ids and real colours', () => {
  const refs = [{ id: 'a', role: 'style' }, { id: 'b', role: 'content' }];
  assert.match(describeRefsPrompt(refs), /id "b", role: the THING/);
  const read = readRefNotes({ refs: [{ id: 'a', note: 'amber light' }, { id: 'x', note: 'stray' }], bible: 'Warm  documentary', palette: ['#B45309', 'red', '#123'] }, refs);
  assert.deepEqual(read, { refs: [{ id: 'a', note: 'amber light' }, { id: 'b', note: '' }], bible: 'Warm documentary', palette: ['#b45309'] });
});

test('titles keep the dub\'s own words: a reworded, translated or made-up title is left out', () => {
  const lines = planLines([
    { start: 0, end: 3, text: 'मैं चाहता हूँ' },
    { start: 20, end: 24, text: 'साधना आपको बदल देती है, हर पल' },
    { start: 25, end: 26, text: 'आप ये कल्पना करें' },
  ]);
  const titles = readTitles(
    {
      titles: [
        { line: 2, text: '“साधना आपको बदल देती है”', anim: 'words', reason: 'main point' },
        { line: 2, text: 'साधना तुम्हें बदलती', anim: 'pop' },
        { line: 1, text: 'I want', anim: 'fade' },
        { line: 3, text: 'आप ये कल्पना करें', anim: 'spin' },
      ],
    },
    { lines }
  );
  assert.deepEqual(titles.map((t) => [t.text, t.anim, t.out, t.start, t.end]), [
    ['साधना आपको बदल देती है', 'words', 'wordsout', 20, 24],
    // Its own words, an animation it doesn't have: the default.
    ['आप ये कल्पना करें', 'blurrise', 'riseout', 25, 26],
  ]);
});

test('a short line\'s title still shows 1.5 s; a long one at most 6 s; pictures carry their motion', () => {
  const lines = planLines([{ start: 0, end: 0.5, text: 'Breathe in' }, { start: 4, end: 20, text: 'This is the whole point of the practice' }]);
  const titles = readTitles({ titles: [{ line: 1, text: 'Breathe in' }, { line: 2, text: 'the whole point' }] }, { lines });
  assert.deepEqual(titles.map((t) => [t.start, t.end, t.anim]), [[0, 1.5, 'blurrise'], [4, 10, 'blurrise']]);
  const spots = readVisualPlan({ spots: [{ start: 4, end: 8, kind: 'image', prompt: 'a hall', motion: 'panLeft' }, { start: 10, end: 14, kind: 'video', prompt: 'a river', motion: 'in' }] }, { lines });
  assert.deepEqual(spots.map((s) => s.motion ?? null), ['panLeft', null]);
  assert.doesNotMatch(visualPlanPrompt({ lines, want: { titles: false } }), /"titles"/);
  assert.doesNotMatch(visualPlanPrompt({ lines, want: { pictures: false } }), /"spots"/);
  assert.doesNotMatch(visualPlanPrompt({ lines, want: { motion: false } }), /"motion"/);
});
