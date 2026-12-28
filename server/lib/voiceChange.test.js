import test from 'node:test';
import assert from 'node:assert/strict';
import { changeInParts, fitToLength, lineOutOf, missingStretch, needsCheck, partsOfFile, toLength, withNeighbours, sentLength } from './voiceChange.js';
import { stsControls } from '../providers/elevenlabs/speech.js';

/** A stand-in for atempo: `rate` times faster, same pitch, a few samples off as atempo is. */
const fakeStretch = (calls) => async (samples, rate) => {
  calls.push(rate);
  return new Float32Array(Math.round(samples.length / rate) + 3).fill(0.5);
};

test('a changed line comes back exactly as long as the old one, whichever way it was off', async () => {
  for (const got of [1100, 900]) {
    const calls = [];
    const { samples, change } = await fitToLength(new Float32Array(got).fill(0.5), 1000, fakeStretch(calls));
    assert.equal(samples.length, 1000);
    assert.equal(calls.length, 1);
    assert.ok(Math.abs(calls[0] - got / 1000) < 1e-9);
    assert.ok(Math.abs(change - (got / 1000 - 1)) < 1e-9);
  }
});

test('a take within a few samples is only padded or cut, never stretched', async () => {
  const calls = [];
  const { samples, change } = await fitToLength(new Float32Array(48000).fill(0.25), 48010, fakeStretch(calls));
  assert.equal(calls.length, 0);
  assert.equal(samples.length, 48010);
  assert.equal(samples[47999], 0.25);
  assert.equal(samples[48005], 0);
  assert.ok(change < 0);
});

test('the stretch stays inside what atempo takes, and the rest is padded', async () => {
  const calls = [];
  const { samples } = await fitToLength(new Float32Array(300).fill(0.5), 1000, fakeStretch(calls));
  assert.equal(calls[0], 0.5);
  assert.equal(samples.length, 1000);
});

test('only a line more than 5% off is flagged for the user', () => {
  assert.equal(needsCheck(0.04), false);
  assert.equal(needsCheck(-0.049), false);
  assert.equal(needsCheck(0.06), true);
  assert.equal(needsCheck(-0.08), true);
});

test('toLength keeps the samples it has and pads with silence', () => {
  const out = toLength(new Float32Array([1, 2, 3]), 5);
  assert.deepEqual([...out], [1, 2, 3, 0, 0]);
  assert.deepEqual([...toLength(new Float32Array([1, 2, 3]), 2)], [1, 2]);
});

const RATE = 8000;
const tone = (seconds, level = 0.3) => Float32Array.from({ length: Math.round(seconds * RATE) }, (_, i) => level * Math.sin((i * 2 * Math.PI * 200) / RATE));
const join = (...parts) => {
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};
const quiet = (seconds) => new Float32Array(Math.round(seconds * RATE));

test('a take a hair off is not stretched when its end is quiet, and is when it is speech', async () => {
  const calls = [];
  const length = 4 * RATE;
  const quietEnd = await fitToLength(join(tone(3.9), quiet(0.15)), length, fakeStretch(calls), RATE);
  assert.equal(quietEnd.samples.length, length);
  assert.equal(calls.length, 0);
  await fitToLength(tone(3.96), length, fakeStretch(calls), RATE);
  assert.equal(calls.length, 0, 'a little short: silence after it');
  await fitToLength(tone(4.05), length, fakeStretch(calls), RATE);
  assert.equal(calls.length, 1, 'no word is ever cut');
  await fitToLength(join(tone(3.8), quiet(0.5)), length, fakeStretch(calls), RATE);
  assert.equal(calls.length, 2, 'too far off for the end alone');
});

test('a short line goes with the speech around it and comes back out of it', () => {
  const line = tone(0.5, 0.2);
  assert.equal(withNeighbours(tone(2), { before: tone(3) }, RATE), null);
  assert.equal(withNeighbours(line, {}, RATE), null);
  const sent = withNeighbours(line, { before: tone(5), after: tone(1) }, RATE);
  assert.equal(sent.samples.length, Math.round((2 + 0.35 + 0.5 + 0.35 + 1) * RATE));
  assert.deepEqual([...lineOutOf(sent.samples, sent)], [...line]);
  // What it costs is counted from the lengths alone: the same as what is sent.
  for (const [length, before, after] of [[0.5, 5, 1], [0.5, 0, 3], [1.4, 1, 0], [0.5, 0, 0], [1.5, 5, 5], [2, 1, 1]]) {
    const near = { ...(before && { before: tone(before) }), ...(after && { after: tone(after) }) };
    const whole = withNeighbours(tone(length), near, RATE)?.samples.length ?? tone(length).length;
    assert.equal(sentLength(tone(length).length, { before: near.before?.length, after: near.after?.length }, RATE), whole);
  }
  // Given back 2% longer: the line is found where it went, 2% longer too.
  const longer = Float32Array.from({ length: Math.round(sent.samples.length * 1.02) }, (_, i) => sent.samples[Math.min(sent.samples.length - 1, Math.round(i / 1.02))]);
  assert.ok(Math.abs(lineOutOf(longer, sent).length - line.length * 1.02) <= 2);
});

test('a word that came back silent is found, a pause and a small shift are not', () => {
  const old = join(tone(1), quiet(0.4), tone(0.6), quiet(0.2), tone(1));
  assert.equal(missingStretch(old, old, RATE), null);
  assert.equal(missingStretch(old, join(quiet(0.04), old.subarray(0, old.length - 0.04 * RATE)), RATE), null);
  const lost = missingStretch(old, join(tone(1), quiet(1.2), tone(1)), RATE);
  assert.ok(lost.start >= 1.3 && lost.start <= 1.5 && lost.end >= 1.9 && lost.end <= 2.05, JSON.stringify(lost));
});

test('a long file is cut where it is quiet, every sample once, and keeps its length', async () => {
  const file = join(tone(8), quiet(1), tone(8), quiet(1), tone(4));
  const parts = partsOfFile(file, RATE, 10, 4);
  assert.deepEqual([parts[0][0], parts.at(-1)[1]], [0, file.length]);
  parts.forEach(([from, to], n) => {
    assert.ok(to - from <= 10 * RATE);
    if (n > 0) assert.equal(from, parts[n - 1][1]);
    if (to < file.length) assert.equal(file[to], 0);
  });
  const sizes = [];
  const out = await changeInParts(file, RATE, async (part) => (sizes.push(part.length), part), fakeStretch([]), { maxSeconds: 10, searchSeconds: 4 });
  assert.deepEqual([...out.slice(0, 100)], [...file.slice(0, 100)]);
  assert.equal(out.length, file.length);
  assert.equal(sizes.length, parts.length);
});

test("v2's controls go only to v2, and only when set", () => {
  assert.deepEqual(stsControls('eleven_multilingual_sts_v2', { accentStrength: 1, melodyStrength: 1 }), {});
  assert.deepEqual(stsControls('eleven_voice_changer_v2', { accentStrength: 0, accent: 'indian', melodyStrength: 0 }), {});
  assert.deepEqual(stsControls('eleven_voice_changer_v2', { accentStrength: 0.6, accent: 'indian', melodyStrength: 2 }), { accent_strength: 0.6, target_accent: 'indian', melody_strength: 1 });
  assert.deepEqual(stsControls('eleven_voice_changer_v2', { accentStrength: 0.6, accent: 'martian' }), { accent_strength: 0.6 });
});
