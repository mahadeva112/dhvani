import assert from 'node:assert/strict';
import test from 'node:test';
import { arrangeV1, heldOnSource, mapTrim, placeOnRuns } from './v1Arrange.ts';
import { partsOf, spokenSpan } from './syncEditModel.ts';
import { insertMap, liftMap, rippleMap, runsOf } from './v1Runs.ts';

const rate = 1000;
const line = (key: string, start: number, length: number) => ({ key, speaker: '', bankStart: 0, length: length * rate, startSample: start * rate, lead: 0, speech: length, gain: 1, hash: key, cuts: [], crossfade: 0, dropped: 0, locked: false });
const unit = (key: string, from: number, to: number, placed = from, length = to - from) => ({ key, index: 0, cueIds: [key], text: key, sourceText: key, srcStart: from, srcEnd: to, placedStart: placed, placedEnd: placed + length, offset: placed - from, overrun: 0, inSync: true, silent: false, late: false, joinAfter: null, tightJoin: false });
const base = (units: unknown[]) => ({ units, tolerance: 0.3, duration: 30, join: { maxLateStart: 0.5, flagJoin: 0.05 }, summary: {} }) as never;
/** Three pieces, 0–10, 10–20, 20–30, a line in each; line b runs 0.4 s past its cut. */
const project = (more = {}) =>
  ({
    syncBank: { bankId: 'b', sampleRate: rate, float: false, speakerGains: {}, lines: [line('a', 1, 6), line('b', 11, 9.4), line('c', 21, 5)] },
    syncBaseReport: base([unit('a', 1, 7), unit('b', 11, 19.5, 11, 9.4), unit('c', 21, 26)]),
    syncEdits: null,
    ...more,
  }) as never;
const all = { source: 30, length: 30, link: true };
const starts = (out: any) => Object.fromEntries(out.syncBank.lines.map((l: any) => [l.key, spokenSpan(l, partsOf(out.syncEdits, l, rate))?.start ?? null]));

test('a piece moved takes its line, whole, though it runs past the cut, and stays in sync', () => {
  const out = arrangeV1(project(), insertMap(10, 20, 0), all) as any;
  assert.deepEqual(starts(out), { a: 11, b: 1, c: 21 });
  assert.equal(out.syncEdits, null, 'no line reads as edited by hand');
  assert.deepEqual(out.syncReport.units.map((u: any) => [u.key, u.srcStart, u.offset, u.inSync]), [['b', 1, 0, true], ['a', 11, 0, true], ['c', 21, 0, true]]);
  assert.deepEqual(out.videoRuns, [{ at: 0, from: 10, to: 20 }, { at: 10, from: 0, to: 10 }, { at: 20, from: 20, to: 30 }]);
});

test('a piece deleted takes its line; closing up brings the rest forward', () => {
  const lifted = arrangeV1(project(), liftMap(10, 20), all) as any;
  assert.deepEqual(starts(lifted), { a: 1, b: null, c: 21 });
  const gone = lifted.syncReport.units.find((u: any) => u.key === 'b');
  assert.deepEqual([gone.cutAway, gone.silent, gone.inSync], [true, false, true]);
  const closed = arrangeV1(project(), rippleMap(10, 20), all) as any;
  assert.deepEqual(starts(closed), { a: 1, b: null, c: 11 });
});

test('Link off, or the dub locked: the dub stays, only where its original is changes', () => {
  for (const out of [arrangeV1(project(), rippleMap(10, 20), { ...all, link: false }), arrangeV1(project({ syncLockedLanes: ['dub'] }), rippleMap(10, 20), all)] as any[]) {
    assert.deepEqual(starts(out), { a: 1, b: 11, c: 21 });
    const c = out.syncReport.units.find((u: any) => u.key === 'c');
    assert.deepEqual([c.srcStart, c.offset, c.inSync], [11, 10, false]);
  }
});

test('a cut in the middle of a sentence cuts its dub line there', () => {
  const out = arrangeV1(project(), rippleMap(4, 10), all) as any;
  const parts = out.syncEdits.a.parts;
  assert.deepEqual([parts.length, parts[0].start, parts[0].from, parts[0].to], [1, 1, 0, 3]);
});

test('texts, looks, clips, captions, markers and music: each as it should', () => {
  const file = { name: 'v.mp4', size: 1, type: 'video/mp4' };
  const job = project({
    videoTexts: [{ id: 't1', start: 12, end: 14 }, { id: 'logo', start: 0, end: 30 }],
    videoLooks: [{ id: 'l1', start: 0, end: 30, look: 'warm', strength: 1 }],
    videoInserts: [{ id: 'v1', file, start: 22, duration: 3 }, { id: 'v2', file, start: 5, duration: 20 }],
    subtitleEdits: { 'target:synced': { basis: '', cues: [{ start: 1, end: 7, text: 'a' }, { start: 11, end: 20.4, text: 'b' }, { start: 21, end: 26, text: 'c' }] } },
    syncMarkers: [{ id: 'm', time: 25, note: '' }, { id: 'n', time: 15, note: '' }],
    syncAudioFiles: [{ id: 'song', duration: 30 }],
    syncAudioTracks: [{ id: 'music', name: 'Music', color: '', gainDb: 0 }],
    syncEdits: { 'audio:1': { locked: true, audio: { file: 'song', track: 'music' }, parts: [{ id: 'p', start: 0, from: 0, to: 30, rate: 1, gainDb: 0, fadeIn: 0, fadeOut: 0, muted: false }] } },
  });
  const out = arrangeV1(job, rippleMap(10, 20), all) as any;
  assert.deepEqual(out.videoTexts.map((t: any) => [t.id, t.start, t.end]), [['logo', 0, 20]]);
  assert.deepEqual(out.videoLooks.map((l: any) => [l.id, l.start, l.end]), [['l1', 0, 20]]);
  assert.deepEqual(out.videoInserts.map((c: any) => [c.id, c.start, c.length ?? c.duration]), [['v1', 12, 3], ['v2', 5, 10]]);
  assert.equal(out.videoInserts[0].track === out.videoInserts[1].track, false, 'none over another on a track');
  assert.deepEqual(out.subtitleEdits['target:synced'].cues.map((c: any) => [c.text, c.start]), [['a', 1], ['c', 11]]);
  assert.deepEqual(out.syncMarkers.map((m: any) => [m.id, m.time]), [['m', 15]]);
  assert.equal(out.syncEdits['audio:1'].parts[0].start, 0, 'music stays');
  assert.equal(out.syncEdits['audio:1'].parts[0].to, 30);
});

test('the background under the dub is the original’s: cut and moved as V1 is', () => {
  const edits = { 'audio:background': { locked: true, audio: { file: 'bg', track: 'background' }, parts: [{ id: 'p', start: 0, from: 0, to: 30, rate: 1, gainDb: 0, fadeIn: 1, fadeOut: 1, muted: false }] } };
  const out = arrangeV1(project({ syncEdits: edits }), rippleMap(10, 20), { ...all, link: false }) as any;
  assert.deepEqual(out.syncEdits['audio:background'].parts.map((p: any) => [p.start, p.from, p.to, p.fadeIn, p.fadeOut]), [[0, 0, 10, 1, 0], [10, 20, 30, 0, 1]]);
});

test('V1’s own cuts, left-out parts, effects and keyframes go with their piece', () => {
  const trim = { start: 0, end: 30, splits: [10, 20, 25], removed: [{ start: 22, end: 23 }] };
  const map = rippleMap(10, 20);
  assert.deepEqual(mapTrim(trim, map, 30), { start: 0, end: 360000, splits: [10, 15], removed: [{ start: 12, end: 13 }] });
  const out = arrangeV1(project({ videoTransform: { zoom: 1, fx: [{ id: 'f', start: 20, end: 25, motionBlur: 0.5 }], keys: { zoom: [{ t: 21, v: 1 }, { t: 24, v: 2 }] } }, videoCutFx: [{ id: 'c', at: 20, kind: 'whip', seconds: 1 }] }), map, { ...all, link: false }) as any;
  assert.deepEqual(out.videoTransform.fx.map((f: any) => [f.start, f.end]), [[10, 15]]);
  assert.deepEqual(out.videoTransform.keys.zoom.filter((k: any) => k.v === 2 || k.t === 11).map((k: any) => k.t), [11, 14]);
  assert.equal(out.videoCutFx[0].at, 10);
});

test('timelines that wait get the same V1 and their own things moved', () => {
  const out = arrangeV1(project({ videoTimelines: { current: 'main', list: [{ id: 'main', name: 'A', held: null }, { id: 'reel', name: 'B', held: { videoTexts: [{ id: 't', start: 22, end: 24 }] } }] } }), rippleMap(10, 20), all) as any;
  assert.equal(out.videoTimelines.list[1].held.videoTexts[0].start, 12);
});

test('a fresh Sync lands on the pieces: each line with its sentence, a deleted one silent; held lines are sent on the video’s clock', () => {
  const { videoRuns, syncBaseReport } = arrangeV1(project(), insertMap(20, 30, 0), all) as any;
  assert.deepEqual(heldOnSource({ c: { start: 1, end: 6 } }, syncBaseReport), { c: { start: 21, end: 26 } });
  const job = project() as any;
  const again = placeOnRuns({ bank: job.syncBank, base: job.syncBaseReport, edits: null, takes: null }, runsOf(videoRuns, 30)) as any;
  assert.deepEqual(Object.fromEntries(again.bank.lines.map((l: any) => [l.key, l.startSample / rate])), { a: 11, b: 21, c: 1 });
  assert.deepEqual(again.base.units.map((u: any) => u.key), ['c', 'a', 'b']);
  const cut = placeOnRuns({ bank: job.syncBank, base: job.syncBaseReport, edits: null, takes: null }, [{ at: 0, from: 0, to: 10 }, { at: 10, from: 20, to: 30 }]) as any;
  assert.deepEqual(cut.edits.b.parts, []);
});
