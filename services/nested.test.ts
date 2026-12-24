import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contentSpan, fieldsFor, flattenNests, nestAgain, nestKey, nestPicked, oldNests, openNested, outerOf, shiftFields, soundsOf, takeApart, type NestMade } from './nested.ts';
import { switchTimeline } from './timelines.ts';
import { videoInsertClipKey } from './videoInsertAudio.ts';
import type { VideoInsert } from './videoEdit.ts';
import type { BatchJob } from '../types';

const file = (name: string, size = 9) => ({ name, size }) as File;
const clip = (id: string, start: number, length: number, track = 3, more: Partial<VideoInsert> = {}): VideoInsert => ({ id, file: file(`${id}.mp4`), start, duration: 30, length, from: 1, track, ...more });
const sound = (id: string, start: number, length: number, gainDb = 0) => ({ audio: { file: id, track: `video:${id}` }, parts: [{ id: `${videoInsertClipKey(id)}#0`, start, from: 1, to: 1 + length, rate: 1, fadeIn: 0, fadeOut: 0, muted: false, gainDb }], locked: true });
const track = (id: string) => ({ id: `video:${id}`, name: id, color: '#fff', gainDb: -3, place: 'top' as const, videoInsertId: id });
const text = (id: string, start: number, end: number) => ({ id, text: id, start, end }) as never;
const base = () =>
  ({
    videoInserts: [clip('a', 10, 3), clip('b', 13, 4, 4), clip('z', 30, 2, 2)],
    videoTexts: [text('t', 11, 16), text('u', 40, 42)],
    syncEdits: { line1: { parts: [] }, [videoInsertClipKey('a')]: sound('a', 10, 3, -6), [videoInsertClipKey('b')]: sound('b', 13, 4) },
    syncAudioTracks: [track('a'), track('b')],
    syncAudioFiles: [{ id: 'a', name: 'a', duration: 30 }, { id: 'b', name: 'b', duration: 30 }],
  }) as unknown as BatchJob;
const apply = (job: BatchJob, patch: Partial<BatchJob> | null) => ({ ...job, ...patch });
const madeOf = (job: BatchJob, held = job.videoTimelines!.list.find((t) => t.held)!.held!): NestMade => ({ file: file('intro.webm'), ...contentSpan(held)!, key: nestKey(held), sound: { id: 's', name: 'Intro', duration: 7 } as never });
const nested = () => {
  const job = base();
  const picked = new Set(['a', 'b']);
  const fields = fieldsFor(job, picked, new Set(['t']))!;
  return apply(job, nestPicked(job, 'Dub', 60, { id: 'n', name: 'Intro', clipId: 'c', clipIds: picked, textIds: new Set(['t']), made: { file: file('intro.webm'), ...contentSpan(fields)!, key: nestKey(fields), sound: { id: 's', name: 'Intro', duration: 7 } as never } }));
};

test('the picked things become one clip in their place, their sound one sound', () => {
  const job = nested();
  assert.deepEqual(job.videoInserts!.map((c) => [c.id, c.start, c.length, c.track]), [['z', 30, 2, 2], ['c', 10, 7, 3]]);
  assert.deepEqual(job.videoTexts!.map((t) => t.id), ['u']);
  assert.deepEqual(Object.keys(job.syncEdits!).sort(), ['line1', videoInsertClipKey('c')].sort());
  assert.deepEqual(job.syncAudioTracks!.map((t) => t.id), ['video:c']);
  const slot = job.videoTimelines!.list[1];
  assert.deepEqual([slot.name, slot.nest, slot.held!.videoTracks!.v1Off], ['Intro', true, true]);
  assert.deepEqual(slot.held!.videoInserts!.map((c) => [c.id, c.track]), [['a', 2], ['b', 3]]);
  assert.equal(oldNests(job).length, 0);
});

test('opened, it lies where its clip is, over the same dub; back, nothing has changed', () => {
  const moved = nested();
  moved.videoInserts = moved.videoInserts!.map((c) => (c.id === 'c' ? { ...c, start: 50, from: 2, length: 4 } : c));
  const open = apply(moved, openNested(moved, 'Dub', 'c'));
  assert.equal(open.videoTimelines!.current, 'n');
  assert.deepEqual(open.videoInserts!.map((c) => [c.id, c.start]), [['a', 48], ['b', 51]]);
  assert.equal(open.syncEdits![videoInsertClipKey('a')].parts[0].start, 48);
  assert.ok('line1' in open.syncEdits!, 'the dub is there');
  assert.equal(outerOf(open)!.id, 'main');
  const back = apply(open, switchTimeline(open, 'Dub', outerOf(open)!.id));
  assert.deepEqual(back.videoInserts!.map((c) => c.id), ['z', 'c']);
  assert.equal(oldNests(back).length, 0, 'moving all of it is no change');
});

test('changed inside, its clip is out of date until it is made again, and keeps how loud it was', () => {
  const job = nested();
  const open = apply(job, openNested(job, 'Dub', 'c'));
  open.videoInserts = open.videoInserts!.map((c) => (c.id === 'b' ? { ...c, length: 6 } : c));
  const back = apply(open, switchTimeline(open, 'Dub', 'main'));
  back.syncEdits = { ...back.syncEdits, [videoInsertClipKey('c')]: { ...back.syncEdits![videoInsertClipKey('c')], parts: back.syncEdits![videoInsertClipKey('c')].parts.map((p) => ({ ...p, muted: true, gainDb: -9 })) } };
  assert.equal(oldNests(back)[0].clip.id, 'c');
  const again = apply(back, nestAgain(back, 'c', 'c2', 60, { ...madeOf(back, back.videoTimelines!.list[1].held!), sound: { id: 's', name: 'Intro', duration: 9 } as never }));
  const now = again.videoInserts!.find((c) => c.id === 'c2')!;
  assert.deepEqual([now.start, now.length], [10, 9], 'it played all of it, and still does');
  assert.equal(oldNests(again).length, 0);
  const part = again.syncEdits![videoInsertClipKey('c2')].parts[0];
  assert.deepEqual([part.muted, part.gainDb], [true, -9]);
  assert.equal(again.syncEdits![videoInsertClipKey('c')], undefined);
});

test('taken apart, everything is back, trimmed as the clip was', () => {
  const job = nested();
  const whole = apply(job, takeApart(job, 'c', 60, () => 'x'));
  assert.deepEqual(whole.videoInserts!.map((c) => [c.id, c.start, c.length, c.track]), [['z', 30, 2, 2], ['a', 10, 3, 3], ['b', 13, 4, 4]]);
  assert.deepEqual(whole.videoTexts!.map((t) => [t.id, t.start, t.end]), [['u', 40, 42], ['t', 11, 16]]);
  assert.equal(whole.syncEdits![videoInsertClipKey('a')].parts[0].gainDb, -6);
  assert.deepEqual(whole.syncAudioTracks!.map((t) => t.id), ['video:a', 'video:b']);
  assert.equal(whole.videoTimelines!.list.length, 1);
  const cut = nested();
  cut.videoInserts = cut.videoInserts!.map((c) => (c.id === 'c' ? { ...c, start: 20, from: 1, length: 4 } : c));
  const part = apply(cut, takeApart(cut, 'c', 60, () => 'x'));
  assert.deepEqual(part.videoInserts!.slice(1).map((c) => [c.id, c.start, c.length, c.from]), [['a', 20, 2, 2], ['b', 22, 2, 1]]);
  assert.deepEqual([part.syncEdits![videoInsertClipKey('a')].parts[0].start, part.syncEdits![videoInsertClipKey('a')].parts[0].from], [20, 2]);
});

test('played twice, taking one apart leaves the other', () => {
  const job = nested();
  job.videoInserts = [...job.videoInserts!, { ...job.videoInserts!.find((c) => c.id === 'c')!, id: 'd', start: 45 }];
  let n = 0;
  const out = apply(job, takeApart(job, 'd', 60, () => `new${++n}`));
  assert.equal(out.videoTimelines!.list.length, 2);
  assert.ok(out.videoInserts!.some((c) => c.id === 'c'));
  assert.equal(new Set(out.videoInserts!.map((c) => c.id)).size, out.videoInserts!.length);
});

test('for Resolve it is what is inside, a nest in a nest too', () => {
  const job = nested();
  const flat = flattenNests(job);
  assert.deepEqual(flat.inserts.map((c) => [c.id, c.start]), [['z', 30], ['c:a', 10], ['c:b', 13]]);
  assert.deepEqual(flat.texts.map((t) => t.id), ['u', 'c:t']);
  assert.deepEqual(flat.changed, []);
  assert.deepEqual(Object.keys(flat.edits).sort(), ['line1', videoInsertClipKey('c:a'), videoInsertClipKey('c:b')].sort());
  assert.deepEqual([flat.edits[videoInsertClipKey('c:a')].parts[0].gainDb, flat.tracks.map((t) => t.id)], [-6, ['video:c', 'video:a', 'video:b']]);
  assert.deepEqual(flattenNests({ ...job, videoInserts: job.videoInserts!.map((c) => ({ ...c, opacity: 0.5 })) }).changed, ['intro.webm']);
});

test('its sounds, for mixing into one', () => {
  const held = nested().videoTimelines!.list[1].held!;
  const files = { a: { id: 'a', name: 'a', duration: 30 }, b: { id: 'b', name: 'b', duration: 30 } } as never;
  const list = soundsOf(held, files, 10, 17);
  assert.deepEqual(list.map((s) => [s.file, s.at, s.from, s.seconds, Math.round(20 * Math.log10(s.gain))]), [['a', 0, 1, 3, -9], ['b', 3, 1, 4, -3]]);
  assert.equal(nestKey(shiftFields(held, 5)), nestKey(held));
});
