import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanFormat, findFormat, fitted, formatSummary, hasRow, logoPlace, partsOfSpec, putFormat, readFormat, rowText, takeOffFormat, withoutRows, zoomTimes, type EditFormat, type PutContext } from './formats.ts';
import { DEFAULT_CAPTION_STYLE, normalizeCaptionStyle } from './captionStyle.ts';
import { newTextItem } from './textOverlay.ts';
import { insertTrack, stillClip } from './videoEdit.ts';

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

test('a format says which videos it is for; that alone is no format', () => {
  assert.equal(cleanFormat({ id: 'a', name: 'x', uses: ' প্রশ্নোত্তরের রিল ', parts: partsOfSpec(SAID) })!.uses, 'প্রশ্নোত্তরের রিল');
  assert.equal(format().uses, '', 'one saved before there was such a field');
  assert.equal(cleanFormat({ id: 'a', name: 'x', uses: 'প্রশ্নোত্তরের রিল', parts: {} }), null);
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
  assert.deepEqual([logo.start, logo.length, logo.still, logo.ownColor], [58, 2, 'image', true]);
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
  assert.deepEqual(back.videoInserts, null);
  assert.deepEqual(back.videoLooks, []);
  assert.equal(back.captionStyle, null);
  assert.equal(back.videoTransform!.keys, null);
  assert.equal(back.syncAudioTracks![0].gainDb, -12);
  assert.equal(back.videoFormat, null);
  assert.equal(on.captionCues!.words, 4);
  assert.deepEqual([off.render, back.captionCues], [true, null]);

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
  assert.deepEqual([second.videoInserts, second.videoLooks], [null, []]);
  assert.equal(second.syncAudioTracks![0].gainDb, -12);
  const off = takeOffFormat(second);
  assert.equal(apply(second, off.updates).captionStyle, null);
  assert.deepEqual([second.captionCues!.words, apply(second, off.updates).captionCues], [6, null]);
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

test('words a line are this project’s alone: its own are given back, and hand-set ones stay', () => {
  const own = { words: 3, lines: 2, chars: 30, seconds: 4 };
  const job = empty({ captionCues: own });
  const on = apply(job, putFormat(job, format(), ctx()).updates);
  assert.deepEqual([on.captionCues!.words, on.captionCues!.lines, on.captionCues!.seconds], [4, 1, 4]);
  assert.deepEqual(takeOffFormat(on).updates.captionCues, own);
  const touched = { ...on, captionCues: { ...on.captionCues, words: 6 } } as Job;
  assert.equal('captionCues' in takeOffFormat(touched).updates, false);
  // A format that says nothing of them leaves the project with the app's.
  assert.equal('captionCues' in putFormat(empty(), format(partsOfSpec({ title: { seconds: 3 } })), ctx()).updates, false);
});

test('fitted to a language and a shape: sizes, line spacing, words a line and places', () => {
  const parts = cleanFormat({ id: 'f', name: 'x', parts: { captions: { size: 5, margin: 20 }, cues: { words: 4, lines: 1 }, title: { look: { size: 10 }, x: 0.5, y: 0.2, seconds: 3 }, fit: { shapes: { wide: { size: 6, margin: 8, titleY: 0.3 } } } } })!.parts;
  const tamil = fitted(parts, { language: 'Tamil', aspect: 9 / 16 });
  assert.deepEqual([tamil.captions!.size, tamil.captions!.margin, tamil.captions!.shade!.lineHeight, tamil.cues!.words, tamil.title!.look.size, tamil.title!.y], [4.4, 20, 1.4, 3, 8, 0.2]);
  const wide = fitted(parts, { language: 'English', aspect: 16 / 9 });
  assert.deepEqual([wide.captions!.size, wide.captions!.margin, wide.cues!.words, wide.title!.look.size, wide.title!.y], [6, 8, 4, 10, 0.3]);
  // The look the captions had is kept where the format has none of its own.
  assert.equal(fitted(parts, { language: 'Hindi', shade: { italic: true } }).captions!.shade!.italic, true);
  const { fit: _, ...plain } = parts;
  assert.equal(fitted(plain, { language: 'Tamil', aspect: 1 }), plain);
  // A size that is said is meant for every shape.
  assert.deepEqual(partsOfSpec({ captions: { size: 7 } }, parts).fit, {});
  assert.deepEqual(partsOfSpec({ captions: { color: '#ffffff' } }, parts).fit, parts.fit);
  assert.equal(partsOfSpec({ fit: null }, parts).fit, undefined);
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

/* ---------- capitals, the bottom fade and the end card ---------- */

const CARD = `${'a'.repeat(40)}.mp4`;
const reel = (more: object = {}) =>
  format(partsOfSpec({ captions: { place: 'bottom', capitals: true }, logo: { where: 'all', size: 'small' }, fade: { strength: 'dark' }, look: 'mono' }, { card: { name: 'End.mp4', kind: 'video', file: CARD, data: '', duration: 3.2, seconds: 3.2, ...more } }));
const mp4 = () => new File([new Uint8Array([1])], 'End.mp4', { type: 'video/mp4' });
const sound = { name: 'End.mp4', blob: new Blob([]), duration: 3.2, sampleRate: 48000, channels: 2 };
const reelCtx = (more: Partial<PutContext> = {}) => ctx({ fade: new File([new Uint8Array([1])], 'Bottom fade 45.png', { type: 'image/png' }), card: { file: mp4(), sound }, black: new File([new Uint8Array([1])], 'Black.png', { type: 'image/png' }), ...more });

test('capitals, a fade and a card are said, changed and taken out', () => {
  const { parts } = reel();
  assert.equal(parts.caps, true);
  assert.deepEqual(parts.fade, { height: 0.45, strength: 0.95 });
  assert.equal(rowText(parts, 'card'), 'After the end, 3.2 s');
  assert.match(formatSummary(reel()), /capitals.*bottom fade.*end card/);
  assert.equal(partsOfSpec({ captions: { capitals: false } }, parts).caps, undefined);
  assert.equal(partsOfSpec({ fade: { height: 'high' } }, parts).fade!.strength, 0.95);
  assert.deepEqual(Object.keys(partsOfSpec({ fade: null, card: null, captions: null }, parts)).sort(), ['logo', 'look']);
  assert.equal(rowText(partsOfSpec({ card: {} }), 'card'), 'After the end, 3 s, no picture or video yet');
  // Never longer than the video is, nor a file named by anyone else.
  assert.equal(reel({ seconds: 9 }).parts.card!.seconds, 3.2);
  assert.equal(reel({ file: '../secret.mp4' }).parts.card!.file, '');
  assert.equal(hasRow(withoutRows(parts, new Set(['caps'] as const)), 'caps'), false);
});

test('the fade is under the logo, the card comes after the end with its sound, and nothing of the video is under it', () => {
  const own = normalizeCaptionStyle({ ...DEFAULT_CAPTION_STYLE, shade: { italic: true } });
  const job = empty({ captionStyle: own });
  const { updates, needs, render } = putFormat(job, reel(), reelCtx());
  assert.deepEqual(needs, []);
  assert.equal(render, false);
  assert.deepEqual([updates.captionStyle!.shade!.textCase, updates.captionStyle!.shade!.italic], ['upper', true]);
  const on = updates.videoFormat!;
  const clip = (id?: string) => updates.videoInserts!.find((c) => c.id === id)!;
  const [fade, logo, card] = [clip(on.fadeId), clip(on.clipId), clip(on.cardId)];
  assert.ok(insertTrack(fade) < insertTrack(logo));
  assert.deepEqual([fade.start, fade.length, fade.opacity], [0, 60, 0.95]);
  assert.deepEqual([logo.start, logo.length], [0, 60]);
  assert.deepEqual([card.start, card.length, card.still], [60, 3.2, undefined]);
  const black = clip(on.blackId);
  assert.deepEqual([black.still, black.start, black.length, insertTrack(black) < insertTrack(card)], ['solid', 60, 3.2, true]);
  assert.equal(updates.videoLooks![0].end, 60);
  assert.equal(Object.values(updates.syncEdits!)[0].parts[0].start, 60);
  assert.equal(updates.syncAudioTracks![0].videoInsertId, card.id);
});

test('a logo on the whole video goes in a corner, and keeps it when its size changes', () => {
  const all = partsOfSpec({ logo: { where: 'all' } });
  assert.deepEqual([all.logo!.transform!.zoom, logoPlace(all.logo!.transform)], [0.2, 'topRight']);
  const left = partsOfSpec({ logo: { place: 'topLeft', size: 'medium' } }, all);
  assert.ok(left.logo!.transform!.x! < 0 && left.logo!.transform!.y! < 0);
  assert.equal(logoPlace(partsOfSpec({ logo: { size: 'small' } }, left).logo!.transform), 'topLeft');
  // Put somewhere by hand, it stays there.
  const own = partsOfSpec({ logo: { size: 'large' } }, { logo: { ...all.logo!, transform: { zoom: 0.3, x: 0.1, y: 0.05 } } });
  assert.deepEqual([own.logo!.transform!.x, own.logo!.transform!.zoom], [0.1, 0.65]);
});

test('put on again the card stays where it was, and taken off its sound goes too', () => {
  const job = empty(music());
  const on = apply(job, putFormat(job, reel(), reelCtx()).updates);
  let n = 0;
  const again = apply(on, putFormat(on, reel(), reelCtx({ length: 63.2, newId: () => `again${++n}` })).updates);
  assert.equal(again.videoInserts!.length, 4);
  assert.equal(again.videoInserts!.find((c) => c.id === again.videoFormat!.cardId)!.start, 60);
  assert.equal(again.syncAudioTracks!.length, 2);
  const off = takeOffFormat(again);
  assert.equal(off.render, false);
  const back = apply(again, off.updates);
  assert.deepEqual([back.videoInserts, back.syncAudioTracks!.map((t) => t.id), Object.keys(back.syncEdits!)], [null, ['background'], ['audio:background']]);
});

test('with a music level too, the card’s sound and the level both go on and come off', () => {
  const job = empty(music());
  const both = cleanFormat({ ...reel(), parts: { ...reel().parts, music: { gainDb: -20 } } })!;
  const put = putFormat(job, both, reelCtx());
  const on = apply(job, put.updates);
  assert.equal(put.render, true);
  assert.deepEqual(on.syncAudioTracks!.map((t) => t.gainDb), [-20, 0]);
  assert.equal(Object.keys(on.syncEdits!).length, 2);
  const off = takeOffFormat(on);
  assert.equal(off.render, true);
  assert.deepEqual(apply(on, off.updates).syncAudioTracks!.map((t) => t.gainDb), [-12]);
});

test('a trimmed video has its card over the last seconds, and a missing one is asked for', () => {
  const trimmed = putFormat(empty({ videoTrim: { start: 5, end: 40 } }), reel(), reelCtx());
  const card = trimmed.updates.videoInserts!.find((c) => c.id === trimmed.updates.videoFormat!.cardId)!;
  assert.equal(card.start, 36.8);
  assert.ok(trimmed.needs.some((x) => x.row === 'card' && /trimmed/.test(x.text)));
  const without = putFormat(empty(), reel(), reelCtx({ card: null }));
  assert.ok(without.needs.some((x) => x.row === 'card' && /add it to the format/.test(x.text)));
  assert.equal(without.updates.videoInserts!.length, 2);
});

test('capitals, fade, corner logo and card are read back from a project, also one no format was put on', () => {
  const job = empty();
  const on = apply(job, putFormat(job, reel(), reelCtx()).updates);
  for (const videoFormat of [on.videoFormat, null]) {
    const { parts, cardFile, logoFile } = readFormat({ ...on, videoFormat }, { length: 63.2, cues: {} });
    assert.equal(parts.caps, true);
    assert.equal(parts.captions!.shade?.textCase, undefined);
    assert.deepEqual(parts.fade, { height: 0.45, strength: 0.95 });
    assert.deepEqual([parts.logo!.all, parts.logo!.transform!.zoom, logoFile!.name], [true, 0.2, 'logo.png']);
    assert.deepEqual([parts.card!.kind, parts.card!.seconds, parts.card!.duration, cardFile!.name], ['video', 3.2, 3.2, 'End.mp4']);
    assert.equal(parts.look!.look, 'mono');
  }
});
