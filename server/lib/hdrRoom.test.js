import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { hlg, ordinary } from './hdrRoom.js';
import { ffmpegBinary, mediaReport } from './media.js';
import { jobDir, renderVideoExport, startJob } from './videoExport.js';

const exec = promisify(execFile);
const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a} is not ${b}`);
/** A screen's light in nits as PQ records it (SMPTE ST 2084). */
const pq = (nits) => {
  const y = (nits / 10000) ** 0.1593017578125;
  return ((0.8359375 + 18.8515625 * y) / (1 + 18.6875 * y)) ** 78.84375;
};
/** Light on a 1,000-nit screen as HLG records it. */
const hlgOf = (nits) => hlg((nits / 1000) ** (1 / 1.2));
/** A share of the signal as a 10-bit code, 64 to 940. */
const code = (v) => 64 + 876 * v;

test('ordinary colours in an HDR film are as bright as on an ordinary screen: white at 203 nits, three quarters of HLG', () => {
  for (const v of ordinary([1, 1, 1])) near(v, 0.75, 0.001, 'white');
  assert.deepEqual(ordinary([0, 0, 0]), [0, 0, 0]);
  near(ordinary([0.5, 0.5, 0.5])[1], hlgOf(203 * 0.5 ** 2.4), 0.002, 'half grey');
  const [r, g, b] = ordinary([1, 0, 0]);
  assert.ok(r > 0.5 && g > 0 && b > 0 && g < r / 2, 'red of BT.709 is a softer red in BT.2020');
});

test('a real HDR film: an HDR video keeps its light, a white picture and captions are paper white, and the file says what it is', async (t) => {
  const binary = await ffmpegBinary();
  if (!binary) return t.skip('no ffmpeg');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hdr-room-'));
  const ff = (...args) => exec(binary, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { encoding: 'buffer', maxBuffer: 1e8 });
  /** Brightness and the two colour differences at a place of the picture, 10 bits. */
  const at = async (file, x, y) => {
    const { stdout } = await ff('-ss', '0.5', '-i', file, '-frames:v', '1', '-vf', `crop=16:16:${x}:${y}`, '-f', 'rawvideo', '-pix_fmt', 'yuv420p10le', '-');
    return [136, 256 + 36, 320 + 36].map((n) => stdout.readUInt16LE(n * 2));
  };
  const X264 = ['-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '4'];
  const says = (trc) => ['-colorspace', 'bt2020nc', '-color_primaries', 'bt2020', '-color_trc', trc];
  try {
    // 600 nits of grey, as a phone (HLG) and a camera (PQ) record it; and an ordinary grey.
    const videos = {
      hlg: [Math.round(code(hlgOf(600))), 'yuv420p10le', says('arib-std-b67'), 600],
      pq: [Math.round(code(pq(600))), 'yuv420p10le', says('smpte2084'), 600],
      ordinary: [126, 'yuv420p', ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709'], 203 * ((126 - 16) / 219) ** 2.4],
    };
    const white = path.join(root, 'white.png');
    await ff('-f', 'lavfi', '-i', 'color=white:s=320x180', '-frames:v', '1', white);
    const caption = path.join(root, 'caption.png');
    await ff('-f', 'lavfi', '-i', 'color=black@0:s=640x360,format=rgba,drawbox=x=480:y=0:w=160:h=90:c=white:t=fill:replace=1', '-frames:v', '1', caption);
    for (const [from, [luma, pix, tags, nits]] of Object.entries(videos)) {
      for (const codec of from === 'hlg' ? ['hlg', 'pq'] : ['hlg']) {
        const id = await startJob(root);
        const dir = jobDir(id, root);
        await ff('-f', 'lavfi', '-i', `color=black:s=640x360:r=25:d=1,format=${pix},geq=lum=${luma}:cb=${pix === 'yuv420p' ? 128 : 512}:cr=${pix === 'yuv420p' ? 128 : 512},setparams=${['colorspace', 'color_primaries', 'color_trc'].map((name, n) => `${name}=${tags[n * 2 + 1]}`).join(':')}`, ...X264, '-pix_fmt', pix, ...tags, path.join(dir, 'video.mp4'));
        await ff('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono', '-t', '1', path.join(dir, 'dub.wav'));
        fs.copyFileSync(white, path.join(dir, 'insert_00000.media'));
        fs.copyFileSync(caption, path.join(dir, 'c_00000.png'));
        const made = await renderVideoExport(
          id,
          { name: `${from} ${codec}`, codec, start: 0, end: 1, width: 640, height: 360, quality: 'high', originalDb: null, duck: false, autoDialogue: false, captions: [{ file: 'c_00000.png', duration: 1 }], inserts: [{ file: 'insert_00000.media', still: 'image', freeze: true, start: 0, end: 1, from: 0, transform: { zoom: 0.4, x: -0.3, y: 0.3, rotation: 0 } }] },
          { root, folder: path.join(root, 'out') }
        );
        const curve = codec === 'pq' ? pq : hlgOf;
        assert.match(await mediaReport(made.path), new RegExp(`hevc.*yuv420p10le\\(tv, bt2020nc/bt2020/${codec === 'pq' ? 'smpte2084' : 'arib-std-b67'}`));
        const what = `${from} in ${codec} (${made.encoder})`;
        near((await at(made.path, 400, 200))[0], code(curve(nits)), 6, `${what}, the video`);
        for (const [x, y, name] of [[120, 280, 'the picture'], [560, 30, 'the caption']]) {
          const [l, cb, cr] = await at(made.path, x, y);
          near(l, code(curve(203)), 6, `${what}, ${name}`);
          near(cb, 512, 4, `${what}, ${name}`);
          near(cr, 512, 4, `${what}, ${name}`);
        }
      }
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('a clip under a camera look for a part of it comes in by that camera for that part, and as an ordinary picture for the rest', async (t) => {
  const binary = await ffmpegBinary();
  if (!binary) return t.skip('no ffmpeg');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hdr-clip-'));
  const ff = (...args) => exec(binary, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { encoding: 'buffer', maxBuffer: 1e8 });
  const X264 = ['-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '4', '-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709'];
  const luma = async (file, at) => (await ff('-ss', String(at), '-i', file, '-frames:v', '1', '-vf', 'crop=16:16:300:200', '-f', 'rawvideo', '-pix_fmt', 'yuv420p10le', '-')).stdout.readUInt16LE(272);
  // Tables that make every colour one grey: which of them a moment came by is read from it.
  const table = (share) => {
    const words = new Uint16Array(8 * 3).fill(Math.round(share * 65535));
    return { matrix: [1, 0, 0, 0, 1, 0, 0, 0, 1], slope: [1, 1, 1], intercept: [0, 0, 0], lut: { size: 2, data: Buffer.from(words.buffer).toString('base64'), strength: 1 } };
  };
  try {
    const clip = path.join(root, 'clip.mp4');
    await ff('-f', 'lavfi', '-i', 'color=black:s=640x360:r=25:d=3,format=yuv420p,geq=lum=126:cb=128:cr=128', ...X264, clip);
    const made = async (insert) => {
      const id = await startJob(root);
      const dir = jobDir(id, root);
      await ff('-f', 'lavfi', '-i', 'color=black:s=640x360:r=25:d=2', ...X264, path.join(dir, 'video.mp4'));
      await ff('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono', '-t', '2', path.join(dir, 'dub.wav'));
      fs.copyFileSync(clip, path.join(dir, 'insert_00000.media'));
      return (await renderVideoExport(id, { name: 'clip', codec: 'hlg', start: 0, end: 2, width: 640, height: 360, quality: 'high', originalDb: null, duck: false, autoDialogue: false, captions: [], inserts: [{ file: 'insert_00000.media', start: 0, end: 2, from: 0, ...insert }] }, { root, folder: path.join(root, 'out') })).path;
    };
    const plain = code(hlgOf(203 * ((126 - 16) / 219) ** 2.4));
    const two = await made({ enter: [{ start: 0.5, end: 1, ...table(0.3) }, { start: 1, end: 1.5, ...table(0.6) }] });
    for (const [at, want, what] of [[0.2, plain, 'before it'], [0.7, code(0.3), 'the first'], [1.2, code(0.6), 'the second'], [1.8, plain, 'after them']]) near(await luma(two, at), want, 6, what);
    const all = await made({ enter: [table(0.3)] });
    for (const at of [0.1, 1.8]) near(await luma(all, at), code(0.3), 6, 'its own camera, all of it');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
