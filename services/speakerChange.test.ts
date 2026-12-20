import test from 'node:test';
import assert from 'node:assert/strict';
import { canVoiceAs, lineSpeakerNow, renameVoicedSpeaker, speakerChangedLines } from './speakerChange.ts';

const cue = (id: number, speaker?: string) => ({ id, ...(speaker !== undefined && { speaker }) });
const bank = (...lines: [string, string][]) => ({ lines: lines.map(([key, speaker]) => ({ key, speaker })) });
const report = (...units: [string, number[]][]) => ({ units: units.map(([key, cueIds]) => ({ key, cueIds })) });

test("a line's speaker now: one speaker, none left, or more than one", () => {
  const segments = [cue(1, 'Speaker 1'), cue(2, 'Speaker 1'), cue(3, 'Speaker 2'), cue(4)];
  assert.equal(lineSpeakerNow(segments, [1, 2]), 'Speaker 1');
  assert.equal(lineSpeakerNow(segments, ['1', '2']), 'Speaker 1', 'a report names cues as strings');
  assert.equal(lineSpeakerNow(segments, [2, 3]), null, 'two speakers: only Sync again can split it');
  assert.equal(lineSpeakerNow(segments, [9]), undefined, 'its cues are gone');
  assert.equal(lineSpeakerNow(segments, [4]), 'Speaker', 'a cue naming no one is the speaker Sync calls Speaker');
});

test('a dubbed line given to a new speaker shows; one left alone or given back does not', () => {
  const dub = bank(['a', 'Speaker 1'], ['b', 'Speaker 2'], ['c', 'Speaker 2']);
  const lines = report(['a', [1]], ['b', [2]], ['c', [3, 4]]);
  // As dubbed: nothing to do.
  const asDubbed = [cue(1, 'Speaker 1'), cue(2, 'Speaker 2'), cue(3, 'Speaker 2'), cue(4, 'Speaker 2')];
  assert.deepEqual(speakerChangedLines(asDubbed, dub, lines), []);
  // Line b is really a third person (+ New speaker); line c's second cue too, so c is now two people.
  const now = [cue(1, 'Speaker 1'), cue(2, 'Speaker 3'), cue(3, 'Speaker 2'), cue(4, 'Speaker 3')];
  assert.deepEqual(speakerChangedLines(now, dub, lines), [
    { key: 'b', from: 'Speaker 2', to: 'Speaker 3' },
    { key: 'c', from: 'Speaker 2', to: null },
  ]);
  // Once line b plays a take in Speaker 3's voice (its bank line says so), it is back in step.
  const retaken = bank(['a', 'Speaker 1'], ['b', 'Speaker 3'], ['c', 'Speaker 2']);
  assert.deepEqual(speakerChangedLines(now, retaken, lines), [{ key: 'c', from: 'Speaker 2', to: null }]);
});

test('no dub, or a one-voice dub whose cues name no speaker, shows nothing', () => {
  assert.deepEqual(speakerChangedLines([cue(1, 'Speaker 2')], null, report(['a', [1]])), []);
  assert.deepEqual(speakerChangedLines([cue(1), cue(2)], bank(['a', 'Speaker']), report(['a', [1, 2]])), []);
});

test('renaming a speaker renames the dub with them; other speakers stay', () => {
  const job = {
    syncBank: { lines: [{ key: 'a', speaker: 'Speaker 1' }, { key: 'b', speaker: 'Speaker 2' }], speakerGains: { 'Speaker 1': 0.8, 'Speaker 2': 1.1 } },
    syncBaseReport: { units: [{ key: 'a', speaker: 'Speaker 1' }, { key: 'b', speaker: 'Speaker 2' }] },
    syncReport: null,
    syncTakes: { a: { takes: [{ id: 'sync', speaker: 'Speaker 1' }], active: 'sync' } },
    syncedStems: [{ speaker: 'Speaker 1' }, { speaker: 'Speaker 2' }],
  };
  const out = renameVoicedSpeaker(job, 'Speaker 1', 'Ravi');
  assert.deepEqual(out.syncBank?.lines.map((l) => l.speaker), ['Ravi', 'Speaker 2']);
  assert.deepEqual(out.syncBank?.speakerGains, { Ravi: 0.8, 'Speaker 2': 1.1 });
  assert.deepEqual(out.syncBaseReport?.units.map((u) => u.speaker), ['Ravi', 'Speaker 2']);
  assert.equal(out.syncTakes?.a.takes[0].speaker, 'Ravi');
  assert.deepEqual(out.syncedStems?.map((s) => s.speaker), ['Ravi', 'Speaker 2']);
  assert.ok(!('syncReport' in out), 'a field with nothing to rename is left out');
  // So the renamed lines are not taken for lines given to another speaker.
  const segments = [cue(1, 'Ravi'), cue(2, 'Speaker 2')];
  assert.deepEqual(speakerChangedLines(segments, out.syncBank, report(['a', [1]], ['b', [2]])), []);
  assert.deepEqual(renameVoicedSpeaker(job, 'Nobody', 'Ravi'), {});
});

test('a retake can read a line as a speaker with a voice of their own, or one already in the dub; not a new one with none', () => {
  const dub = bank(['a', 'Speaker 1'], ['b', 'Speaker']);
  assert.equal(canVoiceAs('Speaker 3', { 'Speaker 3': { voiceId: 'kabir' } }, dub), true);
  assert.equal(canVoiceAs('Speaker 1', {}, dub), true, 'in the dub on the main voice: it reads them as Sync did');
  assert.equal(canVoiceAs('Speaker', null, dub), true);
  assert.equal(canVoiceAs('Speaker 3', { 'Speaker 1': { voiceId: 'aarav' } }, dub), false);
  assert.equal(canVoiceAs('Speaker 3', { 'Speaker 3': {} }, null), false);
});
