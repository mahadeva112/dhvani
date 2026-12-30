import assert from 'node:assert/strict';
import test from 'node:test';
import { fillSpot } from './clipFill.ts';
import { pictureEdl } from './editWorkspace.ts';
import { arrangeV1 } from './v1Arrange.ts';
import { changeOnV1, openGaps, ownStretches } from './v1Clips.ts';
import { updateVideoInserts, videoInsertClipKey } from './videoInsertAudio.ts';
import { dropPiece, liftMap, openMap, piecesOf, rippleMap, runGaps, runsOf } from './v1Runs.ts';
import { freeVideoTrack, insertAt, insertLayers, insertTrack, placeVideoInsert, visibleInserts, type VideoInsert } from './videoEdit.ts';

const file = (name: string) => new File(['x'], name, { type: 'video/mp4' });
const clip = (id: string, start: number, length: number, track = 1, more: Partial<VideoInsert> = {}): VideoInsert => ({ id, file: file(`${id}.mp4`), duration: 60, start, from: 0, length, track, ...more });
let made = 0;
const newId = () => `new${++made}`;
/** 30 s of video. */
const how = { source: 30, length: 30, link: true };
const at = (list: VideoInsert[] | null | undefined) => (list ?? []).map((c) => [c.id, c.start, c.length, insertTrack(c)]);

test('a clip on V1 lies under V2 and over the video, and goes with V1 when that is off', () => {
  const list = [clip('up', 0, 5, 2), clip('on', 0, 8)];
  assert.deepEqual(visibleInserts(list).map((c) => c.id), ['on', 'up']);
  assert.equal(insertAt(list, 1, 30)?.id, 'up');
  assert.equal(insertAt(list, 6, 30)?.id, 'on');
  assert.deepEqual(visibleInserts(list, { v1Off: true }).map((c) => c.id), ['up']);
  assert.deepEqual(insertLayers(list, 30).map((l) => l.track), [1, 2]);
  // One saved with no track is on V2, as ever.
  assert.equal(insertTrack({ ...clip('old', 0, 1), track: undefined }), 2);
});

test('it is put on V1 when asked, else goes up as before', () => {
  const on = clip('on', 0, 8);
  assert.equal(freeVideoTrack(clip('b', 2, 3), [on], 30, 1), 2);
  assert.equal(freeVideoTrack(clip('b', 9, 3), [on], 30, 1), 1);
  assert.equal(freeVideoTrack(clip('b', 9, 3), [on], 30), 2);
  assert.equal(placeVideoInsert(clip('b', 0, 3, 2), 9, [on], 30, 1)?.track, 1);
});

test("V1's empty stretches are what no clip on it fills", () => {
  const gaps = [{ start: 10, end: 16 }];
  assert.deepEqual(openGaps(gaps, [clip('up', 10, 6, 2)]), gaps);
  assert.deepEqual(openGaps(gaps, [clip('on', 10, 6)]), []);
  assert.deepEqual(openGaps(gaps, [clip('on', 12, 2)]), [{ start: 10, end: 12 }, { start: 14, end: 16 }]);
  assert.deepEqual(ownStretches([clip('on', 8, 6), clip('over', 2, 3)], [{ start: 0, end: 10 }, { start: 16, end: 30 }]), [{ start: 10, end: 14 }]);
});

test('Insert opens V1: the video is cut there, everything after goes along and the clip is in the room', () => {
  const job = { videoRuns: null, videoInserts: [clip('over', 20, 2, 2)], videoTexts: [{ id: 't', start: 12, end: 14 }] } as unknown as Parameters<typeof changeOnV1>[0];
  const fresh = clip('new', 10, 4);
  const out = changeOnV1(job, [...job.videoInserts!, fresh], 30, [], { linked: true }, { ...how, open: { at: 10, by: 4 } }, newId);
  assert.deepEqual(out.videoRuns, [{ at: 0, from: 0, to: 10 }, { at: 14, from: 10, to: 30 }]);
  assert.deepEqual(at(out.videoInserts), [['over', 24, 2, 2], ['new', 10, 4, 1]]);
  assert.deepEqual([out.videoTexts![0].start, out.videoTexts![0].end], [16, 18]);
});

test('Insert with Link off: what lies over V1 stays, the clips on V1 go on; one across the point is cut', () => {
  const job = { videoRuns: [{ at: 0, from: 0, to: 10 }, { at: 16, from: 10, to: 30 }], videoInserts: [clip('over', 20, 2, 2), clip('on', 10, 6)] } as unknown as Parameters<typeof changeOnV1>[0];
  const out = changeOnV1(job, [...job.videoInserts!, clip('new', 13, 2)], 36, [], { linked: true }, { source: 30, length: 36, link: false, open: { at: 13, by: 2 } }, () => 'half');
  assert.deepEqual(at(out.videoInserts).sort(), [['half', 15, 3, 1], ['new', 13, 2, 1], ['on', 10, 3, 1], ['over', 20, 2, 2]]);
  assert.deepEqual(out.videoRuns, [{ at: 0, from: 0, to: 10 }, { at: 18, from: 10, to: 30 }]);
});

test('ripple delete on V1 closes only what the clip filled by itself', () => {
  const job = { videoRuns: [{ at: 0, from: 0, to: 10 }, { at: 16, from: 10, to: 30 }], videoInserts: [clip('on', 10, 6), clip('later', 20, 2, 2)] } as unknown as Parameters<typeof changeOnV1>[0];
  const rest = job.videoInserts!.slice(1);
  const pieces = piecesOf(job.videoRuns!, null);
  const out = changeOnV1(job, rest, 36, [], { linked: true }, { source: 30, length: 36, link: true, close: ownStretches([job.videoInserts![0]], pieces) }, newId);
  assert.equal(out.videoRuns, null);
  assert.deepEqual(at(out.videoInserts), [['later', 14, 2, 2]]);
  // One over the video leaves the video as it is.
  assert.deepEqual(ownStretches([clip('over', 2, 3)], pieces), []);
});

test('with no video of its own on V1 the clips there make room for each other', () => {
  const job = { videoRuns: null, videoInserts: [clip('a', 0, 5), clip('b', 5, 5)] } as unknown as Parameters<typeof changeOnV1>[0];
  const none = { source: 0, length: 10, link: true };
  const into = changeOnV1(job, [...job.videoInserts!, clip('new', 5, 2)], 12, [], { linked: true }, { ...none, open: { at: 5, by: 2 } }, newId);
  assert.deepEqual(at(into.videoInserts), [['a', 0, 5, 1], ['b', 7, 5, 1], ['new', 5, 2, 1]]);
  const gone = changeOnV1(job, [job.videoInserts![1]], 10, [], { linked: true }, { ...none, close: [{ start: 0, end: 5 }] }, newId);
  assert.deepEqual(at(gone.videoInserts), [['b', 0, 5, 1]]);
});

test("V1 rearranged takes its clips along with Link off; a clip over a piece taken off stays", () => {
  const job = { videoRuns: [{ at: 0, from: 0, to: 10 }, { at: 16, from: 10, to: 30 }], videoInserts: [clip('on', 10, 6), clip('over', 2, 3), clip('up', 20, 2, 2)] } as unknown as Parameters<typeof arrangeV1>[0];
  const off = { source: 30, length: 36, link: false };
  assert.deepEqual(at(arrangeV1(job, openMap(5, 2), off).videoInserts), [['on', 12, 6, 1], ['over', 2, 3, 1], ['up', 20, 2, 2]]);
  assert.deepEqual(at(arrangeV1(job, liftMap(0, 10), off).videoInserts), at(job.videoInserts));
  assert.deepEqual(at(arrangeV1(job, rippleMap(0, 1), off).videoInserts)[0], ['on', 9, 6, 1]);
  // Link on: what is on V2 over the piece goes with it, a clip on V1 does not; closed up, it is where the piece was.
  const under = { ...job, videoInserts: [clip('over', 2, 3), clip('up', 3, 2, 2)] } as typeof job;
  assert.deepEqual(at(arrangeV1(under, liftMap(0, 10), { ...off, link: true }).videoInserts), [['over', 2, 3, 1]]);
  assert.deepEqual(at(arrangeV1({ ...job, videoInserts: [clip('over', 18, 3)] } as typeof job, rippleMap(16, 26), { ...off, link: true }).videoInserts), [['over', 16, 3, 1]]);
});

test('a dragged piece goes round a clip on V1 as round another piece', () => {
  const runs = [{ at: 0, from: 0, to: 10 }, { at: 16, from: 10, to: 20 }];
  const pieces = piecesOf(runs, null);
  const own = ownStretches([clip('on', 10, 6)], pieces);
  const drop = dropPiece([...pieces, ...own], 0, 10, 9);
  assert.equal(drop.cut, 16);
  const out = arrangeV1({ videoRuns: runs, videoInserts: [clip('on', 10, 6)] } as unknown as Parameters<typeof arrangeV1>[0], drop.map!, { source: 30, length: 26, link: false });
  assert.deepEqual(at(out.videoInserts), [['on', 0, 6, 1]]);
  assert.deepEqual(out.videoRuns, [{ at: 6, from: 0, to: 20 }]);
});

test('Fit to Fill fills a gap of V1 on V1, and only what is empty of it', () => {
  const gaps = runGaps(runsOf([{ at: 0, from: 0, to: 10 }, { at: 16, from: 10, to: 30 }], 30));
  assert.deepEqual(fillSpot([], null, 12, 36, { gaps }), { track: 1, start: 10, end: 16, clip: null });
  assert.deepEqual(fillSpot([clip('on', 10, 3)], null, 14, 36, { gaps }), { track: 1, start: 13, end: 16, clip: null });
  assert.equal(fillSpot([clip('on', 10, 3)], null, 5, 36, { gaps }), null);
});

test("V1's picture list has its clips in their place", () => {
  const text = pictureEdl('P', 'main.mp4', { start: 0, end: 30 }, [clip('on', 10, 6), clip('over', 2, 3, 1, { from: 4 })], 1, 25, [{ at: 0, from: 0, to: 10 }, { at: 16, from: 10, to: 24 }]);
  assert.deepEqual([...text.matchAll(/FROM CLIP NAME: (.*)/g)].map((m) => m[1].trim()), ['main.mp4', 'over.mp4', 'main.mp4', 'on.mp4', 'main.mp4']);
  assert.match(text, /002 {2}R0000002 {2}V {2}C {2}00:00:04:00 {2}00:00:07:00 {2}00:00:02:00 {2}00:00:05:00/);
  assert.match(text, /005 {2}R0000001 {2}V {2}C {2}00:00:10:00 {2}00:00:24:00 {2}00:00:16:00 {2}00:00:30:00/);
});

test('the sounds of clips on V1 share one track, gone with the last of them', () => {
  const rec = (id: string) => ({ id, name: `${id}.mp4`, duration: 60, blob: new Blob([]) }) as never;
  const a = clip('a', 0, 4);
  const b = clip('b', 4, 4);
  const one = updateVideoInserts({ videoInserts: [] }, [a], 30, [rec('a')]);
  const two = updateVideoInserts(one, [a, b], 30, [rec('b')]);
  assert.deepEqual(two.syncAudioTracks!.map((t) => t.name), ['V1 clips']);
  assert.equal(two.syncEdits![videoInsertClipKey('b')].audio!.track, 'video:a');
  // One that would sound at the same time has a track of its own, and so has one on V2.
  const three = updateVideoInserts(two, [a, b, clip('c', 2, 3), clip('d', 10, 3, 2)], 30, [rec('c'), rec('d')]);
  assert.deepEqual(three.syncAudioTracks!.map((t) => t.id), ['video:a', 'video:c', 'video:d']);
  const left = updateVideoInserts(two, [b], 30, []);
  assert.deepEqual(left.syncAudioTracks!.map((t) => t.id), ['video:a']);
  assert.equal(updateVideoInserts({ ...two, ...left }, [], 30, []).syncAudioTracks, null);
});
