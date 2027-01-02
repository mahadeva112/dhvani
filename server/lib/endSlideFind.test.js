import assert from 'node:assert/strict';
import test from 'node:test';
import { LOOK_HEIGHT, LOOK_WIDTH, findEndSlide } from './endSlideFind.js';

const SIZE = LOOK_WIDTH * LOOK_HEIGHT;
const noise = (n) => ((Math.imul(n ^ (n >>> 15), 0x2c1b3c6d) >>> 8) & 255) / 255;
/** A talk: its own picture a shot, moving all the time. */
const talk = (t, shot = Math.floor(t / 4)) => Uint8Array.from({ length: SIZE }, (_, i) => 40 + 150 * noise(i * 7 + shot * 9973) + 14 * Math.sin(t * 9 + i / 5));
/** A still picture of its own; `words`: the share of its rows written so far. */
const card = (n, words = 1) => Uint8Array.from({ length: SIZE }, (_, i) => (Math.floor(i / LOOK_WIDTH) % 8 === 0 && i / SIZE > 0.3 && i / SIZE < 0.3 + 0.4 * words ? 250 : 60 + 90 * noise(i * 3 + n * 7919)));
const black = () => new Uint8Array(SIZE);
const mix = (a, b, k) => a.map((v, i) => v * (1 - k) + b[i] * k);
const find = (duration, at, speech) => findEndSlide({ duration, speech, look: async (t) => at(t) });
const near = (a, b, by = 0.05) => assert.ok(a <= b + 0.001 && a >= b - by, `${a} is not just before ${b}`);

test('a slide that cuts in is found a frame early at most, never late', async () => {
  const got = await find(50, (t) => (t < 44.1 ? talk(t) : card(1)), [[30, 43.5]]);
  assert.equal(got.kind, 'slide');
  near(got.start, 44.1, 0.09);
  assert.equal(got.end, 50);
  assert.equal(got.fade, 0);
});

test('one that comes up out of black starts where the black does', async () => {
  const got = await find(343, (t) => (t < 338 ? talk(t) : t < 338.15 ? black() : mix(black(), card(2), Math.min(1, (t - 338.15) / 0.6))), [[330, 337.6]]);
  assert.equal(got.kind, 'slide');
  near(got.start, 338, 0.09);
  assert.equal(got.black, true);
  assert.ok(got.fade > 0.3 && got.fade < 0.8);
});

test('words that come in one by one are part of it', async () => {
  const got = await find(50, (t) => (t < 43 ? talk(t) : card(3, Math.min(1, (t - 43) / 2.5))), [[30, 42.6]]);
  assert.equal(got.kind, 'slide');
  near(got.start, 43, 0.09);
});

test('two slides after each other are one ending, and a fade to black at the very end hides neither', async () => {
  const got = await find(726, (t) => (t < 706 ? talk(t) : t < 723 ? card(4) : t < 725.4 ? card(5) : mix(card(5), black(), (t - 725.4) / 0.6)), [[690, 705.5]]);
  assert.equal(got.kind, 'slide');
  near(got.start, 706, 0.09);
});

test('a video that ends as it goes has none, nor has one picture all along', async () => {
  assert.equal((await find(60, (t) => talk(t), [[50, 59.5]])).kind, 'none');
  assert.equal((await find(60, () => card(6), [])).kind, 'none');
  assert.equal((await find(60, (t) => (t < 55 ? talk(t) : black()), [[50, 54.8]])).kind, 'none');
});

test('what moves to the end, plays more than it stands or is talked over is asked about', async () => {
  const logo = (t) => mix(card(7), card(8), 0.5 + 0.5 * Math.sin(t * 7));
  const got = await find(60, (t) => (t < 54 ? talk(t, 1) : logo(t)), [[50, 53.8]]);
  assert.equal(got.kind, 'moving');
  near(got.start, 54, 0.13);
  assert.equal((await find(60, (t) => (t < 54 ? talk(t) : card(9)), [[50, 59]])).kind, 'moving');
  // A logo's own opening between the last word and where it stands.
  const opening = await find(60, (t) => (t < 53 ? talk(t, 1) : t < 55 ? talk(t, 77) : card(10)), [[50, 52.8]]);
  assert.equal(opening.kind, 'moving');
  near(opening.start, 53, 0.13);
});

test('bars round a wide video do not make its pictures alike', async () => {
  const bars = (px) => px.map((v, i) => (Math.floor(i / LOOK_WIDTH) % LOOK_HEIGHT < 13 || Math.floor(i / LOOK_WIDTH) >= 35 ? 20 : v));
  const got = await find(50, (t) => bars(t < 44 ? talk(t) : card(11)), [[30, 43.5]]);
  assert.equal(got.kind, 'slide');
  near(got.start, 44, 0.09);
});

test('the last shot of a talk is not taken for a slide: what is said in it, or someone who sways', async () => {
  // A picture that stands all but still, as a locked camera's does.
  const shot = (t, sway) => card(20).map((v, i) => (i % 9 === 0 ? v + sway * Math.sin(t * 2.2 + i) : v));
  const said = await find(60, (t) => (t < 48 ? talk(t) : shot(t, 2)), [[40, 47], [49, 53.5]]);
  assert.deepEqual([said.kind, said.said], ['moving', true]);
  const sways = await find(60, (t) => (t < 48 ? talk(t) : shot(t, 9)), [[40, 47.8]]);
  assert.deepEqual([sways.kind, sways.said], ['moving', undefined]);
  // A caption that runs on a little, and a slide with next to nothing moving on it, are as before.
  assert.equal((await find(60, (t) => (t < 52 ? talk(t) : shot(t, 2)), [[40, 52.7]])).kind, 'slide');
});
