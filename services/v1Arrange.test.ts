import assert from 'node:assert/strict';
import test from 'node:test';
import { arrangeV1, heldOnSource, mapTrim, placeOnRuns } from './v1Arrange.ts';
import { partsOf, spokenSpan } from './syncEditModel.ts';
import { editEdge, insertMap, liftMap, piecesOf, rippleMap, runsOf, type EdgeEdit } from './v1Runs.ts';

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

/** An edge of V1 dragged `d` seconds on a project, as the window does it. */
const drag = (job: any, edge: EdgeEdit, d: number, link = true) => {
  const got = editEdge(piecesOf(runsOf(job.videoRuns, 30), job.videoTrim), 30, edge, d)!;
  return { ...job, ...arrangeV1(job, got.map, { source: 30, length: 30, link, edge: got, ripple: edge.ripple }) } as any;
};
const captions = 'target:synced';
const withCaptions = (more = {}) => project({ subtitleEdits: { [captions]: { basis: 'x', cues: [{ start: 1, end: 7, text: 'a' }, { start: 11, end: 20.4, text: 'b' }, { start: 21, end: 26, text: 'c' }] } }, ...more });
const cues = (job: any) => job.subtitleEdits[captions].cues.map((c: any) => [c.text, c.start, c.end]);

test('V1 never cut: its end trimmed takes the lines whose picture went, and dragged back brings them, their edits and captions back as they were', () => {
  const edits = { b: { locked: true, parts: [{ id: 'h', start: 11.5, from: 0, to: 8, rate: 1.1, gainDb: 2, fadeIn: 0, fadeOut: 0, muted: false }] } };
  const job = withCaptions({ syncEdits: edits }) as any;
  const cut = drag(job, { kind: 'end', at: 0 }, -16);
  assert.deepEqual([starts(cut).a, starts(cut).b, starts(cut).c], [1, null, null]);
  assert.deepEqual(cues(cut).map((c: any) => c[0]), ['a']);
  const back = drag(cut, { kind: 'end', at: 0 }, 16);
  assert.equal(back.videoRuns, null);
  assert.deepEqual(back.syncEdits, edits);
  assert.deepEqual(starts(back), { a: 1, b: 11.5, c: 21 });
  assert.deepEqual(cues(back), cues(job));
  assert.equal(back.subtitleEdits[captions].away, undefined);
  assert.ok(back.syncBaseReport.units.every((u: any) => !u.cutAway && !u.away));
  assert.deepEqual(back.syncReport.units.map((u: any) => u.key), ['a', 'b', 'c']);
});

test('trimmed with ripple, moved, then the edge brought back: the line lands with its picture where that is now', () => {
  const cut = drag(withCaptions({ videoTrim: { start: 0, end: 30, splits: [10, 20] } }), { kind: 'end', at: 10, ripple: true }, -6);
  assert.deepEqual(starts(cut), { a: 1, b: null, c: 15 });
  const moved = { ...cut, ...arrangeV1(cut, insertMap(10, 14, 0), { ...all, length: 24 }) } as any;
  assert.deepEqual(starts(moved), { a: 5, b: null, c: 15 });
  const back = drag(moved, { kind: 'end', at: 0, ripple: true }, 6);
  assert.deepEqual(starts(back), { a: 11, b: 1, c: 21 });
  assert.deepEqual(cues(back), [['b', 1, 10.4], ['a', 11, 17], ['c', 21, 26]]);
  assert.equal(back.syncEdits, null, 'nothing reads as edited by hand');
});

test('a trim leaves a line whole while most of its sentence is there, and cuts it only where it would talk over the next piece', () => {
  const trimmed = { videoTrim: { start: 0, end: 30, splits: [10, 20] } };
  const gap = drag(project(trimmed), { kind: 'end', at: 0 }, -5);
  assert.equal(gap.syncEdits, null, 'over an empty stretch it is said to its end');
  // Closed up by 5 s, line a would run from 1 to 7 over line b, now from 6.
  const closed = drag(project(trimmed), { kind: 'end', at: 0, ripple: true }, -5);
  assert.deepEqual(closed.syncEdits.a.parts.map((p: any) => [p.start, p.from, p.to]), [[1, 0, 4]]);
  assert.equal(starts(closed).b, 6);
  const back = drag(closed, { kind: 'end', at: 0, ripple: true }, 5);
  assert.deepEqual([back.syncEdits, starts(back)], [null, { a: 1, b: 11, c: 21 }]);
  // Changed by hand meanwhile: the user's own line stays as they made it.
  const mine = { ...closed, syncEdits: { a: { locked: true, parts: [{ ...closed.syncEdits.a.parts[0], gainDb: -6 }] } } };
  assert.equal(drag(mine, { kind: 'end', at: 0, ripple: true }, 5).syncEdits.a.parts[0].gainDb, -6);
});

test('a rolled cut: one piece’s line goes, the other’s comes back; the Blade’s cut rolls alone', () => {
  const cut = { ...(project({ videoTrim: { start: 0, end: 30, splits: [10, 20] } }) as any) };
  const gone = { ...cut, ...arrangeV1(cut, rippleMap(10, 20), all) } as any;
  assert.deepEqual(starts(gone), { a: 1, b: null, c: 11 });
  const rolled = drag(gone, { kind: 'roll', at: 0 }, 8);
  assert.deepEqual(rolled.videoRuns, [{ at: 0, from: 0, to: 18 }, { at: 18, from: 28, to: 30 }]);
  assert.deepEqual(starts(rolled), { a: 1, b: 11, c: null });
  const blade = drag(project({ videoTrim: { start: 0, end: 30, splits: [10] } }), { kind: 'roll', at: 0 }, 4);
  assert.deepEqual([blade.videoRuns, blade.videoTrim.splits, starts(blade)], [null, [14], { a: 1, b: 11, c: 21 }]);
});

test('an edge: clips, texts and markers stay unless it ripples; the background and a whole-piece effect run on with it', () => {
  const file = { name: 'v.mp4', size: 1, type: 'video/mp4' };
  const bg = { 'audio:background': { locked: true, audio: { file: 'bg', track: 'background' }, parts: [{ id: 'p', start: 0, from: 0, to: 30, rate: 1, gainDb: 0, fadeIn: 0, fadeOut: 0, muted: false }] } };
  const job = project({ syncEdits: bg, videoInserts: [{ id: 'v1', file, start: 22, duration: 3 }], videoTexts: [{ id: 't', start: 23, end: 25 }], syncMarkers: [{ id: 'm', time: 25, note: '' }], videoTransform: { zoom: 1, fx: [{ id: 'f', start: 0, end: 30, motionBlur: 0.5 }] } });
  const cut = drag(job, { kind: 'end', at: 0 }, -12);
  assert.deepEqual([cut.videoInserts[0].start, cut.videoTexts[0].start, cut.syncMarkers[0].time], [22, 23, 25]);
  assert.deepEqual([cut.syncEdits['audio:background'].parts[0].to, cut.videoTransform.fx[0].end], [18, 18]);
  const back = drag(cut, { kind: 'end', at: 0 }, 12);
  assert.deepEqual([back.syncEdits['audio:background'].parts[0].to, back.videoTransform.fx[0].end], [30, 30]);
  const ripple = drag(job, { kind: 'start', at: 0, ripple: true }, 10);
  assert.deepEqual([ripple.videoInserts[0].start, ripple.syncMarkers[0].time], [12, 15]);
  const head = drag(ripple, { kind: 'start', at: 0, ripple: true }, -10);
  assert.deepEqual([head.videoInserts[0].start, head.syncEdits['audio:background'].parts.map((p: any) => [p.start, p.from, p.to]), head.videoTransform.fx[0].start], [22, [[0, 0, 30]], 0]);
});

test('Link off: an edge changes V1 alone, there and back', () => {
  const cut = drag(withCaptions(), { kind: 'end', at: 0 }, -16, false);
  assert.deepEqual([starts(cut), cues(cut).length], [{ a: 1, b: 11, c: 21 }, 3]);
  const back = drag(cut, { kind: 'end', at: 0 }, 16, false);
  assert.deepEqual([starts(back), back.syncReport.units.map((u: any) => [u.key, Boolean(u.cutAway), u.srcStart])], [{ a: 1, b: 11, c: 21 }, [['a', false, 1], ['b', false, 11], ['c', false, 21]]]);
});

test('after Sync again on a trimmed V1, the edge still brings the line it left out back', () => {
  const cut = drag(project(), { kind: 'end', at: 0 }, -10);
  const fresh = project() as any;
  const again = placeOnRuns({ bank: fresh.syncBank, base: fresh.syncBaseReport, edits: null, takes: null }, runsOf(cut.videoRuns, 30)) as any;
  const job = { ...cut, syncBank: again.bank, syncBaseReport: again.base, syncEdits: again.edits };
  assert.equal(starts(job).c, null);
  assert.deepEqual(starts(drag(job, { kind: 'end', at: 0 }, 10)), { a: 1, b: 11, c: 21 });
});

test('the head of V1 rippled away: a line that began before it is heard from the start, and is whole again after', () => {
  const cut = drag(withCaptions(), { kind: 'start', at: 0, ripple: true }, 3);
  assert.deepEqual(cut.syncEdits.a.parts.map((p: any) => [p.start, p.from, p.to]), [[0, 2, 6]]);
  assert.deepEqual([starts(cut).b, starts(cut).c], [8, 18]);
  const more = drag(cut, { kind: 'start', at: 0, ripple: true }, 0.5);
  assert.deepEqual(more.syncEdits.a.parts.map((p: any) => [p.start, p.from, p.to]), [[0, 2.5, 6]]);
  const back = drag(more, { kind: 'start', at: 0, ripple: true }, -3.5);
  assert.deepEqual([starts(back), back.syncEdits, cues(back)[0]], [{ a: 1, b: 11, c: 21 }, null, ['a', 1, 7]]);
});
