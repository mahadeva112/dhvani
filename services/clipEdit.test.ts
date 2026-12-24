import assert from 'node:assert/strict';
import test from 'node:test';
import { bladeTime, loopRange, nearestMark, rippleDeleteClips, splitLook, splitText, swapClips, textCuts } from './clipEdit.ts';
import { insertLayers, stillClip, trimVideoInsert, videoTimelineEnd, visibleInserts, type VideoInsert } from './videoEdit.ts';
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

test('the last clip is trimmed out past the end of the timeline, which grows with it; a video stops at its own file', () => {
  const picture = stillClip('pic', file, 27.5, 2, 'image', 2.5);
  const longer = trimVideoInsert(picture, 'end', 34, [picture], Infinity);
  assert.equal(longer.length, 6.5);
  assert.equal(videoTimelineEnd([longer], 30), 34);
  const film = clip('film', 25, 5, { duration: 7 });
  assert.equal(trimVideoInsert(film, 'end', 40, [film], Infinity).length, 7);
  const next = clip('next', 32, 2);
  assert.equal(trimVideoInsert(picture, 'end', 40, [picture, next], Infinity).length, 4.5);
});

test('the Blade cuts on a whole frame, or exactly on the mark near it', () => {
  assert.deepEqual(bladeTime(10.013, null, 0.1, 25), { t: 10, on: null });
  assert.deepEqual(bladeTime(10.03, null, 0.1, 25), { t: 10.04, on: null });
  assert.deepEqual(bladeTime(10.03, [{ t: 10.077, name: 'playhead' }], 0.1, 25), { t: 10.077, on: 'playhead' });
  assert.deepEqual(bladeTime(10.03, [{ t: 10.3, name: 'playhead' }], 0.1, 25), { t: 10.04, on: null });
});

test('a text cut in two comes in once and goes once; one timed from its start is not cut', () => {
  const text = { id: 'a', text: 'Hi', start: 2, end: 6, animIn: 'fade', animOut: 'fade' } as never as Parameters<typeof splitText>[0];
  const [left, right] = splitText(text, 4, 'b')!;
  assert.deepEqual([left.id, left.start, left.end, left.animIn, left.animOut], ['a', 2, 4, 'fade', 'none']);
  assert.deepEqual([right.id, right.start, right.end, right.animIn, right.animOut], ['b', 4, 6, 'none', 'fade']);
  assert.equal(splitText(text, 2.1, 'b'), null);
  assert.equal(textCuts({ ...text, preset: 'x' }), false);
  assert.equal(splitText({ ...text, preset: 'x' }, 4, 'b'), null);
});

test('a look cut in two keeps its window where it was tracked', () => {
  const look = { id: 'l', start: 1, end: 5, look: 'grade', strength: 1, window: { points: [{ t: 0, x: 0.1, y: 0.1 }, { t: 3, x: 0.4, y: 0.1 }] } } as never as Parameters<typeof splitLook>[0];
  const [left, right] = splitLook(look, 3, 'm')!;
  assert.deepEqual([left.start, left.end, right.id, right.start, right.end], [1, 3, 'm', 3, 5]);
  assert.deepEqual(right.window!.points!.map((p) => p.t), [-2, 1]);
});

test('a clip swapped with its neighbour: the space they take, and the gap between them, stay', () => {
  const clips = [clip('a', 2, 4), clip('b', 7, 2, { dissolve: 0.5 }), clip('c', 9, 1), clip('x', 3, 1, { track: 3 })];
  assert.deepEqual(at(swapClips(clips, 'a', 1)!), { a: 5, b: 2, c: 9, x: 3 });
  assert.equal(swapClips(clips, 'a', 1)!.find((c) => c.id === 'b')!.dissolve, undefined);
  assert.deepEqual(at(swapClips(clips, 'c', -1)!), { a: 2, b: 8, c: 7, x: 3 });
  assert.equal(swapClips(clips, 'a', -1), null);
  assert.equal(swapClips(clips, 'x', 1), null);
});
