import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { PassThrough, Readable } from 'node:stream';
import { ffmpegBinary } from './media.js';
import { EFFECT_NAME, leadFrame, passMatrix, passSize, sendFrames, takeFrames } from './pageEffects.js';
import { jobDir, renderVideoExport, startJob } from './videoExport.js';

const exec = promisify(execFile);

test('names, sizes and colours', () => {
  for (const ok of ['m0', 'c12']) assert.ok(EFFECT_NAME.test(ok));
  for (const bad of ['../x', 'm', 'x1', 'm1/..', undefined]) assert.ok(!EFFECT_NAME.test(bad));
  assert.deepEqual(passSize({ width: 1919, height: 1081 }), { width: 1920, height: 1082 });
  assert.deepEqual(passSize({ width: 7680, height: 4320 }), { width: 3840, height: 2160 });
  assert.equal(passMatrix(['-colorspace', 'smpte170m'], 1080), 'bt601');
  assert.equal(passMatrix([], 1080), 'bt709');
  assert.equal(passMatrix([], 480), 'bt601');
});

/** The page, as it takes the frames and sends them back in batches; `draw` changes one in place, `w`×`h`, `t` seconds into the stretch. */
const page = (id, draw, seen) => async ({ name, width, height, fps, frames, at, clear }) => {
  seen?.push({ name, width, height, frames, at, clear });
  const res = new PassThrough();
  res.writeHead = () => {};
  sendFrames(id, name, res);
  const size = width * height * 4;
  let pending = Buffer.alloc(0);
  let n = 0;
  for await (const chunk of res) {
    pending = Buffer.concat([pending, chunk]);
    while (pending.length >= size) {
      const frame = Buffer.from(pending.subarray(0, size));
      pending = pending.subarray(size);
      draw(frame, width, height, at + n / fps);
      n++;
      if (!clear) await takeFrames(id, name, Readable.from([frame]));
      else {
        const solid = Buffer.from(frame);
        const grey = Buffer.alloc(size);
        for (let i = 0; i < size; i += 4) {
          grey.fill(frame[i + 3], i, i + 3);
          grey[i + 3] = solid[i + 3] = 255;
        }
        await takeFrames(id, name, Readable.from([solid, grey]));
      }
    }
  }
  assert.equal(n, frames);
};

test('effects on V1 and on a clip are drawn by the page, frame by frame, and only where they are', { timeout: 90_000 }, async (t) => {
  const binary = await ffmpegBinary();
  if (!binary) return t.skip('no ffmpeg');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'page-effects-'));
  const ff = (...args) => exec(binary, ['-hide_banner', '-loglevel', 'error', ...args]);
  const pixel = async (file, s, x, y) => {
    const { stdout } = await exec(binary, ['-hide_banner', '-loglevel', 'error', '-ss', String(s), '-i', file, '-frames:v', '1', '-vf', `crop=4:4:${x}:${y},scale=1:1`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { encoding: 'buffer' });
    return [...stdout.subarray(0, 3)];
  };
  const close = (a, b, why) => a.forEach((v, n) => assert.ok(Math.abs(v - b[n]) <= 14, `${why}: ${a} for ${b}`));
  try {
    const src = path.join(root, 'src');
    fs.mkdirSync(src);
    await Promise.all([
      ff('-f', 'lavfi', '-i', 'color=c=0xc04020:s=320x180:r=25', '-t', '6', '-pix_fmt', 'yuv420p', path.join(src, 'video.mp4')),
      ff('-f', 'lavfi', '-i', 'color=c=0x2040c0:s=160x90:r=25', '-t', '4', '-pix_fmt', 'yuv420p', '-f', 'mp4', path.join(src, 'insert_00000.media')),
      ff('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', '6', path.join(src, 'dub.wav')),
    ]);
    const job = async () => {
      const id = await startJob(root);
      for (const name of fs.readdirSync(src)) fs.copyFileSync(path.join(src, name), path.join(jobDir(id, root), name));
      return id;
    };
    const look = {
      name: 'e', width: 320, height: 180, quality: 'high', originalDb: null, duck: false, autoDialogue: false,
      mainFx: [{ start: 1, end: 3, effects: 'm0' }],
      inserts: [{ file: 'insert_00000.media', start: 4, end: 5.5, from: 1, speed: 2, effects: 'c0' }],
    };
    // V1: green in its second half second by the stretch's own clock. The clip: its left half taken out.
    const draw = (frame, w, h, at) => {
      for (let i = 0; i < frame.length; i += 4) {
        if (w === 320 && at >= 1) frame.set([0, 200, 0, 255], i);
        if (w === 160 && (i / 4) % w < w / 2) frame[i + 3] = 0;
      }
    };
    const seen = [];
    const id = await job();
    const whole = await renderVideoExport(id, { ...look, start: 0, end: 6 }, { root, folder: path.join(root, 'out'), onEffects: (p) => page(id, draw, seen)(p) });
    assert.deepEqual(seen, [{ name: 'm0', width: 320, height: 180, frames: 50, at: 0, clear: false }, { name: 'c0', width: 160, height: 90, frames: 38, at: 0, clear: true }]);
    const [red, blue, green] = [[0xc0, 0x40, 0x20], [0x20, 0x40, 0xc0], [0, 200, 0]];
    for (const [s, x, want, why] of [[0.5, 160, red, 'before'], [1.5, 160, red, 'its first second'], [2.5, 160, green, 'its second'], [3.5, 160, red, 'after'], [4.5, 60, red, "the clip's clear half"], [4.5, 260, blue, 'its other half'], [5.8, 260, red, 'after the clip']]) close(await pixel(whole.path, s, x, 90), want, why);
    // A picture of one moment sends only a few frames, on the stretch's own clock.
    const few = [];
    const at = await job();
    const { still } = await renderVideoExport(at, { ...look, start: 2.2, end: 2.6, still: 2.5 }, { root, onEffects: (p) => page(at, draw, few)(p) });
    assert.ok(few.length === 1 && few[0].frames <= 12 && Math.abs(few[0].at - 1.2) < 0.05, JSON.stringify(few));
    const file = path.join(root, 'still.jpg');
    fs.writeFileSync(file, Buffer.from(still, 'base64'));
    close(await pixel(file, 0, 160, 90), green, 'the still');
    // Without a page there is no one to draw: said, not left out.
    await assert.rejects(renderVideoExport(await job(), { ...look, start: 0, end: 6 }, { root }), /export from there/);
    // The page gone halfway: it stops, and does not wait forever.
    const gone = await job();
    const stop = new AbortController();
    await assert.rejects(renderVideoExport(gone, { ...look, start: 0, end: 6 }, { root, signal: stop.signal, onEffects: () => stop.abort() }));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('nothing drawn: the picture is as it was, to the eye and the number', { timeout: 60_000 }, async (t) => {
  const binary = await ffmpegBinary();
  if (!binary) return t.skip('no ffmpeg');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'page-same-'));
  const ff = (...args) => exec(binary, ['-hide_banner', '-loglevel', 'error', ...args]);
  try {
    for (const tags of [['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709'], []]) {
      const stills = [];
      // Inside the stretch, and the frame right after it.
      for (const [effects, until] of [[undefined, 2], ['m0', 2], ['m0', 0.95]]) {
        const id = await startJob(root);
        const dir = jobDir(id, root);
        await ff('-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=25', '-t', '2', '-pix_fmt', 'yuv420p', '-crf', '12', ...tags, path.join(dir, 'video.mp4'));
        await ff('-f', 'lavfi', '-i', 'anullsrc=r=8000:cl=mono', '-t', '2', path.join(dir, 'dub.wav'));
        const { still } = await renderVideoExport(id, { start: 0.7, end: 1.1, still: 1, width: 640, height: 360, autoDialogue: false, originalDb: null, mainFx: [{ start: 0, end: until, motionBlur: 0, ...(effects ? { effects } : { glitch: [{ a: 1.9, b: 1.95, shift: 0.01 }] }) }] }, { root, onEffects: (p) => page(id, () => {})(p) });
        const file = path.join(root, `${stills.length}.jpg`);
        fs.writeFileSync(file, Buffer.from(still, 'base64'));
        stills.push((await exec(binary, ['-hide_banner', '-loglevel', 'error', '-i', file, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { encoding: 'buffer', maxBuffer: 1e8 })).stdout);
      }
      const [plain, ...others] = stills;
      others.forEach((other, k) => {
        const apart = plain.reduce((sum, v, n) => sum + Math.abs(v - other[n]), 0) / plain.length;
        assert.ok(apart < 2, `${tags.length ? 'tagged' : 'untagged'}, ${k ? 'after' : 'inside'}: ${apart.toFixed(2)}`);
      });
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('each frame with its effects is where the video has it, at 30 frames a second too', { timeout: 60_000 }, async (t) => {
  const binary = await ffmpegBinary();
  if (!binary) return t.skip('no ffmpeg');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'page-sync-'));
  const ff = (args, opts) => exec(binary, ['-hide_banner', '-loglevel', 'error', ...args], opts);
  try {
    // Each frame says its own number, in black and white columns.
    const src = path.join(root, 'n.mp4');
    await ff(['-f', 'lavfi', '-i', 'color=black:s=320x180:r=30', '-t', '3', '-vf', "geq=lum='if(mod(floor(N/pow(2,floor(X/40))),2),220,30)':cb=128:cr=128", '-pix_fmt', 'yuv420p', src]);
    await ff(['-f', 'lavfi', '-i', 'anullsrc=r=8000:cl=mono', '-t', '3', path.join(root, 'dub.wav')]);
    const id = await startJob(root);
    const dir = jobDir(id, root);
    for (const name of ['video.mp4', 'insert_00000.media']) fs.copyFileSync(src, path.join(dir, name));
    fs.copyFileSync(path.join(root, 'dub.wav'), path.join(dir, 'dub.wav'));
    const request = { name: 'n', start: 0, end: 3, width: 320, height: 180, bitrateMbps: 6, autoDialogue: false, originalDb: null, mainFx: [{ start: 0.5, end: 1.5, effects: 'm0' }], inserts: [{ file: 'insert_00000.media', start: 2, end: 3, from: 2, effects: 'c0' }] };
    const made = await renderVideoExport(id, request, { root, folder: root, onEffects: (p) => page(id, () => {})(p) });
    const { stdout } = await ff(['-i', made.path, '-vf', 'scale=8:1:flags=area,format=gray', '-f', 'rawvideo', '-'], { encoding: 'buffer' });
    const numbers = Array.from({ length: stdout.length / 8 }, (_, n) => [...stdout.subarray(n * 8, n * 8 + 8)].reduce((sum, v, b) => sum + (v > 125 ? 2 ** b : 0), 0));
    assert.deepEqual(numbers, Array.from({ length: 90 }, (_, n) => n));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('the picture a transition holds is the frame on screen then, at any frame rate', { timeout: 60_000 }, async (t) => {
  const binary = await ffmpegBinary();
  if (!binary) return t.skip('no ffmpeg');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'page-lead-'));
  try {
    await Promise.all([25, 30, 50, 2].map(async (rate) => {
      const file = path.join(root, `${rate}.mp4`);
      await exec(binary, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', `color=black:s=320x180:r=${rate}`, '-t', '3', '-vf', "geq=lum='if(mod(floor(N/pow(2,floor(X/40))),2),220,30)':cb=128:cr=128", '-pix_fmt', 'yuv420p', file]);
      const shown = async (at) => {
        const got = await leadFrame(binary, { file, at, width: 320, height: 180, matrix: 'bt601' });
        return Array.from({ length: 8 }, (_, b) => (got[(90 * 320 + b * 40 + 20) * 4] > 125 ? 2 ** b : 0)).reduce((a, b) => a + b, 0);
      };
      // Half a thirtieth before and after a cut at 2 s, on it, at the start, and past the end.
      const seen = await Promise.all([2 - 1 / 60, 2 + 1 / 60, 2, 0, 3].map(shown));
      assert.deepEqual(seen, [2 * rate - 1, 2 * rate, 2 * rate, 0, 3 * rate - 1], `${rate} frames a second`);
    }));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
