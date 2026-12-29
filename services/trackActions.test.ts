import test from 'node:test';
import assert from 'node:assert/strict';
import { clipCount, copyName, duplicateTrack, emptyTracks, pickTracks, withoutTracks } from './trackActions.ts';
import { trackLane, type AudioTrack, type SyncEditPart, type SyncEdits } from './syncEditModel.ts';

const part = (id: string, start: number): SyncEditPart => ({ id, start, from: 0, to: 1, rate: 1, gainDb: 0, fadeIn: 0, fadeOut: 0, muted: false });
const track = (id: string, name: string, more: Partial<AudioTrack> = {}): AudioTrack => ({ id, name, color: '#34d399', gainDb: -3, ...more });
const tracks = [track('m', 'Music'), track('e', 'Empty'), track('p', 'Pickups', { place: 'top', videoInsertId: 'v1' })];
const edits: SyncEdits = {
  line1: { parts: [part('line1#0', 0)], locked: true },
  'audio:a': { audio: { file: 'f', track: 'm' }, parts: [part('a1', 0), part('a2', 2)], locked: true },
  'audio:b': { audio: { file: 'f', track: 'p' }, parts: [part('b1', 5)], locked: true },
};

test('clips are counted as the heads count them, the dub left out', () => {
  assert.equal(clipCount(edits, ['m']), 2);
  assert.equal(clipCount(edits, ['m', 'p']), 3);
  assert.equal(clipCount(edits, ['e']), 0);
});

test('empty tracks are those with no clip, never a locked one', () => {
  assert.deepEqual(emptyTracks(tracks, edits).map((t) => t.id), ['e']);
  assert.deepEqual(emptyTracks(tracks, edits, new Set([trackLane('e')])), []);
});

test('a deleted track takes its clips and nothing of the dub', () => {
  const next = withoutTracks(tracks, edits, ['m', 'e']);
  assert.deepEqual(next.tracks.map((t) => t.id), ['p']);
  assert.deepEqual(Object.keys(next.edits), ['line1', 'audio:b']);
  assert.equal(Object.keys(edits).length, 3);
});

test('a copy sits under its track with clips of its own', () => {
  let n = 0;
  const made = duplicateTrack(tracks, edits, 'm', { track: 'm2', clip: () => `c${n++}`, part: (key) => `${key}#${n++}` })!;
  assert.deepEqual(made.tracks.map((t) => t.name), ['Music', 'Music copy', 'Empty', 'Pickups']);
  const copied = Object.entries(made.edits).filter(([, e]) => e.audio?.track === 'm2');
  assert.equal(copied.length, 1);
  assert.deepEqual(copied[0][1].parts.map((p) => p.start), [0, 2]);
  const ids = Object.values(made.edits).flatMap((e) => e.parts.map((p) => p.id));
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(clipCount(made.edits, ['m']), 2);
});

test("the copy of a video clip's sound no longer follows the clip, and keeps its place", () => {
  const made = duplicateTrack(tracks, edits, 'p', { track: 'p2', clip: () => 'x', part: () => 'y' })!;
  assert.equal(made.copy.videoInsertId, undefined);
  assert.equal(made.copy.place, 'top');
  assert.equal(duplicateTrack(tracks, edits, 'gone', { track: 'z', clip: () => 'x', part: () => 'y' }), null);
});

test('copies are numbered', () => {
  assert.equal(copyName('Music', [track('1', 'Music')]), 'Music copy');
  assert.equal(copyName('Music copy', [track('1', 'Music'), track('2', 'Music copy')]), 'Music copy 2');
});

test('a click picks one, Ctrl adds or lets go, Shift picks up to it', () => {
  const order = ['a', 'b', 'c', 'd'];
  assert.deepEqual(pickTracks(order, ['a', 'b'], 'a', 'c', 'one'), ['c']);
  assert.deepEqual(pickTracks(order, ['a'], 'a', 'c', 'add'), ['a', 'c']);
  assert.deepEqual(pickTracks(order, ['a', 'c'], 'a', 'a', 'add'), ['c']);
  assert.deepEqual(pickTracks(order, ['d'], 'd', 'b', 'range'), ['b', 'c', 'd']);
  assert.deepEqual(pickTracks(order, ['dub'], null, 'b', 'range'), ['b']);
});
