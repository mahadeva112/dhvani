import { test } from 'node:test';
import assert from 'node:assert/strict';
import { captionIndexAt, captionsFromSrt, captionsOutsideTrim, captionZoneAt, clampTrim, dragCaption, isTrimmed, MIN_CAPTION_SECONDS, placeVideoInsert, thumbCount, thumbTimes, videoInsertEnd } from './videoEdit.ts';

test('V2 accepts adjacent clips, rejects overlaps, and recovers a clip when moved away from the timeline end', () => {
  const file = new File([], 'clip.mp4');
  const existing = { id: 'existing', file, start: 1.2, duration: 0.1 };
  const clip = { id: 'new', file, start: 0, duration: 3 };
  assert.equal(placeVideoInsert(clip, 1.28, [existing], 5), null);
  const placed = placeVideoInsert(clip, 1.3, [existing], 5);
  assert.equal(placed?.start, 1.3);
  const cut = placeVideoInsert(clip, 4, [existing], 5);
  assert.equal(videoInsertEnd(cut!, 5), 5);
  const moved = placeVideoInsert(cut!, 1.3, [existing, cut!], 5);
  assert.equal(videoInsertEnd(moved!, 5), 4.3);
  assert.equal(placeVideoInsert(clip, 5, [], 5), null);
});

const SRT = `1
00:00:01,000 --> 00:00:02,500
पहली लाइन

2
00:00:03,000 --> 00:00:04,000
दो
लाइनें

broken block

3
00:01:02.5 --> 00:01:03.250
तीसरी`;

test('captionsFromSrt reads cues, their lines and both decimal marks', () => {
  const cues = captionsFromSrt(SRT);
  assert.deepEqual(cues, [
    { start: 1, end: 2.5, text: 'पहली लाइन' },
    { start: 3, end: 4, text: 'दो\nलाइनें' },
    { start: 62.5, end: 63.25, text: 'तीसरी' },
  ]);
});

test('captionsFromSrt leaves out empty, backwards and unreadable cues', () => {
  assert.deepEqual(captionsFromSrt(null), []);
  assert.deepEqual(captionsFromSrt('1\n00:00:05,000 --> 00:00:04,000\nbackwards'), []);
  assert.deepEqual(captionsFromSrt('1\n00:00:01,000 --> 00:00:02,000\n'), []);
  assert.deepEqual(captionsFromSrt('1\nnot a time --> also not\ntext'), []);
});

test('captionIndexAt finds the caption on screen, or -1 between them', () => {
  const cues = captionsFromSrt(SRT);
  assert.equal(captionIndexAt(cues, 0.5), -1);
  assert.equal(captionIndexAt(cues, 1), 0);
  assert.equal(captionIndexAt(cues, 2.49), 0);
  assert.equal(captionIndexAt(cues, 2.5), -1);
  assert.equal(captionIndexAt(cues, 3.5), 1);
  assert.equal(captionIndexAt(cues, 63), 2);
  assert.equal(captionIndexAt(cues, 70), -1);
  assert.equal(captionIndexAt([], 1), -1);
});

test('thumbTimes spreads stills over the video, one in the middle of each stretch', () => {
  assert.equal(thumbCount(0), 0);
  assert.equal(thumbCount(10), 8);
  assert.equal(thumbCount(400), 200);
  assert.equal(thumbCount(3600), 240);
  assert.deepEqual(thumbTimes(8, 4), [1, 3, 5, 7]);
  assert.deepEqual(thumbTimes(0), []);
  assert.equal(thumbTimes(70).length, 35);
});

test('captionZoneAt: edges trim, the middle moves, a thin block only moves', () => {
  assert.equal(captionZoneAt(2, 100), 'start');
  assert.equal(captionZoneAt(98, 100), 'end');
  assert.equal(captionZoneAt(50, 100), 'move');
  assert.equal(captionZoneAt(1, 12), 'move');
});

const CUES = [
  { start: 1, end: 2, text: 'a' },
  { start: 3, end: 4, text: 'b' },
  { start: 6, end: 7, text: 'c' },
];

test('dragCaption moves a caption and stops at its neighbours', () => {
  assert.deepEqual(dragCaption(CUES, 1, 'move', 0.5)[1], { start: 3.5, end: 4.5, text: 'b' });
  // Left as far as the one before ends, right as far as the next starts.
  assert.deepEqual(dragCaption(CUES, 1, 'move', -5)[1], { start: 2, end: 3, text: 'b' });
  assert.deepEqual(dragCaption(CUES, 1, 'move', 5)[1], { start: 5, end: 6, text: 'b' });
  // The first never goes before 0, the last never past the end.
  assert.equal(dragCaption(CUES, 0, 'move', -5)[0].start, 0);
  assert.equal(dragCaption(CUES, 2, 'move', 5, { total: 7.5 })[2].end, 7.5);
});

test('dragCaption trims an edge, never shorter than the least length', () => {
  assert.deepEqual(dragCaption(CUES, 1, 'start', -0.4)[1], { start: 2.6, end: 4, text: 'b' });
  assert.equal(dragCaption(CUES, 1, 'start', 5)[1].start, 4 - MIN_CAPTION_SECONDS);
  assert.equal(dragCaption(CUES, 1, 'end', 9)[1].end, 6);
  assert.equal(dragCaption(CUES, 1, 'end', -9)[1].end, 3 + MIN_CAPTION_SECONDS);
});

test('dragCaption snaps an edge to the playhead, and leaves the list alone when nothing moved', () => {
  assert.equal(dragCaption(CUES, 1, 'end', 0.45, { snaps: [4.5], snapWithin: 0.1 })[1].end, 4.5);
  assert.equal(dragCaption(CUES, 1, 'end', 0.3, { snaps: [4.5], snapWithin: 0.1 })[1].end, 4.3);
  // Moving, the end snaps when the start has nothing near.
  assert.deepEqual(dragCaption(CUES, 1, 'move', 0.45, { snaps: [4.5], snapWithin: 0.1 })[1], { start: 3.5, end: 4.5, text: 'b' });
  assert.equal(dragCaption(CUES, 1, 'move', 0), CUES);
  assert.equal(dragCaption(CUES, 9, 'move', 1), CUES);
});

test('clampTrim keeps the trim inside the video and at least a second long', () => {
  assert.deepEqual(clampTrim(null, 60), { start: 0, end: 60 });
  assert.deepEqual(clampTrim({ start: 5, end: 50 }, 60), { start: 5, end: 50 });
  assert.deepEqual(clampTrim({ start: -3, end: 99 }, 60), { start: 0, end: 60 });
  assert.deepEqual(clampTrim({ start: 59.8 }, 60), { start: 59, end: 60 });
  assert.deepEqual(clampTrim({ start: 10, end: 10.2 }, 60), { start: 10, end: 11 });
  assert.deepEqual(clampTrim({ start: 1 }, 0), { start: 0, end: 0 });
});

test('isTrimmed and captionsOutsideTrim', () => {
  assert.equal(isTrimmed({ start: 0, end: 60 }, 60), false);
  assert.equal(isTrimmed({ start: 0.5, end: 60 }, 60), true);
  const cues = [
    { start: 0, end: 2 },
    { start: 2.5, end: 4 },
    { start: 5, end: 9 },
    { start: 9.5, end: 12 },
  ];
  assert.deepEqual(captionsOutsideTrim(cues, { start: 3, end: 10 }), { out: 1, cut: 2 });
  assert.deepEqual(captionsOutsideTrim(cues, { start: 0, end: 12 }), { out: 0, cut: 0 });
});
