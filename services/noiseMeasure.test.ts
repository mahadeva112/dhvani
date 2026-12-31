import test from 'node:test';
import assert from 'node:assert/strict';
import { noiseLevel, noiseSetFor } from './noiseMeasure.ts';
import { noiseAt, noiseForExport, normalizeLooks, type NoiseClean, type VideoLook } from './videoLooks.ts';
import { passesAt } from './gradePreview.ts';

/** A picture with slopes, an edge and a detailed corner, and noise of `light` (0–255) on it. */
const picture = (light: number, colour = 0) => {
  const [w, h] = [640, 360];
  const px = new Uint8ClampedArray(w * h * 4);
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const bell = () => Math.sqrt(-2 * Math.log(rand() || 1e-9)) * Math.cos(2 * Math.PI * rand());
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const base = (x < 300 ? 60 + x * 0.2 : 170 - y * 0.1) + (x > 480 && y > 200 ? 40 * Math.sin(x * 1.3) * Math.cos(y * 0.9) : 0);
      const n = bell() * light;
      const i = (y * w + x) * 4;
      px.set([base + n + bell() * colour, base + n, base + n + bell() * colour, 255], i);
    }
  return noiseLevel(px, w, h);
};

test('the noise of a frame is found, whatever is in the picture', () => {
  for (const s of [2, 5, 10]) {
    const { light } = picture(s);
    assert.ok(Math.abs(light * 255 - s) < s * 0.25, `${(light * 255).toFixed(2)} for ${s}`);
  }
  assert.ok(picture(2, 9).colour > picture(2).colour * 1.8);
});

test('a clean frame is left alone, and a noisier one gets more', () => {
  assert.equal(noiseSetFor(picture(0)), null);
  const [some, more] = [noiseSetFor(picture(3))!, noiseSetFor(picture(9))!];
  assert.ok(more.time > some.time && more.space > some.space);
  assert.ok([some, more].every((n) => [n.time, n.space, n.colour].every((v) => v >= 0 && v <= 1)));
});

const noise: NoiseClean = { time: 0.5, space: 0.2, colour: 0, frames: 9 };
const look = (id: string, start: number, end: number, more: Partial<VideoLook> = {}): VideoLook => ({ id, start, end, look: 'grade', strength: 1, ...more });

test('it is kept with the look, whatever its strength, and the last look’s wins', () => {
  const [kept] = normalizeLooks([look('a', 0, 5, { noise: { ...noise, time: 7 } })]);
  assert.deepEqual(kept.noise, { ...noise, time: 1 });
  assert.equal(normalizeLooks([look('a', 0, 5, { noise: { time: 0, space: 0, colour: 0, frames: 9 } })])[0].noise, undefined);
  const other = { ...noise, space: 0.6 };
  const looks = [look('a', 1, 6, { noise, strength: 0 }), look('b', 3, 4, { noise: other, only: 'person' }), look('c', 5, 9)];
  assert.equal(noiseAt(looks, 0.5), null);
  assert.equal(noiseAt(looks, 3.5), other);
  assert.deepEqual(noiseForExport(looks, 2, 8), [{ ...noise, start: 2, end: 3 }, { ...other, start: 3, end: 4 }, { ...noise, start: 4, end: 6 }]);
});

test('with noise on, the graphics card draws the picture even with no colour changed', () => {
  assert.equal(passesAt([look('a', 0, 5)], 1), null);
  assert.equal(passesAt([look('a', 0, 5, { noise })], 1)?.length, 1);
  assert.deepEqual(passesAt([look('a', 0, 5, { noise, strength: 0 })], 1), []);
});
