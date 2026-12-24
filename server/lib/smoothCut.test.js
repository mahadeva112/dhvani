import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { ffmpegBinary } from './media.js';
import { smoothCount, smoothFrames, smoothShare, smoothSides } from './smoothCut.js';
import { renderVideoExport, startJob, jobDir } from './videoExport.js';

const exec = promisify(execFile);

test('a cut has one moment, or the two ends of what is left out', () => {
  assert.equal(smoothCount(0.28, 25), 7);
  assert.equal(smoothCount(9, 25), 24);
  const cut = smoothSides(5, 0.4);
  assert.deepEqual([smoothShare(cut, 4.79), smoothShare(cut, 5.21)], [null, null]);
  assert.ok(Math.abs(smoothShare(cut, 5) - 0.5) < 1e-9);
  const gap = smoothSides(8, 0.4, [{ start: 5, end: 8 }]);
  assert.ok(Math.abs(smoothShare(gap, 4.9) - 0.25) < 1e-9);
  assert.equal(smoothShare(gap, 6), null, 'nothing over the stretch left out');
  assert.ok(Math.abs(smoothShare(gap, 8.1) - 0.75) < 1e-9);
});

test('a real MP4: a picture that jumps glides across the cut instead', { timeout: 60_000 }, async (t) => {
  const binary = await ffmpegBinary();
  if (!binary) return t.skip('no ffmpeg');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'smooth-test-'));
  try {
    const id = await startJob(root);
    const dir = jobDir(id, root);
    // A picture with something to follow, framed 12 pixels further along after two seconds: a jump cut.
    const scene = "color=c=black:s=360x180:r=25:d=4,format=gray,geq=lum='128+45*sin(X/9+Y/13)+40*sin(X/23-Y/7)+25*sin(X/41+Y/31)',crop=320:180:x='if(lt(t,2),4,16)':y=0";
    await exec(binary, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', scene, '-pix_fmt', 'yuv420p', path.join(dir, 'video.mp4')]);
    await exec(binary, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono', '-t', '4', path.join(dir, 'dub.wav')]);
    const out = await renderVideoExport(id, { name: 's', start: 0, end: 4, width: 320, height: 180, quality: 'high', originalDb: null, duck: false, autoDialogue: false, cutFx: [{ kind: 'smooth', at: 2, seconds: 0.32 }] }, { root, folder: root });
    const { stdout } = await exec(binary, ['-hide_banner', '-loglevel', 'error', '-i', out.path, '-vf', 'format=gray,crop=320:16:0:80', '-f', 'rawvideo', '-'], { encoding: 'buffer', maxBuffer: 1e8 });
    const size = 320 * 16;
    assert.equal(stdout.length / size, 100, 'not a frame more or less');
    // How far each frame is along from the first: the shift it is most like.
    const along = (n) => {
      let best = [Infinity, 0];
      for (let d = -2; d <= 14; d++) {
        let sum = 0;
        for (let y = 0; y < 16; y += 3) for (let x = 40; x < 280; x += 3) sum += Math.abs(stdout[n * size + y * 320 + x] - stdout[y * 320 + x + d]);
        if (sum < best[0]) best = [sum, d];
      }
      return best[1];
    };
    assert.deepEqual([along(40), along(60)], [0, 12]);
    const middle = Array.from({ length: 10 }, (_, i) => along(45 + i));
    assert.ok(middle.every((x, i) => i === 0 || x >= middle[i - 1] - 1), `goes one way: ${middle}`);
    assert.ok(new Set(middle.filter((x) => x > 0 && x < 12)).size >= 4, `glides: ${middle}`);
    // Each frame of its own: on the filter's clock two fell together, and ffmpeg 7 (Linux) then made one too few.
    const pair = ['a', 'b'].map((n) => path.join(dir, `${n}.png`));
    await exec(binary, ['-hide_banner', '-loglevel', 'error', '-i', path.join(dir, 'video.mp4'), '-vf', "select='eq(n,40)+eq(n,60)'", '-fps_mode', 'passthrough', '-frames:v', '2', path.join(dir, 'p%d.png')]);
    fs.renameSync(path.join(dir, 'p1.png'), pair[0]);
    fs.renameSync(path.join(dir, 'p2.png'), pair[1]);
    for (const count of [2, 7, 8]) {
      const made = await smoothFrames((args) => exec(binary, args), pair[0], pair[1], count, dir, `own${count}`);
      assert.equal(new Set(made.map((f) => fs.readFileSync(f).toString('base64'))).size, count, `${count} different frames`);
    }
    fs.rmSync(pair[0]);
    const small = await smoothFrames((args) => exec(binary, args), path.join(dir, 'a.png'), path.join(dir, 'a.png'), 3, dir, 'x').catch((e) => e);
    assert.ok(small instanceof Error);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
