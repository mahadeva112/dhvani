import { test } from 'node:test';
import assert from 'node:assert/strict';
import { captionIndexAt, captionsFromSrt, captionsOutsideTrim, captionZoneAt, clampTrim, closeCaptionGaps, dragCaption, holdCaptionGaps, fitCaptionsToVoice, freeVideoTrack, insertAt, insertFrom, insertLength, isTrimmed, joinVideoInserts, MIN_CAPTION_SECONDS, pasteVideoInserts, placeVideoInsert, shiftVideoInserts, splitVideoInsert, thumbCount, thumbTimes, topVideoTrack, trimVideoInsert, videoInsertEnd, visibleInserts } from './videoEdit.ts';
import { videoInsertRoomAt } from './videoEdit.ts';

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

test('video tracks: clips overlap only on different tracks, the top one shows, a full spot goes up a track', () => {
  const file = new File([], 'clip.mp4');
  const low = { id: 'low', file, start: 2, duration: 4 };
  const high = { id: 'high', file, start: 3, duration: 2, track: 3 };
  assert.ok(placeVideoInsert(high, 3, [low], 10, 3));
  assert.equal(placeVideoInsert(high, 3, [low], 10, 2), null, 'V2 has a clip there');
  assert.equal(insertAt([low, high], 3.5, 10)?.id, 'high');
  assert.equal(insertAt([low, high], 3.5, 10, { hidden: [3] })?.id, 'low', 'a track turned off shows what is under it');
  assert.deepEqual(visibleInserts([high, low], null).map((c) => c.id), ['low', 'high'], 'bottom track first');
  assert.equal(freeVideoTrack({ id: 'n', file, start: 3, duration: 1 }, [low, high], 10), 4);
  assert.equal(topVideoTrack([low, high]), 3);
  assert.equal(topVideoTrack([low], { count: 3 }), 4, 'empty tracks the user added count');
});

test('generated clips on V2 use the gap at the playhead and respect the end of the video', () => {
  const file = new File([], 'clip.mp4');
  const clips = [
    { id: 'first', file, start: 1, duration: 2 },
    { id: 'second', file, start: 5, duration: 2, track: 2 },
    { id: 'higher', file, start: 3, duration: 6, track: 3 },
  ];
  assert.equal(videoInsertRoomAt(clips, 1, 10, 2), 0);
  assert.equal(videoInsertRoomAt(clips, 3, 10, 2), 2);
  assert.equal(videoInsertRoomAt(clips, 7, 10, 2), 3);
  assert.equal(videoInsertRoomAt(clips, 10, 10, 2), 0);
});

test('trimming the head moves the in point; the tail stops at the file end and the next clip; a cut keeps the picture in place', () => {
  const file = new File([], 'clip.mp4');
  const clip = { id: 'a', file, start: 2, duration: 5 };
  const next = { id: 'b', file, start: 6, duration: 1 };
  const head = trimVideoInsert(clip, 'start', 3, [clip, next], 20);
  assert.deepEqual([head.start, insertFrom(head), insertLength(head)], [3, 1, 4]);
  assert.equal(trimVideoInsert(clip, 'start', 0, [clip], 20).start, 2, 'cannot open before the file starts');
  assert.equal(videoInsertEnd(trimVideoInsert(clip, 'end', 9, [clip, next], 20), 20), 6, 'stops at the next clip');
  assert.equal(videoInsertEnd(trimVideoInsert(clip, 'end', 9, [clip], 20), 20), 7, 'stops at the file end');
  const [left, right] = splitVideoInsert(head, 4.5, 20, 'c')!;
  assert.deepEqual([left.start, insertFrom(left), insertLength(left)], [3, 1, 1.5]);
  assert.deepEqual([right.start, insertFrom(right), insertLength(right), right.id], [4.5, 2.5, 2.5, 'c']);
  assert.equal(splitVideoInsert(head, 9, 20, 'd'), null);
  const joined = joinVideoInserts(left, { ...right, fadeOut: 0.5 }, 20)!;
  assert.deepEqual([joined.id, joined.start, insertFrom(joined), insertLength(joined), joined.fadeOut], [head.id, 3, 1, 4, 0.5], 'a cut taken back');
  assert.equal(joinVideoInserts(left, { ...right, start: 5 }, 20), null, 'not touching');
  assert.equal(joinVideoInserts(left, { ...right, from: 3.5 }, 20), null, 'not where it was cut');
  assert.equal(joinVideoInserts(left, { ...right, file: new File([], 'other.mp4') }, 20), null, 'another file');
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

import {
  clipAfter,
  dipCss,
  motionWipeAt,
  revealCss,
  layerDip,
  transitionKind,
  withTransition,
  type VideoInsert,
  freezeAt,
  insertLayers,
  insertSpeed,
  insertVideoInsertRipple,
  layerAlpha,
  layerPlacement,
  overwriteVideoInsert,
  rippleDeleteVideoInsert,
  rippleTrimVideoInsert,
  rollVideoInserts,
  setInsertSpeed,
  slideVideoInsert,
  slipVideoInsert,
} from './videoEdit.ts';

const f = new File([], 'clip.mp4');
const ids = () => {
  let n = 0;
  return () => `new${++n}`;
};

test('speed: a faster clip is shorter and plays more of its file; a freeze frame holds still', () => {
  const clip = { id: 'a', file: f, start: 1, duration: 10, from: 2, length: 4 };
  const fast = setInsertSpeed(clip, 2, [clip], 100);
  assert.equal(insertSpeed(fast), 2);
  assert.equal(insertLength(fast), 2, '4 s of file at 2× takes 2 s');
  const slow = setInsertSpeed(clip, 0.5, [clip, { id: 'b', file: f, start: 6, duration: 5 }], 100);
  assert.equal(insertLength(slow), 5, 'stops at the next clip on its track');
  assert.equal(setInsertSpeed(fast, 1, [fast], 100).speed, undefined, '100 % is unset');
  const tail = splitVideoInsert(fast, 2, 100, 'r')![1];
  assert.equal(tail.from, 4, 'the right half starts 2 s of file later after 1 s at 2×');
  const still = { id: 's', file: f, start: 0, duration: 10, from: 3, freeze: true };
  assert.equal(insertLength(still), 2, 'a freeze frame lasts 2 s unless trimmed');
  assert.equal(trimVideoInsert({ ...still, length: 2 }, 'end', 9, [], 100).length, 9, 'a freeze frame can last past its file');
});

test('freeze frame at the playhead cuts the clip, puts in a still and moves the rest later', () => {
  const clip = { id: 'a', file: f, start: 0, duration: 10, length: 6 };
  const after = { id: 'b', file: f, start: 6, duration: 5 };
  const out = freezeAt(clip, 2, [clip, after], 100, ['still', 'rest'])!;
  const by = (id: string) => out.find((c) => c.id === id)!;
  assert.equal(insertLength(by('a')), 2);
  assert.deepEqual([by('still').start, by('still').from, by('still').freeze], [2, 2, true]);
  assert.deepEqual([by('rest').start, by('rest').from, insertLength(by('rest'))], [4, 2, 4]);
  assert.equal(by('b').start, 8, 'later clips on the track move 2 s');
});

test('layers: a dissolve starts the next clip early and keeps the one before on; fades scale opacity', () => {
  const a = { id: 'a', file: f, start: 0, duration: 10, length: 4 };
  const b = { id: 'b', file: f, start: 4, duration: 10, from: 3, length: 3, dissolve: 1, opacity: 0.5 };
  const [la, lb] = insertLayers([b, a], 100);
  assert.deepEqual([la.id, la.end], ['a', 4.5]);
  assert.deepEqual([lb.start, lb.from, lb.fadeIn], [3.5, 2.5, 1]);
  assert.equal(layerAlpha(lb, 4), 0.25, 'half way through its fade, at half opacity');
  assert.equal(layerAlpha(lb, 6), 0.5);
  assert.equal(layerAlpha({ ...lb, fadeOut: 1 }, 6.5), 0.25);
  const noRoom = insertLayers([a, { ...b, from: 0 }], 100)[1];
  assert.deepEqual([noRoom.start, noRoom.fadeIn], [4, 0.5], 'with no picture before its in point the dissolve starts at the cut');
});

test('layers: a dip has no overlap; the clip before goes to the colour by the cut, the next comes up from it', () => {
  const a = { id: 'a', file: f, start: 0, duration: 10, length: 4 };
  const b = { id: 'b', file: f, start: 4, duration: 10, from: 3, length: 3, dissolve: 1, dip: 'white' as const };
  const [la, lb] = insertLayers([a, b], 100);
  assert.deepEqual([la.end, la.dipOut], [4, { seconds: 0.5, color: 'white' }]);
  assert.deepEqual([lb.start, lb.from, lb.fadeIn, lb.dipIn], [4, 3, 0, { seconds: 0.5, color: 'white' }]);
  assert.equal(layerDip(la, 3), null);
  assert.deepEqual(layerDip(la, 3.75), { color: 'white', amount: 0.5 });
  assert.deepEqual(layerDip(lb, 4), { color: 'white', amount: 1 });
  assert.deepEqual(layerDip(lb, 4.25), { color: 'white', amount: 0.5 });
  assert.equal(dipCss(layerDip(lb, 4.25)), 'invert(1) brightness(0.5000) invert(1)');
  assert.equal(dipCss({ color: 'black', amount: 0.25 }), 'brightness(0.7500)');
  assert.equal(dipCss(null), '');
});

test('transitions: a kind sets dissolve and dip together, none takes both off, a length is kept', () => {
  const b: VideoInsert = { id: 'b', file: f, start: 4, duration: 10 };
  assert.equal(transitionKind(b), null);
  const black = withTransition(b, 'black');
  assert.deepEqual([black.dissolve, black.dip, transitionKind(black)], [1, 'black', 'black']);
  const longer = withTransition({ ...black, dissolve: 2 }, 'dissolve');
  assert.deepEqual([longer.dissolve, longer.dip, transitionKind(longer)], [2, undefined, 'dissolve']);
  assert.deepEqual([withTransition(longer, null).dissolve, transitionKind({ ...b, dip: 'white' })], [undefined, null]);
});

test('moving transitions: a whip flies in smeared, a zoom blur shrinks to size, a light leak peaks then clears', () => {
  const a: VideoInsert = { id: 'a', file: f, start: 0, duration: 10, length: 4 };
  const b: VideoInsert = withTransition({ id: 'b', file: f, start: 4, duration: 10, from: 3 }, 'whipRight');
  assert.equal(transitionKind(b), 'whipRight');
  const [, lb] = insertLayers([a, b], 100);
  assert.equal(lb.reveal?.kind, 'whipRight');
  const early = revealCss(lb, lb.start + 0.01, 1000);
  assert.match(early.transform, /translateX\(9\d\.\d+%\)/);
  assert.match(early.filter ?? '', /blur/);
  assert.deepEqual(revealCss(lb, lb.start + lb.reveal!.seconds, 1000), { clipPath: '', transform: '' });
  const zoom = motionWipeAt('zoomBlur', 0);
  assert.deepEqual([zoom.zoom, zoom.show], [1.35, 0]);
  assert.equal(motionWipeAt('zoomBlur', 1).zoom, 1);
  assert.equal(motionWipeAt('lightLeak', 0.35).light, 1);
  assert.equal(motionWipeAt('lightLeak', 1).light, 0);
});

test('placement: fitted, zoomed and moved in frame pixels, crop moves the middle of what is kept', () => {
  const frame = { width: 1920, height: 1080 };
  const p = layerPlacement({ transform: { zoom: 0.5, x: 0.25, y: 0, rotation: 0 }, crop: { left: 0, right: 0, top: 0, bottom: 0 } }, { width: 1280, height: 720 }, frame);
  assert.deepEqual([p.w, p.h, p.keptWidth, p.centerX, p.centerY], [1920, 1080, 960, 1440, 540]);
  const c = layerPlacement({ transform: { zoom: 1, x: 0, y: 0, rotation: 0 }, crop: { left: 0.2, right: 0, top: 0, bottom: 0 } }, { width: 1920, height: 1080 }, frame);
  assert.deepEqual([c.keptWidth, c.centerX], [1536, 1152]);
  const tall = layerPlacement({ transform: { zoom: 1, x: 0, y: 0, rotation: 0 }, crop: { left: 0, right: 0, top: 0, bottom: 0 } }, { width: 1080, height: 1920 }, frame);
  assert.deepEqual([tall.w, tall.h], [607.5, 1080], 'a tall clip fits the frame height');
});

test('slip, slide, roll, ripple trim and ripple delete', () => {
  const a = { id: 'a', file: f, start: 0, duration: 10, from: 2, length: 3 };
  const b = { id: 'b', file: f, start: 3, duration: 10, from: 2, length: 3 };
  const c = { id: 'c', file: f, start: 6, duration: 10, from: 2, length: 3 };
  const all = [a, b, c];
  assert.equal(slipVideoInsert(b, 1).from, 1, 'dragging right shows earlier frames');
  assert.equal(slipVideoInsert(b, 5).from, 0, 'stops at the file start');
  assert.equal(slipVideoInsert(b, -50).from, 7, 'stops where the file ends');
  const slid = slideVideoInsert(b, 1, all, 100);
  const s = (id: string) => slid.find((x) => x.id === id)!;
  assert.deepEqual([s('a').length, s('b').start, s('c').start, s('c').from, s('c').length], [4, 4, 7, 3, 2]);
  const rolled = rollVideoInserts(a, b, -1, all);
  assert.deepEqual([rolled[0].length, rolled[1].start, rolled[1].from, rolled[1].length], [2, 2, 1, 4]);
  const rippled = rippleTrimVideoInsert(a, 'end', -1, all);
  assert.deepEqual(rippled.map((x) => x.start), [0, 2, 5]);
  const headRipple = rippleTrimVideoInsert(b, 'start', 1, all);
  assert.deepEqual([headRipple[1].start, headRipple[1].from, headRipple[1].length, headRipple[2].start], [3, 3, 2, 5]);
  assert.deepEqual(rippleDeleteVideoInsert(b, all, 100).map((x) => [x.id, x.start]), [['a', 0], ['c', 3]]);
  assert.equal(clipAfter(a, all, 100)?.id, 'b');
});

test('overwrite cuts what is under the new clip; insert pushes the rest of its track later', () => {
  const long = { id: 'long', file: f, start: 0, duration: 20, length: 10 };
  const other = { id: 'up', file: f, start: 0, duration: 20, length: 10, track: 3 };
  const fresh = { id: 'fresh', file: f, start: 4, duration: 5, length: 2 };
  const over = overwriteVideoInsert(fresh, [long, other], 100, ids());
  const pieces = over.list.filter((x) => (x.track ?? 2) === 2).sort((x, y) => x.start - y.start);
  assert.deepEqual(pieces.map((x) => [x.id, x.start, insertLength(x), insertFrom(x)]), [['long', 0, 4, 0], ['fresh', 4, 2, 0], ['new1', 6, 4, 6]]);
  assert.deepEqual(over.splitFrom, { new1: 'long' });
  assert.ok(over.list.some((x) => x.id === 'up' && x.start === 0), 'other tracks stay');
  const ins = insertVideoInsertRipple(fresh, [long], 100, ids());
  const pieces2 = ins.list.sort((x, y) => x.start - y.start);
  assert.deepEqual(pieces2.map((x) => [x.id, x.start, insertLength(x)]), [['long', 0, 4], ['fresh', 4, 2], ['new1', 6, 6]]);
});

test('keyframes: values glide between keys, stay with the clip when it is trimmed or split, and land on the layer', async () => {
  const { keyValue, withKey, withoutKey, keyIndexAt, transformAt, keyBase, insertLayers, layerAlpha, cleanKeys } = await import('./videoEdit.ts');
  const list = [{ t: 1, v: 1 }, { t: 3, v: 2 }];
  assert.equal(keyValue(list, 0, 9), 1, 'held before the first');
  assert.equal(keyValue(list, 2, 9), 1.5, 'straight between');
  assert.equal(keyValue(list, 5, 9), 2, 'held after the last');
  assert.equal(keyValue(undefined, 2, 9), 9, 'none: the plain value');

  let keys = withKey(null, 'zoom', 1, 1);
  keys = withKey(keys, 'zoom', 3, 2);
  keys = withKey(keys, 'zoom', 3.005, 2.5);
  assert.deepEqual(keys.zoom, [{ t: 1, v: 1 }, { t: 3, v: 2.5 }], 'half a frame away changes the same key');
  assert.equal(keyIndexAt(keys, 'zoom', 1.001), 0);
  assert.equal(transformAt({ zoom: 1, x: 0.1, y: 0, rotation: 0 }, keys, 2).zoom, 1.75);
  assert.equal(transformAt({ zoom: 1, x: 0.1, y: 0, rotation: 0 }, keys, 2).x, 0.1, 'unkeyed settings keep their value');
  assert.equal(withoutKey(withoutKey(keys, 'zoom', 1), 'zoom', 3), null, 'no keys left');
  assert.equal(cleanKeys({ zoom: [{ t: NaN, v: 1 }] }), null);

  const file = new File([], 'clip.mp4');
  // The file's first frame would be at 4 s (start 5, in point 2 s at 2x): keys count from there.
  const clip = { id: 'c', file, start: 5, duration: 20, from: 2, length: 4, speed: 2, keys: { opacity: [{ t: 1, v: 0 }, { t: 3, v: 1 }] } };
  assert.equal(keyBase(clip), 4);
  const trimmed = { ...clip, start: 6, from: 4, length: 3 };
  assert.equal(keyBase(trimmed), 4, 'a trimmed head keeps the keys on the same frames');
  const [layer] = insertLayers([clip], 100);
  assert.deepEqual(layer.keys?.opacity, [{ t: 5, v: 0 }, { t: 7, v: 1 }], 'on the timeline clock');
  assert.equal(layerAlpha(layer, 6), 0.5);
});

test('picked clips move together, keeping their tracks and gaps, and stop at clips that stay', () => {
  const file = new File([], 'clip.mp4');
  const a = { id: 'a', file, start: 1, duration: 2, track: 2 };
  const b = { id: 'b', file, start: 4, duration: 1, track: 3 };
  const stay = { id: 'stay', file, start: 6, duration: 2, track: 2 };
  const both = new Set(['a', 'b']);
  const moved = shiftVideoInserts([a, b, stay], both, 1.5, 20)!;
  assert.deepEqual(moved.map((c) => [c.id, c.start, c.track]), [['a', 2.5, 2], ['b', 5.5, 3], ['stay', 6, 2]]);
  // a would run into the clip that stays on V2.
  assert.equal(shiftVideoInserts([a, b, stay], both, 3.5, 20), null);
  assert.equal(shiftVideoInserts([a, b, stay], both, -1.5, 20), null);
  // Next to each other on one track, they move as one.
  const c = { id: 'c', file, start: 3, duration: 1, track: 2 };
  assert.deepEqual(shiftVideoInserts([a, c], new Set(['a', 'c']), 0.5, 20)!.map((x) => x.start), [1.5, 3.5]);
});

test('pasted clips land at the playhead with their gaps; a full track sends a copy up', () => {
  const file = new File([], 'clip.mp4');
  const a = { id: 'a', file, start: 1, duration: 2, track: 2 };
  const b = { id: 'b', file, start: 4, duration: 1, track: 2 };
  let n = 0;
  const copies = pasteVideoInserts([b, a], 10, [a, b], 30, () => `copy${++n}`);
  assert.deepEqual(copies.map(({ clip, from }) => [clip.start, clip.track, from]), [[10, 2, 'a'], [13, 2, 'b']]);
  const onTop = pasteVideoInserts([a], 1.5, [a, b], 30, () => 'x');
  assert.deepEqual(onTop.map(({ clip }) => [clip.id, clip.start, clip.track]), [['x', 1.5, 3]]);
});

const JOINED: { start: number; end: number; text: string; endHeld?: boolean }[] = [
  { start: 1, end: 3, text: 'a' },
  { start: 3, end: 5, text: 'b' },
  { start: 5, end: 7, text: 'c' },
];

test('closeCaptionGaps runs each caption on until the next starts', () => {
  const gaps = [
    { start: 1, end: 2, text: 'a' },
    { start: 3, end: 5.5, text: 'b' },
    { start: 5, end: 6, text: 'c' },
  ];
  assert.deepEqual(closeCaptionGaps(gaps).map((c) => [c.start, c.end]), [[1, 3], [3, 5], [5, 6]]);
  assert.equal(closeCaptionGaps(JOINED), JOINED);
});

test('holdCaptionGaps: voice leaves gaps, bridge closes only short ones, gap frames stay clear', () => {
  const cues = [
    { start: 0, end: 2, text: 'a' },
    { start: 2.6, end: 4, text: 'b' },
    { start: 7, end: 8, text: 'c' },
    { start: 8.02, end: 9, text: 'd' },
  ];
  assert.equal(holdCaptionGaps(cues, { mode: 'voice' }), cues);
  const at = (list: typeof cues) => list.map((c) => [c.start, c.end]);
  assert.deepEqual(at(holdCaptionGaps(cues, { mode: 'bridge', bridgeSeconds: 1 })), [[0, 2.6], [2.6, 4], [7, 8.02], [8.02, 9]]);
  assert.deepEqual(at(holdCaptionGaps(cues, { mode: 'hold' })), [[0, 2.6], [2.6, 7], [7, 8.02], [8.02, 9]]);
  // Two frames at 25 fps clear before the next: a gap already smaller is left alone, never shortened.
  assert.deepEqual(at(holdCaptionGaps(cues, { mode: 'hold', gapSeconds: 0.08 })), [[0, 2.52], [2.6, 6.92], [7, 8], [8.02, 9]]);
  // A hand-trimmed end keeps its gap even when bridging.
  const trimmed = cues.map((c, n) => (n === 0 ? { ...c, endHeld: true } : c));
  assert.deepEqual(at(holdCaptionGaps(trimmed, { mode: 'bridge' })).slice(0, 1), [[0, 2]]);
  // An overlap is cut at the next start, with the clear gap.
  assert.deepEqual(at(holdCaptionGaps([{ start: 0, end: 3, text: 'x' }, { start: 2, end: 4, text: 'y' }], { mode: 'bridge', gapSeconds: 0.1 })), [[0, 1.9], [2, 4]]);
});

test('dragCaption trims an end alone; trimmed shorter it keeps its gap, drawn out it holds again', () => {
  const shorter = dragCaption(JOINED, 1, 'end', -1);
  assert.deepEqual(shorter.map((c) => [c.start, c.end]), [[1, 3], [3, 4], [5, 7]]);
  assert.equal(shorter[1].endHeld, true);
  assert.deepEqual(closeCaptionGaps(shorter).map((c) => [c.start, c.end]), [[1, 3], [3, 4], [5, 7]]);
  assert.equal(dragCaption(shorter, 1, 'end', 0.5)[1].endHeld, undefined);
  // An edge stops at its neighbour.
  assert.equal(dragCaption(JOINED, 0, 'end', 9)[0].end, 3);
});

const SAID = [
  { start: 1.1, end: 1.5 },
  { start: 1.6, end: 2.4 },
  { start: 3.2, end: 3.6 },
  { start: 5.2, end: 5.9 },
];

test('fitCaptionsToVoice starts each caption on its first word and ends it on its last', () => {
  const cues = [
    { start: 1, end: 3, text: 'a b' },
    { start: 3, end: 5, text: 'c' },
    { start: 5, end: 7, text: 'd' },
  ];
  assert.deepEqual(fitCaptionsToVoice(cues, SAID).map((c) => [c.start, c.end]), [[1.1, 2.4], [3.2, 3.6], [5.2, 5.9]]);
  // Words that don't match one for one leave the caption as it is.
  const retyped = [{ start: 1, end: 3, text: 'a b extra' }];
  assert.equal(fitCaptionsToVoice(retyped, SAID), retyped);
  assert.equal(fitCaptionsToVoice(cues, []), cues);
  // A caption moved apart from its voice with Link off stays where it was put.
  const apart = [{ ...cues[0], voice: { line: 'L', at: 0, hash: 'h' } }, cues[1], cues[2]];
  assert.deepEqual(fitCaptionsToVoice(apart, SAID).map((c) => [c.start, c.end]), [[1, 3], [3.2, 3.6], [5.2, 5.9]]);
});

test('dragCaption with the voice moves an edge from word to word', () => {
  const cues = [{ start: 1.1, end: 3.6, text: 'a b c' }];
  assert.equal(dragCaption(cues, 0, 'end', -1, { words: SAID })[0].end, 2.4);
  assert.equal(dragCaption(cues, 0, 'start', 0.3, { words: SAID })[0].start, 1.6);
});

test('dragCaption slides a caption between touching neighbours, leaving no gap', () => {
  const moved = dragCaption(JOINED, 1, 'move', 0.5);
  assert.deepEqual(moved.map((c) => [c.start, c.end]), [[1, 3.5], [3.5, 5.5], [5.5, 7]]);
  assert.equal(dragCaption(JOINED, 1, 'move', 9)[1].end, 7 - MIN_CAPTION_SECONDS);
});

test('Generate boxes: a short gap is filled whole, a long one gets 4 s, boxes never cover clips or each other', async () => {
  const { boxInGap, boxAtPlayhead, dragBox, openStretchAt } = await import('./videoEdit.ts');
  const file = new File([], 'clip.mp4');
  const clips = [
    { id: 'a', file, start: 2, duration: 4 },
    { id: 'b', file, start: 13, duration: 4 },
  ];
  assert.deepEqual(boxInGap(clips, [], 9, 30, 2), { track: 2, start: 6, end: 13 }, 'a 7 s gap is filled whole');
  assert.deepEqual(boxInGap(clips, [], 20, 30, 2), { track: 2, start: 20, end: 24 }, 'a long gap: 4 s from the click');
  assert.deepEqual(boxInGap(clips, [], 29, 30, 2), { track: 2, start: 26, end: 30 }, 'kept inside the gap');
  assert.equal(boxInGap(clips, [], 3, 30, 2), null, 'not on a clip');
  const held = [{ track: 2, start: 7, end: 9 }];
  assert.equal(boxInGap(clips, held, 8, 30, 2), null, 'not on another box');
  assert.deepEqual(openStretchAt(clips, held, 10, 30, 2), { start: 9, end: 13 });
  assert.deepEqual(boxAtPlayhead(clips, [], 11, 30, 2), { track: 2, start: 11, end: 13 }, 'up to the next clip');
  assert.deepEqual(boxAtPlayhead(clips, [], 3, 30, 2), { track: 3, start: 3, end: 7 }, 'V2 is full there: V3');
  assert.deepEqual(boxAtPlayhead(clips, [], 3, 30, 3, new Set([3])), { track: 4, start: 3, end: 7 }, 'a locked track is skipped');
  assert.equal(boxAtPlayhead(clips, [], 30, 30, 2), null, 'not past the end');
  const box = { track: 2, start: 7, end: 10 };
  assert.deepEqual(dragBox(box, null, 5, clips, [], 30), { track: 2, start: 10, end: 13 }, 'moves up to the next clip');
  assert.deepEqual(dragBox(box, 'start', -5, clips, [], 30), { track: 2, start: 6, end: 10 }, 'the head stops at the clip before');
  assert.deepEqual(dragBox(box, 'end', -9, clips, [], 30), { track: 2, start: 7, end: 7.5 }, 'never under half a second');
});

test('Generate errors: a missing model, a bad key, a quota and an unknown error read plainly', async () => {
  const { explainGenerationError } = await import('./generationErrors.ts');
  const vertex = 'Media gateway request failed (404): litellm.NotFoundError: Vertex_aiException - { "error": { "code": 404, "message": "Publisher model `projects/x/locations/global/publishers/google/models/gemini-nano-banana-2.1` was not found or your project does not have access to it. Ensure you are using a valid model name and that the model is available in the specified region.", "status": "NOT_FOUND" } }';
  const missing = explainGenerationError(vertex, 'image', 'gemini-nano-banana-2.1');
  assert.equal(missing.title, "The image model isn't available");
  assert.match(missing.fix, /“gemini-nano-banana-2\.1”/);
  assert.match(missing.fix, /API settings → Image generation/);
  assert.match(missing.fix, /region/);
  assert.match(missing.said, /^Publisher model/);
  assert.equal(missing.details, vertex);
  assert.equal(explainGenerationError('Media gateway request failed (401): Unauthorized', 'video', 'veo-3').title, 'The gateway refused the key');
  assert.match(explainGenerationError('Media gateway request failed (401): Unauthorized', 'video').fix, /Video generation/);
  assert.equal(explainGenerationError('Media gateway request failed (429): RESOURCE_EXHAUSTED', 'image').title, 'Quota or rate limit reached');
  assert.equal(explainGenerationError('The prompt was blocked by safety filters', 'image').title, "The prompt was refused by the model's safety check");
  assert.equal(explainGenerationError('Failed to fetch', 'image').title, "Can't reach the gateway");
  assert.equal(explainGenerationError('Media gateway request failed (503): upstream down', 'image').title, 'The gateway had a problem on its side');
  const odd = explainGenerationError('Something odd', 'image');
  assert.equal(odd.title, "It didn't work");
  assert.equal(odd.fix, 'Something odd');
});

test('Generate boxes: saved boxes and takes come back clean, takes only for clips still there', async () => {
  const { cleanGenerations } = await import('./videoEdit.ts');
  const file = new File(['x'], 'a.mp4', { type: 'video/mp4' });
  const saved = cleanGenerations(
    {
      boxes: [
        { id: 'b1', track: 2, start: 1, end: 5, kind: 'video', prompt: 'sea', useFrame: true, reference: null, model: 'veo', error: '' },
        { id: 'bad', track: 2, start: 5, end: 4, kind: 'image', prompt: '', error: '' },
        { id: 'r1', track: 2, start: 0, end: 2, kind: 'image', prompt: 'x', error: '', retake: 'gone' },
      ],
      takes: { c1: { prompt: 'sea', kind: 'image', useFrame: false, reference: null, files: [file, 'nope', file], models: ['m1', 'm2'], shown: 9 }, gone: { files: [file] } },
    },
    new Set(['c1'])
  );
  assert.deepEqual(saved.boxes.map((b) => b.id), ['b1']);
  assert.equal(saved.boxes[0].model, 'veo');
  assert.deepEqual(Object.keys(saved.takes), ['c1']);
  assert.equal(saved.takes.c1.files.length, 2);
  assert.equal(saved.takes.c1.shown, 1);
  assert.deepEqual(cleanGenerations(null, new Set()), { boxes: [], takes: {} });
});

test('V1 cuts: Blade, leave a piece out, put it back, join', async () => {
  const { splitV1, toggleV1Piece, joinV1, v1Pieces, keptSpans, keptLength, skipRemoved } = await import('./videoEdit.ts');
  const whole = clampTrim(null, 60);
  const a = splitV1(whole, 10, 60)!;
  const b = splitV1(a, 20, 60)!;
  assert.deepEqual(b.splits, [10, 20]);
  assert.equal(splitV1(b, 20.01, 60), null, 'on a cut already');
  assert.equal(splitV1(b, 0.01, 60), null, 'at an end');
  assert.equal(isTrimmed(b, 60), true, 'cut points alone are kept');
  const out = toggleV1Piece(b, { start: 10, end: 20 }, 60)!;
  assert.deepEqual(out.removed, [{ start: 10, end: 20 }]);
  assert.deepEqual(v1Pieces(out).map((p) => p.removed), [false, true, false]);
  assert.deepEqual(keptSpans(out), [{ start: 0, end: 10 }, { start: 20, end: 60 }]);
  assert.equal(keptLength(out), 50);
  assert.equal(skipRemoved(12, out), 20);
  assert.equal(skipRemoved(12, out, true), 9.999);
  assert.equal(skipRemoved(25, out), 25);
  assert.equal(joinV1(out, 10, 60), null, 'a kept piece and a removed one stay apart');
  const back = toggleV1Piece(out, { start: 10, end: 20 }, 60)!;
  assert.equal(back.removed, undefined);
  assert.deepEqual(joinV1(back, 10, 60)!.splits, [20]);
  // Never everything out.
  assert.equal(toggleV1Piece(clampTrim(null, 60), { start: 0, end: 60 }, 60), null);
  // The ends move: removed pieces stay inside them.
  assert.deepEqual(clampTrim({ ...out, start: 15 }, 60), { start: 15, end: 60, splits: [20], removed: [{ start: 15, end: 20 }] });
});

test('Scene detect: V1 cut at every shot change, inside the trim, none twice', async () => {
  const { splitV1AtShots, splitV1 } = await import('./videoEdit.ts');
  const trim = splitV1(clampTrim({ start: 2, end: 50 }, 60), 10, 60)!;
  const { trim: cut, added } = splitV1AtShots(trim, [30, 1, 10.01, 20, 55], 60);
  assert.deepEqual(cut.splits, [10, 20, 30], 'outside the trim and on a cut already skipped');
  assert.equal(added, 2);
  assert.equal(cut.removed, undefined, 'nothing left out');
});

test('compound clips: made, copied as a new one, tidied, broken apart', async () => {
  const { makeCompound, breakCompound, tidyCompounds, compoundMembers, pasteVideoInserts } = await import('./videoEdit.ts');
  const file = new File(['x'], 'a.mp4');
  const clips = [
    { id: 'a', file, start: 0, duration: 4, track: 2 },
    { id: 'b', file, start: 4, duration: 4, track: 3 },
    { id: 'c', file, start: 9, duration: 2, track: 2 },
  ];
  assert.equal(makeCompound(clips, new Set(['a']), 'k', 'One'), clips, 'one clip is no compound');
  const made = makeCompound(clips, new Set(['a', 'b']), 'k', ' Intro ');
  assert.deepEqual(compoundMembers(made, 'k').map((c) => c.id), ['a', 'b']);
  assert.equal(made[0].compound?.name, 'Intro');
  let n = 0;
  const pasted = pasteVideoInserts(made.slice(0, 2), 20, made, 60, () => `new${n++}`);
  const ids = new Set(pasted.map((p) => p.clip.compound?.id));
  assert.equal(ids.size, 1, 'the copies are one compound');
  assert.ok(!ids.has('k'), 'a new one, not the first');
  const alone = pasteVideoInserts([made[0]], 30, made, 60, () => `x${n++}`);
  assert.equal(alone[0].clip.compound, undefined, 'one clip copied out of a compound is single');
  const left = tidyCompounds(made.filter((c) => c.id !== 'b'));
  assert.equal(left[0].compound, undefined, 'a compound of one is single again');
  assert.ok(breakCompound(made, 'k').every((c) => !c.compound));
});

test('keyframe eases, moving a keyframe time, crop keys and dynamic zoom', async () => {
  const { keyValue, cleanKeys, withEase, easeAt, withKey, moveKeyTime, cropAt, dynamicZoomKeys, shiftKeys, mainKeys } = await import('./videoEdit.ts');
  assert.ok(keyValue([{ t: 0, v: 0, e: 'out' }, { t: 2, v: 1 }], 1, 9) > 0.5, 'ease out is past half at the middle');
  // Eases survive cleaning, shifting and changing the value; linear is not stored.
  const keys = cleanKeys({ zoom: [{ t: 0, v: 1, e: 'inOut' }, { t: 2, v: 2, e: 'linear' }], x: [{ t: 0, v: 0, e: 'bogus' }] });
  assert.deepEqual(keys, { zoom: [{ t: 0, v: 1, e: 'inOut' }, { t: 2, v: 2 }], x: [{ t: 0, v: 0 }] });
  assert.equal(shiftKeys(keys, 1)?.zoom?.[0].e, 'inOut');
  assert.equal(withKey(keys, 'zoom', 0, 1.5).zoom?.[0].e, 'inOut');
  assert.equal(easeAt(keys, 0), 'mixed');
  const eased = withEase(keys, 0, 'hold');
  assert.equal(easeAt(eased, 0), 'hold');
  assert.equal(easeAt(withEase(eased, 0, 'linear'), 0), 'linear');
  // Dragging a keyframe time moves every setting there and stops short of its neighbours.
  const three = cleanKeys({ zoom: [{ t: 0, v: 1 }, { t: 1, v: 2 }, { t: 2, v: 3 }], x: [{ t: 1, v: 0.1 }] });
  const moved = moveKeyTime(three, 1, 1.4);
  assert.equal(moved.at, 1.4);
  assert.deepEqual(moved.keys?.zoom?.map((k) => k.t), [0, 1.4, 2]);
  assert.deepEqual(moved.keys?.x?.map((k) => k.t), [1.4]);
  assert.ok(moveKeyTime(three, 1, 5).at < 2, 'not past the next keyframe');
  // Crop keys: each side from its keys, the rest plain, held in range.
  const crop = cropAt({ left: 0.1, right: 0, top: 0, bottom: 0 }, { cropRight: [{ t: 0, v: 0 }, { t: 2, v: 0.4 }] }, 1);
  assert.deepEqual(crop, { left: 0.1, right: 0.2, top: 0, bottom: 0 });
  assert.equal(mainKeys({ keys: { zoom: [{ t: 0, v: 1 }], cropLeft: [{ t: 0, v: 0.2 }] } })?.cropLeft, undefined, 'V1 has no crop keys');
  // Dynamic zoom: two keyframes at the ends, easing in and out, keeping other keyframes.
  const dz = dynamicZoomKeys({ rotation: [{ t: 0, v: 5 }], zoom: [{ t: 0.5, v: 3 }] }, { zoom: 1, x: 0, y: 0, rotation: 0 }, 1, 5, 'in');
  assert.deepEqual(dz?.zoom, [{ t: 1, v: 1, e: 'inOut' }, { t: 5, v: 1.15 }]);
  assert.deepEqual(dz?.rotation, [{ t: 0, v: 5 }]);
  const pan = dynamicZoomKeys(null, { zoom: 1, x: 0, y: 0, rotation: 0 }, 0, 4, 'panLeft');
  assert.ok((pan?.x?.[0].v ?? 0) > 0 && (pan?.x?.[1].v ?? 0) < 0, 'pans left');
  assert.ok(Math.abs(pan?.x?.[0].v ?? 1) <= (1.15 - 1) / 2, 'no edge shows');
});

test('pack 5: stills, blur boxes, blend modes and stabilise reach the layers', async () => {
  const { stillClip, isImageFile, insertLayers, insertLength, blurSigma, blurBox, clipBlend, STILL_SECONDS } = await import('./videoEdit.ts');
  assert.ok(isImageFile({ name: 'logo.png', type: 'image/png' }));
  assert.ok(isImageFile({ name: 'logo.JPG', type: '' }));
  assert.ok(!isImageFile({ name: 'a.svg', type: 'image/svg+xml' }), 'no SVG');
  assert.ok(!isImageFile({ name: 'clip.mp4', type: 'video/mp4' }));
  const file = new File([], 'logo.png', { type: 'image/png' });
  const img = stillClip('i', file, 2, 3, 'image');
  assert.equal(img.freeze, true);
  assert.equal(insertLength(img), STILL_SECONDS);
  const blur = stillClip('b', file, 0, 2, 'blur');
  assert.deepEqual(blurBox(blur), { w: 0.25, h: 0.34 });
  assert.deepEqual(blurBox({ box: { w: 5, h: -1 } }), { w: 1, h: 0.02 }, 'held in range');
  assert.equal(clipBlend({ blend: 'nonsense' as never }), 'normal');
  assert.ok(blurSigma(1, 2160) > blurSigma(1, 1080), 'stronger on a bigger frame');
  const layers = insertLayers([img, { ...blur, blend: 'screen' }, { id: 'v', file: new File([], 'v.mp4'), start: 10, duration: 5, blend: 'multiply', stabilise: true }], 60);
  const byId = Object.fromEntries(layers.map((l) => [l.id, l]));
  assert.equal(byId.i.still, 'image');
  assert.equal(byId.b.still, 'blur');
  assert.equal(byId.b.blend, undefined, 'a blur box has no blend');
  assert.deepEqual(byId.b.box, { w: 0.25, h: 0.34 });
  assert.equal(byId.v.blend, 'multiply');
  assert.equal(byId.v.stabilise, true);
});

import {makeCompound,breakCompound} from './videoEdit.ts'
import {pictureEdl} from './editWorkspace.ts'
test('a nested compound restores child groups after unpacking',()=>{
 const clips=['a','b','c'].map((id,i)=>({id,start:i,duration:1,file:new File([],id)}))
 const first=makeCompound(clips,new Set(['a','b']),'child','First')
 const nested=makeCompound(first,new Set(['a','b','c']),'parent','Outer')
 assert.equal(nested[0].compound?.children?.[0].id,'child')
 assert.deepEqual(breakCompound(nested,'parent'),first)
})
test('CMX drops removed ranges and retains source time',()=>{
 const edl=pictureEdl('test','sample.mp4',{start:0,end:5,removed:[{start:1,end:3}]},[],1,25)
 assert.ok(edl.includes('00:00:03:00  00:00:05:00  00:00:01:00  00:00:03:00'))
})

test('timeline and bin classify external files with generic types and distinguish audio WebM', async () => {
  const { kindOf, AUDIO_ACCEPT, VIDEO_ACCEPT } = await import('./timelineMedia.ts');
  for (const type of ['', 'application/octet-stream']) {
    assert.equal(kindOf({ name: 'mix.WAV', type }), 'audio');
    assert.equal(kindOf({ name: 'music.M4A', type }), 'audio');
    assert.equal(kindOf({ name: 'camera.MXF', type }), 'video');
    assert.equal(kindOf({ name: 'logo.PNG', type }), 'image');
    assert.equal(kindOf({ name: 'notes.txt', type }), null);
  }
  assert.equal(kindOf({ name: 'sound.webm', type: 'audio/webm' }), 'audio');
  assert.equal(kindOf({ name: 'clip.webm', type: 'video/webm' }), 'video');
  assert.ok(AUDIO_ACCEPT.includes('.m4a'));
  assert.ok(VIDEO_ACCEPT.includes('.mxf'));
});

test('timeline resolves bin IDs and preserves multi-file desktop drops without duplicates', async () => {
  const { droppedFiles, MEDIA_DRAG_TYPE } = await import('./timelineMedia.ts');
  const sound = new File([], 'mix.wav');
  const clip = new File([], 'clip.mp4');
  const data = (files: File[], id = '') => ({
    files, getData: (type: string) => type === MEDIA_DRAG_TYPE ? id : '',
    items: files.map(file => ({ kind: 'file', getAsFile: () => file })),
  }) as unknown as DataTransfer;
  const resolve = (id: string) => id === 'music' ? sound : undefined;
  assert.equal(droppedFiles(data([], 'music'), resolve)[0], sound);
  assert.equal(droppedFiles(data([sound], 'music'), resolve).length, 1);
  assert.deepEqual(droppedFiles(data([clip, sound]), resolve).map(f => f.name), ['clip.mp4', 'mix.wav']);
  assert.equal(droppedFiles(data([clip], 'missing'), resolve)[0], clip);
  const itemsOnly = { ...data([clip]), files: data([]).files };
  assert.equal(droppedFiles(itemsOnly)[0], clip);
});

test('video imports skip locked and occupied tracks above V64', () => {
  const file = new File([], 'video.mp4');
  const clip = { id: 'new', file, duration: 8, start: 1 };
  const busy = Array.from({ length: 80 }, (_, i) => ({ ...clip, id: String(i), track: i + 2 }));
  assert.equal(freeVideoTrack(clip, busy, 9, 2, [82, 83]), 84);
  assert.equal(freeVideoTrack({ ...clip, start: 9 }, busy, 17, 2, [2]), 3);
});

test('the timeline extends through silent video, stills, trims and speed changes', async () => {
  const { videoTimelineEnd, stillClip } = await import('./videoEdit.ts');
  const file = new File([], 'insert.mp4');
  const clip = { id: 'first', file, start: 10, duration: 12, from: 2, speed: 2 };
  assert.equal(videoTimelineEnd([clip], 10), 15);
  assert.equal(videoTimelineEnd([clip], 18), 18);
  const second = { ...clip, id: 'second', start: 15, length: 2 };
  assert.equal(videoTimelineEnd([clip, second], 10), 17);
  const still = stillClip('still', file, 17, 3, 'image', 4);
  assert.equal(videoTimelineEnd([still, second, clip], 10), 21);
  assert.equal(videoTimelineEnd([]), 0);
});

test('paste at the original end keeps the copied interval clear of locked video tracks', async () => {
  const { videoTimelineEnd } = await import('./videoEdit.ts');
  const file = new File([], 'shot.mp4');
  const source = { id:'a', start:0, duration:12, track:2, file };
  const copies = pasteVideoInserts([source],12,[source],Infinity,()=>'b',[2,3]);
  assert.equal(copies[0].clip.track,4);
  assert.equal(copies[0].clip.start,12);
  assert.equal(videoTimelineEnd(copies.map(c=>c.clip)),24);
});

test('the master remembers surround sends and clamps invalid signal controls', async () => {
  const { normalizeVideoMix, flatMaster } = await import('./videoEdit.ts');
  const mix = normalizeVideoMix({master:{...flatMaster, layout:'7.1.4', rearDb:6, heightDb:-18, highPass:500, ceilingDb:-1, gateDb:-95}});
  const master = mix.master!;
  assert.equal(master.layout,'7.1.4');
  assert.equal(master.rearDb,0);
  assert.equal(master.heightDb,-18);
  assert.equal(mix.sound?.dub?.lowCut,300);
  assert.equal(master.ceilingDb,-1);
  assert.equal(mix.sound?.dub?.gate,-80);
});

test('sound set on the old master moves to the dub and the master EQ once, and stays put', async () => {
  const { normalizeVideoMix, flatMaster } = await import('./videoEdit.ts');
  const once = normalizeVideoMix({ master: { ...flatMaster, voice: -3, bass: 4, treble: -2, threshold: -20, bed: -6 } });
  assert.deepEqual(once.sound, { dub: { gain: -3 }, master: { eq: [4, 0, 0, 0, -2], comp: { threshold: -20, ratio: 3, attack: 15, release: 180, makeup: 0 } } });
  assert.equal(once.master?.bed, -6);
  assert.equal(once.master?.bass, 0);
  assert.deepEqual(normalizeVideoMix(once), once);
  assert.equal(normalizeVideoMix({ sound: { dub: { gain: 0, eq: [0, 0, 0, 0, 0] } } }).sound, undefined);
});

test('nothing is turned down under the dub unless the project asks for it', async () => {
  const { duckedTracks, normalizeVideoMix } = await import('./videoEdit.ts');
  assert.equal(normalizeVideoMix(null).duck, false);
  // Saved while it was on in every project.
  const old = normalizeVideoMix({ duck: true });
  assert.deepEqual([old.duck, duckedTracks(old)], [false, []]);
  // Its own switch, or a dip set by hand, keeps it.
  assert.deepEqual(duckedTracks(normalizeVideoMix({ sound: { music: { duck: true } } })), ['music']);
  const byHand = normalizeVideoMix({ duck: true, sound: { music: { duckDb: -6 } } });
  assert.deepEqual(duckedTracks(byHand), ['music']);
  assert.deepEqual(normalizeVideoMix(byHand), byHand);
});
