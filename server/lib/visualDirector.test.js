import test from 'node:test';
import assert from 'node:assert/strict';
import { describeRefsPrompt, planLines, readRefNotes, readVisualPlan, visualPlanPrompt } from './visualDirector.js';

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
