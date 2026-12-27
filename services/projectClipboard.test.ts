import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_CAPTION_STYLE } from './captionStyle.ts';
import { copiedNow, fromElsewhere, pasteInto, pastedNote, setCopied, stretchesOf, textOfCaption, type Copied, type CopiedFrom, type CopiedPicture, type CopiedSound, type PasteJob } from './projectClipboard.ts';
import { newTextItem } from './textOverlay.ts';

const rate = 1000;
const ids = () => {
  let n = 0;
  return () => `new${++n}`;
};
const file = (name: string, size = 10) => ({ name, size, type: 'video/mp4', lastModified: 1 }) as File;
const lotus = file('Lotus.mp4');
const sound = (id: string, duration = 60) => ({ id, name: `${id}.mp3`, blob: new Blob(['x']), duration, sampleRate: 48000, channels: 2 });
const track = (id: string, name: string, more = {}) => ({ id, name, color: '#34d399', gainDb: -12, ...more });
const part = (id: string, start: number, from: number, to: number, more = {}) => ({ id, start, from, to, rate: 1, gainDb: 0, fadeIn: 0, fadeOut: 0, muted: false, ...more });

/** A 16-bit bank: line `a` is samples 0-1999, `b` 2000-4999, each sample its own number. */
const bankBlob = () => {
  const samples = Int16Array.from({ length: 5000 }, (_, i) => i);
  return new Blob([new Uint8Array(44), samples]);
};
const line = (key: string, bankStart: number, length: number, more = {}) => ({ key, speaker: 'A', bankStart, length, startSample: 0, lead: 0, speech: length / rate, gain: 1, hash: key, cuts: [], crossfade: 0, dropped: 0, locked: false, ...more });
const from = (more = {}): CopiedFrom =>
  ({
    id: 'one',
    name: 'Talk one',
    job: {
      syncBank: { bankId: 'bank1', sampleRate: rate, float: false, speakerGains: { A: 0.5 }, lines: [line('a', 0, 2000), line('b', 2000, 3000, { gain: 2 })] },
      syncBankBlob: bankBlob(),
      syncBaseReport: { units: [{ key: 'b', text: 'Look at the breath: it goes on by itself, all day long' }] },
      syncAudioTracks: [track('t1', 'Music'), track('video:clip', 'Lotus audio', { videoInsertId: 'clip' })],
      syncAudioFiles: [sound('song'), sound('clip')],
      videoMedia: [{ id: 'm1', file: lotus, kind: 'video', duration: 60, bin: 'Nature' }, { id: 'm2', file: file('Other.mp4'), kind: 'video', duration: 5 }],
      ...more,
    },
  }) as unknown as CopiedFrom;
const clip = { id: 'clip', file: lotus, start: 5, duration: 60, from: 10, length: 4, speed: 0.8, track: 3, transform: { zoom: 1.2 }, nest: { id: 'slot', key: 'k' } };
const picture = (more = {}): CopiedPicture =>
  ({
    kind: 'picture',
    from: from(),
    clips: [clip],
    texts: [{ ...newTextItem(6, 100, 'text'), text: 'Peace', start: 6, end: 9, screen: { from: 'x', line: 2 }, cover: { color: '#000' } }],
    looks: [{ id: 'look', start: 5, end: 9, look: 'warm', strength: 0.5 }],
    captions: [],
    sounds: { clip: { edit: { locked: true, audio: { file: 'clip', track: 'video:clip' }, parts: [part('p', 5, 10, 13.2, { gainDb: -3 })] }, track: track('video:clip', 'Lotus audio', { videoInsertId: 'clip' }) } },
    ...more,
  }) as unknown as CopiedPicture;
const sounds = (items: unknown[], more = {}): CopiedSound => ({ kind: 'sound', from: from(), items, ...more }) as unknown as CopiedSound;
const empty: PasteJob = {};

test('clips, texts and looks land at the playhead with their gaps and settings, in one change', () => {
  const made = pasteInto(empty, picture(), 20, {}, ids());
  const [c] = made.updates.videoInserts!;
  assert.deepEqual([c.start, c.from, c.length, c.speed, c.track, c.transform], [20, 10, 4, 0.8, 3, { zoom: 1.2 }]);
  assert.equal('nest' in c, false, 'the nested timeline stays in its project');
  assert.notEqual(c.id, 'clip');
  const [t] = made.updates.videoTexts!;
  assert.deepEqual([t.text, t.start, t.end], ['Peace', 21, 24]);
  assert.equal(t.screen ?? t.cover, undefined);
  assert.deepEqual([made.updates.videoLooks![0].start, made.updates.videoLooks![0].end], [20, 24]);
  assert.deepEqual(made.picks, [`c:${c.id}`, `t:${t.id}`, `l:${made.updates.videoLooks![0].id}`]);
});

test("a clip's sound comes with it: its file, its level and a track of its own", () => {
  const made = pasteInto(empty, picture(), 20, {}, ids());
  const id = made.updates.videoInserts![0].id;
  const edit = made.updates.syncEdits![`audio:video:${id}`];
  assert.equal(edit.audio!.file, 'clip');
  assert.equal(edit.audio!.track, `video:${id}`);
  assert.deepEqual([edit.parts[0].start, edit.parts[0].from, edit.parts[0].gainDb], [20, 10, -3]);
  assert.deepEqual(made.updates.syncAudioTracks!.map((t) => [t.id, t.gainDb, t.videoInsertId]), [[`video:${id}`, -12, id]]);
  assert.deepEqual(made.updates.syncAudioFiles!.map((f) => f.id), ['clip'], 'only the file it plays');
});

test('its video is in Media, once, and nothing there before is lost', () => {
  const job = { videoMedia: [{ id: 'old', file: file('Mine.mp4'), kind: 'video', duration: 3 }] } as unknown as PasteJob;
  const first = pasteInto(job, picture(), 0, {}, ids());
  assert.deepEqual(first.updates.videoMedia!.map((m) => m.file.name), ['Mine.mp4', 'Lotus.mp4']);
  assert.equal(first.updates.videoMedia![1].bin, undefined);
  const again = pasteInto({ ...job, ...first.updates } as PasteJob, picture(), 30, {}, ids());
  assert.equal(again.updates.videoMedia, undefined);
  assert.equal(again.updates.syncAudioFiles, undefined, 'the sound file is there already');
  assert.equal(again.updates.videoInserts!.length, 2);
});

test('where its track is taken it goes on the one above; what is there does not move', () => {
  const there = { ...clip, id: 'mine', start: 19, length: 10, nest: undefined };
  const made = pasteInto({ videoInserts: [there] } as unknown as PasteJob, picture(), 20, {}, ids());
  assert.equal(made.updates.videoInserts![0], there);
  assert.equal(made.updates.videoInserts![1].track, 4);
});

test('a dub line is a sound: its own samples, as loud as the dub had it', async () => {
  const made = pasteInto(empty, sounds([{ key: 'b', part: part('b#0', 8, 0.5, 3, { copy: true, fadeIn: 0.1 }) }]), 11, {}, ids());
  assert.equal(made.lines, 1);
  const [record] = made.updates.syncAudioFiles!;
  assert.deepEqual([record.duration, record.sampleRate, record.channels], [3, rate, 1]);
  assert.deepEqual(record.lineOf, { project: 'one', name: 'Talk one' });
  assert.match(record.name, /^Look at the breath it goes on by itself.*\.wav$|^Look at the breath.*\.wav$/);
  const samples = new Int16Array((await record.blob.arrayBuffer()).slice(44));
  assert.deepEqual([samples.length, samples[0], samples[2999]], [3000, 2000, 4999]);
  const [p] = Object.values(made.updates.syncEdits!)[0].parts;
  assert.deepEqual([p.start, p.from, p.to, p.fadeIn, p.copy], [11, 0.5, 3, 0.1, undefined]);
  assert.ok(Math.abs(p.gainDb - 20 * Math.log10(2)) < 1e-9, 'one speaker: only the line has a level');
  assert.equal(made.updates.syncAudioTracks![0].name, 'Talk one');
});

test('with several speakers the speaker\u2019s level counts too, and a copy plays its own samples', async () => {
  const many = from({ syncBaseReport: { mix: {}, units: [] } });
  const audio = { bankStart: 100, length: 50, lead: 0, speech: 0.05, gain: 1 };
  const made = pasteInto(empty, sounds([{ key: 'b', part: part('b#1', 0, 0, 0.05, { copy: true, audio }) }], { from: many }), 0, {}, ids());
  const [record] = made.updates.syncAudioFiles!;
  assert.equal(new Int16Array((await record.blob.arrayBuffer()).slice(44))[0], 100);
  const [p] = Object.values(made.updates.syncEdits!)[0].parts;
  assert.equal(p.audio, undefined);
  assert.ok(Math.abs(p.gainDb - 20 * Math.log10(0.5)) < 1e-9);
});

test('sounds keep their track by name while it has room, and never go on a locked one', () => {
  const song = { key: 'audio:x', part: part('x#0', 2, 0, 10), clip: { audio: { file: 'song', track: 't1' } }, track: track('t1', 'Music') };
  const job = { syncAudioTracks: [track('mine', 'Music')], syncAudioFiles: [], syncEdits: {} } as unknown as PasteJob;
  const make = ids();
  const first = pasteInto(job, sounds([song]), 5, {}, make);
  assert.deepEqual(first.updates.syncAudioTracks!.map((t) => t.id), ['mine']);
  const over = pasteInto({ ...job, ...first.updates } as PasteJob, sounds([song]), 9, {}, make);
  assert.deepEqual(over.updates.syncAudioTracks!.map((t) => t.name), ['Music', 'Music 2']);
  assert.equal(over.updates.syncAudioFiles, undefined);
  const locked = pasteInto({ ...job, syncLockedLanes: ['\u0000track:mine'] } as PasteJob, sounds([song]), 5, {}, make);
  assert.equal(locked.updates.syncAudioTracks!.length, 2);
});

test('a stretch of the original is the file read when it was copied', async () => {
  const stretch = { blob: new Blob(['wav']), duration: 2, sampleRate: 44100, channels: 1 };
  const copied: Copied = { kind: 'original', from: from(), start: 30, end: 32, stretch: Promise.resolve(stretch) };
  const made = pasteInto(empty, copied, 4, await stretchesOf(copied), ids());
  const [p] = Object.values(made.updates.syncEdits!)[0].parts;
  assert.deepEqual([p.start, p.from, p.to], [4, 0, 2]);
  assert.equal(made.updates.syncAudioFiles![0].lineOf, undefined);
  // Another stretch, or the same times of another project, is another file.
  const named = (c: Copied) => pasteInto(empty, c, 4, { 'original:copied': stretch }, ids()).updates.syncAudioFiles![0].id;
  assert.equal(new Set([copied, { ...copied, end: 33 }, { ...copied, start: 29 }, { ...copied, from: { ...copied.from!, id: 'two' } }].map(named)).size, 4);
  assert.deepEqual(pasteInto(empty, { ...copied, stretch: undefined }, 4, {}, ids()).updates, {}, 'not read: nothing is changed');
});

test('a caption is a text that looks like it, clear of the captions under it', () => {
  const style = { ...DEFAULT_CAPTION_STYLE, color: '#ffee00', place: 'bottom' as const, margin: 6 };
  const made = pasteInto(empty, picture({ clips: [], texts: [], looks: [], captions: [{ start: 3, end: 5, text: 'साँस', look: { color: '#ff0000' } }], captionStyle: style }), 10, {}, ids());
  const [t] = made.updates.videoTexts!;
  assert.deepEqual([t.text, t.start, t.end, t.color, t.size, t.title], ['साँस', 10, 12, '#ff0000', style.size, 'none']);
  assert.ok(t.y < 1 - 0.06 - (style.size * 1.3 * 2) / 100);
  assert.equal(made.captions, 1);
  assert.equal(textOfCaption({ start: 0, end: 1, text: 'x' }, { ...style, place: 'middle' }, 'i').y, 0.5);
});

test('a line whose samples are gone is left out, and the note says what came', () => {
  const gone = pasteInto(empty, sounds([{ key: 'zz', part: part('z', 0, 0, 1) }]), 0, {}, ids());
  assert.deepEqual(gone.updates, {});
  assert.equal(pastedNote(gone, 'Talk one'), 'Nothing copied in “Talk one” could be pasted here.');
  assert.equal(pastedNote({ updates: {}, picks: ['c:1', 't:1'], parts: [], lines: 0, captions: 1 }, 'Talk one'), 'Pasted 2 things from “Talk one”. The caption is a text here.');
  assert.equal(pastedNote({ updates: {}, picks: [], parts: ['a'], lines: 1, captions: 0 }, 'Talk one'), 'Pasted 1 thing from “Talk one”. The dub line is a sound here.');
});

test('one clipboard for the whole app, and it knows another project', () => {
  setCopied(picture());
  assert.equal(copiedNow()?.kind, 'picture');
  assert.equal(fromElsewhere(copiedNow(), 'one'), false);
  assert.equal(fromElsewhere(copiedNow(), 'two'), true);
  setCopied(sounds([]));
  assert.equal(copiedNow()?.kind, 'sound');
  setCopied(null);
  assert.equal(fromElsewhere(copiedNow(), 'two'), false);
});
