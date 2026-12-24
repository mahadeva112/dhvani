import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { personLooks, renderVideoExport, startJob, jobDir } from './videoExport.js';
import { ffmpegBinary } from './media.js';

const exec = promisify(execFile);
const GREY = { matrix: [0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722], slope: [1, 1, 1], intercept: [0, 0, 0], gamma: [1, 1, 1] };

test('a request is checked: the cut must be one the page can send', () => {
  const p = { file: 'cut_00000.ivf', at: 0, start: 0, end: 4, only: 'person', math: GREY };
  assert.equal(personLooks([p], 0, 9).length, 1);
  assert.equal(personLooks([{ ...p, math: undefined }], 0, 9).length, 0, 'it would change nothing');
  assert.equal(personLooks([{ ...p, only: undefined, blur: 0.5 }], 0, 9)[0].grade, undefined);
  assert.equal(personLooks([p], 5, 9).length, 0);
  assert.throws(() => personLooks([{ ...p, file: '../x.ivf' }], 0, 9));
  assert.throws(() => personLooks([{ ...p, at: 'x' }], 0, 9));
  assert.deepEqual(personLooks(undefined, 0, 9), []);
});

/** A video red on the left and green on the right (the "person"), and a cut that says so. */
const job = async (binary, root) => {
  const id = await startJob(root);
  const dir = jobDir(id, root);
  const make = (name, filter, args) => exec(binary, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', filter, '-t', '3', ...args, path.join(dir, name)]);
  const halves = 'color=c=red:s=320x180:r=25,drawbox=x=160:y=0:w=160:h=180:c=lime:t=fill';
  await Promise.all([
    make('video.mp4', halves, ['-pix_fmt', 'yuv420p']),
    make('insert_00000.media', halves, ['-pix_fmt', 'yuv420p', '-f', 'mp4']),
    // Its frames' own numbers: 0 to 255, as the page writes them.
    make('cut_00000.ivf', 'color=c=black:s=320x180:r=25,format=yuv420p,geq=lum=if(gte(X\\,160)\\,255\\,0):cb=128:cr=128', ['-c:v', 'libvpx', '-b:v', '2M', '-f', 'ivf']),
    exec(binary, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono', '-t', '3', path.join(dir, 'dub.wav')]),
  ]);
  return id;
};
const base = { name: 'x', start: 0, end: 3, width: 320, height: 180, quality: 'high', originalDb: null, duck: false, autoDialogue: false };

test('real MP4s: colours stay on their side, and only while the look lasts', { timeout: 90_000 }, async (t) => {
  const binary = await ffmpegBinary();
  if (!binary) return t.skip('no ffmpeg');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'person-test-'));
  try {
    const at = async (file, s, x) => {
      const { stdout } = await exec(binary, ['-hide_banner', '-loglevel', 'error', '-ss', String(s), '-i', file, '-frames:v', '1', '-vf', `crop=4:4:${x}:88,scale=1:1`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { encoding: 'buffer' });
      return [...stdout];
    };
    const near = (got, want, by = 14, note = '') => assert.ok(got.every((v, i) => Math.abs(v - want[i]) <= by), `${note} ${got} is not ${want}`);
    const render = async (more) => (await renderVideoExport(await job(binary, root), { ...base, ...more }, { root, folder: root })).path;
    const look = { file: 'cut_00000.ivf', at: 1 - 0.003, start: 1, end: 2, math: GREY };
    const [person, behind, blurred, clip] = await Promise.all([
      render({ name: 'p', persons: [{ ...look, only: 'person' }] }),
      render({ name: 'b', persons: [{ ...look, only: 'background' }] }),
      render({ name: 'f', persons: [{ ...look, blur: 1, math: undefined }] }),
      render({ name: 'c', inserts: [{ file: 'insert_00000.media', start: 1, end: 2, from: 0, person: { ...look, at: -0.003, start: 0, end: 1, only: 'person' } }] }),
    ]);
    const RED = [254, 0, 0];
    const GREEN = [0, 255, 1];
    for (const [file, left, right] of [[person, RED, [182, 182, 182]], [behind, [54, 54, 54], GREEN], [clip, RED, [182, 182, 182]]]) {
      near(await at(file, 0.4, 40), RED, 14, 'before, left');
      near(await at(file, 0.4, 280), GREEN, 14, 'before, right');
      near(await at(file, 1.5, 40), left, 14, 'during, left');
      near(await at(file, 1.5, 280), right, 14, 'during, right');
      near(await at(file, 1.04, 280), right, 14, 'its first frame');
      near(await at(file, 1.92, 280), right, 14, 'its last frame');
      near(await at(file, 2.5, 280), GREEN, 14, 'after');
    }
    // The blur keeps the person's green out of what is behind: beside the edge it is still red, and the person is sharp.
    near(await at(blurred, 1.5, 146), RED, 30, 'beside the person');
    near(await at(blurred, 1.5, 172), GREEN, 30, 'the person at the edge');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
