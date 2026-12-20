import { test } from 'node:test';
import assert from 'node:assert/strict';
import { currentStep, openSteps } from './steps.ts';
import type { BatchJob } from '../types.ts';

const job = (fields: Partial<BatchJob>) =>
  ({ segments: [{ id: 1, startTime: 0, endTime: 2, duration: 2, textSource: 'Hello' }], ...fields }) as unknown as BatchJob;

test('Dub opens once there is a script, before any dub is made', () => {
  assert.deepEqual(openSteps(job({ targetSource: 'translated' })), { upTo: 3, why: {} });
  // Projects from before the choice existed have a script and no targetSource.
  assert.equal(openSteps(job({})).upTo, 3);
});

test('Dub stays locked while the script is missing or still coming', () => {
  const pending = openSteps(job({ targetSource: 'pending' }));
  assert.equal(pending.upTo, 2);
  assert.match(pending.why[3], /Translate the transcript/);
  assert.equal(openSteps(job({}), { translating: true }).upTo, 2);
  assert.equal(openSteps(job({}), { transcribing: true }).upTo, 1);
  assert.equal(openSteps(null).upTo, 1);
  assert.equal(openSteps(null).why[4], undefined);
});

test('a project kept on Final dub or Sync opens on Dub', () => {
  assert.equal(currentStep(4), 3);
  assert.equal(currentStep(3), 3);
  assert.equal(currentStep(2), 2);
  assert.equal(currentStep(1), 1);
});

test('Edit only: a video with no transcript opens every step once it has its silent dub', async () => {
  const { editOnlyUpdates, isEditOnly, silentWav } = await import('./editOnly.ts');
  const job = { segments: [], targetSource: 'pending' } as unknown as Parameters<typeof openSteps>[0];
  assert.equal(openSteps(job).upTo, 1);
  const patch = editOnlyUpdates({ videoMix: null }, 3);
  const edited = { ...job, ...patch } as typeof job;
  assert.equal(openSteps(edited).upTo, 3);
  assert.ok(isEditOnly(edited));
  assert.deepEqual([patch.syncReport?.units.length, patch.syncReport?.duration, patch.videoMix?.original, patch.videoMix?.duck], [0, 3, true, false]);
  assert.equal(silentWav(1).size, 44 + 48000 * 4);
});

test('Edit only: undoing a text or a cut renders no dub, and its bank is mono', async () => {
  const { editOnlyUpdates, dubHasAudioToRender } = await import('./editOnly.ts');
  const patch = editOnlyUpdates({ videoMix: null }, 3);
  // Nothing in the silent dub to render: no lines, no edits, or only audio clips on tracks.
  assert.equal(dubHasAudioToRender(patch.syncBank, null), false);
  assert.equal(dubHasAudioToRender(patch.syncBank, {}), false);
  const clip = { 'audio:music-1': { parts: [], locked: false, audio: { file: 'music-1', track: 'A2' } } };
  assert.equal(dubHasAudioToRender(patch.syncBank, clip), false);
  // A dub with lines, or an edit of the dub itself, still renders.
  const line = { key: 'l1', bankStart: 0, length: 4800, gain: 1, speaker: 'A' } as unknown as NonNullable<typeof patch.syncBank>['lines'][number];
  assert.equal(dubHasAudioToRender({ lines: [line] }, null), true);
  assert.equal(dubHasAudioToRender(patch.syncBank, { l1: { parts: [], locked: false } }), true);
  assert.equal(dubHasAudioToRender(null, null), false);
  // The bank is sent to the server as a sync's is: a mono WAV.
  const head = new DataView(await patch.syncBankBlob!.slice(0, 44).arrayBuffer());
  assert.equal(head.getUint16(22, true), 1);
});
