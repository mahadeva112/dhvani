import assert from 'node:assert/strict';
import test from 'node:test';
import { loopRange, nearestMark, rippleDeleteClips } from './clipEdit.ts';
import { insertLayers, visibleInserts, type VideoInsert } from './videoEdit.ts';
import { updateVideoInserts, videoInsertClipKey } from './videoInsertAudio.ts';

const file = { name: 'a.mp4', size: 1, type: 'video/mp4' } as File;
const clip = (id: string, start: number, length: number, more: Partial<VideoInsert> = {}): VideoInsert => ({ id, file, start, duration: 60, from: 0, length, ...more });
const at = (clips: VideoInsert[]) => Object.fromEntries(clips.map((c) => [c.id, c.start]));

test('several clips ripple-deleted at once close their own gaps, each on its track', () => {
  const clips = [clip('a', 0, 2), clip('b', 2, 3), clip('c', 6, 2), clip('d', 9, 1), clip('x', 5, 5, { track: 3 }), clip('y', 12, 1, { track: 3 })];
  assert.deepEqual(at(rippleDeleteClips(clips, new Set(['b', 'c']), 100)), { a: 0, d: 4, x: 5, y: 12 });
  assert.deepEqual(at(rippleDeleteClips(clips, new Set(['a', 'x']), 100)), { b: 0, c: 4, d: 7, y: 7 });
  assert.equal(rippleDeleteClips(clips, new Set(), 100), clips);
});

test('an edge lands on the nearest thing in reach, and says what it is', () => {
  const marks = [{ t: 5, name: 'dub start' }, { t: 9.1, name: 'marker' }];
  assert.deepEqual(nearestMark([4.8, 9], marks, 0.3)!.mark.name, 'marker');
  assert.equal(Math.round(nearestMark([4.8, 8], marks, 0.3)!.by * 100), 20);
  assert.equal(nearestMark([3, 7], marks, 0.3), null);
});

test('the loop: In–Out first, else what is picked, else all of it', () => {
  assert.deepEqual(loopRange({ start: 2, end: 30 }, 30, { start: 5, end: 6 }), { start: 2, end: 30, of: 'range' });
  assert.deepEqual(loopRange({ start: 0, end: 360000 }, 30, { start: 5, end: 6 }), { start: 5, end: 6, of: 'picked' });
  assert.equal(loopRange({ start: 0, end: 30 }, 30, null).of, 'all');
});

test('a clip turned off is not drawn, and its sound is quiet until it is on again; what the user muted stays muted', () => {
  const clips = [clip('a', 0, 4), clip('b', 5, 4)];
  assert.deepEqual(visibleInserts([{ ...clips[0], off: true }, clips[1]]).map((c) => c.id), ['b']);
  assert.equal(insertLayers([{ ...clips[0], off: true }], 20).length, 0);
  const key = videoInsertClipKey('a');
  const part = (id: string, muted: boolean) => ({ id, start: 0, from: 0, to: 2, rate: 1, gainDb: 0, fadeIn: 0, fadeOut: 0, muted });
  const job = { videoInserts: clips, syncEdits: { [key]: { locked: true, audio: { file: 'f', track: 't' }, parts: [part('1', false), part('2', true)] } }, syncAudioTracks: [], syncAudioFiles: [], syncLockedLanes: null } as never;
  const off = updateVideoInserts(job, [{ ...clips[0], off: true }, clips[1]], 20, []);
  assert.deepEqual(off.syncEdits![key].parts.map((p) => p.muted), [true, true]);
  const on = updateVideoInserts({ ...(job as object), videoInserts: off.videoInserts, syncEdits: off.syncEdits } as never, clips, 20, []);
  assert.deepEqual(on.syncEdits![key].parts.map((p) => p.muted), [false, true]);
});
