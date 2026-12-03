import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildExportArgs, clipPictureSize, concatList, cropFilter, duckRatio, pathExpr, dropJob, exportEncoderArgs, freeName, insertPlan, insertSettings, jobDir, jobFile, startJob, videoBitrate } from './videoExport.js';
import { clipLook, layerPlacement } from './clipPlacement.js';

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

test('an old clip (no settings) is fitted inside the frame and centred, with nothing else done to it', () => {
  const plan = insertPlan({ file: 'i.media', start: 1, end: 4, from: 3, width: 1080, height: 1920 }, { start: 0, end: 10, frame: { width: 1280, height: 720 } });
  assert.equal(plan.seek, 3);
  assert.deepEqual(plan.filters, ['setpts=PTS-STARTPTS', 'tpad=stop_mode=clone:stop_duration=3.000', 'trim=duration=3.000', 'scale=405:720:flags=lanczos', 'setsar=1', 'format=rgba', 'setpts=PTS-STARTPTS+1.000/TB']);
  assert.equal(plan.overlay, "overlay=x=640-w/2:y=360-h/2:format=auto:enable='gte(t,1.000)*lt(t,4.000)'");
});

test('a clip with every setting: speed, crop, zoom, turn, opacity and fades, placed as layerPlacement says', () => {
  const clip = { file: 'i.media', start: 5, end: 9, from: 1, width: 1920, height: 1080, speed: 2, fadeIn: 0.5, fadeOut: 1, opacity: 0.8, transform: { zoom: 0.4, x: 0.25, y: 0.25, rotation: 10 }, crop: { left: 0, right: 0, top: 0.1, bottom: 0 } };
  const plan = insertPlan(clip, { start: 2, end: 12, frame: { width: 1920, height: 1080 } });
  assert.equal(plan.seek, 1);
  assert.deepEqual(plan.filters, [
    'setpts=(PTS-STARTPTS)/2',
    'tpad=stop_mode=clone:stop_duration=4.000',
    'trim=duration=4.000',
    'crop=w=iw*1:h=ih*0.9:x=iw*0:y=ih*0.1:exact=1',
    'scale=768:389:flags=lanczos',
    'setsar=1',
    'format=rgba',
    'rotate=a=0.174533:ow=rotw(0.174533):oh=roth(0.174533):fillcolor=black@0',
    'colorchannelmixer=aa=0.8',
    'fade=t=in:st=0:d=0.500:alpha=1',
    'fade=t=out:st=3.000:d=1.000:alpha=1',
    'setpts=PTS-STARTPTS+3.000/TB',
  ]);
  // The kept part's middle: 1440 − 21.6·sin 10°, 810 + 21.6·cos 10°.
  assert.equal(plan.overlay, "overlay=x=1436.25-w/2:y=831.27-h/2:format=auto:enable='gte(t,3.000)*lt(t,7.000)'");
});

test('a trim that cuts into a fade starts the clip early enough to draw the fade, then drops the cut part', () => {
  const frame = { width: 1280, height: 720 };
  const clip = { file: 'i.media', start: 1, end: 7, from: 4, width: 1280, height: 720, fadeIn: 2 };
  const cut = insertPlan(clip, { start: 2, end: 10, frame });
  assert.equal(cut.seek, 4);
  assert.ok(cut.filters.includes('fade=t=in:st=0:d=2.000:alpha=1'));
  assert.equal(cut.filters.at(-2), 'trim=start=1.000');
  // Past the fade, the file is seeked straight to the trim.
  const past = insertPlan(clip, { start: 4, end: 10, frame });
  assert.equal(past.seek, 7);
  assert.ok(!past.filters.some((f) => f.startsWith('fade') || f.startsWith('trim=start')));
  // A trim starting inside the fade-out: the clip's filters start where the fade-out does.
  const out = insertPlan({ ...clip, fadeIn: 0, fadeOut: 2 }, { start: 6, end: 10, frame });
  assert.equal(out.seek, 8);
  assert.ok(out.filters.includes('fade=t=out:st=0.000:d=2.000:alpha=1'));
  assert.equal(out.filters.at(-2), 'trim=start=1.000');
});

test('a freeze holds one frame; a clip off the frame, clear or outside the trim is left out; a big zoom scales only what shows', () => {
  const frame = { width: 1280, height: 720 };
  const still = insertPlan({ file: 'i.media', start: 0, end: 2, from: 30, duration: 30, freeze: true, speed: 3, width: 1280, height: 720 }, { end: 10, frame });
  assert.equal(still.seek, 29.9);
  assert.deepEqual(still.filters.slice(0, 4), ['trim=end_frame=1', 'setpts=PTS-STARTPTS', 'tpad=stop_mode=clone:stop_duration=2.000', 'trim=duration=2.000']);
  assert.equal(insertPlan({ file: 'i', start: 0, end: 2, width: 1280, height: 720, transform: { x: 1.5 } }, { end: 10, frame }), null);
  assert.equal(insertPlan({ file: 'i', start: 0, end: 2, width: 1280, height: 720, opacity: 0 }, { end: 10, frame }), null);
  assert.equal(insertPlan({ file: 'i', start: 12, end: 14, width: 1280, height: 720 }, { end: 10, frame }), null);
  const zoomed = insertPlan({ file: 'i', start: 0, end: 2, width: 1280, height: 720, transform: { zoom: 8 } }, { end: 10, frame });
  assert.ok(zoomed.filters.includes('scale=1284:724:flags=lanczos'));
});

test('buildExportArgs seeks a sped-up clip by its speed and leaves out a clip that never shows', () => {
  const s = buildExportArgs({
    video: 'v.mp4', dub: 'd.wav', start: 3, duration: 5, width: 1280, height: 720, encoder: X264, output: 'o.mp4',
    inserts: [{ file: 'a.media', start: 1, end: 6, from: 2, speed: 2, width: 1280, height: 720 }, { file: 'b.media', start: 1, end: 2, width: 1280, height: 720 }],
  }).join(' ');
  assert.match(s, /-ss 6\.000 -i a\.media -filter_complex/);
  assert.doesNotMatch(s, /b\.media/);
  assert.match(s, /\[2:v\]setpts=\(PTS-STARTPTS\)\/2,/);
});

test('insertSettings checks the numbers and holds them in range', () => {
  assert.deepEqual(insertSettings({}), { speed: 1, freeze: false, fadeIn: 0, fadeOut: 0, transform: { zoom: 1, x: 0, y: 0, rotation: 0 }, crop: { left: 0, right: 0, top: 0, bottom: 0 }, opacity: 1 });
  const held = insertSettings({ speed: 9, opacity: 2, transform: { zoom: 20, rotation: 400 }, crop: { left: 0.9 } });
  assert.equal(held.speed, 4);
  assert.equal(held.opacity, 1);
  assert.deepEqual(held.transform, { zoom: 8, x: 0, y: 0, rotation: 360 });
  assert.equal(held.crop.left, 0.45);
  for (const bad of [{ speed: 'fast' }, { speed: 0 }, { fadeIn: -1 }, { opacity: 'NaN' }, { transform: { zoom: 'x' } }, { crop: 5 }, { opacity: true }]) {
    assert.throws(() => insertSettings(bad), (err) => err.code === 'export_bad_insert', JSON.stringify(bad));
  }
});

test('clipPictureSize swaps width and height for a video turned sideways', () => {
  const plain = 'Duration: 00:00:10.00, start: 0\n  Stream #0:0[0x1](und): Video: h264 (High), yuv420p, 1920x1080, 30 fps\n';
  assert.deepEqual(clipPictureSize(plain), { width: 1920, height: 1080, duration: 10 });
  assert.deepEqual(clipPictureSize(`${plain}      Side data:\n        displaymatrix: rotation of -90.00 degrees\n`), { width: 1080, height: 1920, duration: 10 });
});

test("the server's clip placement is the page's own (services/videoEdit.ts)", async () => {
  const page = await import('../../services/videoEdit.ts');
  const cases = [
    [{ transform: { zoom: 1, x: 0, y: 0, rotation: 0 }, crop: { left: 0, right: 0, top: 0, bottom: 0 } }, { width: 1080, height: 1920 }, { width: 1920, height: 1080 }],
    [{ transform: { zoom: 0.4, x: 0.25, y: -0.3, rotation: 37 }, crop: { left: 0.1, right: 0.05, top: 0.2, bottom: 0 } }, { width: 1280, height: 720 }, { width: 1080, height: 1920 }],
    [{ transform: { zoom: 2.5, x: -1, y: 0.5, rotation: -120 }, crop: { left: 0, right: 0.45, top: 0, bottom: 0.3 } }, { width: 640, height: 480 }, { width: 1920, height: 1080 }],
  ];
  for (const [look, clip, frame] of cases) assert.deepEqual(layerPlacement(look, clip, frame), page.layerPlacement(look, clip, frame));
  const raw = { transform: { zoom: 99, x: -5 }, crop: { top: -1, left: 0.6 }, opacity: 3 };
  assert.deepEqual(clipLook(raw), { transform: page.clipTransform(raw), crop: page.clipCrop(raw), opacity: page.clipOpacity(raw) });
});
