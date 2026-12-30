import test from 'node:test';
import assert from 'node:assert/strict';
import { pcmWavLayout } from './audioService.ts';
import { floatWav } from './backgroundStems.ts';
import { sideBySide } from './stereoWav.ts';

test('two sides become one file, every sample as it was', async () => {
  const n = (1 << 20) + 777;
  const l = Float32Array.from({ length: n }, (_, i) => Math.sin(i / 9) * 1.4);
  const r = Float32Array.from({ length: n - 50 }, (_, i) => Math.cos(i / 5));
  const made = await sideBySide(floatWav([l], 48000), floatWav([r], 48000));
  const bytes = await made.arrayBuffer();
  const layout = pcmWavLayout(bytes, bytes.byteLength)!;
  assert.deepEqual([layout.channels, layout.frames, layout.sampleRate, layout.float], [2, n, 48000, true]);
  const x = new Float32Array(bytes.slice(layout.offset));
  assert.ok(l.every((v, i) => x[2 * i] === v));
  assert.ok(r.every((v, i) => x[2 * i + 1] === v));
  assert.equal(x[2 * n - 1], 0);
});

test('two that do not belong together leave the first as it is', async () => {
  const one = floatWav([new Float32Array(10)], 48000);
  assert.equal(await sideBySide(one, floatWav([new Float32Array(10)], 44100)), one);
  assert.equal(await sideBySide(one, new Blob(['no sound'])), one);
});
