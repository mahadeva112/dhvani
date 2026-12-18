import test from 'node:test';
import assert from 'node:assert/strict';
import { changeClip, changeTracks, clipsState, cutV1, leadPatch, placeNewClip } from './agentClips.ts';
import { changeLine, changeMarkers, changeTrackLevel, linesState } from './agentLines.ts';
import { applyFinds, changeFind, changeLooks, screenState } from './agentScreen.ts';
import type { VideoInsert } from './videoEdit.ts';
import type { SyncBank } from './syncEditModel.ts';
import type { SyncReport } from './syncService.ts';

const file = new File([new Uint8Array(10)], 'clip.mp4', { type: 'video/mp4' });
const clip = (id: string, start: number, length: number, track = 2): VideoInsert => ({ id, file, duration: 20, start, length, track });
let n = 0;
const id = () => `n${n++}`;

test('clips: move, split, speed and delete, refusing a locked track', () => {
  const clips = [clip('a', 0, 4), clip('b', 10, 4)];
  const moved = changeClip(clips, { op: 'move', clipId: 'a', start: 5 }, 60, null, id).clips;
  assert.equal(moved.find((c) => c.id === 'a')!.start, 5);
  assert.throws(() => changeClip(clips, { op: 'move', clipId: 'a', start: 11 }, 60, null, id), /no room/);
  const split = changeClip(clips, { op: 'split', clipId: 'a', at: 2 }, 60, null, id);
  assert.equal(split.clips.length, 3);
  assert.ok(Object.values(split.change.splitFrom ?? {}).includes('a'));
  const fast = changeClip(clips, { op: 'speed', clipId: 'b', speed: 2 }, 60, null, id).clips.find((c) => c.id === 'b')!;
  assert.equal(fast.speed, 2);
  assert.equal(changeClip(clips, { op: 'delete', clipId: 'b' }, 60, null, id).clips.length, 1);
  assert.throws(() => changeClip(clips, { op: 'delete', clipId: 'a' }, 60, { locked: [2] }, id), /locked/);
  assert.throws(() => changeClip(clips, { op: 'set', clipId: 'a', blend: 'nope' }, 60, null, id), /blend/);
});

test('a new clip goes to the first free track above the one asked for', () => {
  const placed = placeNewClip([clip('a', 0, 10)], clip('c', 2, 3), 60, null);
  assert.equal(placed.track, 3);
  const state = clipsState({ videoInserts: [placed] }, 60);
  assert.equal(state.clips[0].fileName, 'clip.mp4');
  assert.equal(state.clips[0].end, 5);
});

test('V1 Blade: cut, leave a piece out, put it back', () => {
  const cut = cutV1(null, 'split', 10, 60)!;
  assert.deepEqual(cut.splits, [10]);
  const out = cutV1(cut, 'remove', 5, 60)!;
  assert.equal(out.removed?.length, 1);
  assert.throws(() => cutV1(out, 'remove', 5, 60), /already/);
  assert.throws(() => cutV1(null, 'zap', 1, 60), /action/);
});

test('tracks and lead-in', () => {
  const t = changeTracks(null, { hide: [3], lock: [2], names: { '2': 'Logos' } })!;
  assert.deepEqual(t.hidden, [3]);
  assert.equal(t.names?.[2], 'Logos');
  assert.equal(changeTracks(t, { show: [3], unlock: [2], names: { '2': '' } }), null);
  assert.deepEqual(leadPatch(null, 60, { leadIn: 2 }), { leadIn: 2 });
  assert.equal(leadPatch(null, 60, { cutStart: 3 }).videoTrim?.start, 3);
  assert.throws(() => leadPatch(null, 60, { leadIn: 1, cutStart: 1 }), /not both/);
});

const RATE = 1000;
const bank: SyncBank = {
  bankId: 'b',
  sampleRate: RATE,
  float: true,
  speakerGains: {},
  lines: [
    { key: 'u1', speaker: 'A', bankStart: 0, length: 2000, startSample: 1000, lead: 0, speech: 2, gain: 1, hash: 'h', cuts: [], crossfade: 0, dropped: 0, locked: false },
    { key: 'u2', speaker: 'B', bankStart: 2000, length: 2000, startSample: 5000, lead: 0, speech: 2, gain: 1, hash: 'h', cuts: [], crossfade: 0, dropped: 0, locked: false },
  ],
};
const report = { units: [{ key: 'u1', srcStart: 1, srcEnd: 3 }, { key: 'u2', srcStart: 5, srcEnd: 7 }], duration: 10 } as unknown as SyncReport;
const ctx = (edits = {}) => ({ bank, report, edits, sourceSeconds: 10 });

test('dub lines: move, split, set, use original and back', () => {
  const moved = changeLine(ctx(), { op: 'move', line: 1, to: 1.5 }).edits;
  assert.equal(moved.u1.parts[0].start, 1.5);
  assert.equal(moved.u1.locked, true);
  const split = changeLine(ctx(), { op: 'split', line: 1, at: 2 }).edits;
  assert.equal(split.u1.parts.length, 2);
  assert.equal(split.u1.parts[1].start, 2);
  const set = changeLine(ctx(), { op: 'set', line: 2, gainDb: -3.3, fadeIn: 5 }).edits;
  assert.equal(set.u2.parts[0].gainDb, -3.5);
  assert.equal(set.u2.parts[0].fadeIn, 1, 'a fade is at most half the piece');
  assert.equal(changeLine(ctx(), { op: 'set', line: 1, rate: 0.8 }).edits.u1.parts[0].rate, 0.8);
  const near = changeLine(ctx(), { op: 'move', line: 2, to: 3.5 }).edits;
  assert.throws(() => changeLine(ctx(near), { op: 'set', line: 1, rate: 0.7 }), /run into line 2/);
  const orig = changeLine(ctx(), { op: 'useOriginal', line: 1 }).edits;
  assert.equal(orig.u1.parts[0].muted, true);
  const clipKey = Object.keys(orig).find((k) => k.startsWith('original:'))!;
  assert.equal(orig[clipKey].standsFor?.line, 'u1');
  assert.equal(linesState(ctx(orig))[0].usesOriginal, true);
  const back = changeLine(ctx(orig), { op: 'useDub', line: 1 }).edits;
  assert.deepEqual(back, {});
  assert.throws(() => changeLine(ctx(), { op: 'move', line: 9, by: 1 }), /No line 9/);
});

test('track levels and markers', () => {
  const tracks = changeTrackLevel([{ id: 't1', name: 'Music', color: '#fff', gainDb: 0 }], 'music', { gainDb: -40 });
  assert.equal(tracks[0].gainDb, -24);
  assert.throws(() => changeTrackLevel(tracks, 't1', { muted: true }), /video clip/);
  const m = changeMarkers([], { add: { time: 3, note: 'check' } });
  assert.equal(m[0].note, 'check');
  assert.throws(() => changeMarkers(m, { add: { time: 3.01 } }), /already/);
  assert.equal(changeMarkers(m, { id: m[0].id, remove: true }).length, 0);
});

test('looks: add, edit, remove, refusing an unknown look', () => {
  const { looks, id: lid } = changeLooks([], { action: 'add', look: 'warm', start: 2, end: 6 }, 60);
  assert.equal(looks[0].look, 'warm');
  assert.equal(looks[0].end, 6);
  const moved = changeLooks(looks, { action: 'edit', id: lid, start: 10 }, 60).looks;
  assert.equal(moved[0].start, 10);
  assert.equal(moved[0].end, 14, 'it keeps its length');
  assert.equal(changeLooks(moved, { action: 'remove', id: lid }, 60).looks.length, 0);
  assert.throws(() => changeLooks([], { action: 'add', look: 'purple', start: 0 }, 60), /No look/);
});

test('screen text: set words, then apply as texts with a band', () => {
  const raw = { step: 1, scannedTo: 10, done: true, cover: 'auto', finds: [{ id: 'f1', text: 'SALE', kind: 'title', start: 1, end: 3, box: { x: 0.4, y: 0.4, w: 0.2, h: 0.1 }, replace: '' }] };
  assert.equal(screenState(raw).finds[0].state, 'empty');
  const set = changeFind(raw, 'f1', { replace: 'বিক্রি' });
  const done = applyFinds(set, [], undefined, 16 / 9, () => 't1');
  assert.equal(done.applied, 1);
  assert.equal(done.videoTexts[0].text, 'বিক্রি');
  assert.equal(done.videoTexts[0].cover?.kind, 'band');
  assert.equal(done.screenText.finds[0].textId, 't1');
  assert.throws(() => applyFinds(raw, [], undefined, 16 / 9, () => 'x'), /No find has replacement/);
  assert.equal(screenState(null).scanned, false);
});
