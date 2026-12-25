import test from 'node:test';
import assert from 'node:assert/strict';
import { keyLookOf, keySpan, learnFrom, placeOf, remember, styleOf, withKey, withTrait, type FilmState, type Trait } from './myStyle.ts';
import { addStory, applyPlaces, autoOf, discardStory, dropPart, fillFrame, keepStory, learnFromStory, makeStory, openStory, partNow, partRoom, placeTexts, remakeStory, resizePart, settleOffer, setPartKey, startSeconds, stillsFor, superText, swapPicture, versionsOf, withPlaces, type MeasureText, type StoryJob, type StoryLook, type StoryPlan, type StorySource } from './story.ts';
import { newTextItem, type TextItem } from './textOverlay.ts';
import { SUPER_LOOKS } from './superLooks.ts';
import { gridOf, type FrameRead } from './textPlace.ts';
import { insertLength, mediaKey, videoInsertEnd } from './videoEdit.ts';
import { videoInsertClipKey } from './videoInsertAudio.ts';

const WIDE = 16 / 9;
/** A text's box by its letters: near enough to a real one for where things go. */
const measure: MeasureText = (t, aspect) => {
  const lines = t.text.split('\n');
  return { w: Math.min(0.92, (Math.max(...lines.map((l) => l.length)) * t.size * 0.5) / 100 / aspect), h: (lines.length * t.size * 1.2) / 100 };
};
const file = (name: string) => new File([name], name, { type: 'video/mp4', lastModified: 1 });
const look = (from: number, to: number, x = 0.5): StoryLook => ({ from, to, light: 50, shake: 0, still: '', what: 'x', x, y: 0.5, speaker: false, use: true, why: '' });
const A: StorySource = { file: file('A.mp4'), duration: 60, width: 1920, height: 1080, sound: { id: 'sa', duration: 60 }, looks: [look(0, 30, 0.7), look(30, 60)] };
const B: StorySource = { file: file('B.mp4'), duration: 20, width: 1920, height: 1080, sound: { id: 'sb', duration: 20 }, looks: [look(0, 10), look(10, 20)] };
const plan: StoryPlan = {
  title: 'River',
  parts: [
    { role: 'Hook', why: 'strong', voice: { file: 'A', from: 5, to: 8, text: 'থেমে গেলে জলও পচে যায়।' }, pictures: [{ file: 'A', look: 'A1', from: 5, seconds: 2, speaker: true }, { file: 'B', look: 'B1', from: 1, seconds: 1, speaker: false }], text: { words: 'থেমে গেলে জলও পচে যায়', key: 'থেমে গেলে', ai: false, at: 0.1 } },
    { role: 'Opening', why: 'place', voice: null, pictures: [{ file: 'B', look: 'B2', from: 11, seconds: 4, speaker: false }], text: { words: 'একটা নদীর গল্প', key: 'নদীর', ai: true, at: 0 } },
    { role: 'Middle', why: 'thought', voice: { file: 'A', from: 20, to: 24, text: 'নদী পথ জিজ্ঞেস করে না।' }, pictures: [{ file: 'A', look: 'A1', from: 20, seconds: 4, speaker: true }], text: { words: 'পথ জিজ্ঞেস করে না', key: 'পথ', ai: false, at: 0.5 } },
    { role: 'Ending', why: 'close', voice: { file: 'A', from: 40, to: 43, text: 'আপনিও থামবেন না।' }, pictures: [{ file: 'A', look: 'A2', from: 40, seconds: 3, speaker: true }], text: { words: 'আপনিও থামবেন না', key: 'থামবেন না', ai: false, at: 0 } },
  ],
};
const ids = () => {
  let n = 0;
  return () => `id${++n}`;
};
const make = (style = {}, shape: 'source' | '9:16' = 'source', dubbed = false) => makeStory(plan, { A, B }, { group: 'g', shape, aspect: shape === 'source' ? WIDE : 9 / 16, style, measure, dubbed, newId: ids() });
const EMPTY = { videoTexts: [newTextItem(0, 9, 'mine')], syncEdits: null, syncAudioTracks: null, syncAudioFiles: null } as unknown as StoryJob;
const sound = (id: string) => ({ id, name: id, duration: 60, sampleRate: 48000, channels: 2, blob: new Blob([]) });
const told = { plan, files: ['A', 'B'], shape: 'source' as const, mine: true };
const drafted = (style = {}): StoryJob => ({ ...EMPTY, ...addStory(EMPTY, 'Main', make(style), { id: 't1', name: 'Story', group: 'g', version: 1, ...told, sounds: [sound('sa'), sound('sb')] }) });
const apply = (job: StoryJob, change: Partial<StoryJob> | null) => ({ ...job, ...change }) as StoryJob;
const touching = (job: StoryJob) => {
  const clips = [...job.videoInserts!].sort((a, b) => a.start - b.start);
  return clips.every((c, i) => Math.abs(c.start - (i ? videoInsertEnd(clips[i - 1], Infinity) : 0)) < 0.002) && Math.abs(job.videoTrim!.end - videoInsertEnd(clips.at(-1)!, Infinity)) < 0.002;
};

test('a plan becomes clips end to end, with one voice under each part and the place’s own sound where nobody speaks', () => {
  const { fields, parts, seconds } = make();
  assert.equal(seconds, 14);
  assert.deepEqual(fields.videoInserts!.map((c) => [c.start, c.from, c.length]), [[0, 5, 2], [2, 1, 1], [3, 11, 4], [7, 20, 4], [11, 40, 3]]);
  const voice = fields.sounds![videoInsertClipKey(parts[0].clips[0])];
  assert.deepEqual([voice.audio!.file, voice.parts[0].from, voice.parts[0].to], ['sa', 5, 8]);
  assert.equal(fields.sounds![videoInsertClipKey(parts[0].clips[1])], undefined);
  assert.equal(fields.sounds![videoInsertClipKey(parts[1].clips[0])].audio!.file, 'sb');
  assert.equal(fields.tracks!.length, 2);
  assert.deepEqual([fields.videoTracks!.v1Off, fields.videoTracks!.captionsOff, fields.videoMix!.original], [true, true, false]);
  assert.equal(make({}, 'source', true).fields.videoMix!.sound!.dub!.gain, -60);
});

test('the speaker’s words are on the picture at once; the AI’s own only wait to be taken', () => {
  const { fields, parts } = make();
  assert.deepEqual(fields.videoTexts!.map((t) => t.text.replace(/\n/g, ' ')), ['থেমে গেলে জলও পচে যায়', 'পথ জিজ্ঞেস করে না', 'আপনিও থামবেন না']);
  assert.equal(parts[1].offer, 'একটা নদীর গল্প');
  for (const t of fields.videoTexts!) assert.ok(t.end - t.start >= 1.2);
  const job = drafted();
  const id = openStory(job)!.story.parts[1].id;
  const text = (words: string, key: string, span: { start: number; end: number }) => superText('ai1', words, key, span, {}, WIDE, measure);
  const used = apply(job, settleOffer(job, id, true, text));
  assert.equal(used.videoTexts!.length, 4);
  assert.deepEqual([openStory(used)!.story.parts[1].offer, openStory(used)!.story.parts[1].offered, openStory(used)!.story.base.texts.length], [undefined, 'used', 4]);
  const out = apply(job, settleOffer(job, id, false, text));
  assert.deepEqual([out.videoTexts!.length, openStory(out)!.story.parts[1].offered], [3, 'out']);
  assert.equal(make({ noAi: true }).parts[1].offer, undefined);
});

test('a tall film shows the slice its subject is in, and never past the picture’s edge', () => {
  assert.equal(fillFrame(1920, 1080, WIDE, { x: 0.2, y: 0.5 }), null);
  const t = fillFrame(1920, 1080, 9 / 16, { x: 0.7, y: 0.5 })!;
  assert.ok(Math.abs(t.zoom! - 3.16) < 0.01 && Math.abs(t.x! + 0.632) < 0.01);
  const edge = fillFrame(1920, 1080, 9 / 16, { x: 1, y: 0.5 })!;
  assert.ok(Math.abs(edge.x!) <= (edge.zoom! - 1) / 2 + 0.001);
  assert.ok(fillFrame(1080, 1920, WIDE, { x: 0.5, y: 0.1 })!.y! > 0);
  assert.equal(make({}, '9:16').fields.videoFrame!.ratio, '9:16');
});

test('the draft is a timeline of its own: Discard leaves the project as it was, Keep leaves one film', () => {
  const job = drafted();
  assert.equal(job.videoTimelines!.list.length, 2);
  assert.equal(job.syncAudioFiles!.length, 2);
  const two = apply(job, addStory(job, 'Main', make(), { id: 't2', name: 'Story', group: 'g', version: 2, ...told, sounds: [sound('sa')] }));
  assert.equal(two.syncAudioFiles!.length, 2);
  assert.deepEqual(versionsOf(two, openStory(two)!.story).map((t) => t.id), ['t1', 't2']);
  assert.deepEqual(two.videoTimelines!.list.map((t) => t.name), ['Main', 'Story', 'Story 2']);
  assert.equal(openStory(two)!.story.from, 'main');
  const back = apply(two, discardStory(two, 'Main'));
  assert.deepEqual([back.videoTimelines!.current, back.videoTimelines!.list.length, back.videoTexts![0].id], ['main', 1, 'mine']);
  const kept = apply(two, keepStory(two));
  assert.deepEqual([kept.videoTimelines!.current, kept.videoTimelines!.list.map((t) => t.id), openStory(kept)!.story.kept], ['t2', ['main', 't2'], true]);
});

test('made again without the user’s way, it takes the place of the draft', () => {
  const job = drafted({ color: '#ffd24a' });
  const plain = apply(job, remakeStory(job, 'Main', make(), 't9', false));
  assert.deepEqual(plain.videoTimelines!.list.map((t) => [t.id, t.name]), [['main', 'Main'], ['t9', 'Story']]);
  assert.deepEqual([openStory(plain)!.story.mine, openStory(plain)!.story.from, plain.videoTexts![0].color], [false, 'main', '#ffffff']);
});

test('a part made longer or shorter carries the rest along, never into its words', () => {
  const job = drafted();
  const [hook, opening] = openStory(job)!.story.parts;
  assert.equal(resizePart(job, hook.id, -0.4), null);
  const longer = apply(job, resizePart(job, hook.id, 0.4));
  assert.ok(touching(longer));
  assert.equal(longer.videoTrim!.end, 14.4);
  assert.equal(longer.syncEdits![videoInsertClipKey(hook.clips[0])].parts[0].to, 8);
  assert.equal(partRoom(longer, hook).less, 0.4);
  const shorter = apply(job, resizePart(job, opening.id, -1));
  assert.ok(touching(shorter));
  const place = shorter.syncEdits![videoInsertClipKey(opening.clips[0])].parts[0];
  assert.ok(Math.abs(place.to - place.from - 3) < 0.01);
  const text = shorter.videoTexts!.find((t) => t.id === openStory(job)!.story.parts[2].text)!;
  assert.equal(text.start, job.videoTexts!.find((t) => t.id === text.id)!.start - 1);
  const voice = openStory(job)!.story.parts[2].clips[0];
  assert.equal(shorter.syncEdits![videoInsertClipKey(voice)].parts[0].start, 6);
});

test('a part taken out closes up, with its text and sound; the last one stays', () => {
  let job = drafted();
  const hook = openStory(job)!.story.parts[0];
  job = apply(job, dropPart(job, hook.id));
  assert.ok(touching(job));
  assert.equal(job.videoTexts!.length, 2);
  assert.equal(job.syncEdits![videoInsertClipKey(hook.clips[0])], undefined);
  for (const p of openStory(job)!.story.parts.slice(1)) job = apply(job, dropPart(job, p.id));
  assert.equal(dropPart(job, openStory(job)!.story.parts[0].id), null);
});

test('another picture keeps the time, the length and the voice; the place’s own sound goes', () => {
  const job = drafted();
  const [hook, opening] = openStory(job)!.story.parts;
  const swapped = apply(job, swapPicture(job, hook.clips[0], B, B.looks[1], WIDE));
  const clip = swapped.videoInserts!.find((c) => c.id === hook.clips[0])!;
  assert.deepEqual([mediaKey(clip.file), clip.start, insertLength(clip)], [mediaKey(B.file), 0, 2]);
  assert.ok(clip.from! >= 10 && clip.from! + 2 <= 20);
  assert.ok(swapped.syncEdits![videoInsertClipKey(hook.clips[0])]);
  assert.equal(apply(job, swapPicture(job, opening.clips[0], A, A.looks[0], WIDE)).syncEdits![videoInsertClipKey(opening.clips[0])], undefined);
  assert.ok(partNow(hook, swapped.videoInserts!));
});

test('the same change on most texts is a habit; one on a single text is only seen', () => {
  let job = drafted();
  const key = { look: { color: '#ffd24a', scale: 1.7 }, own: true };
  const parts = openStory(job)!.story.parts;
  job = apply(job, { videoTexts: job.videoTexts!.map((t, i) => ({ ...withKey({ ...t, animIn: 'words', ...(i === 0 && { color: '#ff0000' }) }, parts.find((p) => p.text === t.id)!.key!, key, 40), x: 0.3 })) } as Partial<StoryJob>);
  const { habits, once } = learnFromStory(job, WIDE, measure);
  const by = Object.fromEntries(habits.map((h) => [h.key, h.show]));
  assert.equal(by.key, 'Yellow, big, on its own line');
  assert.equal(by.motion, 'Word by word');
  assert.ok(!('color' in by) && once.some((o) => o.label === 'Text colour' && o.show === 'Red'));
  assert.equal(habits.find((h) => h.key === 'motion')!.seen, '3 of 3 texts');
  assert.deepEqual(learnFromStory(drafted(), WIDE, measure), { habits: [], once: [] });
});

test('the next draft comes in the user’s way, and a longer text lands at the same side', () => {
  const key = { look: { color: '#ffd24a', scale: 1.7 }, own: true };
  const traits = remember([], [{ key: 'place', label: '', show: '', was: '', value: { h: 'left', v: 'bottom', mx: 0.06, my: 0.1 }, seen: '' }, { key: 'key', label: '', show: '', was: '', value: key, seen: '' }, { key: 'cut', label: '', show: '', was: '', value: { kind: 'dissolve', seconds: 3 }, seen: '' }], 'River', ids());
  const { fields, base } = make(styleOf(traits));
  for (const t of fields.videoTexts!) {
    const { w, h } = measure(t, WIDE);
    assert.ok(Math.abs(t.x - w / 2 - 0.06) < 0.02 && Math.abs(1 - t.y - h / 2 - 0.1) < 0.02);
    assert.deepEqual(keyLookOf(t), key);
    assert.equal(t.shade!.align, 'left');
  }
  assert.equal(fields.videoInserts![0].dissolve, undefined);
  assert.equal(fields.videoInserts![1].dissolve, 0.5);
  // Used as it came: nothing new to learn.
  const job = { ...EMPTY, ...addStory(EMPTY, 'Main', { fields, base, parts: [], seconds: 14 }, { id: 't', name: 'S', group: 'g', version: 1, ...told, sounds: [] }) } as StoryJob;
  assert.deepEqual(learnFromStory(job, WIDE, measure), { habits: [], once: [] });
});

test('how long pictures stay, and what lies between them, are learned from the clips', () => {
  const clips = (n: number, more = {}) => Array.from({ length: 5 }, (_, i) => ({ id: `c${i}`, length: n, ...(i && more) }));
  const film = (c: FilmState['clips']): FilmState => ({ texts: [], clips: c, looks: [], seconds: 20 });
  const { habits } = learnFrom(film(clips(4)), film(clips(2.9, { dissolve: 0.4 })), WIDE, { offered: 2, used: 0 });
  assert.deepEqual(habits.map((h) => [h.key, h.show]), [['noAi', 'No text'], ['pace', 'About 2.9 s'], ['cut', 'Cross dissolve, 0.4 s']]);
  assert.deepEqual(learnFrom(film(clips(4)), film(clips(4)), WIDE, { offered: 1, used: 0 }).habits, []);
});

test('two kept for one thing: only one is used', () => {
  const t = (id: string, on: boolean): Trait => ({ id, name: id, key: 'size', label: '', show: '', value: Number(id), on, from: '', at: 0 });
  assert.deepEqual(styleOf([t('9', true), t('5', true)]), { size: 9 });
  assert.deepEqual(withTrait([t('9', true), t('5', false)], '5', true).map((x) => x.on), [false, true]);
});

test('the key word is found among the words, and the box says where a text is', () => {
  assert.deepEqual(keySpan('পথ জিজ্ঞেস করে না', 'করে না'), [2, 3]);
  assert.equal(keySpan('পথ', 'পথ'), null);
  assert.deepEqual(placeOf({ x: 0.06, y: 0.7, w: 0.3, h: 0.2 }), { h: 'left', v: 'bottom', mx: 0.06, my: 0.1 });
  assert.deepEqual(placeOf({ x: 0.3, y: 0.4, w: 0.4, h: 0.2 }), { h: 'center', v: 'middle', mx: 0, my: 0 });
  const job = drafted();
  const id = openStory(job)!.story.parts[2].id;
  assert.equal(openStory(apply(job, setPartKey(job, id, 'করে না')))!.story.parts[2].key, 'করে না');
  const plain = { ...newTextItem(0, 4, 'p'), text: 'এক দুই তিন' } as TextItem;
  assert.equal(withKey(plain, 'দুই', { look: { color: '#ff0000' }, own: true }, 40).text, 'এক\nদুই\nতিন');
});

test('stills are shared by length, every file getting some', () => {
  const n = stillsFor([1500, 60, 4], 96);
  assert.ok(n[0] > 80 && n[1] >= 1 && n[2] >= 1);
  assert.deepEqual(stillsFor([10], 96), [8]);
  // Half a minute cut fast has a shot a second: all of them are looked at.
  assert.deepEqual(stillsFor([30], 96), [24]);
});

test('the length first offered is never longer than the footage', () => {
  assert.deepEqual([0, 12, 30, 45, 200].map(startSeconds), [45, 0, 20, 20, 45]);
});

/* ----- a place for each text (services/textPlace.ts) ----- */
const seenAs = (busyFrom: number): FrameRead => {
  const { cols, rows } = gridOf(WIDE);
  const busy = new Float32Array(cols * rows);
  for (let i = Math.floor(busyFrom * rows) * cols; i < busy.length; i++) busy[i] = 0.4;
  return { cols, rows, faces: [], body: new Float32Array(cols * rows), busy, light: new Float32Array(cols * rows), marks: new Float32Array(cols * rows), words: new Float32Array(cols * rows) };
};
const under = (texts: TextItem[], from: number) => new Map(texts.map((t) => [t.id, [seenAs(from)]]));

test('a film’s texts go where the picture has room, and the app’s own choice is no habit of the user’s', () => {
  const made = withPlaces(make({}), under(make({}).fields.videoTexts!, 0.45), WIDE, measure, false);
  const job = { ...EMPTY, ...addStory(EMPTY, 'Main', made, { id: 't1', name: 'Story', group: 'g', version: 1, ...told, sounds: [] }) } as StoryJob;
  const story = openStory(job)!.story;
  for (const t of job.videoTexts!) {
    assert.ok(t.y + measure(t, WIDE).h / 2 < 0.5, `${t.y}`);
    assert.ok(autoOf(story, t));
  }
  assert.deepEqual(learnFromStory(job, WIDE, measure).habits, []);
});

test('a text moved by hand is the user’s: no longer the app’s, and only then learned from', () => {
  const made = withPlaces(make({}), under(make({}).fields.videoTexts!, 0.45), WIDE, measure, false);
  const job = { ...EMPTY, ...addStory(EMPTY, 'Main', made, { id: 't1', name: 'Story', group: 'g', version: 1, ...told, sounds: [] }) } as StoryJob;
  const [first] = job.videoTexts!;
  const moved = apply(job, { videoTexts: job.videoTexts!.map((t) => ({ ...t, y: 0.8 })) });
  assert.equal(autoOf(openStory(moved)!.story, { ...first, y: 0.8 }), null);
  assert.ok(learnFromStory(moved, WIDE, measure).habits.length + learnFromStory(moved, WIDE, measure).once.length > 0);
});

test('looked for again, a place comes back to the text’s own size, and one changed meanwhile is left', () => {
  const job = drafted();
  const texts = job.videoTexts!;
  const found = placeTexts(texts, under(texts, 0.45), { aspect: WIDE, measure });
  const small = { ...found, auto: { ...found.auto, [texts[0].id]: { ...found.auto[texts[0].id], size: 4, full: texts[0].size } }, texts: found.texts.map((t) => (t.id === texts[0].id ? { ...t, size: 4 } : t)) };
  const there = apply(job, applyPlaces(job, small));
  assert.equal(there.videoTexts![0].size, 4);
  const again = placeTexts(there.videoTexts!, under(texts, 1), { auto: openStory(there)!.story.auto, aspect: WIDE, measure });
  assert.equal(again.texts[0].size, texts[0].size);
  assert.deepEqual(learnFromStory(apply(there, applyPlaces(there, again)), WIDE, measure).habits, []);
  const typed = apply(job, { videoTexts: texts.map((t, i) => (i ? t : { ...t, text: 'other words' })) });
  const put = apply(typed, applyPlaces(typed, found));
  assert.deepEqual([put.videoTexts![0].x, put.videoTexts![0].y], [texts[0].x, texts[0].y]);
  assert.equal(applyPlaces(job, { texts: [], auto: {} }), null);
});

test('a text whose picture could not be read stays where its design puts it; no design moves by more than a soft fade', () => {
  const plain = make({});
  const made = withPlaces(plain, new Map(), WIDE, measure, false);
  assert.deepEqual(made.fields.videoTexts, plain.fields.videoTexts);
  for (const { id } of SUPER_LOOKS) {
    const t = superText('a', 'one sacred night', 'sacred night', { start: 0, end: 1.4 }, {}, WIDE, measure, id);
    assert.deepEqual([t.animIn, t.animOut, t.loop ?? 'none'], ['settle', 'fade', 'none'], id);
    assert.ok(t.animSeconds! <= 0.7, `${id} ${t.animSeconds}`);
  }
});

test('a text that is all key word has a plate its Indian signs fit on', () => {
  const plate = (words: string) => superText('t', words, words, { start: 0, end: 3 }, {}, 9 / 16, measure, 'highlight').shade?.box;
  assert.equal(plate('महाशिवरात्रि')?.on, true);
  assert.ok((plate('महाशिवरात्रि')?.padY ?? 0) >= 0.3);
  assert.ok((plate('Shiva')?.padY ?? 1) < 0.2);
});
