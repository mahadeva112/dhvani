import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { graph709, leaves709, matrixOf, tellsMatrix, to709 } from './colourMatrix.js';
import { ffmpegBinary } from './media.js';
import { clipArgs } from './transparentClip.js';
import { jobDir, renderVideoExport, startJob } from './videoExport.js';

const exec = promisify(execFile);

test('a file’s matrix: as it says, else HD is BT.709, SD and pictures BT.601', () => {
  const of = (said, height, picture) => matrixOf(`Stream #0:0: Video: h264, yuv420p(${said}), 1x1`, height, picture);
  assert.equal(of('tv, bt709', 480), 'bt709');
  assert.equal(of('tv, smpte170m', 1080), 'bt601');
  assert.equal(of('tv, bt2020nc/bt2020/arib-std-b67', 2160), 'bt2020');
  assert.equal(of('progressive', 1080), 'bt709');
  assert.equal(of('progressive', 480), 'bt601');
  assert.equal(of('progressive', 1080, true), 'bt601');
  assert.deepEqual(to709(null), []);
  assert.deepEqual(to709('bt709'), ['scale=in_color_matrix=bt709:out_color_matrix=bt709', 'setparams=colorspace=bt709']);
  assert.equal(to709('bt601').length, 2);
});

test('for ffmpeg before 7, every size change in a graph is told the matrix, once, and nothing else in it is touched', () => {
  const graph = '[0:v]scale=640:360:flags=lanczos,setsar=1[a];[1:v]zscale=m=bt709,scale=in_color_matrix=bt601,format=rgba[b];movie=x.png,scale=2:2[c]';
  assert.equal(
    graph709(graph),
    'sws_flags=bicubic:in_color_matrix=bt709:out_color_matrix=bt709;[0:v]scale=640:360:flags=lanczos:in_color_matrix=bt709:out_color_matrix=bt709,setsar=1[a];[1:v]zscale=m=bt709,scale=in_color_matrix=bt601,format=rgba[b];movie=x.png,scale=2:2:in_color_matrix=bt709:out_color_matrix=bt709[c]'
  );
});

test('the end of a graph is told both ways before 7, and only what to leave as after', () => {
  assert.match(leaves709('yuv420p', true), /^scale=in_color_matrix=bt709:out_color_matrix=bt709:out_range=tv,format=yuv420p,setparams=colorspace=bt709/);
  assert.match(leaves709('yuv420p', false), /^scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,setparams=colorspace=bt709/);
});

test('colours in the MP4 are the ones put in: HD, old SD and JPEG clips, looks, stills, clips for an editor', { timeout: 90_000 }, async (t) => {
  const binary = await ffmpegBinary();
  if (!binary) return t.skip('no ffmpeg');
  // Each system has its own ffmpeg, and they do not agree: say which one this was measured on.
  const { stdout: version } = await exec(binary, ['-version']);
  t.diagnostic(`${version.split('\n')[0]}; told the matrix: ${await tellsMatrix(binary)}`);
  assert.equal(await tellsMatrix(binary), Number(/libavfilter\s+(\d+)/.exec(version)[1]) < 10);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'matrix-'));
  const ff = (...args) => exec(binary, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { encoding: 'buffer', maxBuffer: 1e8 });
  // Strong colours lean the most when they are read by the wrong sums.
  const [orange, green, blue] = [[230, 90, 20], [20, 160, 60], [40, 60, 220]];
  const hex = (c) => `0x${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  const video = (file, colour, size, matrix, tagged) =>
    ff('-f', 'lavfi', '-i', `color=c=${hex(colour)}:s=${size}:r=25,format=gbrp`, '-t', '0.6', '-vf', `scale=out_color_matrix=${matrix},format=yuv420p${tagged ? `,setparams=colorspace=${tagged}` : ',setparams=colorspace=unknown'}`, '-crf', '8', file);
  /** A pixel as a player shows it: by what the file says, which it must. */
  const shown = async (file, x, y) => {
    const { stderr } = await exec(binary, ['-hide_banner', '-i', file, '-f', 'null', '-']).catch((e) => e);
    if (/\.mp4$/.test(file)) assert.match(stderr, /yuv420p\(tv, bt709/, 'the MP4 says what it is written by');
    const matrix = /\.jpg$/.test(file) ? 'bt601' : 'bt709';
    const { stdout } = await ff('-i', file, '-frames:v', '1', '-vf', `scale=in_color_matrix=${matrix},format=rgb24,crop=2:2:${x}:${y}`, '-f', 'rawvideo', '-');
    return [...stdout.subarray(0, 3)];
  };
  const near = (got, want, what) => assert.ok(got.every((v, k) => Math.abs(v - want[k]) <= 6), `${what}: ${got} instead of ${want}`);
  const fit = { start: 0, end: 0.6, from: 0, speed: 1, freeze: false, fadeIn: 0, fadeOut: 0, opacity: 1, crop: { left: 0, right: 0, top: 0, bottom: 0 } };
  const at = (x) => ({ zoom: 0.3, x, y: 0, rotation: 0 });
  const glitch = [{ start: 0, end: 0.6, motionBlur: 0, glitch: [{ a: 0.55, b: 0.58, shift: 0.01 }] }];
  try {
    for (const tagged of ['bt709', null]) {
      const make = async (request) => {
        const id = await startJob(root);
        const dir = jobDir(id, root);
        await video(path.join(dir, 'video.mp4'), orange, '1280x720', 'bt709', tagged);
        await ff('-f', 'lavfi', '-i', 'anullsrc=r=8000:cl=mono', '-t', '0.6', path.join(dir, 'dub.wav'));
        await video(path.join(dir, 'sd.mp4'), green, '640x480', 'bt601', tagged && 'smpte170m');
        fs.renameSync(path.join(dir, 'sd.mp4'), path.join(dir, 'insert_00000.media'));
        await ff('-f', 'lavfi', '-i', `color=c=${hex(blue)}:s=1280x960`, '-frames:v', '1', '-q:v', '1', path.join(dir, 'p.jpg'));
        fs.renameSync(path.join(dir, 'p.jpg'), path.join(dir, 'insert_00001.media'));
        const inserts = [{ ...fit, file: 'insert_00000.media', transform: at(-0.3) }, { ...fit, file: 'insert_00001.media', freeze: true, still: 'image', transform: at(0.3) }];
        return renderVideoExport(id, { start: 0, end: 0.6, width: 1280, height: 720, quality: 'high', autoDialogue: false, originalDb: null, name: 'x', inserts, ...request }, { root, folder: path.join(root, 'out') });
      };
      const said = tagged ? 'tagged' : 'untagged';
      const { path: file } = await make({ mainFx: glitch });
      near(await shown(file, 640, 40), orange, `${said} V1`);
      near(await shown(file, 256, 360), green, `${said}, an SD clip`);
      near(await shown(file, 1024, 360), blue, `${said}, a JPEG`);
      // By way of RGB and not.
      for (const [how, mainFx] of [['', []], [' with a glitch', glitch]]) {
        const { still } = await make({ still: 0.2, mainFx });
        const jpg = path.join(root, 's.jpg');
        fs.writeFileSync(jpg, Buffer.from(still, 'base64'));
        near(await shown(jpg, 640, 40), orange, `${said} V1 in a still${how}`);
        near(await shown(jpg, 256, 360), green, `${said}, an SD clip in a still${how}`);
        near(await shown(jpg, 1024, 360), blue, `${said}, a JPEG in a still${how}`);
      }
    }
    // See-through clips for an editor (DaVinci Resolve).
    await ff('-f', 'lavfi', '-i', `color=c=${hex(orange)}:s=1280x720,format=rgba`, '-frames:v', '1', path.join(root, 'a.png'));
    const list = path.join(root, 'l.ffconcat');
    fs.writeFileSync(list, "ffconcat version 1.0\nfile 'a.png'\nduration 0.2\nfile 'a.png'\n");
    const clip = path.join(root, 'c.mov');
    await exec(binary, clipArgs({ list, fps: 25, frames: 3, width: 1280, height: 720, out: clip }));
    near(await shown(clip, 640, 360), orange, 'a clip for an editor');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
