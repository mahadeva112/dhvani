import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clockLabel, linesToLook, nextRunStep, runShare, runStepsFor, simplePage, type SimpleState } from './simpleMode.ts';

const state = (patch: Partial<SimpleState>): SimpleState => ({
  hasProject: true,
  transcribed: false,
  scriptPending: true,
  hasDub: false,
  working: false,
  run: null,
  ...patch,
});
const run = { script: 'translate' as const, startedAt: 1 };

test('the page follows the project', () => {
  assert.equal(simplePage(state({ hasProject: false })), 'upload');
  assert.equal(simplePage(state({})), 'setup');
  // Making and reading the script: Script; voicing it: Dubbing.
  assert.equal(simplePage(state({ run })), 'script');
  assert.equal(simplePage(state({ run, transcribed: true, scriptPending: false })), 'script');
  assert.equal(simplePage(state({ run: { ...run, scriptOk: true }, transcribed: true, scriptPending: false })), 'dubbing');
  // A run carries on over an old dub until it makes its own.
  assert.equal(simplePage(state({ run, hasDub: true })), 'script');
  assert.equal(simplePage(state({ hasDub: true, transcribed: true, scriptPending: false })), 'check');
  assert.equal(simplePage(state({ hasDub: true }), true), 'download');
  // Download is only offered with a dub.
  assert.equal(simplePage(state({}), true), 'setup');
  // Transcribing from Pro, then switched to Simple: the work shows.
  assert.equal(simplePage(state({ working: true })), 'dubbing');
});

test('the run never translates an own-script project', () => {
  assert.equal(nextRunStep({ transcribed: false, scriptPending: true, hasDub: false }, 'translate'), 'transcribe');
  assert.equal(nextRunStep({ transcribed: true, scriptPending: true, hasDub: false }, 'translate'), 'translate');
  assert.equal(nextRunStep({ transcribed: true, scriptPending: true, hasDub: false }, 'own'), 'paste');
  assert.equal(nextRunStep({ transcribed: true, scriptPending: false, hasDub: false }, 'own'), 'dub');
  assert.equal(nextRunStep({ transcribed: true, scriptPending: false, hasDub: true }, 'own'), 'done');
});

test('several speakers: the dub waits for their voices, the script does not', () => {
  // Voices are asked while translating: the translation goes on.
  assert.equal(nextRunStep({ transcribed: true, scriptPending: true, hasDub: false, needsVoices: true }, 'translate'), 'translate');
  assert.equal(nextRunStep({ transcribed: true, scriptPending: false, hasDub: false, needsVoices: true }, 'translate'), 'voices');
  assert.equal(nextRunStep({ transcribed: true, scriptPending: false, hasDub: false, needsVoices: false }, 'translate'), 'dub');
  // A dub already made is done, voices or not.
  assert.equal(nextRunStep({ transcribed: true, scriptPending: false, hasDub: true, needsVoices: true }, 'translate'), 'done');
  assert.deepEqual(runStepsFor('translate', true).map((s) => s.step), ['transcribe', 'translate', 'read', 'voices', 'dub']);
  assert.deepEqual(runStepsFor('own').map((s) => s.step), ['transcribe', 'paste', 'read', 'dub']);
  assert.ok(Math.abs(runShare('voices', 0) - 2 / 3) < 1e-9);
});

test('the dub waits until the script is read, after it is made', () => {
  assert.equal(nextRunStep({ transcribed: true, scriptPending: true, hasDub: false, needsRead: true }, 'translate'), 'translate');
  assert.equal(nextRunStep({ transcribed: true, scriptPending: false, hasDub: false, needsRead: true, needsVoices: true }, 'translate'), 'read');
  assert.equal(nextRunStep({ transcribed: true, scriptPending: false, hasDub: false, needsRead: true }, 'own'), 'read');
  assert.equal(nextRunStep({ transcribed: true, scriptPending: false, hasDub: false, needsRead: false }, 'own'), 'dub');
  assert.equal(nextRunStep({ transcribed: true, scriptPending: false, hasDub: true, needsRead: true }, 'own'), 'done');
  assert.ok(Math.abs(runShare('read', 0) - 2 / 3) < 1e-9);
});

test('run share moves forward through the steps', () => {
  assert.equal(runShare('transcribe', 0), 0);
  assert.ok(Math.abs(runShare('translate', 0) - 1 / 3) < 1e-9);
  assert.ok(Math.abs(runShare('paste', 0) - 1 / 3) < 1e-9);
  assert.ok(Math.abs(runShare('dub', 0.5) - 2.5 / 3) < 1e-9);
  assert.equal(runShare('done', 0), 1);
});

test('lines to look at: long past their room, or a timing conflict', () => {
  const units = [
    { key: 'a', srcEnd: 2, placedEnd: 2.1 },
    { key: 'b', srcEnd: 4, placedEnd: 5 },
    { key: 'c', srcEnd: 6, placedEnd: 6, timingConflict: 'Strict' },
    { key: 'd', srcEnd: 8, placedEnd: null },
    // Runs past its own end but into a gap before the next line: fine.
    { key: 'e', srcEnd: 10, placedEnd: 10.8 },
  ];
  const next: Record<string, number> = { a: 3, b: 4.2, c: 7, e: 12 };
  assert.deepEqual(linesToLook(units, (key) => next[key] ?? null), [
    { key: 'b', reason: 'long' },
    { key: 'c', reason: 'timing' },
  ]);
});

test('clock label', () => {
  assert.equal(clockLabel(0), '0:00.00');
  assert.equal(clockLabel(64.5), '1:04.50');
});
