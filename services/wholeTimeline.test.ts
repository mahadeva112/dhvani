import assert from 'node:assert/strict';
import test from 'node:test';
import { partsOf } from './syncEditModel.ts';
import { afterTime, cutEverything, moveAfter } from './wholeTimeline.ts';

const rate = 1000;
const line = (key: string, start: number, length: number) => ({ key, speaker: '', bankStart: 0, length: length * rate, startSample: start * rate, lead: 0, speech: length, gain: 1, hash: key, cuts: [], crossfade: 0, dropped: 0, locked: false });
const unit = (key: string, from: number, to: number) => ({ key, index: 0, cueIds: [key], text: key, sourceText: key, srcStart: from, srcEnd: to, placedStart: from, placedEnd: to, offset: 0, overrun: 0, inSync: true, silent: false, late: false, joinAfter: null, tightJoin: false });
const file = { name: 'v.mp4', size: 1, type: 'video/mp4' };
const sound = (track: string, start: number, to: number) => ({ locked: true, audio: { file: 'f', track }, parts: [{ id: track, start, from: 0, to, rate: 1, gainDb: 0, fadeIn: 0, fadeOut: 0, muted: false }] });
const project = (more = {}) =>
  ({
    syncBank: { bankId: 'b', sampleRate: rate, float: false, speakerGains: {}, lines: [line('a', 1, 6), line('b', 11, 6), line('c', 21, 5)] },
    syncBaseReport: { units: [unit('a', 1, 7), unit('b', 11, 17), unit('c', 21, 26)], tolerance: 0.3, duration: 30, join: { maxLateStart: 0.5, flagJoin: 0.05 }, summary: {} },
    syncEdits: { 'audio:music': sound('m', 0, 30), 'audio:hit': sound('h', 22, 2) },
    videoTexts: [{ id: 't', start: 12, end: 16, animIn: 'fade', animOut: 'fade' }, { id: 'u', start: 22, end: 24 }],
    videoInserts: [{ id: 'clip', file, start: 10, duration: 60, from: 0, length: 8 }, { id: 'late', file, start: 22, duration: 60, from: 0, length: 3 }],
    ...more,
  }) as never;
const all = { source: 30, length: 30 };
const starts = (job: any, out: any) => Object.fromEntries((out.syncBank ?? job.syncBank).lines.map((l: any) => [l.key, partsOf(out.syncEdits ?? null, l, rate).map((p) => p.start)]));

test('one cut goes through every track: V1, clips, the dub, music and texts', () => {
  const job = project();
  const { updates: out, cut } = cutEverything(job, 14, all, true) as any;
  assert.deepEqual(out.videoTrim.splits, [14]);
  assert.deepEqual(out.videoInserts.map((c: any) => [c.start, c.length]), [[10, 4], [14, 4], [22, 3]]);
  assert.deepEqual(starts(job, out), { a: [1], b: [11, 14], c: [21] });
  assert.deepEqual(out.syncEdits['audio:music'].parts.map((p: any) => [p.start, p.from, p.to]), [[0, 0, 14], [14, 14, 30]]);
  assert.equal(out.syncEdits['audio:hit'].parts.length, 1);
  assert.deepEqual(out.videoTexts.map((x: any) => [x.start, x.end]), [[12, 14], [14, 16], [22, 24]]);
  assert.equal(cut, 5);
  assert.equal(cutEverything(project({ videoTrim: { start: 0, end: 30, splits: [8] }, videoInserts: null, syncEdits: null, videoTexts: null }), 8, all, true).cut, 0);
});

test('locked tracks are not cut', () => {
  const { updates: out } = cutEverything(project({ syncLockedLanes: ['dub'], videoTracks: { locked: [2] }, videoTexts: null }), 14, all, true) as any;
  assert.equal(out.videoInserts, undefined);
  assert.equal(out.syncEdits.b, undefined);
  assert.equal(out.syncEdits['audio:music'].parts.length, 2);
});

test('what is held after a time: from V1\'s cut there, else its next one; nothing when V1 runs on', () => {
  assert.equal(afterTime(project(), 14, all), null);
  const job = project({ videoTrim: { start: 0, end: 30, splits: [20] } });
  const held = afterTime(job, 14, all)!;
  assert.deepEqual([held.at, held.from, held.lo], [20, 20, 0]);
  assert.equal(afterTime(job, 25, all), null);
});

test('it moves together, opens a gap, and closes it again only as far as it is empty', () => {
  const job: any = project({ videoTrim: { start: 0, end: 30, splits: [20] }, syncMarkers: [{ id: 'm', time: 25 }] });
  const out: any = moveAfter(job, afterTime(job, 20, all)!, 5, all);
  assert.equal(out.by, 5);
  const now = { ...job, ...out.updates };
  assert.deepEqual(now.videoRuns, [{ at: 0, from: 0, to: 20 }, { at: 25, from: 20, to: 30 }]);
  assert.deepEqual(starts(job, now), { a: [1], b: [11], c: [26] });
  assert.deepEqual(now.videoInserts.map((c: any) => c.start), [10, 27]);
  assert.deepEqual(now.videoTexts.map((x: any) => x.start), [12, 27]);
  assert.deepEqual([now.syncEdits['audio:music'].parts[0].start, now.syncEdits['audio:hit'].parts[0].start], [0, 27]);
  assert.equal(now.syncMarkers[0].time, 30);
  const back = afterTime(now, 25, { source: 30 })!;
  assert.equal(back.lo, -5);
  const again: any = { ...now, ...moveAfter(now, back, -9, { source: 30, length: 35 })!.updates };
  assert.equal(again.videoRuns, null);
  assert.deepEqual(starts(job, again), { a: [1], b: [11], c: [21] });
  assert.equal(moveAfter(job, afterTime(job, 20, all)!, -3, all), null, 'no room before it');
});

test('a sentence cut in the middle: its second half and that caption stay with the second half of the picture, however often it moves', () => {
  let job: any = project({ videoInserts: null, videoTexts: null, syncEdits: null, subtitleEdits: { 'target:synced': { basis: '', cues: [{ start: 11, end: 14, text: 'x' }, { start: 14, end: 17, text: 'y' }] } } });
  job = { ...job, ...cutEverything(job, 14, all, true).updates };
  for (const [at, by] of [[14, 2], [16, 3], [19, -5]]) job = { ...job, ...moveAfter(job, afterTime(job, at, { source: 30 })!, by, { source: 30, length: 40 })!.updates };
  assert.deepEqual(starts(job, job), { a: [1], b: [11, 14], c: [21] });
  assert.deepEqual(job.subtitleEdits['target:synced'].cues.map((c: any) => c.start), [11, 14]);
  job = { ...job, ...moveAfter(job, afterTime(job, 14, { source: 30 })!, 4, { source: 30, length: 40 })!.updates };
  assert.deepEqual(starts(job, job), { a: [1], b: [11, 18], c: [25] });
  assert.deepEqual(job.subtitleEdits['target:synced'].cues.map((c: any) => c.start), [11, 18]);
});
