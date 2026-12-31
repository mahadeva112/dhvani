import assert from 'node:assert/strict';
import test from 'node:test';
import { beatsAt, findBeats } from './musicBeats.ts';

const RATE = 22050;
let seed = 7;
const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
/** Drums: a kick on `kicks` of each bar, a snare on the others, hats between, and a held chord under them. */
const drums = (bpm: number, seconds: number, { bar = 4, kicks = [0], start = 0.4, drift = 0, chord = 0.05 } = {}) => {
  const out = new Float32Array(Math.round(seconds * RATE));
  const at: number[] = [];
  const hit = (t: number, length: number, sound: (s: number) => number) => {
    const i0 = Math.round(t * RATE);
    for (let i = 0; i < length * RATE && i0 + i < out.length; i++) out[i0 + i] += sound(i / RATE);
  };
  let t = start;
  for (let n = 0; t < seconds - 0.3; n++) {
    at.push(t);
    const beat = 60 / (bpm * (1 + drift * (t / seconds)));
    if (kicks.includes(n % bar)) hit(t, 0.18, (s) => 0.8 * Math.sin(2 * Math.PI * (50 + 60 * Math.exp(-s * 40)) * s) * Math.exp(-s * 18));
    else hit(t, 0.12, (s) => 0.35 * noise() * Math.exp(-s * 30));
    hit(t + beat / 2, 0.04, (s) => 0.12 * noise() * Math.exp(-s * 90));
    t += beat;
  }
  for (let i = 0; i < out.length; i++) out[i] += chord * (Math.sin((2 * Math.PI * 220 * i) / RATE) + Math.sin((2 * Math.PI * 277 * i) / RATE));
  return { out, at };
};
/** The share of true beats with a mark within `near` seconds, and of marks with a true beat. */
const agree = (found: number[], real: number[], near = 0.035) => {
  const hit = (a: number[], b: number[]) => a.filter((t) => b.some((u) => Math.abs(u - t) <= near)).length / a.length;
  return Math.min(hit(real.slice(1, -1), found), hit(found, real));
};

for (const bpm of [60, 66, 72, 80, 96, 120, 128, 140, 150])
  test(`${bpm} beats a minute are found where they are`, async () => {
    const { out, at } = drums(bpm, 24);
    const found = await findBeats([out], RATE);
    assert.ok(found, 'found');
    assert.ok(Math.abs(found.bpm - bpm) <= 2, `${found.bpm} a minute`);
    assert.ok(agree(found.beats, at) >= 0.95, `${agree(found.beats, at)}`);
  });

test('a very fast song is counted in full or by halves, and every mark is on a beat', async () => {
  const { out, at } = drums(170, 24);
  const found = (await findBeats([out], RATE))!;
  assert.ok([85, 170].some((b) => Math.abs(found.bpm - b) <= 2), `${found.bpm} a minute`);
  assert.ok(found.beats.every((t) => at.some((u) => Math.abs(u - t) <= 0.035)));
});

test('the beat that opens a bar is the one with the low drum, in four and in three', async () => {
  const four = drums(110, 30);
  const a = (await findBeats([four.out], RATE))!;
  assert.equal(a.bar, 4);
  assert.ok(agree(a.beats.filter((_, n) => (n - a.first) % 4 === 0), four.at.filter((_, n) => n % 4 === 0)) > 0.9);
  const three = drums(132, 30, { bar: 3 });
  const b = (await findBeats([three.out], RATE))!;
  assert.equal(b.bar, 3);
  assert.ok(agree(b.beats.filter((_, n) => (n - b.first) % 3 === 0), three.at.filter((_, n) => n % 3 === 0)) > 0.9);
});

test('a player who speeds up a little is followed', async () => {
  const { out, at } = drums(100, 40, { drift: 0.06 });
  const found = (await findBeats([out], RATE))!;
  assert.ok(agree(found.beats, at) >= 0.9, `${agree(found.beats, at)}`);
});

test('no beat is made up for noise, a held note or silence', async () => {
  const n = RATE * 20;
  assert.equal(await findBeats([Float32Array.from({ length: n }, () => noise() * 0.3)], RATE), null);
  assert.equal(await findBeats([Float32Array.from({ length: n }, (_, i) => 0.3 * Math.sin((2 * Math.PI * 196 * i) / RATE))], RATE), null);
  assert.equal(await findBeats([new Float32Array(n)], RATE), null);
  // Speech: bursts of sound of any length, with any rest between.
  const talk = new Float32Array(n);
  for (let t = 0.2; t < 19; ) {
    const long = 0.08 + Math.abs(noise()) * 0.3;
    const f = 110 + 60 * Math.abs(noise());
    for (let i = 0; i < long * RATE; i++) talk[Math.round(t * RATE) + i] = 0.4 * Math.sin((2 * Math.PI * f * i) / RATE) * Math.sin((Math.PI * i) / (long * RATE)) * (1 + 0.4 * noise());
    t += long + 0.03 + Math.abs(noise()) ** 2 * 0.5;
  }
  assert.equal(await findBeats([talk], RATE), null);
});

test('the marks go where the clip plays them', () => {
  const found = { beats: [1, 1.5, 2, 2.5, 3], bar: 4, first: 1, bpm: 120 };
  assert.deepEqual(beatsAt(found, { start: 10, from: 1.2, to: 3, rate: 1 }), [{ t: 10.3, bar: true }, { t: 10.8, bar: false }, { t: 11.3, bar: false }]);
  assert.deepEqual(beatsAt(found, { start: 0, from: 1, to: 2, rate: 2 }).map((m) => m.t), [0, 0.25]);
});
