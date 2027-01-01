import assert from 'node:assert/strict';
import test from 'node:test';
import { flipView, isTrackShown, onlyTracks, renumberedView, shownTracks, withoutSight, withSight, type TrackView, type ViewTrack } from './trackView.ts';

const TRACKS: ViewTrack[] = [
  { key: 'st', kind: 'captions' }, { key: 't1', kind: 'text', off: true }, { key: 'v2', kind: 'video' }, { key: 'v1', kind: 'video' },
  { key: 'src', kind: 'audio' }, { key: 'dub', kind: 'audio' }, { key: 'pad', kind: 'audio' },
];
const keys = (view: TrackView, tracks = TRACKS) => shownTracks(view, tracks).map((t) => t.key);

test('every track, or one kind with its empty one', () => {
  assert.deepEqual(keys('all'), ['st', 'v2', 'v1', 'src', 'dub', 'pad']);
  assert.deepEqual(keys('text'), ['t1']);
  assert.deepEqual(keys('audio'), ['src', 'dub', 'pad']);
});

test('only the picked tracks, of any kind, and back to what was there', () => {
  const only = flipView('all', TRACKS, ['dub', 'pad'])!;
  assert.deepEqual(keys(only), ['dub', 'pad']);
  assert.equal(flipView(only, TRACKS, ['dub']), 'all');
  const fromKind = flipView('audio', TRACKS, ['dub'])!;
  assert.deepEqual(keys(fromKind), ['dub']);
  assert.equal(flipView(fromKind, TRACKS, []), 'audio');
});

test('nothing picked: one kind opens to every track, and every track stays', () => {
  assert.equal(flipView('captions', TRACKS, []), 'all');
  assert.equal(flipView('all', TRACKS, []), null);
  // Names that are no track change nothing.
  assert.equal(onlyTracks('all', TRACKS, ['gone']), 'all');
});

test('a track put out of sight leaves the others, and the last one stays', () => {
  const less = withoutSight('all', TRACKS, ['pad'])!;
  assert.deepEqual(keys(less), ['st', 'v2', 'v1', 'src', 'dub']);
  assert.deepEqual(keys(withoutSight(less, TRACKS, ['st'])!), ['v2', 'v1', 'src', 'dub']);
  assert.deepEqual(keys(withoutSight('audio', TRACKS, ['src'])!), ['dub', 'pad']);
  assert.equal(withoutSight('captions', TRACKS, ['st']), null);
});

test('a track made later is in sight; an empty one only when asked for by name', () => {
  const only = onlyTracks('all', TRACKS, ['dub']);
  const more: ViewTrack[] = [...TRACKS, { key: 'new', kind: 'audio' }];
  assert.deepEqual(keys(only, more), ['dub', 'new']);
  assert.equal(isTrackShown(onlyTracks('text', TRACKS, ['t1']), TRACKS[1]), true);
  // An empty text track that was off comes with its first text, whatever was hidden before.
  const withText = TRACKS.map((t) => (t.key === 't1' ? { key: 't1', kind: 'text' as const } : t));
  assert.deepEqual(keys(withoutSight('all', TRACKS, ['pad'])!, withText), ['st', 't1', 'v2', 'v1', 'src', 'dub']);
  assert.deepEqual(keys(only, withText), ['t1', 'dub']);
  // Hidden by name, it stays hidden.
  assert.ok(!keys(withoutSight('all', withText, ['t1'])!, withText).includes('t1'));
  // Shift + H keeps the way back however often the choice is narrowed.
  const narrowed = onlyTracks(onlyTracks('all', TRACKS, ['dub', 'pad']), TRACKS, ['pad']);
  assert.deepEqual(keys(narrowed), ['pad']);
  assert.equal(flipView(narrowed, TRACKS, []), 'all');
});

test('a track something was just put on comes into sight, the others stay as they were', () => {
  const some = withSight('captions', TRACKS, ['pad']);
  assert.deepEqual(keys(some), ['st', 'pad']);
  assert.equal(flipView(some, TRACKS, []), 'captions');
  assert.deepEqual(keys(withSight(withoutSight('all', TRACKS, ['pad', 'src'])!, TRACKS, ['pad'])), ['st', 'v2', 'v1', 'dub', 'pad'].sort((a, b) => TRACKS.findIndex((x) => x.key === a) - TRACKS.findIndex((x) => x.key === b)));
  assert.equal(withSight('audio', TRACKS, ['pad']), 'audio');
  assert.equal(withSight('all', TRACKS, ['pad']), 'all');
});

test('video tracks that get new numbers stay hidden or shown', () => {
  const v = (n: number): ViewTrack => ({ key: `x:video-track-${n}`, kind: 'video' });
  const only = onlyTracks('all', [v(3), v(2)], [v(2).key]);
  // A track put in at 3: the old V3, now V4, stays hidden and the new one is seen.
  assert.deepEqual(keys(renumberedView(only, (n) => (n >= 3 ? n + 1 : n)), [v(4), v(3), v(2)]), [v(3).key, v(2).key]);
  assert.deepEqual(keys(renumberedView(only, (n) => (n === 3 ? null : n)), [v(2)]), [v(2).key]);
  assert.equal(renumberedView('video', () => 9), 'video');
});
