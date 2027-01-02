import assert from 'node:assert/strict';
import test from 'node:test';
import { changeEndSlide, endSlideOn, endingOnTimeline, lengthFrom, movedByHand, putEndSlide, slideByHand, soundsUnder, spokenBefore, takeOffEndSlide, withEndSlideFollowing, withLengthOf, type EndSlideOn } from './endSlide.ts';
import { insertLength, insertTrack, stillClip, videoInsertEnd } from './videoEdit.ts';

const file = (name: string) => new File(['x'], name, { type: 'image/png' });
const reel = { start: 44.13, end: 50.67, fade: 0.28, black: true };
const line = (srcStart: number, srcEnd: number, placedEnd: number | null, more = {}) => ({ srcStart, srcEnd, placedStart: srcStart, placedEnd, ...more });
const report = (...units: unknown[]) => ({ units }) as never;
const slide = (more: Partial<EndSlideOn> = {}): Omit<EndSlideOn, 'put'> => ({
  setId: 's', name: 'Offer', shape: '9:16', kind: 'image', clips: { slide: 'es' }, ending: reel, after: 50.67, sound: 'music', aspect: 9 / 16, zoom: 1, backed: false,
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
  assert.equal(endingOnTimeline(reel, { videoRuns: [{ at: 0, from: 0, to: 46 }] } as never), null);
  assert.equal(endingOnTimeline(reel, { videoTrim: { start: 0, end: 44 } } as never), null);
  assert.equal(endingOnTimeline({ ...reel, start: null }, {}), null);
});
