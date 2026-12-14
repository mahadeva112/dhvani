import test from 'node:test';
import assert from 'node:assert/strict';
import { accessRefusal, applyLineEdits, linesOf, projectSummary } from './appBridge.ts';
import type { AudioSegment, BatchJob } from '../types';

const seg = (n: number, dub: string, speaker = 'Speaker 1'): AudioSegment =>
  ({ id: `c${n}`, startTime: n * 2, endTime: n * 2 + 1.5, duration: 1.5, speaker, textSource: `line ${n}`, textTarget: dub, targetText: dub, words: [] }) as AudioSegment;

const segments = [seg(1, 'एक'), seg(2, 'दो'), seg(3, 'तीन', 'Speaker 2')];
const job = { id: 'p1', createdAt: 0, updatedAt: 0, file: { name: 'talk.mp4' }, language: 'Hindi', segments } as unknown as BatchJob;

test('access: off refuses all, look only refuses changes, edit allows all', () => {
  assert.match(accessRefusal('off', 'list_projects') || '', /turned off/);
  assert.equal(accessRefusal('read', 'read_lines'), null);
  assert.match(accessRefusal('read', 'edit_lines') || '', /only look/);
  assert.equal(accessRefusal('edit', 'edit_lines'), null);
});

test('a project and its lines as the AI app reads them', () => {
  const summary = projectSummary(job, { open: true });
  assert.equal(summary.name, 'talk.mp4');
  assert.equal(summary.lines, 3);
  assert.deepEqual(summary.speakers, ['Speaker 1', 'Speaker 2']);
  assert.equal(summary.transcribing, false);
  const read = linesOf(job, 2);
  assert.equal(read.total, 3);
  assert.deepEqual(read.lines.map((l) => [l.line, l.dub]), [[2, 'दो'], [3, 'तीन']]);
  assert.deepEqual(linesOf(job, 1, 1).lines.map((l) => l.line), [1]);
});

test('edits change only the text asked for, and keep times and words', () => {
  const { segments: next, changes, skipped } = applyLineEdits(segments, [
    { line: 2, text: '  नया   दो ' },
    { line: 3, speaker: 'Speaker 1' },
  ]);
  assert.equal(next[1].textTarget, 'नया दो');
  assert.equal(next[1].targetText, 'नया दो');
  assert.equal(next[1].startTime, segments[1].startTime);
  assert.equal(next[2].speaker, 'Speaker 1');
  assert.equal(next[0], segments[0]);
  assert.deepEqual(changes.map((c) => [c.line, c.before, c.after]), [[2, 'दो', 'नया दो'], [3, 'तीन', 'तीन']]);
  assert.equal(skipped.length, 0);
  // The cues given are never changed in place.
  assert.equal(segments[1].textTarget, 'दो');
});

test('a missing line, an empty text, a repeat, no change and the line being typed in are left alone', () => {
  const { changes, skipped } = applyLineEdits(
    segments,
    [{ line: 9, text: 'x' }, { line: 1, text: '' }, { line: 2, text: 'दो' }, { line: 3, text: 'a' }, { line: 3, text: 'b' }, { line: 1, text: 'y' }],
    new Set(['c1'])
  );
  assert.deepEqual(changes.map((c) => c.line), [3]);
  assert.deepEqual(
    skipped.map((s) => s.line),
    [9, 1, 2, 3, 1]
  );
  assert.match(skipped[1].reason, /typing/);
  assert.match(skipped[4].reason, /twice/);
});
