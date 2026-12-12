import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { fileSafe, sampleRange, uniqueNames, wavWithSilenceBefore, zipFiles } from './audioDownloads.ts';

test('file names keep letters of any script and lose the rest', () => {
  assert.equal(fileSafe('Speaker 1'), 'Speaker_1');
  assert.equal(fileSafe('सद्गुरु: "हिंदी"'), 'सद्गुरु_हिंदी');
  assert.equal(fileSafe('***'), 'untitled');
});

test('repeated names get a number before the extension', () => {
  assert.deepEqual(uniqueNames(['a.wav', 'b.wav', 'A.wav', 'a.wav', 'c']), ['a.wav', 'b.wav', 'A (2).wav', 'a (3).wav', 'c']);
});

test('a line is cut with a breath of room, never past either end', () => {
  assert.deepEqual(sampleRange(1000, 10_000, 2, 3), { start: 1970, end: 3080 });
  assert.deepEqual(sampleRange(1000, 3050, 0.01, 3), { start: 0, end: 3050 });
  assert.deepEqual(sampleRange(1000, 100, 5, 6), { start: 99, end: 100 });
});

test('the zip holds every file under its own name', async () => {
  const blob = await zipFiles([
    { name: 'x.txt', blob: new Blob(['one']) },
    { name: 'x.txt', blob: new Blob(['two']) },
  ]);
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  assert.deepEqual(Object.keys(zip.files).sort(), ['x (2).txt', 'x.txt']);
  assert.equal(await zip.file('x (2).txt')!.async('string'), 'two');
});

test('a lead-in goes before a WAV as silence, every sample after it copied as it was', async () => {
  // 16-bit mono at 4 Hz: three samples.
  const head = new Uint8Array(44);
  const v = new DataView(head.buffer);
  const tag = (at: number, t: string) => [...t].forEach((ch, i) => (head[at + i] = ch.charCodeAt(0)));
  tag(0, 'RIFF'); v.setUint32(4, 36 + 6, true); tag(8, 'WAVE');
  tag(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 4, true); v.setUint32(28, 8, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  tag(36, 'data'); v.setUint32(40, 6, true);
  const wav = new Blob([head, new Uint8Array([1, 2, 3, 4, 5, 6])]);
  const out = new Uint8Array(await (await wavWithSilenceBefore(wav, 0.5))!.arrayBuffer());
  const ov = new DataView(out.buffer);
  assert.equal(ov.getUint32(40, true), 6 + 4, 'two frames of two bytes added');
  assert.equal(ov.getUint32(4, true), out.length - 8);
  assert.deepEqual([...out.slice(44)], [0, 0, 0, 0, 1, 2, 3, 4, 5, 6]);
  assert.equal(await wavWithSilenceBefore(new Blob(['not a wav at all']), 1), null);
});
