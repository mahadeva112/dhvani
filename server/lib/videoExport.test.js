import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildExportArgs, concatList, cropFilter, duckRatio, pathExpr, dropJob, exportEncoderArgs, freeName, jobDir, jobFile, startJob, videoBitrate } from './videoExport.js';

const X264 = { name: 'libx264', label: 'Processor', pix: 'yuv420p', args: (rate) => ['-b:v', rate] };
const NVENC = { name: 'h264_nvenc', label: 'NVIDIA', pix: 'yuv420p', args: (rate) => ['-preset', 'p4', '-b:v', rate] };

test('jobDir and jobFile take only ids and the names a job holds', () => {
  const id = '12345678-1234-1234-1234-123456789abc';
  assert.equal(jobDir('../x'), null);
  assert.ok(jobDir(id).endsWith(id));
  assert.ok(jobFile(id, 'video.mp4'));
  assert.ok(jobFile(id, 'dub.wav'));
  assert.ok(jobFile(id, 'insert_00000.media'));
  assert.ok(jobFile(id, 'c_00012.png'));
  assert.equal(jobFile(id, '../video.mp4'), null);
  assert.equal(jobFile(id, 'c_12.png'), null);
  assert.equal(jobFile(id, 'evil.exe'), null);
});

test('startJob makes a folder and dropJob removes it', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 've-test-'));
  const id = await startJob(root);
  assert.ok(fs.existsSync(jobDir(id, root)));
  await dropJob(id, root);
  assert.ok(!fs.existsSync(jobDir(id, root)));
  fs.rmSync(root, { recursive: true, force: true });
});

test('videoBitrate grows with the height and falls with the quality', () => {
  assert.equal(videoBitrate(1080, 'high'), 10_000_000);
  assert.equal(videoBitrate(1080, 'small'), 3_500_000);
  assert.ok(videoBitrate(2160, 'standard') > videoBitrate(720, 'standard'));
});

test('exportEncoderArgs: x264 by quality, a card by bitrate', () => {
  assert.deepEqual(exportEncoderArgs(X264, 6_000_000, 'high').slice(0, 4), ['-preset', 'medium', '-crf', '18']);
  assert.deepEqual(exportEncoderArgs(NVENC, 6_000_000), ['-preset', 'p4', '-b:v', '6000000']);
});

test('concatList names each picture with its seconds and the last one twice', () => {
  assert.equal(
    concatList([
      { file: 'c_00000.png', duration: 1.5 },
      { file: 'c_00001.png', duration: 2 },
    ]),
    "ffconcat version 1.0\nfile 'c_00000.png'\nduration 1.500\nfile 'c_00001.png'\nduration 2.000\nfile 'c_00001.png'\n"
  );
  assert.equal(concatList([]), 'ffconcat version 1.0\n');
});

test('buildExportArgs lays the captions over the picture and cuts both inputs', () => {
  const args = buildExportArgs({ video: 'v.mp4', dub: 'd.wav', concat: 'c.txt', start: 3, duration: 10, width: 1280, height: 720, encoder: X264, encoderArgs: ['-crf', '21'], output: 'o.mp4' });
  const s = args.join(' ');
  assert.match(s, /-ss 3\.000 -i v\.mp4 -ss 3\.000 -i d\.wav -f concat -safe 0 -i c\.txt/);
  assert.match(s, /\[2:v\]scale=1280:720,format=rgba\[cap\];\[base\]\[cap\]overlay=0:0/);
  assert.match(s, /-map \[v\] -map 1:a:0 -c:v libx264 -crf 21 -c:a aac -b:a 256k -t 10\.000 -movflags \+faststart -y o\.mp4$/);
});

test('buildExportArgs keeps the picture packets when nothing is drawn, cut or resized', () => {
  const s = buildExportArgs({ video: 'v.mp4', dub: 'd.wav', duration: 60, width: 1920, height: 1080, copyVideo: true, output: 'o.mp4' }).join(' ');
  assert.match(s, /-i v\.mp4 -i d\.wav -map 0:v:0 -map 1:a:0 -c:v copy -c:a aac/);
  assert.doesNotMatch(s, /-ss|-vf|concat/);
});

test('buildExportArgs starts each insert at its in point', () => {
  const args = buildExportArgs({
    video: 'v.mp4', dub: 'd.wav', start: 2, duration: 10, width: 1280, height: 720,
    inserts: [{ file: 'insert_00000.media', start: 1, end: 4, from: 3 }, { file: 'insert_00000.media', start: 6, end: 7, from: 0.5 }],
    encoder: X264, output: 'o.mp4',
  }).join(' ');
  assert.match(args, /-ss 4\.000 -i insert_00000\.media -ss 0\.500 -i insert_00000\.media/);
});

test('buildExportArgs seeks into an insert crossing the trim and puts captions above it', () => {
  const args = buildExportArgs({
    video: 'v.mp4', dub: 'd.wav', concat: 'c.txt', start: 3, duration: 10, width: 1280, height: 720,
    inserts: [{ file: 'insert_00000.media', start: 1.5, end: 4 }, { file: 'insert_00001.media', start: 6, end: 7 }],
    encoder: X264, output: 'o.mp4',
  }).join(' ');
  assert.match(args, /-i c\.txt -ss 1\.500 -i insert_00000\.media -i insert_00001\.media/);
  assert.match(args, /\[base\]\[insert0\]overlay[^;]*gte\(t,0\.000\)\*lt\(t,1\.000\)/);
  assert.match(args, /\[picture0\]\[insert1\]overlay[^;]*gte\(t,3\.000\)\*lt\(t,4\.000\)/);
  assert.match(args, /\[picture1\]\[cap\]overlay/);
});

test('freeName adds a number when the name is taken', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 've-names-'));
  assert.equal(freeName(dir, 'talk: Hindi'), path.join(dir, 'talk_ Hindi.mp4'));
  fs.writeFileSync(path.join(dir, 'talk.mp4'), '');
  assert.equal(freeName(dir, 'talk'), path.join(dir, 'talk 2.mp4'));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('buildExportArgs mixes the tracks under the dub, and ducks them when asked', () => {
  const base = { video: 'v.mp4', dub: 'd.wav', concat: 'c.txt', start: 2, duration: 10, width: 1280, height: 720, encoder: X264, encoderArgs: [], output: 'o.mp4' };
  const plain = buildExportArgs({ ...base, tracks: ['t0.wav', 't1.wav'] }).join(' ');
  assert.match(plain, /-ss 2\.000 -i t0\.wav -ss 2\.000 -i t1\.wav -f concat -safe 0 -i c\.txt/);
  // The captions come after the tracks.
  assert.match(plain, /\[4:v\]scale=1280:720/);
  assert.match(plain, /\[2:a\]\[3:a\]amix=inputs=2:normalize=0:duration=longest\[tr\];\[1:a\]\[tr\]amix=inputs=2:normalize=0:duration=first\[a\]/);
  assert.match(plain, /-map \[v\] -map \[a\]/);
  const ducked = buildExportArgs({ ...base, tracks: ['t0.wav'], duck: true }).join(' ');
  assert.match(ducked, /\[2:a\]anull\[tr\];\[1:a\]asplit=2\[dub\]\[key\];\[tr\]\[key\]sidechaincompress=/);
});

test('buildExportArgs copies the picture and still mixes tracks', () => {
  const s = buildExportArgs({ video: 'v.mp4', dub: 'd.wav', tracks: ['t0.wav'], duration: 5, width: 1920, height: 1080, copyVideo: true, output: 'o.mp4' }).join(' ');
  assert.match(s, /-map 0:v:0 -map \[a\] -c:v copy/);
  assert.doesNotMatch(s, /scale=/);
});

test("buildExportArgs lays the video's own sound under the dub, ducked by the amount asked", () => {
  const s = buildExportArgs({ video: 'v.mp4', dub: 'd.wav', original: -12, duck: true, duckDb: -15, duration: 5, width: 1920, height: 1080, copyVideo: true, output: 'o.mp4' }).join(' ');
  assert.match(s, /\[0:a\]volume=-12\.0dB\[orig\];\[orig\]anull\[tr\];\[1:a\]asplit=2\[dub\]\[key\];\[tr\]\[key\]sidechaincompress=threshold=0\.02:ratio=7\.82/);
  assert.ok(duckRatio(-3) < duckRatio(-24));
});

test('pathExpr goes straight between points and holds outside them', () => {
  assert.equal(pathExpr([{ t: 0, v: 100 }]), '100');
  assert.equal(pathExpr([{ t: 0, v: 5 }, { t: 3, v: 5 }]), '5');
  assert.equal(pathExpr([{ t: 0, v: 0 }, { t: 2, v: 100 }]), 'if(lt(t,0.000),0,if(lt(t,2.000),0+(100)*(t-0.000)/2.000,100))');
});

test('buildExportArgs cuts the window before sizing the picture', () => {
  const crop = { width: 606, height: 1080, path: [{ t: 0, x: 657, y: 0 }] };
  const s = buildExportArgs({ video: 'v.mp4', dub: 'd.wav', crop, duration: 5, width: 606, height: 1080, encoder: { name: 'libx264', pix: 'yuv420p' }, encoderArgs: [], output: 'o.mp4' }).join(' ');
  assert.match(s, /\[0:v\]crop=w=606:h=1080:x='657':y='0',scale=606:1080/);
  assert.equal(cropFilter(crop), "crop=w=606:h=1080:x='657':y='0'");
});
