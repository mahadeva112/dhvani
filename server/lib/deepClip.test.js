import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { ffmpegBinary } from './media.js';
import { insertPlan, jobDir, renderVideoExport, startJob } from './videoExport.js';

const exec = promisify(execFile);

test('in a 10-bit film a clip keeps its own 10 bits, and falls back to 8 only where a filter knows no more', () => {
  const clip = { file: 'i.media', start: 0, end: 2, from: 0, width: 1920, height: 1080 };
  const at = { start: 0, end: 2, frame: { width: 1920, height: 1080 } };
  const deep = (more) => insertPlan({ ...clip, ...more }, { ...at, deep: true }).filters;
  assert.ok(deep({}).includes('format=gbrap12le') && !deep({}).includes('format=rgba'));
  assert.ok(deep({ transform: { zoom: 0.5, x: 0.1, y: 0, rotation: 0 }, opacity: 0.5 }).includes('format=gbrap12le'));
  for (const more of [{ transform: { zoom: 1, x: 0, y: 0, rotation: 9 } }, { fadeIn: 0.5 }, { mask: { shape: 'ellipse', x: 0.5, y: 0.5, w: 0.5, h: 0.5, feather: 0.1 } }]) assert.ok(deep(more).includes('format=rgba'), JSON.stringify(more));
  assert.ok(insertPlan(clip, at).filters.includes('format=rgba'), 'an 8-bit film is as it was');
});

test('a soft slope of a 10-bit clip over V1 has more shades than 8 bits can hold', async (t) => {
  const binary = await ffmpegBinary();
  if (!binary) return t.skip('no ffmpeg');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'deep-clip-'));
  const ff = (...args) => exec(binary, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { encoding: 'buffer', maxBuffer: 1e8 });
  try {
    const id = await startJob(root);
    const dir = jobDir(id, root);
    await ff('-f', 'lavfi', '-i', 'color=gray:s=1280x720:r=25:d=1', '-c:v', 'libx264', '-preset', 'ultrafast', path.join(dir, 'video.mp4'));
    // From code 300 to 500 over the width: 200 shades in 10 bits, 50 in 8.
    await ff('-f', 'lavfi', '-i', "color=black:s=1280x720:r=25:d=1,format=yuv422p10le,geq=lum='300+200*X/W':cb=512:cr=512", '-c:v', 'prores_ks', '-profile:v', '3', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', path.join(dir, 'clip.mov'));
    fs.renameSync(path.join(dir, 'clip.mov'), path.join(dir, 'insert_00000.media'));
    await ff('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono', '-t', '1', path.join(dir, 'dub.wav'));
    const made = await renderVideoExport(id, { name: 'deep', codec: 'prores', start: 0, end: 1, width: 1280, height: 720, quality: 'high', originalDb: null, duck: false, autoDialogue: false, inserts: [{ file: 'insert_00000.media', start: 0, end: 1, from: 0 }] }, { root, folder: path.join(root, 'out') });
    const { stdout } = await ff('-ss', '0.4', '-i', made.path, '-frames:v', '1', '-vf', 'crop=1280:2:0:360', '-f', 'rawvideo', '-pix_fmt', 'yuv422p10le', '-');
    const shades = new Set(Array.from({ length: 1280 }, (_, n) => stdout.readUInt16LE(n * 2)));
    assert.ok(shades.size > 150, `${shades.size} shades`);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
