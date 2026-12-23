import test from 'node:test';
import assert from 'node:assert/strict';
import { applyVoiceEffect, shiftPitch, stretchTo, VOICE_EFFECTS } from './voiceEffects.ts';

const RATE = 24000;
/** A buzzing vowel at `freq`, with a pause in the middle. */
const speech = (freq: number, seconds = 2) =>
  Float32Array.from({ length: seconds * RATE }, (_, i) => {
    const t = i / RATE;
    if (t > seconds * 0.45 && t < seconds * 0.55) return 0;
    let s = 0;
    for (let h = 1; h <= 8; h++) s += Math.sin(2 * Math.PI * freq * h * t) / h;
    return s * 0.12;
  });
const rms = (s: Float32Array) => Math.sqrt(s.reduce((sum, v) => sum + v * v, 0) / s.length);
/** Pitch by the strongest repeat between 60 and 500 Hz. */
const pitch = (s: Float32Array) => {
  const part = s.subarray(RATE * 0.2, RATE * 0.4);
  let best = 0;
  let most = -Infinity;
  for (let lag = Math.round(RATE / 500); lag <= RATE / 60; lag++) {
    let sum = 0;
    for (let i = 0; i + 400 < part.length; i++) sum += part[i] * (part[i + lag] ?? 0);
    if (sum > most * 1.02) {
      most = sum;
      best = lag;
    }
  }
  return RATE / best;
};

test('every effect gives back as many samples, as loud, and no clipping', () => {
  const said = speech(140);
  for (const { id } of VOICE_EFFECTS) {
    const out = applyVoiceEffect(said, RATE, id);
    assert.equal(out.length, said.length, id);
    assert.ok(out.every((s) => Number.isFinite(s) && Math.abs(s) <= 0.981), id);
    const ratio = rms(out) / rms(said);
    assert.ok(ratio > 0.6 && ratio < 1.5, `${id}: ${ratio}`);
    assert.ok(rms(out.map((s, i) => s - said[i])) > 0.005, `${id} changes the sound`);
  }
});

test('Deeper lowers the pitch and Brighter raises it, at the same length', () => {
  const said = speech(150);
  assert.ok(Math.abs(pitch(said) - 150) < 4);
  assert.ok(Math.abs(pitch(shiftPitch(said, RATE, 0.82)) - 123) < 6, String(pitch(shiftPitch(said, RATE, 0.82))));
  assert.ok(Math.abs(pitch(shiftPitch(said, RATE, 1.2)) - 180) < 8, String(pitch(shiftPitch(said, RATE, 1.2))));
});

test('the pause stays where it was', () => {
  const said = speech(140);
  const quiet = (s: Float32Array) => rms(s.subarray(0.94 * RATE, 1.06 * RATE));
  for (const { id } of VOICE_EFFECTS) {
    const out = applyVoiceEffect(said, RATE, id);
    assert.ok(quiet(out) < rms(out) * 0.08, `${id}: ${quiet(out) / rms(out)}`);
  }
});

test('silence stays silence, and very short sounds work', () => {
  assert.ok(applyVoiceEffect(new Float32Array(1000), RATE, 'robot').every((s) => s === 0));
  for (const { id } of VOICE_EFFECTS) assert.equal(applyVoiceEffect(speech(140).slice(0, 500), RATE, id).length, 500);
  assert.equal(stretchTo(new Float32Array(10), RATE, 7).length, 7);
});
