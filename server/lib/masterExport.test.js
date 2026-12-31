import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import { ffmpegBinary, mediaReport } from './media.js';
import { jobDir, renderVideoExport, startJob } from './videoExport.js';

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
