import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { cleanNoise, noiseChain, noiseFilters, noiseSettings, noiseSums } from './noiseClean.js';
import { buildExportArgs, jobDir, renderVideoExport, startJob } from './videoExport.js';
import { ffmpegBinary } from './media.js';

const exec = promisify(execFile);

test('settings are made safe, and nothing is asked of ffmpeg for none', () => {
  assert.equal(cleanNoise(null), undefined);
  assert.equal(cleanNoise({ time: 0, space: 0, colour: 'x', frames: 5 }), undefined);
  assert.deepEqual(cleanNoise({ time: 3, space: 0.256, frames: 7 }), { time: 1, space: 0.26, colour: 0, frames: 9 });
  assert.deepEqual(noiseFilters({ time: 0, space: 0.5, colour: 0, frames: 9 }, 'e'), ['guided=radius=2:eps=0.0025:planes=1:e']);
  assert.equal(noiseFilters({ time: 1, space: 0, colour: 0, frames: 5 })[0], 'atadenoise=0a=0.15:0b=0.3:1a=0.15:1b=0.3:2a=0.15:2b=0.3:s=5:a=s');
  assert.equal(noiseSums({ time: 0.5, space: 0, colour: 0, frames: 9 }).time.side, 4);
  assert.equal(noiseChain([], 0), '');
  const one = [{ start: 0, end: 1, time: 0, space: 0.5, colour: 0, frames: 9 }];
  assert.match(noiseChain(one, 0), /,format=yuv420p\|yuv422p\|yuv444p$/);
  assert.ok(noiseChain(one, 0, true).endsWith("'"));
  assert.deepEqual(noiseSettings([{ start: 2, end: 9, time: 0.5 }, { start: 20, end: 30, time: 1 }, { start: 3, end: 4 }, null], 4, 8), [{ time: 0.5, space: 0, colour: 0, frames: 9, start: 4, end: 8 }]);
});

test('it is on V1 alone, before what is laid over it and before any colour', () => {
  const look = { start: 0, end: 5, matrix: [1, 0, 0, 0, 1, 0, 0, 0, 1], slope: [1.1, 1, 1], intercept: [0, 0, 0] };
  const noise = noiseSettings([{ start: 1, end: 3, time: 0.5, space: 0.3 }], 0, 5);
  const args = (more) => buildExportArgs({ video: 'v.mp4', dub: 'd.wav', looks: [look], duration: 5, width: 640, height: 360, encoder: 'libx264', output: 'o.mp4', ...more }).join(' ');
  const line = args({ noise });
  assert.ok(line.indexOf('atadenoise') > line.indexOf('scale=640:360') && line.indexOf('atadenoise') < line.indexOf('colorchannelmixer'));
  assert.match(line, /guided=[^,]*enable='between\(t,1\.000,3\.000\)'/);
  assert.doesNotMatch(line, /atadenoise=[^;]*enable/);
  assert.match(line, /blend=all_mode=normal:all_opacity=0:enable='between\(t,1\.000,3\.000\)'/);
  assert.ok(!args({}).includes('guided') && !args({ noise, blank: true }).includes('guided'));
});

test('real ffmpeg: a noisy video comes out of the export cleaner in its time, and as it was outside it', { timeout: 90_000 }, async (t) => {
  const binary = await ffmpegBinary();
  if (!binary) return t.skip('no ffmpeg');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'noise-test-'));
  const ff = (...args) => exec(binary, ['-hide_banner', '-loglevel', 'error', ...args], { encoding: 'buffer', maxBuffer: 1e8 });
  /** How far a frame's pixels are from their middle: all it has is noise. */
  const spread = async (file, n) => {
    const { stdout } = await ff('-i', file, '-vf', `format=gray,trim=start_frame=${n}:end_frame=${n + 1}`, '-f', 'rawvideo', '-');
    const mean = stdout.reduce((s, v) => s + v, 0) / stdout.length;
    assert.ok(Math.abs(mean - 126) < 3, `as light as it was: ${mean.toFixed(1)}`);
    return Math.sqrt(stdout.reduce((s, v) => s + (v - mean) ** 2, 0) / stdout.length);
  };
  // A look that changes nothing is on too: it counts in 8 bits, and noise is taken off in 10.
  const looks = [{ start: 0, end: 2, matrix: [1, 0, 0, 0, 1, 0, 0, 0, 1], slope: [1, 1, 1], intercept: [0, 0, 0] }];
  const make = async (noise) => {
    const id = await startJob(root);
    const dir = jobDir(id, root);
    await Promise.all([
      ff('-f', 'lavfi', '-i', 'color=gray:s=320x180:r=25:d=2', '-vf', 'noise=c0s=24:c0f=t', '-c:v', 'libx264', '-crf', '4', '-pix_fmt', 'yuv420p', path.join(dir, 'video.mp4')),
      ff('-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000', '-t', '2', path.join(dir, 'dub.wav')),
    ]);
    const folder = path.join(root, id);
    fs.mkdirSync(folder, { recursive: true });
    const out = await renderVideoExport(id, { name: 'n', start: 0, end: 2, width: 320, height: 180, quality: 'high', codec: 'h264', bitrateMbps: 40, originalDb: null, duck: false, autoDialogue: false, inserts: [], looks, ...(noise && { noise }) }, { root, folder });
    return out.path;
  };
  try {
    const [was, clean] = await Promise.all([make(null), make([{ start: 1, end: 2, time: 0.8, space: 0.5, colour: 0, frames: 9 }])]);
    const [noisy, calm] = [await spread(was, 38), await spread(clean, 38)];
    assert.ok(noisy > 4 && calm < noisy * 0.35, `${calm.toFixed(2)} of ${noisy.toFixed(2)}`);
    const [before, same] = [await spread(was, 8), await spread(clean, 8)];
    assert.ok(Math.abs(before - same) < 0.5, `${same.toFixed(2)} of ${before.toFixed(2)}`);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('real ffmpeg: no frame is lost, wherever noise starts and ends, and each stretch is clean to its last frame', { timeout: 90_000 }, async (t) => {
  const binary = await ffmpegBinary();
  if (!binary) return t.skip('no ffmpeg');
  const shots = {
    'in the middle': [{ start: 1, end: 2, time: 0.8 }],
    'at the start': [{ start: 0, end: 1.5, time: 0.8, space: 0.3 }],
    'to the end': [{ start: 2, end: 4, time: 0.8 }],
    'four shots, each its own': [0, 1, 2, 3].map((n) => ({ start: n, end: n + 1, time: 0.5 + n / 10, frames: n % 2 ? 5 : 9 })),
    'a hundred and fifty, the same': Array.from({ length: 150 }, (_, n) => ({ start: 0.02 + n * 0.02, end: 0.03 + n * 0.02, time: 0.9 })),
    'twenty, each its own': Array.from({ length: 20 }, (_, n) => ({ start: n * 0.16, end: n * 0.16 + 0.1, time: 0.62 + n / 100, frames: n % 2 ? 5 : 9 })),
    'two shots, the same': [{ start: 0.5, end: 1, time: 0.8 }, { start: 3, end: 3.5, time: 0.8 }],
  };
  const size = 64 * 36;
  const make = async (filters) => {
    const { stdout } = await exec(binary, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=gray:s=64x36:r=25:d=4', '-vf', `noise=c0s=12:c0f=t:all_seed=5,format=yuv420p${filters},format=gray`, '-f', 'rawvideo', '-'], { encoding: 'buffer', maxBuffer: 1e8 });
    return Array.from({ length: stdout.length / size }, (_, n) => stdout.subarray(n * size, (n + 1) * size));
  };
  const spread = (px) => {
    const mean = px.reduce((s, v) => s + v, 0) / size;
    return Math.sqrt(px.reduce((s, v) => s + (v - mean) ** 2, 0) / size);
  };
  const was = await make('');
  await Promise.all(
    Object.entries(shots).map(async ([name, list]) => {
      const now = await make(`,${noiseChain(noiseSettings(list, 0, 4), 0)}`);
      assert.equal(now.length, 100, `${name}: frames`);
      now.forEach((px, n) => {
        // A stretch's own two ends are in it.
        if (list.some((r) => n / 25 >= r.start - 1e-6 && n / 25 <= r.end + 1e-6)) assert.ok(spread(px) < spread(was[n]) * 0.8, `${name}: frame ${n} is not clean (${spread(px).toFixed(1)} of ${spread(was[n]).toFixed(1)})`);
        else assert.ok(px.equals(was[n]), `${name}: frame ${n} was touched`);
      });
    })
  );
});

test('many settings over time go together, and a condition of many stretches is not deep', () => {
  const list = noiseSettings(Array.from({ length: 200 }, (_, n) => ({ start: n, end: n + 0.5, time: 0.3 + (n % 60) / 100 })), 0, 300);
  const chain = noiseChain(list, 0);
  assert.ok(chain.split('atadenoise=').length - 1 <= 5);
  assert.equal(chain.split('between(').length - 1, 200);
  let deep = 0;
  let most = 0;
  for (const c of chain) most = Math.max(most, (deep += c === '(' ? 1 : c === ')' ? -1 : 0));
  assert.ok(most < 12);
});
