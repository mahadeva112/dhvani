import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { clearDecoder, renderVideoExport, startJob, jobDir } from './videoExport.js';
import { ffmpegBinary, mediaReport } from './media.js';

const exec = promisify(execFile);

test('the decoder that reads what is clear is chosen by the file', () => {
  assert.equal(clearDecoder('Stream #0:0: Video: vp9 (Profile 0), yuv420p\n alpha_mode      : 1'), 'libvpx-vp9');
  assert.equal(clearDecoder('Stream #0:0: Video: vp8, yuv420p\n alpha_mode : 1'), 'libvpx');
  assert.equal(clearDecoder('Stream #0:0: Video: vp9 (Profile 0), yuv420p'), null);
  assert.equal(clearDecoder(null), null);
});

test('a timeline made into a see-through file, then laid over a video: what was empty shows the video', { timeout: 90_000 }, async (t) => {
  const binary = await ffmpegBinary();
  if (!binary) return t.skip('no ffmpeg');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nested-test-'));
  const ff = (...args) => exec(binary, ['-hide_banner', '-loglevel', 'error', ...args]);
  try {
    const id = await startJob(root);
    const dir = jobDir(id, root);
    await Promise.all([
      ff('-f', 'lavfi', '-i', 'color=c=red:s=320x180:r=25', '-t', '3', '-pix_fmt', 'yuv420p', '-f', 'mp4', path.join(dir, 'insert_00000.media')),
      // A caption picture (a text): blue in its top left corner, clear round it.
      ff('-f', 'lavfi', '-i', 'color=c=black@0:s=320x180,format=rgba,drawbox=x=0:y=0:w=60:h=40:c=blue@1:t=fill:replace=1', '-frames:v', '1', path.join(dir, 'c_00000.png')),
      ff('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono', '-t', '3', path.join(dir, 'dub.wav')),
    ]);
    // Red, half the size, in the middle; the rest of the frame empty; and one second with nothing at all.
    const made = await renderVideoExport(id, { name: 'n', start: 0, end: 3, width: 320, height: 180, quality: 'high', originalDb: null, duck: false, autoDialogue: false, keepHere: true, pictureOff: true, clear: true, codec: 'vp9', nothingUnder: { fps: 25 }, captions: [{ file: 'c_00000.png', duration: 3 }], inserts: [{ file: 'insert_00000.media', start: 0, end: 2, from: 0, transform: { zoom: 0.5, x: 0, y: 0, rotation: 0 } }] }, { root, folder: root });
    assert.equal(made.path, '');
    const nested = path.join(dir, 'made.webm');
    const report = await mediaReport(nested);
    assert.equal(clearDecoder(report), 'libvpx-vp9');
    assert.match(report, /Duration: 00:00:03\.0/);

    const over = await startJob(root);
    await ff('-f', 'lavfi', '-i', 'color=c=lime:s=320x180:r=25', '-t', '5', '-pix_fmt', 'yuv420p', path.join(jobDir(over, root), 'video.mp4'));
    await ff('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono', '-t', '5', path.join(jobDir(over, root), 'dub.wav'));
    fs.copyFileSync(nested, path.join(jobDir(over, root), 'insert_00000.media'));
    const out = await renderVideoExport(over, { name: 'o', start: 0, end: 5, width: 320, height: 180, quality: 'high', originalDb: null, duck: false, autoDialogue: false, inserts: [{ file: 'insert_00000.media', start: 1, end: 4, from: 0 }] }, { root, folder: root });
    const at = async (s, x, y) => {
      const { stdout } = await exec(binary, ['-hide_banner', '-loglevel', 'error', '-ss', String(s), '-i', out.path, '-frames:v', '1', '-vf', `crop=4:4:${x}:${y},scale=1:1`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { encoding: 'buffer' });
      return ['r', 'g', 'b'].filter((_, n) => stdout[n] > 120).join('');
    };
    assert.deepEqual(await Promise.all([at(0.5, 160, 90), at(2, 160, 90), at(2, 300, 90), at(2, 20, 16), at(3.5, 160, 90), at(3.5, 20, 16), at(4.5, 20, 16)]), ['g', 'r', 'g', 'b', 'g', 'b', 'g']);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
