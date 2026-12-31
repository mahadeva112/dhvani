import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fillLabel, fillSpot, fitClip, fitSpeed, replaceClip, v1Gaps } from './clipFill.ts';
import { insertFileTime, keyBase, videoInsertEnd, type VideoInsert } from './videoEdit.ts';

const file = (name = 'a.mp4') => ({ name, size: 1, type: 'video/mp4', lastModified: 1 }) as File;
const clip = (id: string, start: number, length: number, more: Partial<VideoInsert> = {}): VideoInsert => ({ id, file: file(), start, duration: 20, length, from: 0, ...more });
const row = [clip('a', 1, 3), clip('b', 7, 4)];

test('the spot is the picked clip, else the gap at the playhead', () => {
  assert.deepEqual(fillSpot(row, 'b', 0, 30), { track: 2, start: 7, end: 11, clip: row[1] });
  assert.deepEqual(fillSpot(row, null, 5, 30), { track: 2, start: 4, end: 7, clip: null });
  assert.equal(fillSpot(row, null, 2, 30), null, 'on a clip that is not picked');
  assert.equal(fillSpot(row, null, 15, 30), null, 'after the last clip nothing closes the gap');
  assert.equal(fillSpot(row, 'a', 5, 30, { locked: [2] }), null);
  assert.equal(fillSpot(row, null, 5, 30, { locked: [2] }), null);
});

test("V1's own gap is filled on V1, and higher up when a clip is there", () => {
  const gaps = v1Gaps([{ at: 0, from: 0, to: 6 }, { at: 9, from: 12, to: 20 }]);
  assert.deepEqual(gaps, [{ start: 6, end: 9 }]);
  assert.deepEqual(fillSpot([], null, 7, 30, { gaps }), { track: 1, start: 6, end: 9, clip: null });
  // The clips on V2 and up have nothing to do with it; one on V1 there does.
  assert.equal(fillSpot(row, null, 7.5, 30, { gaps })!.track, 1);
  assert.equal(fillSpot(row.map((c) => ({ ...c, track: 1 })), null, 7.5, 30, { gaps })?.track ?? null, null);
  assert.deepEqual(v1Gaps(null), []);
});

test('Fit to Fill lasts exactly as long as the spot and plays all of In to Out', () => {
  const spot = fillSpot(row, null, 5, 30)!;
  const made = fitClip('n', file(), 20, 1, 7, spot)!;
  assert.equal(made.speed, 2);
  assert.equal(videoInsertEnd(made, 30), 7);
  assert.ok(Math.abs(insertFileTime(made, 7) - 7) < 0.002);
  assert.equal(fitClip('n', file(), 20, 0, 20, spot), null, 'over 400 %');
  assert.equal(fitClip('n', file(), 20, 0, 0.5, spot), null, 'under 25 %');
  assert.equal(fitClip('n', file(), 20, 2, 5, spot)!.speed, undefined);
  const long = { track: 2, start: 0, end: 611.3, clip: null };
  const slow = fitClip('n', file(), 400, 0, 397.7, long)!;
  assert.ok(Math.abs(insertFileTime(slow, 611.3) - 397.7) < 0.01, 'no frame lost on a long one');
  assert.equal(fitSpeed(0, 6, spot).ok, true);
  assert.match(fillLabel('fit', 1, 7, spot), /6\.0 s → 3\.0 s · 200 %$/);
  assert.match(fillLabel('fit', 0, 20, spot), /25 to 400/);
});

test('Replace keeps place, length, speed and effects', () => {
  const old = clip('b', 7, 4, { speed: 2, opacity: 0.5, fadeIn: 1, from: 3, detached: true, keys: { zoom: [{ t: 0, v: 1 }, { t: 2, v: 2 }] } });
  const made = replaceClip(old, 'n', file('b.mp4'), 30, 5, 30);
  assert.deepEqual([made.start, made.length, made.speed, made.opacity, made.fadeIn, made.from], [7, 4, 2, 0.5, 1, 5]);
  assert.equal(made.detached, undefined);
  const on = (c: VideoInsert) => c.keys!.zoom!.map((k) => Math.round((keyBase(c) + k.t) * 1000) / 1000);
  assert.deepEqual(on(made), on(old), 'keyframes stay where they were on the timeline');
  assert.equal(replaceClip(old, 'n', file(), 10, 8, 30).from, 2, 'starts earlier when too little is left');
  assert.equal(replaceClip(old, 'n', file(), 6, 1, 30).length, 3, 'a short file ends it');
});
