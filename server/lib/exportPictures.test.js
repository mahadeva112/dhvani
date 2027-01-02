import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { arrangeArgs } from './arrangeVideo.js';
import { hlg, ordinary } from './hdrRoom.js';
import { ffmpegBinary, mediaReport } from './media.js';
import { jobDir, renderVideoExport, startJob } from './videoExport.js';

/* Real films, small ones, looked at frame by frame: what the review of 1.7.24 found wrong in them (2027-01-02). */

const exec = promisify(execFile);
const binary = await ffmpegBinary();
const skip = { skip: !binary && 'no ffmpeg' };
const ff = (...args) => exec(binary, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { encoding: 'buffer', maxBuffer: 1e8 });
const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a} is not ${b}`);
const SDR = ['-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '4', '-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709'];
const TO709 = 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p';
/** A share of the signal as a 10-bit code. */
const code = (v) => 64 + 876 * v;

const inFolder = async (run) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pictures-'));
  const file = (name) => path.join(root, name);
  /** One film of `request`, its files made by then. */
  const film = async (video, request, clips = []) => {
    const id = await startJob(root);
    const dir = jobDir(id, root);
    fs.copyFileSync(video, path.join(dir, 'video.mp4'));
    await ff('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono', '-t', String(request.end), path.join(dir, 'dub.wav'));
    clips.forEach((clip, n) => fs.copyFileSync(clip, path.join(dir, `insert_0000${n}.media`)));
    const made = await renderVideoExport(id, { name: 'film', codec: 'h264', start: 0, width: 320, height: 180, quality: 'high', originalDb: null, duck: false, autoDialogue: false, captions: [], ...request }, { root, folder: file('out') });
    return made.path;
  };
  try {
    await run({ root, file, film });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
};
/** The middle of every frame, red, green and blue. */
const middles = async (film) => {
  const { stdout } = await ff('-i', film, '-vf', 'crop=32:32,scale=1:1:flags=area:in_color_matrix=bt709,format=rgb24', '-fps_mode', 'passthrough', '-f', 'rawvideo', '-');
  return Array.from({ length: stdout.length / 3 }, (_, n) => [...stdout.subarray(n * 3, n * 3 + 3)]);
};
/** How bright one place is at a moment, 10 bits. */
const luma = async (film, at, x = 160, y = 90) => (await ff('-ss', String(at), '-i', film, '-frames:v', '1', '-vf', `crop=8:8:${x - 4}:${y - 4}`, '-f', 'rawvideo', '-pix_fmt', 'yuv420p10le', '-')).stdout.readUInt16LE(72);

test('a clip is there from its very first frame, and not one before: moved, slowed, and from a file with a coarse clock', skip, () =>
  inFolder(async ({ file, film }) => {
    const ntsc = 30000 / 1001;
    await ff('-f', 'lavfi', '-i', 'color=red:s=320x180:r=30000/1001:d=6', '-vf', TO709, ...SDR, file('v1.mp4'));
    await ff('-f', 'lavfi', '-i', 'color=lime:s=320x180:r=30000/1001:d=3', '-vf', TO709, ...SDR, file('clip.mp4'));
    await ff('-f', 'lavfi', '-i', 'color=lime:s=720x576:r=25:d=3', '-vf', TO709, '-c:v', 'mpeg2video', '-b:v', '8M', file('camera.mxf'));
    const starts = [0.3, 0.867, 1.4, 1.968, 2.5, 3.07, 3.637, 4.204, 4.772, 5.339];
    const kinds = {
      moved: [file('clip.mp4'), { keys: { zoom: [{ t: 0, v: 1.2 }, { t: 0.2, v: 1.3 }] } }],
      slowed: [file('clip.mp4'), { speed: 0.5, slow: 'blend' }],
      'from an MXF': [file('camera.mxf'), {}],
    };
    await Promise.all(Object.entries(kinds).map(async ([name, [clip, set]]) => {
      const frames = await middles(await film(file('v1.mp4'), { end: 6, inserts: starts.map((start) => ({ file: 'insert_00000.media', start, end: start + 0.2, from: 0, ...set })) }, [clip]));
      const wrong = frames.flatMap(([r, g], n) => {
        const t = n / ntsc;
        // A frame within a hair of an edge may be on either side of it.
        if (starts.some((s) => Math.abs(t - s) < 0.001 || Math.abs(t - s - 0.2) < 0.001)) return [];
        const there = starts.some((s) => t >= s && t < s + 0.2);
        return there === (g > r) ? [] : [`${t.toFixed(3)} s: ${there ? 'V1 flashes through' : 'the clip is still there'}`];
      });
      assert.ok(frames.length > 170, `${name}: ${frames.length} frames`);
      assert.deepEqual(wrong, [], name);
    }));
  }));

test('the colour behind V1’s green screen is the one that was picked', skip, () =>
  inFolder(async ({ file, film }) => {
    await ff('-f', 'lavfi', '-i', 'color=0x00ff00:s=320x180:r=25:d=2', '-vf', TO709, ...SDR, file('green.mp4'));
    for (const [n, want] of [[255, 0, 0], [0, 255, 255], [32, 64, 128]].entries()) {
      const color = `#${want.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
      const at = await middles(await film(file('green.mp4'), { end: 0.6, codec: n === 2 ? 'h265x' : 'h264', mainFx: [{ start: 0, end: 2, chroma: { color: '#00ff00', strength: 0.4, spill: 0.5 }, bg: { color } }] }));
      want.forEach((v, c) => near(at[5][c], v, 4, `${color} in ${n === 2 ? '10 bits' : 'H.264'}`));
    }
  }));

test('an HDR film takes a green screen out of a clip and of V1, and says so where it cannot', skip, () =>
  inFolder(async ({ file, film }) => {
    await ff('-f', 'lavfi', '-i', 'color=0x00c800:s=320x180:r=25:d=1,drawbox=x=0:y=0:w=80:h=180:c=0xb4b4b4:t=fill', '-vf', TO709, ...SDR, file('green.mp4'));
    await ff('-f', 'lavfi', '-i', 'color=black:s=320x180:r=25:d=1', '-vf', TO709, ...SDR, file('black.mp4'));
    const key = { color: '#00c800', strength: 0.5, spill: 0.5 };
    const grey = code(ordinary([180 / 255, 180 / 255, 180 / 255])[0]);
    const clip = await film(file('black.mp4'), { end: 1, codec: 'hlg', inserts: [{ file: 'insert_00000.media', start: 0, end: 1, from: 0, chroma: key }] }, [file('green.mp4')]);
    near(await luma(clip, 0.5), 64, 8, 'where the clip was green');
    near(await luma(clip, 0.5, 40), grey, 12, 'what stands before it');
    const v1 = await film(file('green.mp4'), { end: 1, codec: 'hlg', mainFx: [{ start: 0, end: 1, chroma: key, bg: { color: '#808080' } }] });
    near(await luma(v1, 0.5), code(ordinary([128 / 255, 128 / 255, 128 / 255])[0]), 8, 'the colour behind V1');
    near(await luma(v1, 0.5, 40), grey, 12, 'what stands before V1’s');
    await ff('-f', 'lavfi', '-i', 'color=gray:s=320x180:r=25:d=1,format=yuv420p10le,setparams=colorspace=bt2020nc:color_primaries=bt2020:color_trc=arib-std-b67', ...SDR.slice(0, 6), '-pix_fmt', 'yuv420p10le', '-colorspace', 'bt2020nc', '-color_primaries', 'bt2020', '-color_trc', 'arib-std-b67', file('phone.mp4'));
    await assert.rejects(film(file('phone.mp4'), { end: 1, codec: 'hlg', mainFx: [{ start: 0, end: 1, chroma: key }] }), /cannot go in an HDR film yet/);
  }));

test('an HDR film: a smoothed cut keeps its light, and an effect on V1 goes by the camera there is at each moment', skip, () =>
  inFolder(async ({ file, film }) => {
    const bright = Math.round(code(hlg(0.6)));
    const phone = (range, lum) => ff('-f', 'lavfi', '-i', `color=black:s=320x180:r=25:d=2,format=yuv420p10le,geq=lum=${lum}:cb=512:cr=512,setparams=colorspace=bt2020nc:color_primaries=bt2020:color_trc=arib-std-b67:range=${range}`, ...SDR.slice(0, 6), '-pix_fmt', 'yuv420p10le', '-colorspace', 'bt2020nc', '-color_primaries', 'bt2020', '-color_trc', 'arib-std-b67', '-color_range', range, file(`${range}.mp4`));
    await phone('tv', bright);
    await phone('pc', Math.round(1023 * hlg(0.6)));
    const cut = await film(file('tv.mp4'), { end: 2, codec: 'hlg', cutFx: [{ kind: 'smooth', at: 1, seconds: 0.5 }], cuts: [{ start: 1, end: 1.2 }] });
    for (const at of [0.4, 0.88, 1.0, 1.08, 1.5]) near(await luma(cut, at), bright, 8, `${at} s, beside or in the smoothed cut`);
    near(await luma(await film(file('pc.mp4'), { end: 0.5, codec: 'hlg' }), 0.2), bright, 8, 'a full-range video');
    await ff('-f', 'lavfi', '-i', 'color=black:s=320x180:r=25:d=2,format=yuv420p,geq=lum=126:cb=128:cr=128', ...SDR, file('grey.mp4'));
    // A table that makes every colour one grey: where it was used is read from it.
    const table = { matrix: [1, 0, 0, 0, 1, 0, 0, 0, 1], slope: [1, 1, 1], intercept: [0, 0, 0], lut: { size: 2, data: Buffer.from(new Uint16Array(24).fill(Math.round(0.3 * 65535)).buffer).toString('base64'), strength: 1 } };
    const blurred = await film(file('grey.mp4'), { end: 2, codec: 'hlg', enter: [{ start: 0.6, end: 1.2, ...table }], mainFx: [{ start: 0, end: 2, motionBlur: 0.1 }] });
    const plain = code(ordinary(Array(3).fill((126 - 16) / 219))[0]);
    for (const [at, want] of [[0.3, plain], [0.9, code(0.3)], [1.6, plain]]) near(await luma(blurred, at), want, 8, `${at} s, under motion blur`);
  }));

test('a faded clip does not bring the shades of a 10-bit film down to those of 8 bits', skip, () =>
  inFolder(async ({ file, film }) => {
    // 300 shades side by side, and a small clip in the corner on its way in.
    await ff('-f', 'lavfi', '-i', 'color=black:s=320x180:r=25:d=1,format=yuv420p10le,geq=lum=300+X:cb=512:cr=512,setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709', '-c:v', 'libx264', '-preset', 'ultrafast', '-qp', '0', file('ramp.mp4'));
    await ff('-f', 'lavfi', '-i', 'color=white:s=64x36:r=25:d=1', '-vf', TO709, ...SDR, file('clip.mp4'));
    const made = await film(file('ramp.mp4'), { end: 1, codec: 'prores', inserts: [{ file: 'insert_00000.media', start: 0, end: 1, from: 0, fadeIn: 0.8, transform: { zoom: 0.2, x: 0.4, y: -0.4, rotation: 0 } }] }, [file('clip.mp4')]);
    const { stdout } = await ff('-ss', '0.4', '-i', made, '-frames:v', '1', '-vf', 'crop=300:1:0:170', '-f', 'rawvideo', '-pix_fmt', 'yuv422p10le', '-');
    const shades = new Set(Array.from({ length: 300 }, (_, n) => stdout.readUInt16LE(n * 2))).size;
    assert.ok(shades > 180, `${shades} shades of 300`);
  }));

test('a video put in a new order says its colours, also when it begins with black', skip, () =>
  inFolder(async ({ file }) => {
    const colour = ['-colorspace', 'bt2020nc', '-color_primaries', 'bt2020', '-color_trc', 'arib-std-b67'];
    await ff('-f', 'lavfi', '-i', 'color=gray:s=320x180:r=25:d=1,format=yuv420p10le', '-c:v', 'libx264', '-preset', 'ultrafast', ...colour, file('v.mp4'));
    await exec(binary, arrangeArgs(file('v.mp4'), [{ from: null, frames: 5 }, { from: 0, frames: 10 }], { fps: 25, width: 320, height: 180, hasAudio: false, pix: 'yuv420p10le', colour, output: file('new.mkv') }));
    assert.match(await mediaReport(file('new.mkv')), /bt2020nc\/bt2020\/arib-std-b67/);
  }));
