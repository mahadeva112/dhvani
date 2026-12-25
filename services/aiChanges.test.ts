import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changesBetween, changeState, putBack, pictureBefore, withChanges, same } from './aiChanges.ts';

const RATE = 48000;
const line = (key: string, start: number, seconds = 2) =>
  ({ key, bankStart: 0, length: seconds * RATE, lead: 0, speech: seconds * RATE, gain: 1, startSample: start * RATE, hash: key, cuts: [], crossfade: 0, dropped: 0 }) as any;
const seg = (id: string, text: string, start = 0) => ({ id, startTime: start, endTime: start + 2, duration: 2, textTarget: text }) as any;
const project = (over: object = {}) =>
  ({
    segments: [seg('a', 'one', 0), seg('b', 'two', 5)],
    syncEpoch: 'e1',
    syncBank: { bankId: 'k', sampleRate: RATE, lines: [line('u1', 0), line('u2', 5)] },
    syncBaseReport: { units: [{ key: 'u1', cueIds: ['a'], text: 'one' }, { key: 'u2', cueIds: ['b'], text: 'two' }], summary: {} },
    syncEdits: null,
    syncTakes: null,
    ...over,
  }) as any;
const part = (id: string, start: number, to = 2) => ({ id, start, from: 0, to, rate: 1, gainDb: 0, fadeIn: 0, fadeOut: 0, muted: false });
const text = (id: string, words: string, start = 1) => ({ id, text: words, sub: '', title: 'none', start, end: start + 2, x: 0.5, y: 0.5, size: 5 });

test('Each text is a change of its own, and one alone goes back', () => {
  const was = project();
  const now = project({ videoTexts: [text('t1', 'Inner peace'), text('t2', 'Volcanoes', 6)] });
  const changes = changesBetween(was, now);
  assert.deepEqual(changes.map((c) => [c.title, c.what, c.at]), [['Text “Inner peace”', 'Added', 1], ['Text “Volcanoes”', 'Added', 6]]);
  const { updates, dub } = putBack(now, [changes[0]]);
  assert.deepEqual((updates.videoTexts as any[]).map((t) => t.id), ['t2']);
  assert.equal(dub, false);
  assert.equal(changeState({ ...now, ...updates }, changes[0]), 'back');
  assert.equal(changeState({ ...now, ...updates }, changes[1]), 'on');
  // And done again.
  const again = putBack({ ...now, ...updates } as any, [changes[0]], 'after');
  assert.deepEqual((again.updates.videoTexts as any[]).map((t) => t.id), ['t1', 't2']);
});

test('A moved line says how far, keeps where it was, and goes back without the others', () => {
  const was = project();
  const now = project({ syncEdits: { u1: { parts: [part('u1', 0.9)], locked: false }, u2: { parts: [part('u2', 4)], locked: false } } });
  const changes = changesBetween(was, now);
  assert.deepEqual(changes.map((c) => [c.title, c.what]), [['Line 1', 'Moved 0.9 s later'], ['Line 2', 'Moved 1.0 s earlier']]);
  assert.deepEqual(changes[1].was, { start: 5, end: 7 });
  const { updates, dub } = putBack(now, [changes[1]]);
  assert.equal(dub, true);
  assert.deepEqual(Object.keys(updates.syncEdits as object), ['u1']);
});

test('A thing the user changed since is left alone', () => {
  const now = project({ videoTexts: [text('t1', 'One')] });
  const [change] = changesBetween(project(), now);
  const mine = { ...now, videoTexts: [{ ...text('t1', 'One'), start: 3 }] };
  assert.equal(changeState(mine, change), 'touched');
  const { updates, done, kept } = putBack(mine, [change]);
  assert.deepEqual([Object.keys(updates), done.length, kept.length], [[], 0, 1]);
});

test('Changed twice reads as once, from the first to the last; back as it was reads as nothing', () => {
  const a = project({ videoTexts: [text('t1', 'One', 1)] });
  const b = project({ videoTexts: [text('t1', 'One', 2)] });
  const c = project({ videoTexts: [text('t1', 'One', 4)] });
  const joined = withChanges(withChanges([], changesBetween(a, b)), changesBetween(b, c));
  assert.equal(joined.length, 1);
  assert.equal(joined[0].what, 'Moved 3.0 s later');
  assert.deepEqual((putBack(c, joined).updates.videoTexts as any[])[0].start, 1);
  assert.equal(withChanges(joined, changesBetween(c, a)).length, 0);
  // The user moved it in between: going back goes to where the user had it.
  const user = project({ videoTexts: [text('t1', 'One', 9)] });
  const after = withChanges(withChanges([], changesBetween(a, b)), changesBetween(user, c));
  assert.equal((putBack(c, after).updates.videoTexts as any[])[0].start, 9);
});

test('A cut of V1 goes back with everything it moved', () => {
  const was = project({ videoTexts: [text('t1', 'One', 6)], videoTrim: null });
  const now = project({ videoTexts: [text('t1', 'One', 4)], videoTrim: { start: 0, end: 20 } });
  const changes = changesBetween(was, now, { label: 'Claude: cut V1' });
  assert.equal(changes.length, 1);
  assert.equal(changes[0].title, 'Cut V1');
  const { updates } = putBack(now, changes);
  assert.equal(updates.videoTrim, null);
  assert.equal((updates.videoTexts as any[])[0].start, 6);
});

test('Another Sync is one change, not gone back to from here', () => {
  const changes = changesBetween(project(), project({ syncEpoch: 'e2', videoTexts: [text('t', 'x')] }));
  assert.deepEqual(changes.map((c) => [c.title, c.historyOnly]), [['The dub', true]]);
  assert.equal(putBack(project({ syncEpoch: 'e2' }), changes).done.length, 0);
});

test('New words with a new take are one change; a whole new script is not a hundred', () => {
  const now = project({
    segments: [seg('a', 'one more', 0), seg('b', 'two', 5)],
    syncTakes: { u1: { active: 'n', takes: [] } },
  });
  const [only, ...rest] = changesBetween(project(), now);
  assert.equal(rest.length, 0);
  assert.equal(only.what, 'New take, new words');
  assert.equal((putBack(now, [only]).updates.segments as any[])[0].textTarget, 'one');
  const many = (words: string) => Array.from({ length: 30 }, (_, i) => seg(`s${i}`, `${words} ${i}`, i));
  const script = changesBetween(project({ segments: many('a'), syncBank: null, syncBaseReport: null, syncEpoch: null }), project({ segments: many('b'), syncBank: null, syncBaseReport: null, syncEpoch: null }));
  assert.deepEqual(script.map((c) => [c.title, c.what]), [['30 lines', 'New words']]);
});

test('Captions go with the line that says them; edited since, they are left', () => {
  const cues = (start: number, words = 'one') => ({ 'target:synced': { basis: 'b', cues: [{ start, end: start + 1, text: words }, { start: 8, end: 9, text: 'two' }] } });
  const was = project({ subtitleEdits: cues(0) });
  const now = project({ syncEdits: { u1: { parts: [part('u1', 0.5)], locked: false } }, subtitleEdits: cues(0.5) });
  const changes = changesBetween(was, now);
  assert.equal(changes.length, 1);
  assert.equal((putBack(now, changes).updates.subtitleEdits as any)['target:synced'].cues[0].start, 0);
  const edited = { ...now, subtitleEdits: cues(0.5, 'mine') };
  const { updates, done } = putBack(edited, changes);
  assert.equal(done.length, 1);
  assert.equal('subtitleEdits' in updates, false);
});

test('Music goes back with its track, and a setting of the whole video has no place', () => {
  const music = { audio: { file: 'f', track: 'm' }, parts: [part('m:1', 0, 30)], locked: true };
  const now = project({ syncEdits: { 'clip:m': music }, syncAudioTracks: [{ id: 'm', name: 'Music', color: '#fff', gainDb: 0 }], captionStyle: { size: 9 } });
  const changes = changesBetween(project(), now);
  assert.deepEqual(changes.map((c) => [c.title, c.what, c.at]), [['Music', 'Added', 0], ['Caption style', 'Changed', null]]);
  const { updates } = putBack(now, [changes[0]]);
  assert.equal(updates.syncEdits, null);
  assert.equal(updates.syncAudioTracks, null);
  assert.deepEqual(pictureBefore(now, changes), { captionStyle: null });
});

test('Files are told apart by name and size', () => {
  const file = (name: string) => new File(['x'], name);
  assert.equal(same({ f: file('a') }, { f: file('b') }), false);
  assert.equal(same({ f: file('a') }, { f: file('a') }), true);
});
