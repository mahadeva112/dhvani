import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import { ffmpegBinary, mediaReport } from './media.js';
import { buildExportArgs, jobDir, renderVideoExport, startJob } from './videoExport.js';

const exec = promisify(execFile);

for (const [codec, quality, kind, colours, sound, ext] of [
  ['dnxhr', 'high', /Video: dnxhd \(DNXHR HQX\)/, /yuv422p10le/, /pcm_s24le/, 'mov'],
  ['dnxhr', 'small', /Video: dnxhd \(DNXHR SQ\)/, /yuv422p\b/, /pcm_s24le/, 'mov'],
  ['av1', 'small', /Video: av1/, /yuv420p10le/, /Audio: aac/, 'mp4'],
]) {
  test(`real ffmpeg: ${codec} at ${quality} quality opens, keeps its colours and its sound`, { timeout: 90_000 }, async (t) => {
    const binary = await ffmpegBinary();
    if (!binary) return t.skip('no ffmpeg');
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'master-test-'));
    const ff = (...args) => exec(binary, ['-hide_banner', '-loglevel', 'error', ...args]);
    try {
      const id = await startJob(root);
      const dir = jobDir(id, root);
      await Promise.all([
        ff('-f', 'lavfi', '-i', 'color=c=0x3264c8:s=320x180:r=25', '-t', '1', '-vf', 'scale=out_color_matrix=bt709,format=yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', path.join(dir, 'video.mp4')),
        ff('-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000', '-t', '1', path.join(dir, 'dub.wav')),
      ]);
      const out = await renderVideoExport(id, { name: 'm', start: 0, end: 1, width: 320, height: 180, quality, codec, originalDb: null, duck: false, autoDialogue: false, inserts: [] }, { root, folder: root }).catch((err) => err);
      // A computer whose ffmpeg has no such encoder says so; the one Dhvani brings has both.
      if (out instanceof Error && out.code === 'no_encoder') return t.skip(out.message);
      if (out instanceof Error) throw out;
      assert.equal(path.extname(out.path), `.${ext}`);
      const report = await mediaReport(out.path);
      assert.match(report, kind);
      assert.match(report, colours);
      assert.match(report, sound);
      const { stdout } = await exec(binary, ['-hide_banner', '-loglevel', 'error', '-ss', '0.4', '-i', out.path, '-frames:v', '1', '-vf', 'crop=8:8:100:80,scale=1:1:in_color_matrix=bt709', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { encoding: 'buffer' });
      [0x32, 0x64, 0xc8].forEach((v, n) => assert.ok(Math.abs(stdout[n] - v) <= 4, `${[...stdout.subarray(0, 3)]}`));
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
}

test('a card\u2019s own 10 bits come only at the very end: made over once more in them, ffmpeg turns the picture green', () => {
  const args = (matrix) => buildExportArgs({ video: 'v.mp4', matrix, dub: 'd.wav', duration: 1, width: 320, height: 180, encoder: { name: 'hevc_nvenc', pix: 'p010le', args: () => [] }, codec: 'h265x', output: 'o.mp4' }).join(' ');
  assert.equal(args('bt709').split('format=p010le').length, 2);
  assert.match(args('bt709'), /format=yuv420p10le\[v\];\[v\]scale=[^,]*,format=p010le/);
  assert.match(args(null), /format=p010le\[v\]/);
});

const LOOK = { start: 0, end: 1, matrix: [1, 0, 0, 0, 1, 0, 0, 0, 1], slope: [1, 1, 1], intercept: [0, 0, 0] };
test('real ffmpeg: a 10-bit video keeps its colours with a look on it, in 8 bits and in 10', { timeout: 90_000 }, async (t) => {
  const binary = await ffmpegBinary();
  if (!binary) return t.skip('no ffmpeg');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ten-test-'));
  const ff = (...args) => exec(binary, ['-hide_banner', '-loglevel', 'error', ...args]);
  try {
    const video = path.join(root, 'ten.mp4');
    const dub = path.join(root, 'dub.wav');
    await Promise.all([
      ff('-f', 'lavfi', '-i', 'color=c=0x3264c8:s=320x180:r=25', '-t', '1', '-vf', 'scale=out_color_matrix=bt709,format=yuv420p10le', '-c:v', 'libx265', '-x265-params', 'log-level=error', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', video),
      ff('-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000', '-t', '1', dub),
    ]);
    for (const codec of ['h264', 'h265x']) {
      const id = await startJob(root);
      fs.copyFileSync(video, path.join(jobDir(id, root), 'video.mp4'));
      fs.copyFileSync(dub, path.join(jobDir(id, root), 'dub.wav'));
      const folder = path.join(root, codec);
      fs.mkdirSync(folder);
      const out = await renderVideoExport(id, { name: 't', start: 0, end: 1, width: 320, height: 180, quality: 'high', codec, originalDb: null, duck: false, autoDialogue: false, inserts: [], looks: [LOOK] }, { root, folder });
      const { stdout } = await exec(binary, ['-hide_banner', '-loglevel', 'error', '-i', out.path, '-frames:v', '1', '-vf', 'scale=in_color_matrix=bt709,format=rgb24,crop=1:1:100:80', '-f', 'rawvideo', '-'], { encoding: 'buffer' });
      [0x32, 0x64, 0xc8].forEach((v, n) => assert.ok(Math.abs(stdout[n] - v) <= 5, `${codec}: ${[...stdout.subarray(0, 3)]}`));
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
