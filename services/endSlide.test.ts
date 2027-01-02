import assert from 'node:assert/strict';
import test from 'node:test';
import { changeEndSlide, endSlideOn, endingOnTimeline, freshNow, lengthFrom, movedByHand, putEndSlide, slideByHand, soundsUnder, spokenBefore, takeOffEndSlide, withEndSlideFollowing, withLengthOf, type EndSlideOn } from './endSlide.ts';
import { lightJob, packJob } from './projectArchive.ts';
import { editEdge, piecesOf, rippleMap } from './v1Runs.ts';
import { afterTime, moveAfter } from './wholeTimeline.ts';
import { arrangeV1 } from './v1Arrange.ts';
import { clampTrim, insertLength, insertTrack, stillClip, videoInsertEnd } from './videoEdit.ts';

const file = (name: string) => new File(['x'], name, { type: 'image/png' });
const reel = { start: 44.13, end: 50.67, fade: 0.28, black: true };
const line = (srcStart: number, srcEnd: number, placedEnd: number | null, more = {}) => ({ srcStart, srcEnd, placedStart: srcStart, placedEnd, ...more });
const report = (...units: unknown[]) => ({ units }) as never;
const slide = (more: Partial<EndSlideOn> = {}): Omit<EndSlideOn, 'put'> => ({
  setId: 's', name: 'Offer', language: 'Hindi', shape: '9:16', kind: 'image', clips: { slide: 'es' }, ending: reel, after: 50.67, sound: 'music', aspect: 9 / 16, zoom: 1, backed: false,
  files: { slide: file('End slide.png'), talk: file('Last frame.jpg'), black: file('Black.png') }, ...more,
});
/** What a change makes of the project. */
const on = <T extends object>(job: T, updates: object) => ({ ...job, ...updates }) as T & any;
const job = (more = {}) => ({ syncReport: report(line(38.9, 43.56, 43.5)), ...more }) as any;
const clip = (j: any, id: string) => j.videoInserts.find((c: any) => c.id === id);

test('it goes over the original’s, as long, black behind it while it comes up, and comes off without a trace', () => {
  const was = job({ videoInserts: [stillClip('logo', file('logo.png'), 0, 2, 'image', 50)] });
  const now = on(was, putEndSlide(was, slide()));
  const es = clip(now, 'es');
  assert.deepEqual([es.start, videoInsertEnd(es, Infinity), es.fadeIn, es.ownColor], [44.13, 50.67, 0.28, true]);
  const under = clip(now, 'es-under');
  assert.deepEqual([under.still, under.start, insertLength(under)], ['solid', 44.13, 0.28]);
  // Over everything that was there.
  assert.ok(insertTrack(es) > insertTrack(under) && insertTrack(under) > 2);
  assert.ok(endSlideOn(now) && !movedByHand(now, now.endSlide.on));
  const off = on(now, takeOffEndSlide(now));
  assert.deepEqual(off.videoInserts, was.videoInserts);
  assert.deepEqual(off.endSlide, { off: true });
});

test('a line that gets longer makes it wait on the talk’s last picture, in the same change; a shorter one brings it back', () => {
  const now = on(job(), putEndSlide(job(), slide()));
  const late = on(now, withEndSlideFollowing(now, { syncReport: report(line(38.9, 43.56, 45.33)) }));
  assert.deepEqual([clip(late, 'es').start, videoInsertEnd(clip(late, 'es'), Infinity)], [45.43, 50.67]);
  const under = clip(late, 'es-under');
  assert.deepEqual([under.still, under.start, under.file.name], ['image', 44.13, 'Last frame.jpg']);
  const back = on(late, withEndSlideFollowing(late, { syncReport: report(line(38.9, 43.56, 43.5)) }));
  assert.deepEqual(back.videoInserts, now.videoInserts);
  // Nothing of it changes: nothing is touched.
  const small = { syncReport: report(line(38.9, 43.56, 43.4)) };
  assert.equal(withEndSlideFollowing(now, small), small);
});

test('moved by hand it is the user’s: it does not go with the dub, until its length is asked for again', () => {
  const now = on(job(), putEndSlide(job(), slide()));
  now.videoInserts = now.videoInserts.map((c: any) => (c.id === 'es' ? { ...c, start: 46, transform: { zoom: 1.2 } } : c));
  assert.ok(movedByHand(now, now.endSlide.on));
  const change = { syncReport: report(line(38.9, 43.56, 45.33)) };
  assert.equal(withEndSlideFollowing(now, change), change);
  const again = on(now, changeEndSlide(now, { own: null }));
  assert.deepEqual([clip(again, 'es').start, clip(again, 'es').transform], [44.13, { zoom: 1.2 }]);
});

test('its own length: shorter ends the video with it, longer goes past, and back puts the trim away', () => {
  const now = on(job(), putEndSlide(job(), slide()));
  const short = on(now, changeEndSlide(now, { own: 3 }));
  assert.deepEqual(short.videoTrim, { start: 0, end: 47.13 });
  assert.equal(endingOnTimeline({ ...reel }, short)?.start, 44.13);
  const long = on(short, changeEndSlide(short, { own: 9 }));
  assert.equal(long.videoTrim, null);
  assert.equal(videoInsertEnd(clip(long, 'es'), Infinity), 53.13);
  assert.equal(on(short, takeOffEndSlide(short)).videoTrim, null);
  // A trim of the user's own stays as it was.
  const cut = job({ videoTrim: { start: 2, end: 50.67 } });
  const mine = on(cut, putEndSlide(cut, slide({ own: 3 })));
  assert.deepEqual(mine.videoTrim, { start: 2, end: 47.13 });
  assert.deepEqual(on(mine, takeOffEndSlide(mine)).videoTrim, { start: 2, end: 50.67 });
});

test('the length for every reel: kept as it was when put on, told from one of this video only, and given up for the original’s', () => {
  const now = on(job(), putEndSlide(job(), slide({ own: 7, every: true })));
  assert.equal(videoInsertEnd(clip(now, 'es'), Infinity), 51.13);
  assert.deepEqual([lengthFrom(now.endSlide.on, 7), lengthFrom(now.endSlide.on, 8), lengthFrom(now.endSlide.on, null)], ['all', 'own', 'own']);
  // A late last word moves it, and it stays as long.
  const late = on(now, withEndSlideFollowing(now, { syncReport: report(line(38.9, 43.56, 45.33)) }));
  assert.deepEqual([clip(late, 'es').start, insertLength(clip(late, 'es')), late.endSlide.on.every], [45.43, 7, true]);
  // Its sound changed, it is still the one for all.
  assert.equal(on(now, changeEndSlide(now, { sound: 'none' })).endSlide.on.every, true);
  // The same seconds for this video only, and as the original's.
  const only = on(now, changeEndSlide(now, { own: 7 }));
  assert.deepEqual([lengthFrom(only.endSlide.on, 7), insertLength(clip(only, 'es'))], ['own', 7]);
  const back = on(now, changeEndSlide(now, { own: null, every: true }));
  assert.deepEqual([back.endSlide.on.own, back.endSlide.on.every, insertLength(clip(back, 'es'))], [undefined, undefined, 6.54]);
  assert.equal(lengthFrom(back.endSlide.on, 7), 'original');
});

test('another slide, or another shape of picture: the length goes along unless it was the one for all reels', () => {
  const was = (more: Partial<EndSlideOn>) => ({ ...slide(more), put: { start: 0, length: 0 } });
  const lengthOf = (f: Omit<EndSlideOn, 'put'>, w: EndSlideOn | null) => {
    const { own, every } = withLengthOf(f, w);
    return [own, every];
  };
  const reelNow = slide({ own: 8, every: true });
  assert.deepEqual(lengthOf(reelNow, null), [8, true]);
  assert.deepEqual(lengthOf(reelNow, was({})), [undefined, undefined]);
  assert.deepEqual(lengthOf(reelNow, was({ own: 5 })), [5, undefined]);
  assert.deepEqual(lengthOf(reelNow, was({ own: 7, every: true })), [7, true]);
  const wide = slide({ aspect: 16 / 9, own: 10, every: true });
  assert.deepEqual(lengthOf(wide, was({ own: 7, every: true })), [10, true]);
  assert.deepEqual(lengthOf(wide, was({})), [10, true]);
  assert.deepEqual(lengthOf(wide, was({ own: 5 })), [5, undefined]);
});

const music = () => ({
  'audio:m': { locked: true, audio: { file: 'f', track: 't' }, parts: [{ id: 'p', start: 0, from: 1, to: 51, rate: 1, gainDb: -18, fadeIn: 0, fadeOut: 2, muted: false }] },
});
test('silence under it cuts the music there and gives it back whole', () => {
  const key = Object.keys(music())[0];
  const was = job({ syncEdits: music(), syncAudioTracks: [{ id: 't', name: 'Music', color: '#fff', gainDb: 0 }], syncAudioFiles: [{ id: 'f', name: 'm.wav', duration: 60 }] });
  if (!soundsUnder(was, 44)) return assert.fail('the music is not seen under it');
  const now = on(was, putEndSlide(was, slide({ sound: 'none' })));
  const parts = now.syncEdits[key].parts;
  assert.deepEqual(parts.map((p: any) => [p.start, Math.round(p.from * 100) / 100, Math.round(p.to * 100) / 100, p.muted]), [[0, 1, 45.13, false], [44.13, 45.13, 51, true]]);
  const heard = on(now, changeEndSlide(now, { sound: 'music' }));
  assert.deepEqual(heard.syncEdits, was.syncEdits);
  assert.deepEqual(on(now, takeOffEndSlide(now)).syncEdits, was.syncEdits);
  // It moves with the slide.
  const late = on(now, withEndSlideFollowing(now, { syncReport: report(line(38.9, 43.56, 45.33)) }));
  assert.deepEqual(late.syncEdits[key].parts.map((p: any) => p.start), [0, 45.43]);
});

test('a video slide much too short holds its last frame; one of another shape has black behind it', () => {
  const now = on(job(), putEndSlide(job(), slide({ kind: 'video', duration: 4, backed: true, ending: { ...reel, fade: 0 } })));
  assert.deepEqual([insertLength(clip(now, 'es')), clip(now, 'es-held').start, clip(now, 'es-held').freeze], [4, 48.13, true]);
  assert.deepEqual([clip(now, 'es-back').start, insertLength(clip(now, 'es-back'))], [44.13, 6.54]);
  assert.equal(on(now, takeOffEndSlide(now)).videoInserts ?? null, null);
});

test('what is said over the original’s slide does not move it; a line taken away does not count', () => {
  assert.equal(spokenBefore(report(line(38, 43, 43.2), line(45, 49, 50), line(30, 31, 60, { cutAway: true }), line(40, 41, null)), reel), 43.2);
});

test('what is said over the slide keeps it there until it ends, and follows when that changes; not for seconds of this video’s own', () => {
  const over = (end: number) => ({ syncReport: report(line(38.9, 43.56, 43.5), line(46, 49, end)) });
  const was = job(over(49.2));
  const now = on(was, putEndSlide(was, slide({ own: 3, every: true })));
  assert.deepEqual([videoInsertEnd(clip(now, 'es'), Infinity), now.videoTrim.end], [49.3, 49.3]);
  const longer = on(now, withEndSlideFollowing(now, over(52)));
  assert.deepEqual([videoInsertEnd(clip(longer, 'es'), Infinity), longer.videoTrim], [52.1, null]);
  assert.equal(videoInsertEnd(clip(on(now, changeEndSlide(now, { own: 3 })), 'es'), Infinity), 47.13);
  // The user's Out leaves the last line out: it does not count.
  const cut = job({ syncReport: report(line(38.9, 43.56, 43.5), line(55, 58, 58)), videoTrim: { start: 0, end: 52 } });
  const there = on(cut, putEndSlide(cut, slide({ after: 65 })));
  assert.deepEqual([videoInsertEnd(clip(there, 'es'), Infinity), there.videoTrim.end], [50.67, 52]);
});

test('a slide the user put there is seen, a picture under the whole video is not one', () => {
  const at = (start: number, seconds: number) => ({ videoInserts: [stillClip('x', file('x.png'), start, 2, 'image', seconds)] });
  assert.equal(slideByHand(at(44.27, 4.5), reel)?.id, 'x');
  assert.equal(slideByHand(at(0, 50), reel), null);
  assert.equal(slideByHand(at(48, 1), reel), null);
  const now = on(job(), putEndSlide(job(), slide()));
  assert.equal(slideByHand(now, reel), null);
});

test('V1 moved takes the ending with it; cut in it or off, there is none to cover', () => {
  assert.equal(endingOnTimeline(reel, { videoRuns: [{ at: 10, from: 0, to: 50.67 }] } as never)?.start, 54.13);
  // Its edge brought in, it is there as far as V1 goes; with next to nothing left, or its beginning gone, it is not.
  assert.equal(endingOnTimeline(reel, { videoRuns: [{ at: 0, from: 0, to: 46 }] } as never)?.end, 46);
  assert.equal(endingOnTimeline(reel, { videoRuns: [{ at: 0, from: 0, to: 45 }] } as never), null);
  assert.equal(endingOnTimeline(reel, { videoRuns: [{ at: 0, from: 0, to: 43 }, { at: 43, from: 45, to: 50.67 }] } as never), null);
  assert.equal(endingOnTimeline(reel, { videoTrim: { start: 0, end: 44 } } as never), null);
  assert.equal(endingOnTimeline({ ...reel, start: null }, {}), null);
});

/** How much of the slide the MP4 has: it ends at V1's Out. */
const inMp4 = (j: any) => {
  const end = videoInsertEnd(clip(j, 'es'), Infinity);
  return Math.round((Math.min(end, clampTrim(j.videoTrim, Math.max(50.67, end)).end) - clip(j, 'es').start) * 100) / 100;
};
test('with V1 cut or an In set, the MP4 has the whole slide, and the trim comes back as it was', () => {
  for (const videoTrim of [{ start: 2, end: 50.67 }, { start: 0, end: 50.67, splits: [20] }, { start: 0, end: 360000, splits: [20] }]) {
    const cut = job({ videoTrim });
    const long = on(cut, putEndSlide(cut, slide({ own: 9 })));
    assert.equal(inMp4(long), 9);
    assert.deepEqual(on(long, takeOffEndSlide(long)).videoTrim, videoTrim);
    const after = on(cut, putEndSlide(cut, slide({ ending: null })));
    assert.deepEqual([clip(after, 'es').start, inMp4(after)], [50.67, 5]);
    // A late last word on a wide video, whose slide keeps 5 s.
    const late = on(cut, putEndSlide(cut, slide({ aspect: 16 / 9 })));
    const later = on(late, withEndSlideFollowing(late, { syncReport: report(line(38.9, 43.56, 48)) }));
    assert.deepEqual([clip(later, 'es').start, inMp4(later)], [48.1, 5]);
  }
});

test('the user’s own Out: a slide after the video begins there, over black, and never brings the voice back', () => {
  const cut = job({ videoTrim: { start: 0, end: 44 } });
  const now = on(cut, putEndSlide(cut, slide({ ending: null })));
  assert.deepEqual([clip(now, 'es').start, inMp4(now), clip(now, 'es-under').still], [44, 5, 'solid']);
  assert.deepEqual(on(now, takeOffEndSlide(now)).videoTrim, { start: 0, end: 44 });
  const said = job({ videoTrim: { start: 0, end: 41 } });
  assert.throws(() => putEndSlide(said, slide({ ending: null })), /still speaks after your Out/);
  // An Out after the original's slide, before a black tail.
  const tail = job({ videoTrim: { start: 0, end: 52 } });
  const short = on(tail, putEndSlide(tail, slide({ after: 65, own: 3 })));
  assert.equal(short.videoTrim.end, 47.13);
  assert.deepEqual([on(short, changeEndSlide(short, { own: null })).videoTrim, on(short, takeOffEndSlide(short)).videoTrim], [{ start: 0, end: 52 }, { start: 0, end: 52 }]);
  // Set over the slide, it ends the video there until another length is asked for.
  const on2 = on(job(), putEndSlide(job(), slide()));
  // One past V1's end is kept as well.
  const nine = on(on2, changeEndSlide(on2, { own: 9 }));
  const past = { ...nine, videoTrim: { start: 0, end: 52 } };
  assert.equal(on(past, withEndSlideFollowing(past, { syncReport: report(line(38.9, 43.56, 45.33)) })).videoTrim.end, 52);
  const set = on(on2, { videoTrim: { start: 0, end: 48 } });
  const late = on(set, withEndSlideFollowing(set, { syncReport: report(line(38.9, 43.56, 45.33)) }));
  assert.deepEqual([clip(late, 'es').start, late.videoTrim.end], [45.43, 48]);
  assert.equal(inMp4(on(late, changeEndSlide(late, { own: 9 }))), 9);
});

test('its clip deleted, what came with it goes in the same change', () => {
  const was = job({ syncEdits: music(), syncAudioTracks: [{ id: 't' }], syncAudioFiles: [{ id: 'f', duration: 60 }] });
  const now = on(was, putEndSlide(was, slide({ kind: 'video', duration: 2, backed: true, own: 4, sound: 'none' })));
  assert.equal(now.videoInserts.length, 4);
  const gone = on(now, withEndSlideFollowing(now, { videoInserts: now.videoInserts.filter((c: any) => c.id !== 'es') }));
  assert.deepEqual([gone.videoInserts, gone.videoTrim, gone.endSlide], [null, null, { off: true }]);
  assert.deepEqual(gone.syncEdits, was.syncEdits);
  // A nested timeline made of it, and a step of Undo, are left as they are.
  const nest = { videoInserts: null, videoTimelines: { current: 'main', list: [{ id: 'main' }, { id: 'n' }] } } as any;
  assert.equal(withEndSlideFollowing(now, nest), nest);
  const undo = { videoInserts: null, projectHistory: {} } as any;
  assert.equal(withEndSlideFollowing(now, undo), undo);
});

test('a part taken out before it: it goes along, is not by hand, and its Inspector keeps it there', () => {
  for (const own of [undefined, 3]) {
    const was = { segments: [], ...job() };
    const now = on(was, putEndSlide(was, slide({ ...(own && { own }) })));
    // The dub goes along too, in a project with its bank.
    const cut = on(now, { ...withEndSlideFollowing(now, arrangeV1(now, rippleMap(10, 20), { source: 50.67, length: 50.67, link: true, ripple: true })), syncReport: report(line(28.9, 33.56, 33.5)) });
    const { on: there } = cut.endSlide;
    assert.ok(!movedByHand(cut, there));
    assert.deepEqual([there.ending.start, there.ending.end, there.after], [34.13, 40.67, 40.67]);
    const quiet = on(cut, changeEndSlide(cut, { sound: 'none' }));
    assert.deepEqual([clip(quiet, 'es').start, insertLength(clip(quiet, 'es'))], [34.13, own ?? 6.54]);
    assert.equal(quiet.videoTrim?.end, own && 37.13);
    assert.equal(on(cut, takeOffEndSlide(cut)).videoTrim ?? null, null);
  }
});

test('V1’s end brought in, and everything after a place moved on: the slide stays over the original’s and goes with the dub', () => {
  const source = 50.67;
  const was = { segments: [], ...job(), endingFound: { kind: 'slide', ...reel, out: 0, length: source, of: 'x' } } as any;
  const now = on(was, putEndSlide(was, slide()));
  for (const link of [true, false]) {
    const edge = editEdge(piecesOf([{ at: 0, from: 0, to: source }], null), source, { kind: 'end', at: 0, ripple: false }, -0.3)!;
    const cut = on(now, withEndSlideFollowing(now, arrangeV1(now, edge.map, { source, length: source, link, edge })));
    assert.ok(!movedByHand(cut, cut.endSlide.on));
    assert.deepEqual([cut.endSlide.on.ending.start, cut.endSlide.on.ending.end], [44.13, 50.37]);
    assert.equal(clip(on(cut, changeEndSlide(cut, { sound: 'none' })), 'es').start, 44.13);
    assert.equal(clip(on(cut, withEndSlideFollowing(cut, { syncReport: report(line(38.9, 43.56, 45.33)) })), 'es').start, 45.43);
    const back = { ...cut, videoRuns: null };
    assert.equal(videoInsertEnd(clip(on(back, changeEndSlide(back, { sound: 'none' })), 'es'), Infinity), 50.67);
  }
  const split = { ...now, videoTrim: { start: 0, end: source, splits: [20] } };
  const after = afterTime(split, 19.9, { source })!;
  const { updates } = moveAfter(split, after, 5, { source, length: source })!;
  const later = on(split, { ...withEndSlideFollowing(split, updates), syncReport: report(line(43.9, 48.56, 48.5)) });
  assert.deepEqual([clip(later, 'es').start, later.endSlide.on.ending.start, movedByHand(later, later.endSlide.on)], [49.13, 49.13, false]);
  assert.equal(clip(on(later, changeEndSlide(later, { sound: 'none' })), 'es').start, 49.13);
});

test('its own sound is heard only when asked for; laid again it stays under what is over it', () => {
  const sound = [{ id: 'es', name: 'a.mp4', blob: new Blob(['x']), duration: 6, sampleRate: 48000, channels: 2 }] as any;
  const now = on(job(), putEndSlide(job(), slide({ kind: 'video', duration: 6, sound: 'own' }), sound));
  const heard = (j: any) => j.syncEdits['audio:video:es'].parts.some((p: any) => !p.muted);
  const other = on(now, changeEndSlide(now, { sound: 'music' }));
  assert.deepEqual([heard(now), heard(other), heard(on(now, changeEndSlide(now, { sound: 'none' }))), heard(on(other, changeEndSlide(other, { sound: 'own' })))], [true, false, false, true]);
  // Its clip taken away by an undo, its file still there: there again, and the file once.
  const undone = { ...now, syncEdits: null, syncAudioTracks: null };
  const again = on(undone, changeEndSlide(undone, { sound: 'own' }, sound));
  assert.ok(heard(again));
  assert.equal(again.syncAudioFiles.length, 1);
  // Only its clip gone, the track still there.
  const bare = on({ ...now, syncEdits: null }, changeEndSlide({ ...now, syncEdits: null }, { sound: 'own' }, sound));
  assert.deepEqual([heard(bare), bare.syncAudioTracks.length], [true, 1]);
  const put = on(job(), putEndSlide(job(), slide()));
  const logo = on(put, { videoInserts: [...put.videoInserts, stillClip('logo', file('logo.png'), 40, 5, 'image', 11)] });
  assert.equal(insertTrack(clip(on(logo, changeEndSlide(logo, { own: 8 })), 'es')), insertTrack(clip(put, 'es')));
});

test('a timeline opened again has its slide after the dub’s last word of now; a light file has neither slide nor its files', async () => {
  const now = on(job(), putEndSlide(job(), slide()));
  const other = { ...now, syncReport: report(line(38.9, 43.56, 45.33)), videoInserts: null, endSlide: null, videoTimelines: { current: 'b', list: [{ id: 'main', held: {} }, { id: 'b', held: null }] } } as any;
  const back = { videoInserts: now.videoInserts, endSlide: now.endSlide, videoTrim: null, syncEdits: null, syncAudioTracks: null, videoTimelines: { current: 'main', list: [{ id: 'main', held: null }, { id: 'b', held: {} }] } } as any;
  assert.equal(clip(on(other, withEndSlideFollowing(other, back)), 'es').start, 45.43);
  const copy = { ...back, videoTimelines: { current: 'c', list: [...back.videoTimelines.list, { id: 'c', held: null }] } };
  assert.equal(withEndSlideFollowing(now, copy), copy);
  const short = on(job({ file: file('v.mp4') }), putEndSlide(job(), slide({ own: 3 })));
  const light = await lightJob(short);
  assert.deepEqual([light.endSlide, light.videoTrim, packJob(light).media.size], [null, null, 0]);
});

test('V1 cut while the slide was being made: it goes where the ending is now, or not at all', () => {
  const found = { kind: 'slide', ...reel, out: 0, length: 50.67, of: 'x' } as any;
  assert.deepEqual(freshNow(slide(), found, { videoRuns: [{ at: 0, from: 10, to: 50.67 }] } as any)?.ending, { start: 34.13, end: 40.67, fade: 0.28, black: true });
  assert.equal(freshNow(slide(), found, { videoTrim: { start: 0, end: 45 } } as any), null);
  assert.equal(freshNow(slide({ ending: null }), found, { videoTrim: { start: 0, end: 45 } } as any)?.after, 50.67);
});
