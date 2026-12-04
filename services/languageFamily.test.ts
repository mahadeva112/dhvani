import test from 'node:test';
import assert from 'node:assert/strict';
import { familyKey, languageFamily, sisterJob, sourceCharacters, sourceCue } from './languageFamily.ts';
import type { AudioSegment, BatchJob } from '../types.ts';

const cue = {
  id: 'c1',
  startTime: 1,
  endTime: 3,
  duration: 2,
  speaker: 'Speaker 1',
  textSource: 'Hello there',
  originalText: 'Hello there',
  textTarget: 'नमस्ते',
  targetText: 'नमस्ते',
  pausedTarget: 'नमस्ते',
  dubPlace: { start: 1.2, cuts: [] },
  dubTargetSeconds: 1.8,
  words: [{ text: 'Hello', start: 1, end: 1.4 }],
} as unknown as AudioSegment;

const parent = {
  id: 'p1',
  createdAt: 100,
  name: 'Talk',
  file: { name: 'talk.mp4' },
  language: 'Hindi',
  sourceLanguage: 'English',
  segments: [cue],
  cast: { 'Speaker 1': { voiceId: 'v1' } },
  pronunciations: [{ from: 'Isha', to: 'ईशा' }],
  targetSource: 'translated',
  syncReport: { lines: [] },
  syncEdits: { c1: { parts: [], locked: false } },
  manualDuration: '',
  expression: 'Warm',
  lastStep: 3,
} as unknown as BatchJob;

test('a cue keeps its time, speaker and original words, and nothing of the translation or dub', () => {
  assert.deepEqual(sourceCue(cue), {
    id: 'c1',
    startTime: 1,
    endTime: 3,
    duration: 2,
    speaker: 'Speaker 1',
    textSource: 'Hello there',
    originalText: 'Hello there',
    words: [{ text: 'Hello', start: 1, end: 1.4 }],
  });
});

test('a new language starts from the same video, transcript and voices, with its translation still to make', () => {
  const job = sisterJob(parent, 'Tamil', 'p2', 500);
  assert.equal(job.language, 'Tamil');
  assert.equal(job.familyId, 'p1');
  assert.equal(job.file, parent.file);
  assert.equal(job.targetSource, 'pending');
  assert.equal(job.segments[0].textTarget, undefined);
  assert.equal(job.segments[0].textSource, 'Hello there');
  assert.deepEqual(job.cast, parent.cast);
  assert.deepEqual(job.pronunciations, []);
  assert.equal(job.syncReport, undefined);
  assert.equal(job.syncEdits, undefined);
  assert.equal(job.lastStep, 2);
  assert.deepEqual(job.simpleRun, { script: 'translate', startedAt: 500, voicesOk: true });
  assert.equal(job.dubPart, undefined);
  assert.deepEqual(sisterJob({ ...parent, dubPart: { start: 5, end: 20 } }, 'Tamil', 'p4').dubPart, { start: 5, end: 20 });
  // A third language joins the same family.
  assert.equal(sisterJob(job, 'Bengali', 'p3', 600).familyId, 'p1');
});

test('a family lists its languages oldest first; a project alone is its own family', () => {
  const jobs = [
    { id: 'p3', familyId: 'p1', language: 'Bengali', createdAt: 600 },
    { id: 'p1', language: 'Hindi', createdAt: 100 },
    { id: 'x', language: 'Hindi', createdAt: 50 },
    { id: 'p2', familyId: 'p1', language: 'Tamil', createdAt: 500 },
  ];
  assert.deepEqual(
    languageFamily(jobs, { id: 'p2', familyId: 'p1' }).map((j) => j.language),
    ['Hindi', 'Tamil', 'Bengali']
  );
  assert.deepEqual(languageFamily(jobs, { id: 'x' }), [{ id: 'x', language: 'Hindi' }]);
  assert.equal(familyKey({ id: 'x' }), 'x');
});

test('the dub cost is guessed from the original words', () => {
  assert.equal(sourceCharacters([cue, { ...cue, textSource: ' Bye ' }]), 14);
});
