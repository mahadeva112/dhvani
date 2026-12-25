import test from 'node:test';
import assert from 'node:assert/strict';
import { describePrompt, findSaid, readLooks, readStory, speechLines, storyLines, storyPrompt, storyRequest } from './story.js';
import { createMeasure, cutsIn, looksIn, shiftBetween, stretchOf, GREY } from './storyFootage.js';

const said = (text, start, each = 0.4) => text.split(' ').map((t, i) => ({ text: t, start: start + i * each, end: start + i * each + each * 0.8 }));
const look = (id, from, to, more = {}) => ({ id, from, to, what: `Shot ${id}`, why: 'fine', use: true, ...more });
const body = (more = {}) => ({
  files: [
    { id: 'A', duration: 60, looks: [look('A1', 0, 20, { speaker: true }), look('A2', 20, 40, { speaker: true }), look('A3', 40, 60, { use: false })], words: [...said('নদী কখনও পথ জিজ্ঞেস করে না।', 5), ...said('থেমে গেলে জলও পচে যায়।', 24)] },
    { id: 'B', duration: 12, looks: [look('B1', 0, 6), look('B2', 6, 12)], words: [] },
  ],
  seconds: 20,
  words: 'ai',
  ...more,
});
const plan = (parts, more) => {
  const request = storyRequest(body(more));
  return readStory({ title: 'River', parts }, request, storyLines(request.files)).parts;
};
const seconds = (part) => part.pictures.reduce((n, p) => n + p.seconds, 0);

test('nothing usable is no request; the rest is made safe', () => {
  assert.equal(storyRequest({}), null);
  assert.equal(storyRequest(body({ files: [{ id: 'A', duration: 9, looks: [look('A1', 0, 9, { use: false })] }] })), null);
  const r = storyRequest(body({ shape: '3:1', words: 'x', seconds: 'y', pace: -2 }));
  assert.deepEqual([r.shape, r.words, r.seconds, r.pace], ['16:9', 'own', 0, 0]);
});

test('speech is cut at sentences and clear pauses', () => {
  const lines = speechLines([...said('one two three.', 0), ...said('four five', 1.3), ...said('six seven', 5)]);
  assert.deepEqual(lines.map((l) => l.text), ['one two three.', 'four five', 'six seven']);
});

test('the prompt carries the footage, the words, the user’s way, and leaves out what cannot be used', () => {
  const r = storyRequest(body({ about: 'calm', pace: 2.9, before: ['Hook: নদী'], shape: '9:16' }));
  const p = storyPrompt(r, storyLines(r.files));
  for (const s of [/A1\t0\.0-20\.0/, /B2/, /S2\tA\t24\.0/, /calm/, /about 2\.9 seconds/, /ANOTHER FILM[^]*নদী/, /9:16/]) assert.match(p, s);
  assert.doesNotMatch(p, /A3\t/);
  assert.match(storyPrompt(storyRequest(body({ words: 'none' })), []), /always ""/);
});

test('words are found as said, whatever the marks round them', () => {
  const words = said('নদী কখনও পথ জিজ্ঞেস করে না।', 0);
  assert.deepEqual(findSaid(words, '“পথ জিজ্ঞেস করে না”'), [2, 5]);
  assert.equal(findSaid(words, 'পথ জানতে চায় না'), null);
});

test('a part with a voice lasts as long as it is heard, and lips stay with the words', () => {
  const [p] = plan([{ role: 'Hook', why: 'x', voice: { lines: ['S1'], say: '' }, pictures: [{ speaker: true, seconds: 0.8 }, { look: 'B1', from: 1, seconds: 1 }, { speaker: true, seconds: 9 }], text: 'পথ জিজ্ঞেস করে না', key: 'পথ' }]);
  assert.ok(Math.abs(seconds(p) - (p.voice.to - p.voice.from)) < 0.002);
  assert.deepEqual(p.pictures.map((x) => x.speaker), [true, false, true]);
  assert.ok(Math.abs(p.pictures[2].from - (p.voice.from + p.pictures[0].seconds + p.pictures[1].seconds)) < 0.002);
  assert.deepEqual([p.text.words, p.text.key, p.text.ai], ['পথ জিজ্ঞেস করে না', 'পথ', false]);
  assert.ok(p.text.at > 0.7 && p.text.at < 1.2);
});

test('only a piece of a line can be heard', () => {
  const [p] = plan([{ role: 'Hook', voice: { lines: ['S1'], say: 'পথ জিজ্ঞেস করে না' }, pictures: [{ speaker: true, seconds: 3 }] }]);
  assert.equal(p.voice.text, 'পথ জিজ্ঞেস করে না।');
  assert.ok(p.voice.from > 5.6 && p.voice.from < 5.8);
});

test('words the speaker did not say are never shown as theirs', () => {
  const [p] = plan([{ voice: { lines: ['S1'] }, pictures: [{ speaker: true, seconds: 3 }], text: 'নদী সব জানে' }]);
  assert.equal(p.text, null);
});

test('the AI’s own words only where nobody speaks, and only when asked for', () => {
  const quiet = [{ role: 'Opening', voice: null, pictures: [{ look: 'B1', from: 0, seconds: 3 }], text: 'একটা নদীর গল্প', key: 'নদীর' }];
  assert.deepEqual(plan(quiet)[0].text, { words: 'একটা নদীর গল্প', key: 'নদীর', ai: true, at: 0 });
  assert.equal(plan(quiet, { words: 'own' })[0].text, null);
  assert.equal(plan(quiet, { words: 'none' })[0].text, null);
});

test('words asked for in another language are shown in it, held to what was said', () => {
  const part = (more) => [{ voice: { lines: ['S1'] }, pictures: [{ speaker: true, seconds: 3 }], text: 'পথ জিজ্ঞেস করে না', ...more }];
  const hindi = { textLanguage: 'Hindi' };
  const [p] = plan(part({ shown: '“रास्ता नहीं पूछती।”', key: 'रास्ता' }), hindi);
  assert.deepEqual([p.text.words, p.text.key, p.text.ai, p.text.said], ['रास्ता नहीं पूछती', 'रास्ता', false, 'পথ জিজ্ঞেস করে না']);
  assert.ok(p.text.at > 0);
  // Said by nobody: not shown, however good. No translation came back: as said.
  assert.equal(plan(part({ text: 'নদী সব জানে', shown: 'नदी सब जानती है' }), hindi)[0].text, null);
  assert.equal(plan(part({}), hindi)[0].text.words, 'পথ জিজ্ঞেস করে না');
  // Not asked for: a translation is never taken.
  assert.equal(plan(part({ shown: 'रास्ता नहीं पूछती' }))[0].text.words, 'পথ জিজ্ঞেস করে না');
  const asked = (more) => storyPrompt(storyRequest(body(more)), []);
  assert.match(asked(hindi), /"shown": "text" as it is read on screen, in Hindi/);
  assert.doesNotMatch(asked({}), /shown"/);
  assert.doesNotMatch(asked({ ...hindi, words: 'none' }), /"shown"/);
});

test('a picture stays inside its shot, is not shown twice, and one left out is never used', () => {
  const parts = plan([
    { voice: null, pictures: [{ look: 'B1', from: 5, seconds: 4 }] },
    { voice: null, pictures: [{ look: 'B1', from: 0, seconds: 5.5 }] },
    { voice: null, pictures: [{ look: 'A3', from: 45, seconds: 3 }, { look: 'Z9', seconds: 3 }] },
    { voice: null, pictures: [{ look: 'B2', from: 6, seconds: 2 }] },
  ]);
  assert.equal(parts.length, 2);
  const [b] = parts[0].pictures;
  assert.ok(b.from >= 0.12 && b.from + b.seconds <= 5.9);
  assert.equal(parts[1].pictures[0].look, 'B2');
});

test('a line is heard once', () => {
  const parts = plan([
    { voice: { lines: ['S1'] }, pictures: [{ speaker: true, seconds: 3 }] },
    { voice: { lines: ['S1'] }, pictures: [{ speaker: true, seconds: 3 }] },
  ]);
  assert.equal(parts.length, 1);
});

test('the notes on the stills come back for every still', () => {
  assert.match(describePrompt([{ ids: ['A1', 'A2'] }], [{ id: 'A1', seconds: 8, light: 40, shake: 0.1, said: 'hello' }, { id: 'A2', seconds: 8, light: 2, shake: 0 }]), /Sheet 1: A1, A2[^]*"hello"/);
  const looks = readLooks({ looks: [{ id: 'A2', what: 'Lens covered', use: false, why: 'too dark', x: 4 }] }, ['A1', 'A2']);
  assert.deepEqual(looks.map((l) => l.use), [true, false]);
  assert.equal(looks[1].x, 1);
});

/* ---------- the pass over the footage ---------- */

const { width: W, height: H } = GREY;
const scene = (seed, dx = 0, dy = 0) => {
  const f = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) f[y * W + x] = 128 + 100 * Math.sin((x + dx) * 0.21 + seed) * Math.cos((y + dy) * 0.17 + seed * 2);
  return f;
};

test('how far the camera moved, to a part of a pixel', () => {
  const m = shiftBetween(scene(1), scene(1, 2, -1));
  assert.ok(Math.abs(m.dx + 2) < 0.3 && Math.abs(m.dy - 1) < 0.3, JSON.stringify(m));
  const half = shiftBetween(scene(1), scene(1, 0.5));
  assert.ok(Math.abs(half.dx + 0.5) < 0.25, JSON.stringify(half));
});

test('a cut is found, a pan is not one, and only a jolting camera shakes', () => {
  const measure = createMeasure();
  for (let i = 0; i < 30; i++) measure.push(scene(1, i * 0.8)); // a smooth pan
  for (let i = 0; i < 30; i++) measure.push(scene(4, i % 2 ? 1.6 : 0)); // shaking
  for (let i = 0; i < 30; i++) measure.push(new Uint8Array(W * H).fill(4)); // the lens covered
  assert.deepEqual(cutsIn(measure.frames), [3, 6]);
  const pan = stretchOf(measure.frames, 0.1, 3);
  const shaky = stretchOf(measure.frames, 3.1, 6);
  assert.ok(pan.shake < 0.3, `pan ${pan.shake}`);
  assert.ok(shaky.shake > 1, `shaky ${shaky.shake}`);
  assert.deepEqual(stretchOf(measure.frames, 6.1, 9), { light: 2, shake: 0 });
});

test('a long take is looked at in several places, and never more than asked', () => {
  assert.equal(looksIn([], 40, 24).length, 5);
  assert.deepEqual(looksIn([5, 5.3], 12, 24).map((l) => [l.from, l.to]), [[0, 5], [5.3, 12]]);
  const hour = looksIn([], 3600, 30);
  assert.ok(hour.length <= 30 && hour.length > 20 && hour.at(-1).to === 3600);
  assert.equal(looksIn(Array.from({ length: 99 }, (_, i) => i + 1), 100, 10).length, 10);
});

test('words with too few pictures, and nobody seen saying them, get shots the film has not shown', () => {
  const files = [{ id: 'A', duration: 12, looks: [look('A1', 0, 2), look('A2', 2, 4), look('A3', 4, 6), look('A4', 6, 9), look('A5', 9, 12, { speaker: true })], words: said('one two three four five six seven eight nine ten.', 0.5, 0.8) }];
  const request = storyRequest(body({ files }));
  assert.match(storyPrompt(storyRequest(body({ files: [{ ...files[0], looks: files[0].looks.slice(0, 4) }] })), storyLines(request.files)), /never use \{"speaker":true\}/);
  const [p, q] = readStory({ title: 'x', parts: [{ role: 'Hook', voice: { lines: ['S1'], say: '' }, pictures: [{ look: 'A1', from: 0, seconds: 1.7 }] }, { role: 'Ending', voice: null, pictures: [{ look: 'A3', from: 4, seconds: 1.5 }] }] }, request, storyLines(request.files)).parts;
  // A3 is kept for the part that asked for it, and somebody speaking is never put under other words.
  assert.deepEqual(p.pictures.slice(0, 3).map((x) => x.look), ['A1', 'A2', 'A4']);
  assert.ok(p.pictures.every((x) => x.speaker || x.look !== 'A5'));
  assert.ok(Math.abs(seconds(p) - (p.voice.to - p.voice.from)) < 0.01);
  assert.equal(q.pictures[0].look, 'A3');
});

test('a blurred shot is never what fills a gap in the pictures', () => {
  const files = [{ id: 'A', duration: 10, looks: [look('A1', 0, 1.6), look('A2', 1.6, 5, { use: false }), look('A3', 5, 5.8), look('A4', 6, 9)], words: said('one two three four.', 0.5, 0.8) }];
  const request = storyRequest(body({ files }));
  const voice = { lines: ['S1'], say: '' };
  const pictures = (used) => readStory({ title: 'x', parts: used }, request, storyLines(request.files)).parts;
  // Half a second is left, or less: the unused short shot takes it, with time from the one before.
  const [p] = pictures([{ role: 'Hook', voice, pictures: [{ look: 'A4', from: 6, seconds: 3 }] }]);
  assert.deepEqual(p.pictures.map((x) => [x.look, x.speaker]), [['A4', false], ['A1', false]]);
  assert.ok(p.pictures.every((x) => x.seconds >= 0.5) && Math.abs(seconds(p) - (p.voice.to - p.voice.from)) < 0.01);
  // Every shot is in the film already: one of them again, never the blurred one under the words.
  const [, q] = pictures([{ role: 'Hook', voice: null, pictures: [{ look: 'A4', from: 6, seconds: 2.7 }, { look: 'A3', from: 5, seconds: 0.8 }] }, { role: 'Ending', voice, pictures: [{ look: 'A1', from: 0, seconds: 1.4 }] }]);
  assert.deepEqual(q.pictures.map((x) => [x.look, x.speaker]), [['A1', false], ['A4', false]]);
});

test('a shot too short to use is not the start of the one after it', () => {
  const frames = Array.from({ length: 60 }, (_, i) => ({ light: 90, change: [20, 25].includes(i) ? 40 : 1, dx: 0, dy: 0 }));
  assert.deepEqual(looksIn(cutsIn(frames), 6, 9).map((l) => [l.from, l.to]), [[0, 2], [2.5, 6]]);
});
