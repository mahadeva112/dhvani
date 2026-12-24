import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { arrangedPieces, pictureFormat, runSettings } from './arrangeVideo.js';
import { renderVideoExport, startJob, jobDir } from './videoExport.js';
import { ffmpegBinary, mediaReport } from './media.js';

const exec = promisify(execFile);

test('the pieces are whole frames: gaps, a trim in the middle of one, black on to the end', () => {
  const runs = [{ at: 0, from: 4, to: 6 }, { at: 3, from: 0, to: 2 }];
  assert.deepEqual(arrangedPieces(runs, 25), [{ from: 4, frames: 50 }, { from: null, frames: 25 }, { from: 0, frames: 50 }]);
  assert.deepEqual(arrangedPieces(runs, 25, { start: 1, end: 7 }), [{ from: null, frames: 25 }, { from: 5, frames: 25 }, { from: null, frames: 25 }, { from: 0, frames: 50 }, { from: null, frames: 50 }]);
});

test('hundreds of pieces keep their length to the frame', () => {
  const runs = Array.from({ length: 400 }, (_, n) => ({ at: n * 1.37, from: (400 - n) * 1.5, to: (400 - n) * 1.5 + 1.37 }));
  const frames = arrangedPieces(runs, 29.97).reduce((sum, p) => sum + p.frames, 0);
  assert.equal(frames, Math.round(400 * 1.37 * 29.97));
});

test('runs from a request are checked', () => {
  assert.equal(runSettings(undefined), null);
  assert.deepEqual(runSettings([{ at: 5, from: 0, to: 2 }, { at: 0, from: 2, to: 4 }, { at: 1, from: 0, to: 9 }, { at: 'x' }]), [{ at: 0, from: 2, to: 4 }, { at: 5, from: 0, to: 2 }]);
});

test('ten-bit HDR stays so until its colours are brought to normal', () => {
  assert.deepEqual(pictureFormat('Stream #0:0: Video: hevc (Main 10), yuv420p10le(tv, bt2020nc/bt2020/smpte2084), 1920x1080'), { pix: 'yuv420p10le', colour: ['-colorspace', 'bt2020nc', '-color_primaries', 'bt2020', '-color_trc', 'smpte2084'] });
  assert.deepEqual(pictureFormat('Video: h264 (High), yuv420p(progressive), 960x540'), { pix: 'yuv420p', colour: [] });
  assert.deepEqual(pictureFormat('Video: h264 (High), yuv420p(tv, bt709, progressive), 960x540').colour, ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709']);
});

test('a real MP4: pieces in their new order, black in the gap, the original’s sound with its picture', async (t) => {
  const binary = await ffmpegBinary();
  if (!binary) return t.skip('no ffmpeg');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arrange-test-'));
  try {
    const id = await startJob(root);
    const dir = jobDir(id, root);
    // Red with sound, green silent, blue with sound: two seconds each.
    await exec(binary, ['-hide_banner', '-loglevel', 'error', ...['red', 'lime', 'blue'].flatMap((c) => ['-f', 'lavfi', '-i', `color=c=${c}:s=320x180:r=25:d=2`]), '-f', 'lavfi', '-i', "aevalsrc='0.4*sin(2*PI*440*t)*(lt(t,2)+gte(t,4))':s=48000:d=6", '-filter_complex', '[0][1][2]concat=n=3[v]', '-map', '[v]', '-map', '3:a', '-pix_fmt', 'yuv420p', path.join(dir, 'video.mp4')]);
    await exec(binary, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono', '-t', '7', path.join(dir, 'dub.wav')]);
    const out = await renderVideoExport(id, { name: 'x', start: 0, end: 7, width: 320, height: 180, quality: 'small', originalDb: 0, duck: false, autoDialogue: false, runs: [{ at: 0, from: 4, to: 6 }, { at: 3, from: 0, to: 4 }] }, { root, folder: path.join(root, 'out') });
    assert.match(await mediaReport(out.path), /Duration: 00:00:07\.0/);
    const at = async (s) => {
      const { stdout } = await exec(binary, ['-hide_banner', '-loglevel', 'error', '-ss', String(s), '-i', out.path, '-frames:v', '1', '-vf', 'scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { encoding: 'buffer' });
      return ['r', 'g', 'b'].filter((_, n) => stdout[n] > 120).join('') || 'black';
    };
    assert.deepEqual([await at(0.5), await at(1.9), await at(2.1), await at(2.9), await at(3.1), await at(4.9), await at(5.1), await at(6.8)], ['b', 'b', 'black', 'black', 'r', 'r', 'g', 'g']);
    const { stdout: pcm } = await exec(binary, ['-hide_banner', '-loglevel', 'error', '-i', out.path, '-ac', '1', '-ar', '8000', '-f', 's16le', '-'], { encoding: 'buffer', maxBuffer: 1e8 });
    const loud = (from, to) => {
      let peak = 0;
      for (let i = Math.round(from * 8000); i < to * 8000; i++) peak = Math.max(peak, Math.abs(pcm.readInt16LE(i * 2)));
      return peak > 2000;
    };
    assert.deepEqual([loud(0.1, 1.9), loud(2.1, 2.9), loud(3.1, 4.9), loud(5.1, 6.9)], [true, false, true, false]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('a real MP4 with a J cut: the next piece is heard before it is seen, and the picture keeps its cut', async (t) => {
  const binary = await ffmpegBinary();
  if (!binary) return t.skip('no ffmpeg');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arrange-sound-'));
  try {
    const id = await startJob(root);
    const dir = jobDir(id, root);
    // Red with sound, then green silent: two seconds each.
    await exec(binary, ['-hide_banner', '-loglevel', 'error', ...['red', 'lime'].flatMap((c) => ['-f', 'lavfi', '-i', `color=c=${c}:s=320x180:r=25:d=2`]), '-f', 'lavfi', '-i', "aevalsrc='0.4*sin(2*PI*440*t)*lt(t,2)':s=48000:d=4", '-filter_complex', '[0][1]concat=n=2[v]', '-map', '[v]', '-map', '2:a', '-pix_fmt', 'yuv420p', path.join(dir, 'video.mp4')]);
    await exec(binary, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono', '-t', '3', path.join(dir, 'dub.wav')]);
    const runs = [{ at: 0, from: 2, to: 4, so: -1 }, { at: 2, from: 1, to: 2, si: -1 }];
    const soundRuns = [{ at: 0, from: 2, to: 3 }, { at: 1, from: 0, to: 2 }];
    const out = await renderVideoExport(id, { name: 'j', start: 0, end: 3, width: 320, height: 180, quality: 'small', originalDb: 0, duck: false, autoDialogue: false, runs, soundRuns }, { root, folder: path.join(root, 'out') });
    assert.match(await mediaReport(out.path), /Duration: 00:00:03\.0/);
    const at = async (s) => {
      const { stdout } = await exec(binary, ['-hide_banner', '-loglevel', 'error', '-ss', String(s), '-i', out.path, '-frames:v', '1', '-vf', 'scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { encoding: 'buffer' });
      return ['r', 'g', 'b'].filter((_, n) => stdout[n] > 120).join('');
    };
    assert.deepEqual([await at(0.5), await at(1.9), await at(2.1), await at(2.8)], ['g', 'g', 'r', 'r']);
    const { stdout: pcm } = await exec(binary, ['-hide_banner', '-loglevel', 'error', '-i', out.path, '-ac', '1', '-ar', '8000', '-f', 's16le', '-'], { encoding: 'buffer', maxBuffer: 1e8 });
    const loud = (from, to) => {
      let peak = 0;
      for (let i = Math.round(from * 8000); i < to * 8000; i++) peak = Math.max(peak, Math.abs(pcm.readInt16LE(i * 2)));
      return peak > 2000;
    };
    assert.deepEqual([loud(0.05, 0.95), loud(1.05, 1.2), loud(1.8, 2.1), loud(2.7, 2.95)], [false, true, true, true]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
