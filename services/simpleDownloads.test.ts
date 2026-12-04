import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { fileSafe, sampleRange, uniqueNames, zipFiles } from './simpleDownloads.ts';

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
