import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dropEndBurst, prepareClip } from './syncRender.js';

const SR = 48000;
/** Pieces of `[seconds, amplitude]`: a 220 Hz tone at that level, 0 for room tone at -75 dBFS. */
const take = (...pieces) => {
  const out = [];
  let n = 0;
  for (const [seconds, level] of pieces) {
    for (let i = 0; i < Math.round(seconds * SR); i++, n++) {
      out.push(level ? level * Math.sin((2 * Math.PI * 220 * n) / SR) : 0.00018 * Math.sin(n * 1.7));
    }
  }
  return Float32Array.from(out);
};

test('a sound begun after the line and stopped by the file is dropped; the line ends in the silence', () => {
  const samples = take([1, 0.3], [0.2, 0], [0.05, 0.05]);
  const { samples: kept, dropped } = dropEndBurst(samples, SR);
  assert.ok(dropped >= 0.05 && dropped < 0.06, `dropped ${dropped}`);
  // Every sample kept is the voice's own, from the start.
  assert.deepEqual(kept, samples.slice(0, kept.length));
  // The take now ends in silence, so it is no longer read as cut off mid-word.
  assert.equal(prepareClip(samples, SR).cutOff, true);
  assert.equal(prepareClip(kept, SR).cutOff, false);
});

test('a word that runs to the end of the take is kept', () => {
  const samples = take([1, 0.3]);
  assert.equal(dropEndBurst(samples, SR).samples, samples);
});

test('a last sound as long as a syllable is kept, even after a pause', () => {
  const samples = take([1, 0.3], [0.3, 0], [0.2, 0.2]);
  assert.equal(dropEndBurst(samples, SR).dropped, 0);
});

test('a pause too short to end the line keeps what follows it', () => {
  const samples = take([1, 0.3], [0.1, 0], [0.05, 0.05]);
  assert.equal(dropEndBurst(samples, SR).dropped, 0);
});

test('a take that dies away on its own is left as it is', () => {
  const samples = take([1, 0.3], [0.3, 0]);
  assert.equal(dropEndBurst(samples, SR).dropped, 0);
});

test('a take that is nothing but the burst is left as it is', () => {
  const samples = take([0.5, 0], [0.05, 0.05]);
  assert.equal(dropEndBurst(samples, SR).dropped, 0);
});
