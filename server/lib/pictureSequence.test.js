import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { ffmpegBinary, mediaReport } from './media.js';
import { makeSequence, readPacked } from './pictureSequence.js';

const exec = promisify(execFile);
/** Pictures packed as services/pictureSequence.ts packs them. */
const pack = (kind, files, stays = files.map(() => 1)) => {
  const bodies = files.map((f) => fs.readFileSync(f));
  const list = Buffer.from(JSON.stringify({ kind, pictures: bodies.map((b, n) => ({ size: b.length, stays: stays[n] })) }));
  const lead = Buffer.alloc(4);
  lead.writeUInt32LE(list.length);
  return Buffer.concat([lead, list, ...bodies]);
};

test('numbered pictures become one video: every frame in its place, clear parts kept, a missing one held, EXR as a screen shows it', async (t) => {
  const binary = await ffmpegBinary();
  if (!binary) return t.skip('no ffmpeg');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sequence-'));
  const file = (name) => path.join(dir, name);
  const ff = (...args) => exec(binary, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { encoding: 'buffer', maxBuffer: 1e8 });
  const at = async (from, n) => [...(await ff('-i', from, '-vf', `select=eq(n\\,${n}),scale=1:1:flags=area,format=rgba`, '-frames:v', '1', '-f', 'rawvideo', '-')).stdout];
  try {
    const colours = ['red', 'lime', 'blue', 'white'];
    for (const [n, c] of colours.entries()) await ff('-f', 'lavfi', '-i', `color=${c}@0.5:s=64x48,format=rgba`, '-frames:v', '1', file(`p${n}.png`));
    // The second stays for the two missing after it.
    fs.writeFileSync(file('packed'), pack('png', colours.map((_, n) => file(`p${n}.png`)), [1, 3, 1, 1]));
    const shares = [];
    const made = await makeSequence(file('packed'), file('out.mp4'), { fps: 10, onProgress: (s) => shares.push(s) });
    assert.deepEqual([made.frames, made.still, made.width, made.height, made.duration], [6, false, 64, 48, 0.6]);
    assert.match(await mediaReport(file('out.mp4')), /prores \(4444\).*yuva444p/);
    const main = ([r, g, b]) => (r > 180 && g > 180 && b > 180 ? 'white' : ['red', 'lime', 'blue'][[r, g, b].indexOf(Math.max(r, g, b))]);
    const seen = [];
    for (let n = 0; n < 6; n++) {
      const px = await at(file('out.mp4'), n);
      seen.push(main(px));
      assert.ok(Math.abs(px[3] - 128) < 4, `half clear: ${px}`);
    }
    assert.deepEqual(seen, ['red', 'lime', 'lime', 'lime', 'blue', 'white']);
    assert.equal(shares.at(-1), 1);
    assert.ok(!fs.existsSync(`${file('packed')}.frames`), 'nothing left behind');
    // EXR: mid-grey light (0.18) is shown as 46 % of white, not 18 %. One alone is a picture.
    await ff('-f', 'lavfi', '-i', 'color=black:s=32x32,format=gbrpf32le,geq=r=0.18:g=0.18:b=0.18', '-frames:v', '1', file('light.exr'));
    fs.writeFileSync(file('exr'), pack('exr', [file('light.exr')]));
    const one = await makeSequence(file('exr'), file('one.mp4'), { fps: 25 });
    assert.equal(one.still, true);
    const [r] = await at(file('one.mp4'), 0);
    t.diagnostic(`grey light in EXR is shown at ${r}`);
    assert.ok(Math.abs(r - 118) <= 4, `${r}`);
    assert.equal(fs.readFileSync(file('one.mp4')).subarray(1, 4).toString(), 'PNG');
    // Half clear, its light is held half as bright: shown, white is white, not grey, and mid-grey as bright as before.
    await ff('-f', 'lavfi', '-i', "color=black@0:s=32x32,format=gbrapf32le,geq=r='if(lt(X,16),0.5,0.09)':g='if(lt(X,16),0.5,0.09)':b='if(lt(X,16),0.5,0.09)':a=0.5", '-frames:v', '1', file('glass.exr'));
    fs.writeFileSync(file('glass'), pack('exr', [file('glass.exr')]));
    await makeSequence(file('glass'), file('glass.png'), { fps: 25 });
    const glass = (await ff('-i', file('glass.png'), '-f', 'rawvideo', '-pix_fmt', 'rgba', '-')).stdout;
    assert.ok(glass[4 * 4] >= 253 && Math.abs(glass[4 * 4 + 3] - 128) <= 1 && Math.abs(glass[4 * 24] - 118) <= 3, `${[...glass.subarray(16, 20), ...glass.subarray(96, 100)]}`);
    // A body cut short is told apart.
    fs.writeFileSync(file('short'), pack('png', [file('p0.png')]).subarray(0, -5));
    await assert.rejects(readPacked(file('short')), /did not arrive whole/);
    await assert.rejects(makeSequence(file('short'), file('x.mp4')), /did not arrive whole/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
