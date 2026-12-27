import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { arrangedPieces } from './arrangeVideo.js';
import { buildExportArgs, jobDir, renderVideoExport, startJob, stillOnFrame, stillSpan, stillUntil } from './videoExport.js';
import { ffmpegBinary } from './media.js';

const exec = promisify(execFile);
const SIZE = { width: 320, height: 180 };

test('a still draws the picture as the MP4 does, up to its moment, with no sound and no encoder', () => {
  const args = buildExportArgs({ video: 'v.mp4', dub: 'd.wav', still: 0.2, start: 5, duration: 0.3, ...SIZE, encoder: { pix: 'yuv444p' }, output: 'still.jpg' });
  const graph = args[args.indexOf('-filter_complex') + 1];
  assert.match(graph, /trim=end=0\.203/);
  assert.deepEqual(args.slice(args.indexOf('-map')), ['-map', '[still]', '-an', '-q:v', '3', '-update', '1', '-y', 'still.jpg']);
  assert.ok(!graph.includes('[1:a]'));
});

test('a rearranged V1 is made only round the moment, on whole frames, however late it is', () => {
  const span = stillSpan({ start: 600.013, end: 600.3 }, 25);
  assert.equal(span.skip, 598);
  assert.equal(span.start, 598);
  assert.ok(Math.abs(span.end - 602.3) < 1e-9);
  // Two seconds of the piece that plays there, none of the ten minutes before.
  assert.deepEqual(arrangedPieces([{ at: 0, from: 100, to: 1000 }], 25, { start: 598, end: 600, skip: 598 }), [{ from: 698, frames: 50 }]);
  // What a speed ramp reads there is made too.
  const ramped = stillSpan({ start: 30, end: 30.3, mainFx: [{ start: 10, end: 40, ramp: [{ t: 0, v: 0.5 }, { t: 30, v: 0.5 }] }] }, 25);
  assert.ok(ramped.skip <= 20 && ramped.end >= 20.1, JSON.stringify(ramped));
});

test('a still starts on a frame, and what is timed from its start goes along', () => {
  const made = stillOnFrame({ start: 2.77, end: 3.1, still: 3.02, transformKeys: { zoom: [{ t: -2.77, v: 1 }] }, crop: { width: 2, height: 2, path: [{ t: 0, x: 0, y: 0 }] }, captions: [{ file: 'c', duration: 0.33 }] }, 25);
  assert.ok(Math.abs(made.start - 2.758) < 1e-9);
  assert.ok(Math.abs(made.start + made.transformKeys.zoom[0].t) < 1e-9);
  assert.ok(Math.abs(made.start + made.crop.path[0].t - 2.77) < 1e-9);
  assert.ok(made.start + made.captions[0].duration > made.end);
  // An hour in at 29.97: on the frame there, not frames beside it.
  const late = (stillOnFrame({ start: 3600 }, 29.97).start + 0.002) * (30000 / 1001);
  assert.ok(Math.abs(late - Math.round(late)) < 1e-6);
  assert.equal(stillOnFrame({ start: 0 }, 25).start, 0);
});

test('at the very start of a frame a still is that frame, also in a file whose picture runs a few ms late', () => {
  for (const fps of [23.98, 25, 29.97, 30, 60]) {
    const each = 1 / ({ 23.98: 24000 / 1001, 29.97: 30000 / 1001 }[fps] ?? fps);
    for (const n of [0, 1, 24, 107900]) for (const [at, late] of [[n * each, 0], [n * each, 0.007], [Math.round(n * each * 1000) / 1000, 0.0005], [(n + 0.9) * each, 0]]) {
      // buildExportArgs takes a few ms more.
      const until = stillUntil(at, fps) + 0.003;
      assert.ok(until > n * each + Math.min(late, each * 0.4) && until < (n + 1) * each, `${fps} fps, frame ${n}, ${at}: ${until}`);
    }
  }
});

test('a job that made stills is cleared after a quarter of an hour, another after a day', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'still-old-'));
  try {
    const aged = async (minutes, still) => {
      const id = await startJob(root);
      if (still) fs.writeFileSync(path.join(jobDir(id, root), 'still.jpg'), '');
      const then = new Date(Date.now() - minutes * 60_000);
      fs.utimesSync(jobDir(id, root), then, then);
      return jobDir(id, root);
    };
    const [look, oldLook, exporting] = [await aged(6, true), await aged(20, true), await aged(20, false)];
    await startJob(root);
    assert.deepEqual([look, oldLook, exporting].map((d) => fs.existsSync(d)), [true, false, true]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('a still is the very frame the MP4 has there: V1 rearranged, a clip, a look, a caption, a transition', { timeout: 90_000 }, async (t) => {
  const binary = await ffmpegBinary();
  if (!binary) return t.skip('no ffmpeg');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'still-test-'));
  const ff = (...args) => exec(binary, ['-hide_banner', '-loglevel', 'error', ...args]);
  const rgb = async (file, seek) => {
    const { stdout } = await exec(binary, ['-hide_banner', '-loglevel', 'error', ...(seek === undefined ? [] : ['-ss', String(seek)]), '-i', file, '-frames:v', '1', '-vf', 'format=rgb24,scale=64:36:flags=area', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { encoding: 'buffer' });
    return stdout;
  };
  const apart = (a, b) => a.reduce((sum, v, n) => sum + Math.abs(v - b[n]), 0) / a.length;
  try {
    const made = path.join(root, 'src');
    fs.mkdirSync(made);
    await Promise.all([
      ff('-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=25', '-t', '12', '-pix_fmt', 'yuv420p', '-g', '25', path.join(made, 'video.mkv')),
      ff('-f', 'lavfi', '-i', 'mandelbrot=s=320x180:r=25', '-t', '3', '-pix_fmt', 'yuv420p', '-f', 'mp4', path.join(made, 'insert_00000.media')),
      ff('-f', 'lavfi', '-i', 'color=c=black@0:s=320x180,format=rgba,drawbox=x=20:y=130:w=200:h=30:c=yellow@1:t=fill:replace=1', '-frames:v', '1', path.join(made, 'c_00000.png')),
      ff('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', '12', path.join(made, 'dub.wav')),
    ]);
    const job = async () => {
      const id = await startJob(root);
      for (const name of fs.readdirSync(made)) fs.copyFileSync(path.join(made, name), path.join(jobDir(id, root), name));
      return id;
    };
    const look = {
      name: 's', ...SIZE, quality: 'high', originalDb: null, duck: false, autoDialogue: false,
      runs: [{ at: 0, from: 6, to: 10 }, { at: 5, from: 1, to: 6 }],
      inserts: [{ file: 'insert_00000.media', start: 6, end: 8, from: 0.5, transform: { zoom: 0.5, x: 0.2, y: -0.2, rotation: 10 }, opacity: 0.9 }],
      cutFx: [{ kind: 'zoomBlur', at: 5, seconds: 0.6 }],
      transform: { zoom: 1.2, x: 0, y: 0, rotation: 0 },
      transformKeys: { zoom: [{ t: 0, v: 1 }, { t: 10, v: 1.5 }] },
    };
    const whole = await renderVideoExport(await job(), { ...look, start: 0, end: 10, captions: [{ file: 'c_00000.png', duration: 10 }] }, { root, folder: path.join(root, 'out') });
    const id = await job();
    // 3 and 7.4 are the very start of a frame, in a file that keeps whole milliseconds.
    const moments = [0.52, 3, 4.92, 5.12, 7.4, 9.5];
    for (const at of moments) {
      const start = Math.max(0, at - 0.25);
      const end = at + 0.1;
      const back = start;
      const answer = await renderVideoExport(id, {
        ...look, start, end, still: at,
        // On the stretch's own clock, as the page sends them.
        transformKeys: { zoom: look.transformKeys.zoom.map((k) => ({ ...k, t: k.t - back })) },
        captions: [{ file: 'c_00000.png', duration: end - start }],
      }, { root });
      const file = path.join(root, 'still.jpg');
      fs.writeFileSync(file, Buffer.from(answer.still, 'base64'));
      // The frame on screen then, and the ones either side of it.
      const shown = Math.floor(at * 25 + 1e-6) / 25;
      const [still, same, before, after] = await Promise.all([rgb(file), ...[shown, shown - 0.04, shown + 0.04].map((s) => rgb(whole.path, Math.max(0, s - 0.01)))]);
      const [near, early, late] = [same, before, after].map((other) => apart(still, other));
      // At 4.92 V1 is empty, and nothing moves.
      const moving = at !== 4.92;
      assert.ok(near < 3 && (!moving || (near < early / 2 && near < late / 2)), `${at} s: ${near.toFixed(1)} from the MP4's frame, ${early.toFixed(1)} and ${late.toFixed(1)} from the ones beside it`);
    }
    // The job is still there for the next one.
    assert.ok(fs.existsSync(path.join(jobDir(id, root), 'video.mkv')));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a still keeps the video's colours", { timeout: 60_000 }, async (t) => {
  const binary = await ffmpegBinary();
  if (!binary) return t.skip('no ffmpeg');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'still-colour-'));
  const ff = (...args) => exec(binary, ['-hide_banner', '-loglevel', 'error', ...args]);
  try {
    // A large picture in BT.709: once saying so, once not, as many files are.
    for (const tags of [['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv'], []]) {
      const id = await startJob(root);
      const dir = jobDir(id, root);
      await ff('-f', 'lavfi', '-i', 'color=c=0x20c040:s=1280x720:r=25,format=gbrp', '-t', '1', '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', ...tags, path.join(dir, 'video.mp4'));
      await ff('-f', 'lavfi', '-i', 'anullsrc=r=8000:cl=mono', '-t', '1', path.join(dir, 'dub.wav'));
      const { still } = await renderVideoExport(id, { start: 0.2, end: 0.5, still: 0.4, width: 640, height: 360, autoDialogue: false, originalDb: null }, { root });
      const file = path.join(root, 'colour.jpg');
      fs.writeFileSync(file, Buffer.from(still, 'base64'));
      const { stdout } = await exec(binary, ['-hide_banner', '-loglevel', 'error', '-i', file, '-frames:v', '1', '-vf', 'scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { encoding: 'buffer' });
      [0x20, 0xc0, 0x40].forEach((want, n) => assert.ok(Math.abs(stdout[n] - want) <= 6, `${tags.length ? 'tagged' : 'untagged'}: ${[...stdout.subarray(0, 3)]}`));
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
