import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanKeys, insertFileTime, insertLayers, keyBase, keyValue, mainTransform, mediaKey, mediaLength, mediaName, turnedClip, type VideoInsert } from './videoEdit.ts';
import { draggedMedia, droppedSpan } from './timelineMedia.ts';
import { reversePieces } from '../server/lib/clipReverse.js';
import { isHdr, slowFilter } from '../server/lib/videoExport.js';

const file = new File(['a'], 'shot.mp4');
const back = new File(['bb'], 'shot (backwards).mp4');

test('a clip turned round shows the same pictures in the other order, its keyframes staying put', () => {
  const clip = { id: 'a', file, duration: 20, start: 10, from: 4, length: 3, speed: 2, keys: { zoom: [{ t: 4, v: 1 }, { t: 5, v: 2 }] } } as VideoInsert;
  // The stretch 0–20 backwards: a moment m of the file is at 20 - m.
  const made = turnedClip(clip, { file: back, duration: 20, from: 0, to: 20 });
  for (const t of [10, 11, 12.9]) assert.ok(Math.abs(20 - insertFileTime(made, t) - insertFileTime(clip, 23 - t)) < 1e-6, String(t));
  const at = (c: VideoInsert, t: number) => keyValue(cleanKeys(c.keys)?.zoom, t - keyBase(c), 1);
  for (const t of [12.1, 12.6, 13]) assert.ok(Math.abs(at(made, t) - at(clip, t)) < 1e-6);
  assert.deepEqual(made.reversed, { of: mediaKey(file), end: 20 });
  // Trimmed while backwards, then put back: still the pictures it shows.
  const trimmed = { ...made, start: 11, from: (made.from ?? 0) + 2, length: 2 };
  const again = turnedClip(trimmed, { back: file, duration: 20 });
  assert.ok(Math.abs(insertFileTime(again, 11) - (20 - insertFileTime(trimmed, 13))) < 1e-6);
  assert.equal(again.reversed, undefined);
});

test('the pieces turned round cover every frame once, last first', () => {
  const pieces = reversePieces(1, 6.2, 25, 1920 * 1080 * 1.5);
  assert.equal(pieces.reduce((n, p) => n + p.frames, 0), 130);
  assert.ok(pieces[0].start > pieces[1].start);
  assert.ok(reversePieces(0, 4, 60, 3840 * 2160 * 1.5).every((p) => p.frames * 3840 * 2160 * 1.5 <= 400e6));
});

test('in-between frames only where it is slow, HDR told from the file', () => {
  assert.equal(slowFilter('smooth', 1, 25), null);
  assert.equal(slowFilter(undefined, 0.5, 25), null);
  assert.match(slowFilter('smooth', 0.5, 25)!, /^minterpolate=fps=50\.?0*:mi_mode=mci/);
  assert.match(slowFilter('blend', 0.1, 60)!, /fps=240/);
  assert.equal(isHdr('Stream #0:0: Video: hevc (Main 10), yuv420p10le(tv, bt2020nc/bt2020/smpte2084), 3840x2160'), true);
  assert.equal(isHdr('Stream #0:0: Video: h264 (High), yuv420p(tv, bt709), 1920x1080'), false);
  assert.equal(insertLayers([{ id: 'a', file, duration: 9, start: 0, speed: 0.5, slow: 'smooth' } as VideoInsert], 20)[0].slow, 'smooth');
  assert.equal(mainTransform(mainTransform({ hdr: 'keep' })).hdr, 'keep');
});

test('a subclip is its own stretch of the file, dragged or listed', () => {
  const item = { id: 's', file, kind: 'video' as const, duration: 20, sub: { from: 3, to: 5.5 }, name: 'shot · part 1' };
  assert.deepEqual([mediaName(item), mediaLength(item)], ['shot · part 1', 2.5]);
  assert.equal(droppedSpan(file), null);
  draggedMedia.current = item;
  assert.deepEqual(droppedSpan(file), item.sub);
  assert.equal(droppedSpan(back), null);
  draggedMedia.current = null;
});
