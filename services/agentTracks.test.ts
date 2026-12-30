import test from 'node:test';
import assert from 'node:assert/strict';
import { changeTracks, fitAsked, layClips, overlapsOn, tracksState, type TrackOp, type TracksCtx } from './agentTracks.ts';
import type { SyncEditPart } from './syncEditModel.ts';

const RATE = 8000;
const file = (id: string, duration: number) => ({ id, name: `${id}.wav`, duration, sampleRate: RATE, channels: 1 });
const part = (id: string, start: number, from: number, to: number): SyncEditPart => ({ id, start, from, to, rate: 1, gainDb: 0, fadeIn: 0, fadeOut: 0, muted: false });
const dub = { parts: [part('l', 0, 0, 2)], locked: true };
const ctx = (over: Partial<TracksCtx> = {}): TracksCtx => ({
  edits: { 'cue-1': dub, 'audio:a': { audio: { file: 'f', track: 't1' }, parts: [part('p1', 10, 0, 5), part('p2', 20, 5, 30)], locked: true } },
  tracks: [{ id: 't1', name: 'Pickups', color: '#fff', gainDb: 0 }, { id: 't2', name: 'Music', color: '#fff', gainDb: -6 }],
  files: { f: file('f', 40) },
  ...over,
});
const clips = (c: TracksCtx, trackId: string) => tracksState(c, { trackId })[0].clips;
const after = (c: TracksCtx, ...ops: TrackOp[]) => ({ ...c, ...changeTracks(c, ops) });

test('the tracks are read with their clips, by id or name, and a stretch of them alone', () => {
  assert.deepEqual(tracksState(ctx()).map((t) => [t.name, t.total]), [['Pickups', 2], ['Music', 0]]);
  assert.deepEqual(clips(ctx(), 'pickups')[0], { clipId: 'p1', file: 'f.wav', start: 10, end: 15, fileFrom: 0, fileTo: 5 });
  assert.deepEqual(tracksState(ctx(), { trackId: 't1', from: 16 })[0].clips.map((c) => c.clipId), ['p2']);
  assert.throws(() => tracksState(ctx(), { trackId: 'x' }), /No sound track x/);
});

test('move, trim, split, set and remove change the clip alone; the dub is never touched', () => {
  const moved = after(ctx(), { op: 'move', clipId: 'p1', by: -2 }, { op: 'trim', clipId: 'p1', edge: 'end', at: 11 }, { op: 'set', clipId: 'p1', gainDb: 30, fadeIn: 9 });
  assert.deepEqual(clips(moved, 't1')[0], { clipId: 'p1', file: 'f.wav', start: 8, end: 11, fileFrom: 0, fileTo: 3, gainDb: 12, fadeIn: 1.5 });
  assert.equal(moved.edits['cue-1'], dub);
  assert.deepEqual(clips(after(ctx(), { op: 'split', clipId: 'p2', at: 25 }), 't1').map((c) => [c.start, c.end, c.fileFrom]), [[10, 15, 0], [20, 25, 5], [25, 45, 10]]);
  // The file's own start and end hold a trim.
  assert.equal(clips(after(ctx(), { op: 'trim', clipId: 'p2', edge: 'end', at: 999 }), 't1')[1].fileTo, 40);
  const gone = after(ctx(), { op: 'remove', clipId: 'p1' }, { op: 'remove', clipId: 'p2' });
  assert.deepEqual(Object.keys(gone.edits), ['cue-1']);
});

test('a clip goes onto another track alone, a track is renamed, and taken away with its clips', () => {
  const next = after(ctx(), { op: 'move', clipId: 'p1', trackId: 'Music' }, { op: 'renameTrack', trackId: 't2', name: ' Lines ' });
  assert.deepEqual(clips(next, 'Lines').map((c) => [c.clipId, c.start]), [['p1', 10]]);
  assert.deepEqual(clips(next, 't1').map((c) => c.clipId), ['p2']);
  const without = after(ctx(), { op: 'removeTrack', trackId: 't1' });
  assert.deepEqual([Object.keys(without.edits), without.tracks.map((t) => t.id)], [['cue-1'], ['t2']]);
});

test('one change that cannot be done stops all of them, and locked or followed tracks are left alone', () => {
  assert.throws(() => changeTracks(ctx(), [{ op: 'move', clipId: 'p1', to: 3 }, { op: 'remove', clipId: 'nope' }]), /Change 2 of 2: No clip nope.*Nothing was changed/);
  assert.throws(() => changeTracks(ctx(), [{ op: 'move', clipId: 'p1', by: -11 }]), /before 0:00/);
  assert.throws(() => changeTracks(ctx({ locked: ['t1'] }), [{ op: 'remove', clipId: 'p1' }]), /locked/);
  assert.throws(() => changeTracks(ctx({ locked: ['t2'] }), [{ op: 'move', clipId: 'p1', trackId: 't2' }]), /locked/);
  const own = ctx();
  own.tracks = own.tracks.map((t) => (t.id === 't1' ? { ...t, videoInsertId: 'v' } : t));
  assert.throws(() => changeTracks(own, [{ op: 'remove', clipId: 'p1' }]), /dhvani_app_clips/);
});

test('a long file splits at its pauses into a clip for each stretch of sound, each where it was', () => {
  const samples = new Float32Array(40 * RATE);
  for (const [a, b] of [[6, 9], [15, 18], [25, 28]]) for (let i = a * RATE; i < b * RATE; i++) samples[i] = 0.3 * Math.sin((2 * Math.PI * 220 * i) / RATE);
  const c = ctx({ samplesOf: () => ({ samples, sampleRate: RATE }) });
  const pieces = clips(after(c, { op: 'splitAtPauses', clipId: 'p2' }), 't1').slice(1);
  assert.equal(pieces.length, 3);
  // p2 plays the file from 5 s at 20 s, so a time in the file is 15 s later on the timeline.
  assert.ok(pieces.every((p, n) => Math.abs(p.start - p.fileFrom - 15) < 0.002 && p.fileFrom <= [6, 15, 25][n] && p.fileTo >= [9, 18, 28][n] && p.end - p.start < 4));
  assert.throws(() => changeTracks(c, [{ op: 'splitAtPauses', clipId: 'p1' }]), /no pause/);
  assert.throws(() => changeTracks(ctx(), [{ op: 'splitAtPauses', clipId: 'p2' }]), /still loading/);
});

test('many files go on one track, each its own clip, and clips over each other are told', () => {
  const laid = layClips(ctx(), { trackName: 'Pickups' }, [{ file: file('x', 3), start: 50 }, { file: file('y', 9), start: 52, from: 1, length: 2 }]);
  assert.equal(laid.track.id, 't1');
  assert.equal(laid.tracks.length, 2);
  const c = { ...ctx(), edits: laid.edits, files: { f: file('f', 40), x: file('x', 3), y: file('y', 9) } };
  assert.deepEqual(clips(c, 't1').slice(-2).map((k) => [k.file, k.start, k.end]), [['x.wav', 50, 53], ['y.wav', 52, 54]]);
  assert.deepEqual(overlapsOn(c, ['t1']).map((o) => [o.from, o.seconds]), [[52, 1]]);
  const fresh = layClips(ctx(), { trackName: 'Effects' }, [{ file: file('x', 3), start: 0 }]);
  assert.deepEqual([fresh.tracks.length, fresh.track.name], [3, 'Effects']);
  assert.throws(() => layClips(ctx(), {}, [{ file: file('x', 3), start: 0, from: 5 }]), /outside the file/);
});

test('a song fitted to a length becomes parts of the same clip, from its beginning', () => {
  const op = { op: 'fitMusic', clipId: 'p2', until: 22 } as Extract<TrackOp, { op: 'fitMusic' }>;
  assert.deepEqual(fitAsked(ctx(), op), { file: 'f', range: { from: 0, to: 40 }, seconds: 12, take: 0 });
  assert.throws(() => fitAsked(ctx(), { ...op, until: undefined }), /seconds/);
  assert.throws(() => changeTracks(ctx(), [op]), /could not be made/);
  const fit = { pieces: [{ from: 0, to: 6.05, cross: 0 }, { from: 33.95, to: 40, cross: 0.1 }], seconds: 12, alike: 1, loose: false };
  const made = after(ctx(), { ...op, fit });
  const parts = made.edits['audio:a'].parts;
  assert.deepEqual(parts.map((q) => [q.start, q.from, q.to, q.fadeIn, q.fadeOut]), [[10, 0, 6.05, 0, 0.1], [15.95, 33.95, 40, 0.1, 0]]);
  assert.equal(made.edits['cue-1'], dub);
});
