import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanFormat, cuesAfter, findFormat, formatSummary, hasRow, partsOfSpec, putFormat, readFormat, rowText, takeOffFormat, withoutRows, zoomTimes, type EditFormat, type PutContext } from './formats.ts';
import { DEFAULT_CAPTION_STYLE, normalizeCaptionStyle } from './captionStyle.ts';
import { newTextItem } from './textOverlay.ts';
import { stillClip } from './videoEdit.ts';

type Job = Parameters<typeof putFormat>[0];
const SAID = {
  captions: { place: 'bottom', color: '#fde047', keyWord: 'longest', keyColor: '#ef4444', weight: 'black', words: 4, lines: 1 },
  title: { seconds: 3 },
  logo: { seconds: 2, where: 'end' },
  zoomCutEvery: 5,
  look: 'warm',
  musicDb: -20,
} as const;
const format = (parts = partsOfSpec(SAID), rules = ''): EditFormat => cleanFormat({ id: 'f1', name: 'Sadhguru Reel', from: 'said', parts, rules })!;
const png = () => new File([new Uint8Array([1])], 'logo.png', { type: 'image/png' });
const music = (gainDb = -12) => ({
  syncAudioTracks: [{ id: 'background', name: 'Music', color: '#fff', gainDb }],
  syncEdits: { 'audio:background': { audio: { file: 'm', track: 'background' }, parts: [{ from: 0, to: 60, at: 0 }] } },
});
const empty = (more: object = {}): Job => ({ captionStyle: null, videoTexts: null, videoInserts: null, videoTracks: null, videoTrim: null, videoLooks: null, videoTransform: null, syncEdits: null, syncAudioTracks: null, syncAudioFiles: null, videoFormat: null, ...more }) as unknown as Job;
const ctx = (more: Partial<PutContext> = {}): PutContext => {
  let n = 0;
  return { length: 60, starts: [0, 4, 9, 13, 20, 26, 31, 37, 44, 50, 56], cues: { words: 8, lines: 2, chars: 42, seconds: 6 }, title: 'নদীর গল্প', logo: png(), newId: () => `n${++n}`, ...more };
};
const apply = (job: Job, updates: object) => ({ ...job, ...updates }) as Job;

test('what is said becomes the parts it names, and nothing else', () => {
  const parts = partsOfSpec({ captions: { color: '#fde047' } });
  assert.deepEqual(parts, { captions: { color: '#fde047' } });
  assert.equal(hasRow(parts, 'color'), true);
  assert.equal(hasRow(parts, 'place'), false);
  assert.deepEqual(partsOfSpec({ captions: { color: 'yellow', place: 'left' }, zoomCutEvery: 'often' }).pace, undefined);
  const all = partsOfSpec(SAID);
  assert.deepEqual(all.cues, { words: 4, lines: 1 });
  assert.equal(all.captions!.autoWord, 'longest');
  assert.equal(rowText(all, 'color'), 'Yellow');
  assert.equal(partsOfSpec({ logo: { size: 'small' } }, all).logo!.transform!.zoom, 0.2);
  assert.equal(rowText(all, 'logo'), 'At the end, 2 s, no picture yet');
});

test('a change said over a format keeps the rest, and null takes a part out', () => {
  const was = partsOfSpec(SAID);
  const now = partsOfSpec({ captions: { color: '#ffffff' }, title: null }, was);
  assert.equal(now.captions!.color, '#ffffff');
  assert.equal(now.captions!.autoWord, 'longest');
  assert.deepEqual(now.cues, was.cues);
  assert.equal(now.title, undefined);
  assert.deepEqual(now.pace, was.pace);
});

test('a row switched off is left to each video', () => {
  const parts = withoutRows(partsOfSpec(SAID), new Set(['color', 'music'] as const));
  assert.equal(hasRow(parts, 'color'), false);
  assert.equal(parts.music, undefined);
  const own = normalizeCaptionStyle({ ...DEFAULT_CAPTION_STYLE, color: '#38bdf8' });
  assert.equal(putFormat(empty({ captionStyle: own }), format(parts), ctx()).updates.captionStyle!.color, '#38bdf8');
});

test('a broken or empty format is not one', () => {
  assert.equal(cleanFormat({ id: 'a', name: 'x', parts: {} }), null);
  assert.equal(cleanFormat({ id: 'a', name: '', parts: partsOfSpec(SAID) }), null);
  assert.equal(cleanFormat({ id: 'a', name: 'x', parts: {}, rules: 'One yellow word a reel' })!.rules, 'One yellow word a reel');
  assert.equal(cleanFormat({ id: 'a', name: 'x', parts: { logo: { data: 'http://elsewhere/x.png' } } })!.parts.logo!.data, '');
});

test('a format is found by its name, however it is written', () => {
  const list = [format(), { ...format(), id: 'f2', name: 'Long talk' }, { ...format(), id: 'f3', name: 'Long interview' }];
  assert.equal(findFormat(list, 'sadhguru reel')!.id, 'f1');
  assert.equal(findFormat(list, 'Sadhguru')!.id, 'f1');
  assert.equal(findFormat(list, 'long'), null);
  assert.equal(findFormat(list, ''), null);
  assert.match(formatSummary(list[0]), /yellow, bottom, 4 words a line/);
});

test('put on a video: captions, title, logo, zoom cuts, colour and music in one change', () => {
  const job = empty(music());
  const { updates, render, done, needs } = putFormat(job, format(), ctx());
  const cues = updates.videoFormat!.cues!.put;
  assert.deepEqual(needs, []);
  assert.equal(updates.captionStyle!.color, '#fde047');
  assert.deepEqual([updates.videoTexts![0].text, updates.videoTexts![0].start, updates.videoTexts![0].end], ['নদীর গল্প', 0, 3]);
  const [logo] = updates.videoInserts!;
  assert.deepEqual([logo.start, logo.length, logo.still], [58, 2, 'image']);
  assert.deepEqual([updates.videoLooks![0].look, updates.videoLooks![0].start, updates.videoLooks![0].end], ['warm', 0, 60]);
  const zoom = updates.videoTransform!.keys!.zoom!;
  assert.ok(zoom.length > 5 && zoom.every((k) => k.e === 'hold'));
  assert.ok(zoom.slice(1).every((k) => ctx().starts.includes(k.t)));
  assert.equal(updates.syncAudioTracks![0].gainDb, -20);
  assert.equal(render, true);
  assert.deepEqual([cues.words, cues.lines], [4, 1]);
  assert.ok(done.length >= 8);
});

test('it says what it needs, and never invents a title or a logo', () => {
  const { updates, needs } = putFormat(empty(), format(), ctx({ title: ' ', logo: null }));
  assert.deepEqual(needs.map((n) => n.row), ['title', 'logo', 'music']);
  assert.equal(updates.videoTexts, undefined);
  assert.equal(updates.videoInserts, undefined);
});

test('the user’s own colour and zoom are left as they are', () => {
  const keys = { zoom: [{ t: 0, v: 1 }, { t: 9, v: 1.4 }] };
  const looks = [{ id: 'mine', start: 0, end: 60, look: 'mono', strength: 1 }];
  const { updates, needs } = putFormat(empty({ videoTransform: { keys }, videoLooks: looks, ...music() }), format(), ctx());
  assert.equal(updates.videoTransform, undefined);
  assert.equal(updates.videoLooks, undefined);
  assert.deepEqual(needs.map((n) => n.row), ['pace', 'look']);
});

test('taken off, the project is as it was; what was changed since stays', () => {
  const mine = newTextItem(5, 60, 'mine');
  const job = empty({ videoTexts: [mine], ...music() });
  const on = apply(job, putFormat(job, format(), ctx()).updates);
  const off = takeOffFormat(on);
  const back = apply(on, off.updates);
  assert.deepEqual(back.videoTexts, [mine]);
  assert.deepEqual(back.videoInserts, []);
  assert.deepEqual(back.videoLooks, []);
  assert.equal(back.captionStyle, null);
  assert.equal(back.videoTransform!.keys, null);
  assert.equal(back.syncAudioTracks![0].gainDb, -12);
  assert.equal(back.videoFormat, null);
  assert.deepEqual([off.render, off.cues!.words], [true, 8]);

  const touched = { ...on, captionStyle: { ...on.captionStyle!, color: '#ffffff' } } as Job;
  assert.equal('captionStyle' in takeOffFormat(touched).updates, false);
  assert.deepEqual(takeOffFormat({ ...on, videoFormat: { ...on.videoFormat!, kept: true } } as Job).updates, {});
});

test('another format takes the place of one not kept, and remembers what was there first', () => {
  const job = empty(music());
  const first = apply(job, putFormat(job, format(), ctx()).updates);
  const other = { ...format(partsOfSpec({ captions: { color: '#ffffff', words: 6 }, title: { seconds: 4 } })), id: 'f2', name: 'Talk' };
  const put = putFormat(first, other, ctx({ cues: { words: 4, lines: 1, chars: 42, seconds: 6 }, newId: () => 'z' }));
  const second = apply(first, put.updates);
  assert.deepEqual(second.videoTexts!.map((t) => t.id), ['z']);
  assert.deepEqual([second.videoInserts, second.videoLooks], [[], []]);
  assert.equal(second.syncAudioTracks![0].gainDb, -12);
  const off = takeOffFormat(second);
  assert.equal(apply(second, off.updates).captionStyle, null);
  assert.equal(off.cues!.words, 8);
});

test('read from a project it was put on, a format comes back the same', () => {
  const job = empty(music());
  const on = apply(job, putFormat(job, format(), ctx()).updates);
  const { parts, logoFile } = readFormat(on, { length: 60, cues: { words: 4, lines: 1 } });
  assert.equal(parts.captions!.color, '#fde047');
  assert.deepEqual(parts.cues, { words: 4, lines: 1 });
  assert.equal(parts.title!.seconds, 3);
  assert.deepEqual([parts.logo!.seconds, parts.logo!.all, logoFile!.name], [2, false, 'logo.png']);
  assert.equal(parts.look!.look, 'warm');
  assert.equal(parts.music!.gainDb, -20);
  assert.ok(Math.abs(parts.pace!.seconds - 5) < 2.5);
});

test('a plain project gives only its captions', () => {
  const { parts, logoFile } = readFormat(empty(), { length: 60, cues: {} });
  assert.deepEqual(Object.keys(parts), ['captions']);
  assert.equal(logoFile, null);
  // A picture in the middle of the video is no logo.
  const shown = readFormat(empty({ videoInserts: [stillClip('p', png(), 20, 2, 'image', 5)] }), { length: 60, cues: {} });
  assert.equal(shown.parts.logo, undefined);
});

test('the caption limits follow the format, also by Undo, until they are set by hand', () => {
  const was = { words: 8, lines: 2, seconds: 6, chars: 42 };
  const on = putFormat(empty(), format(), ctx({ cues: was })).updates.videoFormat!;
  const put = on.cues!.put;
  assert.deepEqual(cuesAfter(null, on, was), put);
  assert.equal(cuesAfter(on, { ...on, kept: true }, put), null);
  assert.deepEqual(cuesAfter(on, null, put), was);
  assert.equal(cuesAfter(on, null, { ...put, words: 6 }), null);
  const bare = { id: 'f2', name: 'Other' };
  assert.deepEqual(cuesAfter(on, bare, put), was);
  assert.equal(cuesAfter({ ...on, kept: true }, bare, put), null);
});

test('zoom cuts fall where lines start, about as often as asked', () => {
  assert.deepEqual(zoomTimes([0, 4, 9, 13, 20], 5, 0, 30), [4, 9, 13, 20]);
  assert.deepEqual(zoomTimes([], 5, 0, 30), []);
  assert.deepEqual(zoomTimes([29.8], 5, 0, 30), []);
});

test('a video with no captions or lines says so, and a logo is no bigger than asked', () => {
  const { needs, updates } = putFormat(empty(), format(), ctx({ captioned: false, starts: [] }));
  assert.ok(updates.captionStyle);
  assert.ok(needs.some((n) => n.row === 'place' && /none to show/.test(n.text)));
  assert.ok(needs.some((n) => n.row === 'pace' && /no lines yet/.test(n.text)));
  assert.ok(!putFormat(empty(), format(), ctx({ captioned: true })).needs.some((n) => n.row === 'place'));
  const medium = partsOfSpec({ logo: { size: 'medium' } }, partsOfSpec(SAID));
  assert.equal(medium.logo!.transform!.zoom, 0.4);
});
