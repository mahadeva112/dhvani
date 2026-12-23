import test from 'node:test';
import assert from 'node:assert/strict';
import { genderOfPitch, middlePitch } from './voicePitch.ts';

const RATE = 16000;
/** A voice-like buzz: the pitch and its overtones, each weaker. */
const buzz = (hz: number, seconds = 1.5) =>
  Float32Array.from({ length: RATE * seconds }, (_, i) => [1, 2, 3, 4, 5].reduce((sum, n) => sum + Math.sin((2 * Math.PI * hz * n * i) / RATE) / n, 0) * 0.2);

test('the pitch of a voice is found, not half or twice it', () => {
  for (const hz of [90, 120, 210, 260]) assert.ok(Math.abs(middlePitch(buzz(hz), RATE)! - hz) < 5, `${hz} Hz`);
});

test('low is a man, high a woman, between them nothing is said', () => {
  assert.equal(genderOfPitch(middlePitch(buzz(115), RATE)), 'man');
  assert.equal(genderOfPitch(middlePitch(buzz(220), RATE)), 'woman');
  assert.equal(genderOfPitch(165), null);
});

test('silence, noise or a moment of sound has no pitch', () => {
  assert.equal(middlePitch(new Float32Array(RATE), RATE), null);
  let seed = 1;
  assert.equal(middlePitch(Float32Array.from({ length: RATE }, () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.3), RATE), null);
  assert.equal(middlePitch(buzz(120, 0.2), RATE), null);
  assert.equal(genderOfPitch(null), null);
});
