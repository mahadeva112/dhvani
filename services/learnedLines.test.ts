import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scriptToTeach } from './learnedLines.ts';
import { startReviewHistory, recordReviewStep, BASE_LABELS } from './reviewHistory.ts';
import type { AudioSegment } from '../types';

const seg = (id: string, textTarget: string) => ({ id, textSource: `en ${id}`, textTarget, startTime: 0, endTime: 1, speaker: 'S' }) as unknown as AudioSegment;

test("a script goes with its first wording, the user's own one too when they changed it since", () => {
  const first = [seg('1', 'पहला'), seg('2', 'दूसरा')];
  const now = [seg('1', 'पहली बात'), seg('2', 'दूसरा')];
  const { history } = recordReviewStep(startReviewHistory(first, BASE_LABELS.translation, 0), first, now, { label: 'Edit' });
  const translated = scriptToTeach(now, { targetSource: 'translated', reviewHistory: history });
  assert.deepEqual([translated.all, translated.cues[0].line, translated.written[0].line], [false, 'पहली बात', 'पहला']);
  const own = scriptToTeach(now, { targetSource: 'custom', reviewHistory: history });
  assert.deepEqual([own.all, own.written.map((c) => c.line)], [true, ['पहला', 'दूसरा']]);
  assert.deepEqual(scriptToTeach(now, { targetSource: 'custom', reviewHistory: null }).written, []);
  const untouched = scriptToTeach(now, { targetSource: 'translated', reviewHistory: null });
  assert.deepEqual(untouched.cues, untouched.written);
});
