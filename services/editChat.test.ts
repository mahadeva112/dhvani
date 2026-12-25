import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addVersion, beforeOf, chatThings, cleanMark, clipOf, clipsWithDrafts, framePicture, keepDrafts, keepOutside, lineAt, markOnPicture, markWords, movePicture, newPicture, pictureFrom, spanFor, textFrom, textsWithDrafts,
  type ChatPlace, type TextDraft,
} from './editChat.ts';
import { newTextItem } from './textOverlay.ts';
import { stillClip, videoInsertEnd, type VideoInsert } from './videoEdit.ts';

let n = 0;
const newId = () => `id${++n}`;
const pic = (name: string) => new File([name], `${name}.png`, { type: 'image/png' });
const lines = [
  { n: 1, start: 0, end: 3, text: 'প্রথম লাইন' },
  { n: 2, start: 3, end: 6, text: 'নদী বয়ে যায়' },
];
const place = (more: Partial<ChatPlace> = {}): ChatPlace => ({ clips: [], texts: [], tracks: null, length: 20, aspect: 16 / 9, playhead: 4, lines, ...more });

test('a step goes on the line at the playhead, a named time, or four seconds on', () => {
  assert.equal(lineAt(lines, 3)?.n, 2);
  assert.deepEqual(spanFor({}, lines, 4, 20), { start: 3, end: 6 });
  assert.deepEqual(spanFor({ start: 0.5 }, lines, 4, 20), { start: 0.5, end: 3 });
  assert.deepEqual(spanFor({ start: 8, end: 9 }, lines, 4, 20), { start: 8, end: 9 });
  assert.deepEqual(spanFor({}, lines, 10, 20), { start: 10, end: 14 });
  assert.deepEqual(spanFor({}, lines, 19.9, 20), { start: 19.5, end: 20 });
});

test('a new picture lies over what is there, past locked and hidden tracks, and zooms over its whole time', () => {
  const there = stillClip('a', pic('a'), 2, 2, 'image', 3);
  const p = place({ clips: [there], tracks: { locked: [3], hidden: [4] } as never });
  const d = newPicture(pic('river'), 'নদী', { zoom: 'in' }, [], p, newId);
  assert.equal(d.clip.track, 5);
  const clip = clipOf(d, 20);
  assert.deepEqual([clip.start, videoInsertEnd(clip, 20)], [3, 6]);
  assert.deepEqual(clip.keys?.zoom?.map((k) => [k.t, k.v]), [[0, 1], [3, 1.15]]);
  const second = newPicture(pic('b'), 'b', {}, [d], p, newId);
  assert.equal(second.clip.track, 6, 'over the draft too');
  assert.equal(clipOf(second, 20).keys, undefined);
});

test('longer or shorter, its zoom still fills it; with no room it goes up a track', () => {
  const p = place({ clips: [stillClip('a', pic('a'), 8, 2, 'image', 3)] });
  const d = newPicture(pic('river'), 'r', { zoom: 'in' }, [], p, newId);
  assert.equal(d.clip.track, 2);
  const long = movePicture(d, { end: 10 }, [d], p);
  assert.equal(long.clip.track, 3);
  assert.equal(clipOf(long, 20).keys?.zoom?.at(-1)?.t, 7);
  const later = movePicture(d, { start: 12 }, [d], p);
  assert.deepEqual([later.clip.start, later.clip.length, later.clip.track], [12, 3, 2]);
  assert.equal(movePicture(d, { zoom: 'none' }, [d], p).zoom, 'none');
});

test('versions stay, each knowing what it came from; before and after', () => {
  const p = place();
  let d = newPicture(pic('river'), 'নদী', {}, [], p, newId);
  assert.equal(beforeOf(d), null);
  d = addVersion(d, pic('night'), 'রাত', newId);
  assert.equal(beforeOf(d)?.name, 'river.png');
  d = addVersion({ ...d, at: 0 }, pic('birds'), 'পাখি', newId);
  assert.deepEqual([d.versions.length, d.at, beforeOf(d)?.name], [3, 2, 'river.png']);
  const f = framePicture(pic('no-pole'), pic('frame'), 'খুঁটি নেই', { transform: { zoom: 2 } }, [], p, newId);
  assert.deepEqual([beforeOf(f)?.name, f.frame, clipOf(f, 20).transform], ['frame.png', true, { zoom: 2 }]);
});

test('kept: every version is a take, texts go in beside, and nothing else changes', () => {
  const p = place({ clips: [stillClip('a', pic('a'), 10, 2, 'image', 3)], texts: [{ ...newTextItem(12, 20), id: 'old' }] });
  let d = newPicture(pic('river'), 'নদী', { zoom: 'out' }, [], p, newId);
  d = { ...addVersion(d, pic('night'), 'রাত', newId), at: 0 };
  const { item } = textFrom({ do: 'text', of: null, change: { color: '#ffd400' } }, null, [d], p, 'হলুদ লেখা দাও');
  const t: TextDraft = { kind: 'text', id: item.id, item, base: null };
  const kept = keepDrafts([d, t], p.clips, p.texts, 20, null);
  assert.equal(kept.clips.length, 2);
  assert.equal(kept.clips[0], p.clips[0]);
  assert.deepEqual([kept.clips[1].file.name, kept.clips[1].takes?.at, kept.clips[1].takes?.list.map((x) => x.file.name)], ['river.png', 0, ['river.png', 'night.png']]);
  assert.deepEqual(kept.texts.map((x) => x.text), ['নদী বয়ে যায়', p.texts[0].text]);
  assert.equal(kept.texts[0].color, '#ffd400');
  const one = keepDrafts([newPicture(pic('x'), 'x', {}, [], p, newId)], [], [], 20, null);
  assert.equal(one.clips[0].takes, undefined);
});

test('kept on a picture of the project: only what the chat changed, the rest as it is by now', () => {
  const own: VideoInsert = stillClip('a', pic('a'), 3, 2, 'image', 3, { opacity: 0.8 });
  const d = addVersion(pictureFrom(own, newId), pic('night'), 'রাত', newId);
  const p = place({ clips: [own] });
  assert.deepEqual(clipsWithDrafts([d], p.clips, 20).map((c) => [c.id, c.file.name]), [['a', 'night.png']]);
  const moved = { ...own, start: 7, opacity: 0.5 };
  const [c] = keepDrafts([d], [moved], [], 20, null).clips;
  assert.deepEqual([c.start, c.opacity, c.file.name, c.takes?.at, c.takes?.list.length], [7, 0.5, 'night.png', 1, 2]);
  // Deleted meanwhile: it comes back as a clip of its own.
  assert.equal(keepDrafts([d], [], [], 20, null).clips.length, 1);
  // Something was put in a new picture's place meanwhile.
  const fresh = newPicture(pic('b'), 'b', {}, [], place(), newId);
  assert.equal(keepDrafts([fresh], [own], [], 20, null).clips[1].track, 3);
});

test('the most takes a clip keeps: never without the one that plays', () => {
  let d = newPicture(pic('v0'), 'v0', {}, [], place(), newId);
  for (let k = 1; k < 16; k++) d = addVersion(d, pic(`v${k}`), `v${k}`, newId);
  const [c] = keepDrafts([{ ...d, at: 1 }], [], [], 20, null).clips;
  assert.equal(c.takes?.list.length, 12);
  assert.equal(c.takes?.list[c.takes.at].file.name, 'v1.png');
  assert.equal(c.file.name, 'v1.png');
});

test('a text shows the line’s own words, or the ones the user gave, never the model’s', () => {
  const p = place();
  assert.equal(textFrom({ do: 'text', of: null, change: {} }, null, [], p, 'লেখা দাও').item.text, 'নদী বয়ে যায়');
  assert.equal(textFrom({ do: 'text', of: null, change: { text: 'আলো' } }, null, [], p, '"আলো" লেখো').item.text, 'আলো');
  assert.equal(textFrom({ do: 'text', of: null, change: { text: 'The river flows' } }, null, [], p, 'লেখা দাও').item.text, 'নদী বয়ে যায়');
  assert.throws(() => textFrom({ do: 'text', of: null, change: { size: 12 } }, null, [], place({ playhead: 15 }), 'বড় লেখা দাও'), /Which words/);
  const { item } = textFrom({ do: 'text', of: null, change: {} }, null, [], p, 'x');
  const bigger = textFrom({ do: 'text', of: item.id, change: { size: 14 } }, item, [], p, 'বড় করো').item;
  assert.deepEqual([bigger.id, bigger.size, bigger.text], [item.id, 14, item.text]);
  assert.deepEqual(textsWithDrafts([{ kind: 'text', id: item.id, item: bigger, base: item }], [item]), [bigger]);
});

test('the model is told of the drafts, and of the pictures and texts here or picked', () => {
  const p = place({ clips: [stillClip('here', pic('here'), 3, 2, 'image', 3), stillClip('far', pic('far'), 12, 2, 'image', 3), stillClip('blur', pic('b'), 3, 3, 'blur', 3)], texts: [{ ...newTextItem(12, 20), id: 'ft', text: 'far' }] });
  const d = newPicture(pic('river'), 'নদী', { zoom: 'in' }, [], p, newId);
  assert.deepEqual(chatThings([d], p, 'ft').map((t) => t.id), [d.id, 'here', 'ft']);
  assert.deepEqual(chatThings([d], { ...p, tracks: { locked: [2] } as never }, 'far').map((t) => t.id), [d.id]);
});

test('a marked place, on the frame and on a picture zoomed there', () => {
  assert.equal(cleanMark({ x: 0.5, y: 0.5 }, { x: 0.505, y: 0.9 }), null);
  const m = cleanMark({ x: 0.6, y: 0.75 }, { x: 0.4, y: 0.25 })!;
  assert.deepEqual([m.x, m.y], [0.4, 0.25]);
  assert.equal(markWords(m), 'from 40% to 60% across (left to right) and from 25% to 75% down (top to bottom)');
  const zoomed = markOnPicture(m, { zoom: 2, x: 0, y: 0 }, 16 / 9, 16 / 9)!;
  assert.deepEqual([zoomed.x, zoomed.y, zoomed.w].map((v) => Math.round(v * 1000) / 1000), [0.45, 0.375, 0.1]);
  // A square picture in a wide frame: the bars beside it are no part of it.
  assert.equal(markOnPicture({ x: 0, y: 0.2, w: 0.1, h: 0.3 }, { zoom: 1, x: 0, y: 0 }, 1, 16 / 9), null);
});

test('only the marked place changes, when the two pictures lie on each other', () => {
  const [w, h] = [100, 60];
  const flat = (v: number) => new Uint8ClampedArray(w * h * 4).fill(v);
  const was = flat(100);
  const now = flat(106);
  const at = (x: number, y: number) => (y * w + x) * 4;
  for (let y = 25; y < 35; y++) for (let x = 45; x < 55; x++) now[at(x, y)] = 250;
  assert.equal(keepOutside(was, now, w, h, { x: 0.45, y: 0.4, w: 0.1, h: 0.2 }), true);
  assert.deepEqual([now[at(50, 30)], now[at(2, 2)], now[at(95, 55)]], [250, 100, 100]);
  const redrawn = flat(180);
  assert.equal(keepOutside(was, redrawn, w, h, { x: 0.45, y: 0.4, w: 0.1, h: 0.2 }), false);
  assert.equal(redrawn[0], 180);
});

test('what is made at the playhead shows at the playhead, never a hair after it', () => {
  const span = spanFor({}, [], 5.019731, 20);
  assert.ok(span.start <= 5.019731 && span.start > 5.018);
  assert.equal(spanFor({ start: 4.2 }, [], 0, 20).start, 4.2);
});
