import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { ffmpegBinary } from './media.js';
import { buildExportArgs, cutFxFilters, cutFxSettings, keptParts, joinKept, graphInFile, exportAudioArgs, exportCodec, exportFps, EXPORT_CODECS, clipPictureSize, concatList, cropFilter, duckRatio, pathExpr, dropJob, exportEncoderArgs, freeName, insertPlan, insertSettings, isPictureFile, jobDir, jobFile, lookFilter, lookSettings, mainMoveFilters, renderVideoExport, startJob, v1FadeFilters, v1FadeSettings, videoBitrate } from './videoExport.js';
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
    "ffconcat version 1.0\nfile 'c_00000.png'\noption framerate 90000\nduration 1.500000\nfile 'c_00001.png'\noption framerate 90000\nduration 2.000000\nfile 'c_00001.png'\noption framerate 90000\n"
  );
  assert.equal(concatList([]), 'ffconcat version 1.0\n');
});

test('concatList: a long run of short pictures ends where it should, with no drift', () => {
  const list = concatList(Array.from({ length: 900 }, (_, n) => ({ file: `c_${n}.png`, duration: 1 / 30 })));
  const total = [...list.matchAll(/^duration (.+)$/gm)].reduce((s, m) => s + Number(m[1]), 0);
  assert.ok(Math.abs(total - 30) < 1e-6, String(total));
});

test('ffmpeg shows every picture of a 30 a second run once in a 30 fps video', { timeout: 60_000 }, async () => {
  const binary = await ffmpegBinary();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dhvani-run-'));
  const run = (args) => execFileSync(binary, ['-v', 'error', '-y', ...args], { cwd: dir, encoding: 'utf8' });
  try {
    run(['-f', 'lavfi', '-i', 'testsrc2=s=160x90:r=30:d=2', 'c_%05d.png']);
    fs.writeFileSync(path.join(dir, 'l.ffconcat'), concatList(Array.from({ length: 60 }, (_, n) => ({ file: `c_${String(n + 1).padStart(5, '0')}.png`, duration: 1 / 30 }))));
    const out = run(['-f', 'lavfi', '-i', 'color=black:s=160x90:r=30:d=2', '-f', 'concat', '-safe', '0', '-i', 'l.ffconcat', '-filter_complex', '[1:v]format=rgba[c];[0:v][c]overlay=0:0:eof_action=pass', '-f', 'framemd5', '-']);
    const sums = out.split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.split(',').pop().trim());
    assert.equal(sums.length, 60);
    assert.equal(new Set(sums).size, 60);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('buildExportArgs lays the captions over the picture and cuts both inputs', () => {
  const args = buildExportArgs({ video: 'v.mp4', dub: 'd.wav', concat: 'c.txt', start: 3, duration: 10, width: 1280, height: 720, encoder: X264, encoderArgs: ['-crf', '21'], output: 'o.mp4' });
  const s = args.join(' ');
  assert.match(s, /-ss 3\.000 -i v\.mp4 -ss 3\.000 -i d\.wav -f concat -safe 0 -i c\.txt/);
  assert.match(s, /\[2:v\]scale=1280:720,format=rgba\[cap\];\[base\]\[cap\]overlay=0:0/);
  assert.match(s, /-map \[v\] -map 1:a:0 -c:v libx264 -crf 21 -c:a aac -b:a 256k -t 10\.000 -movflags \+faststart -y o\.mp4$/);
});

test('buildExportArgs blacks out V1 when it is off, under the captions, keeping its sound', () => {
  const s = buildExportArgs({ video: 'v.mp4', dub: 'd.wav', concat: 'c.txt', blank: true, original: -12, duration: 10, width: 1280, height: 720, encoder: X264, encoderArgs: [], output: 'o.mp4' }).join(' ');
  assert.match(s, /\[0:v\]scale=1280:720:flags=lanczos,setsar=1,drawbox=x=0:y=0:w=iw:h=ih:color=black:t=fill\[base\]/);
  assert.match(s, /\[0:a\]volume=-12\.0dB\[orig\]/);
  const on = buildExportArgs({ video: 'v.mp4', dub: 'd.wav', concat: 'c.txt', duration: 10, width: 1280, height: 720, encoder: X264, encoderArgs: [], output: 'o.mp4' }).join(' ');
  assert.doesNotMatch(on, /drawbox/);
});

test('buildExportArgs puts the lead-in of black and silence before everything', () => {
  const s = buildExportArgs({ video: 'v.mp4', dub: 'd.wav', concat: 'c.txt', duration: 10, lead: 2.5, width: 1280, height: 720, encoder: X264, encoderArgs: [], output: 'o.mp4' }).join(' ');
  assert.match(s, /\[v\]tpad=start_duration=2\.500:start_mode=add:color=black\[vl\];\[1:a:0\]adelay=2500:all=1\[al\]/);
  assert.match(s, /-map \[vl\] -map \[al\] .* -t 12\.500 /);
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
  assert.deepEqual(plan.filters, ['setpts=PTS-STARTPTS', 'tpad=stop_mode=clone:stop_duration=3.000', 'trim=duration=3.000', 'scale=405:720:flags=lanczos', 'setsar=1', 'format=rgba', "settb=1/1000000,setpts='PTS-STARTPTS+0.99800/TB'"]);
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
    "settb=1/1000000,setpts='PTS-STARTPTS+2.99800/TB'",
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
  // Wide pixels (HDV, XDCAM) and narrow ones (DV): as large as they are shown.
  const sar = (size, said) => clipPictureSize(plain.replace('1920x1080', `${size} ${said}`));
  assert.deepEqual(sar('1440x1080', '[SAR 4:3 DAR 16:9]'), { width: 1920, height: 1080, square: true, duration: 10 });
  assert.deepEqual(sar('720x480', '[SAR 8:9 DAR 4:3]'), { width: 720, height: 540, square: true, duration: 10 });
  assert.deepEqual(sar('1920x1080', '[SAR 1:1 DAR 16:9]'), { width: 1920, height: 1080, duration: 10 });
  assert.deepEqual(sar('1440x1080', '[SAR 1:1 DAR 4:3], SAR 4:3 DAR 16:9'), { width: 1920, height: 1080, square: true, duration: 10 }, 'the container goes before the picture');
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

test('lookFilter mixes the channels, then draws each channel as a line, only while the look is on', () => {
  const f = lookFilter({ start: 5, end: 9, matrix: [1, 0, 0, 0, 1, 0, 0.5, 0.25, 0.25], slope: [1.05, 1, 0.9], intercept: [0.02, 0, -0.04] }, 3);
  assert.equal(
    f,
    "format=rgb24|bgr24|rgba|bgra|argb|abgr|0rgb|0bgr|rgb0|bgr0|gbrp|gbrap,colorchannelmixer=rr=1:rg=0:rb=0:gr=0:gg=1:gb=0:br=0.5:bg=0.25:bb=0.25:enable='between(t,2.000,6.000)',lutrgb=r='clip(val*1.05+5.1,0,255)':g='clip(val*1+0,0,255)':b='clip(val*0.9-10.2,0,255)':enable='between(t,2.000,6.000)'"
  );
});

test('a 10-bit file is graded in 12 bits, its white being the picture\u2019s own; an 8-bit one is graded as it always was', () => {
  const look = { start: 0, end: 9, matrix: [1, 0, 0, 0, 1, 0, 0, 0, 1], slope: [1.05, 1, 0.9], intercept: [0.02, 0, -0.04], gamma: [1, 0.8, 1] };
  const deep = lookFilter(look, 0, { deep: true });
  assert.match(deep, /r='clip\(val\*1\.05\+0\.02\*maxval,0,maxval\)'/);
  assert.match(deep, /g='clip\(maxval\*pow\(clip\(val\*1\+0\*maxval,0,maxval\)\/maxval,0\.8\),0,maxval\)'/);
  const args = (encoder) => buildExportArgs({ video: 'v.mp4', dub: 'd.wav', looks: [look], duration: 10, width: 1280, height: 720, encoder, output: 'o.mp4' }).join(' ');
  assert.match(args({ ...X264, name: 'hevc_nvenc', pix: 'p010le' }), /setsar=1,format=gbrp12le,colorchannelmixer=[^;]*maxval[^;]*format=p010le\[v\]/);
  assert.doesNotMatch(args(X264), /gbrp12le|maxval/);
});

test('buildExportArgs grades the picture and its clips under the captions, and never copies a graded picture', () => {
  const look = { start: 4, end: 6, matrix: [1, 0, 0, 0, 1, 0, 0, 0, 1], slope: [1, 1, 1], intercept: [0, 0, 0] };
  const plain = buildExportArgs({ video: 'v.mp4', dub: 'd.wav', looks: [look], duration: 10, width: 1280, height: 720, encoder: X264, output: 'o.mp4' }).join(' ');
  assert.match(plain, /\[0:v\]scale=1280:720:flags=lanczos,setsar=1,format=rgb24[^,]*,colorchannelmixer=[^;]*,lutrgb=[^;]*,format=yuv420p\[v\]/);
  const layered = buildExportArgs({
    video: 'v.mp4', dub: 'd.wav', concat: 'c.txt', looks: [look], duration: 10, width: 1280, height: 720,
    inserts: [{ file: 'insert_00000.media', start: 1, end: 4 }], encoder: X264, output: 'o.mp4',
  }).join(' ');
  assert.match(layered, /\[picture0\]format=rgb24[^,]*,colorchannelmixer=[^;]*\[graded\];/);
  assert.match(layered, /\[graded\]\[cap\]overlay/);
});

test('a clip that keeps its own colour is laid over the looks, the others under them', () => {
  const look = { start: 4, end: 6, matrix: [1, 0, 0, 0, 1, 0, 0, 0, 1], slope: [1, 1, 1], intercept: [0, 0, 0] };
  const inserts = [{ file: 'logo.media', start: 1, end: 9, ownColor: true }, { file: 'b.media', start: 1, end: 4 }];
  const args = (looks) => buildExportArgs({ video: 'v.mp4', dub: 'd.wav', concat: 'c.txt', looks, duration: 10, width: 1280, height: 720, inserts, encoder: X264, output: 'o.mp4' }).join(' ');
  const coloured = args([look]);
  assert.match(coloured, /\[picture1\]format=rgb24[^,]*,colorchannelmixer=[^;]*\[graded\];/);
  assert.match(coloured, /\[graded\]\[insert0\]overlay[^;]*\[picture0\]/);
  assert.match(coloured, /\[picture0\]\[cap\]overlay/);
  // With no look they keep their order.
  assert.match(args([]), /\[picture0\]\[insert1\]overlay[^;]*\[picture1\]/);
  assert.equal(insertSettings({ ownColor: true }).ownColor, true);
  assert.equal('ownColor' in insertSettings({ ownColor: 'yes' }), false);
});

test('lookSettings keeps looks inside the trim, holds sums in range and refuses broken ones', () => {
  const ok = { start: 2, end: 20, matrix: [9, 0, 0, 0, 1, 0, 0, 0, 1], slope: [1, 1, 1], intercept: [0, 0, 5] };
  const [kept, ...rest] = lookSettings([ok, { ...ok, start: 30, end: 40 }], 5, 15);
  assert.equal(rest.length, 0);
  assert.deepEqual([kept.start, kept.end, kept.matrix[0], kept.intercept[2]], [5, 15, 4, 1]);
  assert.deepEqual(lookSettings(undefined, 0, 10), []);
  assert.throws(() => lookSettings([{ ...ok, matrix: [1, 2] }], 0, 10), /invalid settings/);
  assert.throws(() => lookSettings([{ ...ok, end: 1 }], 0, 10), /invalid settings/);
});

test('a dip takes the colour channels to black or white at a cut, keeping the see-through edges, and a trim inside it starts early', () => {
  const frame = { width: 1280, height: 720 };
  const clip = { file: 'i.media', start: 1, end: 5, from: 0, width: 1280, height: 720, dipIn: { seconds: 0.5, color: 'black' }, dipOut: { seconds: 1, color: 'white' } };
  const plan = insertPlan(clip, { start: 0, end: 10, frame });
  assert.ok(plan.filters.includes('fade=t=in:st=0:d=0.500:c=black@0.99'));
  assert.ok(plan.filters.includes('fade=t=out:st=3.000:d=1.000:c=white'));
  const cut = insertPlan(clip, { start: 1.2, end: 10, frame });
  assert.ok(cut.filters.includes('fade=t=in:st=0:d=0.500:c=black@0.99'));
  assert.equal(cut.filters.at(-2), 'trim=start=0.200');
  assert.deepEqual(insertSettings({ dipIn: { seconds: 0.5, color: 'white' }, dipOut: { seconds: 0, color: 'black' } }).dipIn, { seconds: 0.5, color: 'white' });
  assert.equal(insertSettings({ dipOut: { seconds: 0, color: 'black' } }).dipOut, undefined);
  assert.throws(() => insertSettings({ dipIn: { seconds: 1, color: 'red' } }), /invalid settings/);
});

test('V1 Transform moves the main picture on black before the clips, and a picture left as it was is not touched', () => {
  assert.equal(mainMoveFilters({ zoom: 1, x: 0, y: 0, rotation: 360 }, 1280, 720, '[main]', '[base]'), null);
  assert.equal(mainMoveFilters(null, 1280, 720, '[main]', '[base]'), null);
  assert.deepEqual(mainMoveFilters({ zoom: 0.5, x: 0.25, y: -0.1, rotation: 0 }, 1280, 720, '[main]', '[base]'), [
    '[main]split=2[v1bg][v1fg]',
    '[v1bg]drawbox=c=black:t=fill[v1black]',
    '[v1fg]scale=640:360:flags=lanczos,setsar=1[v1moved]',
    '[v1black][v1moved]overlay=x=(main_w-overlay_w)/2+320:y=(main_h-overlay_h)/2+-72:format=auto[base]',
  ]);
  const s = buildExportArgs({ video: 'v.mp4', dub: 'd.wav', transform: { zoom: 1.5, rotation: 10 }, duration: 10, width: 1280, height: 720, encoder: X264, output: 'o.mp4' }).join(' ');
  assert.match(s, /\[0:v\]scale=1280:720:flags=lanczos,setsar=1\[main\];\[main\]split=2/);
  assert.match(s, /scale=1920:1080:flags=lanczos,setsar=1,format=rgba,rotate=a=0\.174533/);
  assert.match(s, /\[base\]format=yuv420p\[v\]/);
});

test('keyframes: a moving clip is drawn whole by perspective, opacity keys step the see-through, V1 moves frame by frame', async () => {
  const { keyExpr, keySettings, movingCorners, reportFps } = await import('./videoExport.js');
  assert.equal(keyExpr([], 'T', 1), '1');
  assert.equal(keyExpr([{ t: 0, v: 2 }, { t: 1, v: 2 }], 'T', 1), '2');
  assert.equal(keyExpr([{ t: 0, v: 0 }, { t: 2, v: 1 }], 'T', 1), 'if(lt(T,0),0,if(lt(T,2),0+(1)*((T-0)/2),1))');
  assert.deepEqual(keySettings({ zoom: [{ t: 2, v: 99 }, { t: 1, v: 1 }] }), { zoom: [{ t: 1, v: 1 }, { t: 2, v: 8 }] }, 'sorted and held in range');
  assert.throws(() => keySettings({ x: [{ t: 'a', v: 1 }] }));
  assert.match(movingCorners({ keys: { x: [{ t: 0, v: 0 }, { t: 1, v: 0.5 }] }, base: { zoom: 1, x: 0, y: 0, rotation: 0 }, crop: null, w: 640, h: 360, width: 640, height: 360, T: 'T' }), /^pad=644:364:2:2:color=black@0,perspective=x0='.*sense=destination:eval=frame/);
  assert.equal(reportFps('Stream #0:0: Video: h264, yuv420p, 1920x1080, 25 fps, 25 tbr'), 25);
  assert.equal(reportFps(''), 30);

  const clip = { file: 'a.mp4', start: 0, end: 2, from: 0, width: 320, height: 240, ...insertSettings({ keys: { x: [{ t: 0, v: -0.3 }, { t: 2, v: 0.3 }], opacity: [{ t: 0, v: 1 }, { t: 2, v: 0 }] } }) };
  const plan = insertPlan(clip, { start: 0, end: 2, frame: { width: 640, height: 360 }, fps: 25 });
  assert.ok(plan.filters.some((f) => f.startsWith('pad=644:364')), 'drawn by perspective');
  assert.ok(plan.filters.filter((f) => f.startsWith('colorchannelmixer=aa=')).length > 10, 'opacity in steps');
  assert.match(plan.overlay, /^overlay=x=-2:y=-2/);
  const moved = mainMoveFilters({ zoom: 1, x: 0, y: 0, rotation: 0 }, 640, 360, '[main]', '[base]', { zoom: [{ t: 0, v: 1 }, { t: 2, v: 0.5 }] }, 25);
  assert.equal(moved.length, 4);
  assert.match(moved[2], /fps=25,pad=644:364/);
});

test("lookFilter raises each channel to Colour's gamma after its line; lookSettings keeps gamma, 1 when absent", () => {
  const f = lookFilter({ start: 0, end: 2, matrix: [1, 0, 0, 0, 1, 0, 0, 0, 1], slope: [1, 1, 1], intercept: [0, 0, 0], gamma: [0.8, 1, 1] }, 0);
  assert.match(f, /r='clip\(255\*pow\(clip\(val\*1\+0,0,255\)\/255,0\.8\),0,255\)'/);
  assert.match(f, /g='clip\(val\*1\+0,0,255\)'/);
  const base = { start: 0, end: 2, matrix: [1, 0, 0, 0, 1, 0, 0, 0, 1], slope: [1, 1, 1], intercept: [0, 0, 0] };
  assert.deepEqual(lookSettings([base], 0, 5)[0].gamma, [1, 1, 1]);
  assert.deepEqual(lookSettings([{ ...base, gamma: [0.5, 1, 20] }], 0, 5)[0].gamma, [0.5, 1, 10]);
});

test('insertPlan brings a clip in with a wipe or iris on its alpha, and a slide in its overlay place', () => {
  const frame = { width: 1920, height: 1080 };
  const base = { file: 'i.media', start: 4, end: 9, from: 0, width: 1920, height: 1080 };
  const wipe = insertPlan({ ...base, reveal: { seconds: 0.5, kind: 'wipeLeft' } }, { start: 0, end: 20, frame });
  const geq = wipe.filters.find((f) => f.includes('geq='));
  assert.ok(geq, 'a wipe masks the alpha');
  assert.match(geq, /scale=1920:1:flags=neighbor.*lt\(\(X\+0\),1920\*clip\(T\/0\.5,0,1\)\)/);
  assert.match(geq, /enable='lt\(t,0\.5\)'/);
  const iris = insertPlan({ ...base, reveal: { seconds: 1, kind: 'iris' } }, { start: 0, end: 20, frame });
  assert.ok(iris.filters.some((f) => f.includes('hypot(')));
  const slide = insertPlan({ ...base, reveal: { seconds: 1, kind: 'slideRight' } }, { start: 0, end: 20, frame });
  assert.ok(!slide.filters.some((f) => f.startsWith('geq=')));
  assert.match(slide.overlay, /overlay=x='960-w\/2\+1920\*\(1-clip\(\(t-4\)\/1,0,1\)\)'/);
  const plain = insertPlan(base, { start: 0, end: 20, frame });
  assert.match(plain.overlay, /^overlay=x=960-w\/2:y=540-h\/2/);
  assert.throws(() => insertSettings({ file: 'a', start: 0, end: 1, from: 0, reveal: { seconds: 1, kind: 'spin' } }));
});

test('insertPlan: a whip flies in smeared sideways, a zoom blur shrinks in soft, a light leak washes it warm', () => {
  const frame = { width: 1080, height: 1920 };
  const base = { file: 'i.media', start: 2, end: 6, from: 0, width: 1080, height: 1920 };
  const whip = insertPlan({ ...base, reveal: { seconds: 0.4, kind: 'whipRight' } }, { start: 0, end: 20, frame });
  assert.ok(whip.filters.some((f) => /^avgblur=sizeX=\d+:sizeY=1/.test(f)), 'smeared sideways only');
  assert.match(whip.overlay, /\+1080\*pow\(\(1-clip\(\(t-2\)\/0\.4,0,1\)\),3\)/);
  const zoom = insertPlan({ ...base, reveal: { seconds: 0.5, kind: 'zoomBlur' } }, { start: 0, end: 20, frame });
  assert.ok(zoom.filters.some((f) => f.startsWith('perspective=') && f.includes('1+0.35*pow')));
  assert.ok(zoom.filters.some((f) => f.startsWith('gblur=')));
  const leak = insertPlan({ ...base, reveal: { seconds: 0.6, kind: 'lightLeak' } }, { start: 0, end: 20, frame });
  assert.ok(leak.filters.some((f) => f.startsWith('geq=r=') && f.includes('+95*')));
  assert.equal(insertSettings({ file: 'a', start: 0, end: 1, from: 0, reveal: { seconds: 1, kind: 'lightLeak' } }).reveal.kind, 'lightLeak');
});

test('cut effects on V1: windows round the cut on the export clock, each kind its own filters, the picture not copied', () => {
  const fx = cutFxSettings([{ kind: 'whip', at: 3, seconds: 0.6 }, { kind: 'nope', at: 1 }, { kind: 'dip', at: 40 }], 2, 10);
  assert.deepEqual(fx, [{ kind: 'whip', at: 3, seconds: 0.6 }]);
  const whip = cutFxFilters(fx[0], 2, 25, 1080, 1080, 1920);
  assert.ok(whip.some((f) => /^avgblur=sizeX=\d+:sizeY=1:enable='between\(t,0\.7,1\.3\)'/.test(f)));
  assert.ok(whip[0].startsWith('perspective='));
  assert.match(cutFxFilters({ kind: 'flash', at: 3, seconds: 0.6 }, 0)[0], /^eq=brightness='0\.9\*pow/);
  assert.match(cutFxFilters({ kind: 'lightLeak', at: 3, seconds: 0.6 }, 0)[0], /^geq=lum=/);
  const args = buildExportArgs({ video: 'v.mp4', dub: 'd.wav', cutFx: fx, start: 2, duration: 8, width: 1080, height: 1920, encoder: { name: 'libx264' }, output: 'o.mp4' });
  const graph = args[args.indexOf('-filter_complex') + 1];
  assert.match(graph, /format=yuv444p,perspective=/);
  assert.match(graph, /\[cutfx\]/);
  assert.throws(() => cutFxSettings('x'));
});

test('V1 pieces cut away: the kept stretches joined, the length theirs, before the lead-in', () => {
  assert.deepEqual(keptParts(30, [{ start: 5, end: 10 }, { start: 8, end: 12 }, { start: 29.99, end: 31 }]), [{ start: 0, end: 5 }, { start: 12, end: 30 }]);
  assert.deepEqual(keptParts(30, [{ start: 0, end: 30 }]), []);
  const args = buildExportArgs({ video: 'v.mp4', dub: 'd.wav', concat: 'c.txt', duration: 30, keep: keptParts(30, [{ start: 5, end: 12 }]), lead: 2, width: 1280, height: 720, encoder: X264, encoderArgs: [], output: 'o.mp4' });
  const graph = args[args.indexOf('-filter_complex') + 1];
  assert.match(graph, /\[v\]split=2\[cv0\]\[cv1\]/);
  assert.match(graph, /\[1:a:0\]asplit=2/);
  assert.match(graph, /\[cv1\]trim=start=12\.000:end=30\.000,setpts=PTS-STARTPTS\[kv1\]/);
  assert.match(graph, /\[kv0\]\[ka0\]\[kv1\]\[ka1\]concat=n=2:v=1:a=1\[vk\]\[ak\];\[vk\]tpad=start_duration=2\.000/);
  assert.equal(args[args.indexOf('-t') + 1], '25.000');
  assert.deepEqual(args.slice(args.indexOf('-map'), args.indexOf('-map') + 4), ['-map', '[vl]', '-map', '[al]']);
});

test('hundreds of pieces cut away: joined in groups, the same picture and sound, and a command Windows can start', async () => {
  const cuts = (n, every) => Array.from({ length: n }, (_, i) => ({ start: i * every + every * 0.6, end: (i + 1) * every }));
  // 400 kept stretches: no frame goes through more than 20 + 20 branches.
  const many = joinKept(keptParts(1600, cuts(400, 4)), '[v]', '[a]').join(';');
  assert.equal(many.match(/\[v\]split=(\d+)/)[1], '20');
  assert.ok(Math.max(...[...many.matchAll(/split=(\d+)/g)].map((m) => Number(m[1]))) <= 20);
  assert.equal(many.match(/setpts=PTS-STARTPTS/g).length, 2 * 400, 'every stretch starts over once, picture and sound');
  // A few: as before.
  assert.match(joinKept([{ start: 0, end: 1 }, { start: 2, end: 3 }], '[v]', '[a]').join(';'), /^\[v\]split=2\[cv0\]\[cv1\];\[a\]asplit=2/);

  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'dhvani-cuts-'));
  try {
    const short = ['-i', 'v.mp4', '-filter_complex', '[0:v]null[v]', 'o.mp4'];
    assert.equal(await graphInFile(short, dir), short);
    const long = await graphInFile(['-i', 'v.mp4', '-filter_complex', many, '-map', '[vk]', 'o.mp4'], dir);
    assert.ok(long.join(' ').length < 2000);
    assert.equal(await fs.promises.readFile(long[long.indexOf('-filter_complex_script') + 1], 'utf8'), many);
    assert.deepEqual(long.slice(-3), ['-map', '[vk]', 'o.mp4']);

    // Run for real: 30 cuts in groups give the very frames and samples that a trim each gives.
    const binary = await ffmpegBinary();
    if (!binary) return;
    const keep = keptParts(12, cuts(30, 0.4));
    const flat = [
      `[0:v]split=${keep.length}${keep.map((_, i) => `[a${i}]`).join('')}`,
      `[1:a]asplit=${keep.length}${keep.map((_, i) => `[b${i}]`).join('')}`,
      ...keep.flatMap((p, i) => [`[a${i}]trim=start=${p.start.toFixed(3)}:end=${p.end.toFixed(3)},setpts=PTS-STARTPTS[c${i}]`, `[b${i}]atrim=start=${p.start.toFixed(3)}:end=${p.end.toFixed(3)},asetpts=PTS-STARTPTS[d${i}]`]),
      `${keep.map((_, i) => `[c${i}][d${i}]`).join('')}concat=n=${keep.length}:v=1:a=1[vk][ak]`,
    ];
    const hashes = await Promise.all(
      [flat, joinKept(keep, '[0:v]', '[1:a]')].map(async (filters, n) => {
        const graph = path.join(dir, `g${n}.txt`);
        await fs.promises.writeFile(graph, filters.join(';'));
        const { stdout } = await promisify(execFile)(binary, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=64x36:rate=25:duration=12', '-f', 'lavfi', '-i', 'sine=frequency=330:beep_factor=3:duration=12:sample_rate=48000', '-filter_complex_script', graph, '-map', '[vk]', '-map', '[ak]', '-f', 'streamhash', '-hash', 'md5', '-']);
        return stdout.trim();
      })
    );
    assert.match(hashes[0], /md5=/i);
    assert.equal(hashes[1], hashes[0]);
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true });
  }
});

test('export formats: codec, frame rate, bitrate and sound as asked', () => {
  assert.equal(exportCodec('h265'), 'h265');
  assert.equal(exportCodec('h265x'), 'h265x');
  assert.equal(EXPORT_CODECS.h265x.ext, 'mp4');
  assert.equal(exportCodec('gif'), 'h264');
  assert.equal(EXPORT_CODECS.prores.ext, 'mov');
  assert.equal(EXPORT_CODECS.vp9.ext, 'webm');
  assert.equal(EXPORT_CODECS.dnxhr.ext, 'mov');
  assert.equal(exportCodec('av1'), 'av1');
  assert.equal(exportFps(29.97), '30000/1001');
  assert.equal(exportFps('23.976'), '24000/1001');
  assert.equal(exportFps(25), '25');
  assert.equal(exportFps(0), null);
  assert.equal(exportFps(26), null);
  assert.deepEqual(exportAudioArgs('h264', 320, 48000), ['-c:a', 'aac', '-b:a', '320k', '-ar', '48000']);
  assert.deepEqual(exportAudioArgs('h264', 9999, 0), ['-c:a', 'aac', '-b:a', '320k']);
  assert.deepEqual(exportAudioArgs('prores', 128, 0), ['-c:a', 'pcm_s24le']);
  assert.deepEqual(exportAudioArgs('dnxhr', 128, 48000), ['-c:a', 'pcm_s24le', '-ar', '48000']);
  assert.deepEqual(exportEncoderArgs({ name: 'dnxhd' }, 0, 'high'), ['-profile:v', 'dnxhr_hqx']);
  assert.deepEqual(exportEncoderArgs({ name: 'libaom-av1' }, 4e6, 'high', true).slice(0, 2), ['-b:v', '4000000']);
  assert.deepEqual(exportAudioArgs('vp9', 192, 44100), ['-c:a', 'libopus', '-b:a', '192k', '-ar', '48000']);
  // x264 at a bitrate asked for, not by quality.
  assert.deepEqual(exportEncoderArgs(X264, 8_000_000, 'high', true).slice(0, 4), ['-preset', 'medium', '-b:v', '8000000']);
  assert.ok(exportEncoderArgs({ name: 'hevc_nvenc', args: (r) => ['-b:v', r] }, 5e6).includes('hvc1'));
  assert.deepEqual(exportEncoderArgs({ name: 'prores_ks' }, 0, 'high'), ['-profile:v', '3', '-vendor', 'apl0']);
  // Another frame rate last of all, after the lead-in; a WebM has no faststart.
  const args = buildExportArgs({ video: 'v.mp4', dub: 'd.wav', concat: 'c.txt', duration: 10, lead: 1, width: 1280, height: 720, encoder: X264, encoderArgs: [], outFps: '30000/1001', audioArgs: exportAudioArgs('vp9', 192), output: 'o.webm' });
  const graph = args[args.indexOf('-filter_complex') + 1];
  assert.match(graph, /\[vl\]fps=30000\/1001\[vr\]$/);
  assert.deepEqual(args.slice(args.indexOf('-map'), args.indexOf('-map') + 2), ['-map', '[vr]']);
  assert.equal(args.includes('-movflags'), false);
  assert.ok(args.includes('libopus'));
});

test('keyframe eases: ffmpeg expressions follow the same curve as the preview, and crop keys clear the cut sides', async () => {
  const { keyExpr, keySettings, cropMask, insertPlan } = await import('./videoExport.js');
  const { keyValue } = await import('./clipPlacement.js');
  // Evaluate an ffmpeg-style expression in JS: if/lt/pow are enough here.
  const run = (expr, T) => Function('if_', 'lt', 'pow', `return ${expr.replace(/\bif\(/g, 'if_(').replace(/\bT\b/g, String(T))};`)((c, a, b) => (c ? a : b), (a, b) => (a < b ? 1 : 0), Math.pow);
  for (const e of ['linear', 'in', 'out', 'inOut', 'hold']) {
    const list = [{ t: 1, v: 2, e }, { t: 3, v: 6 }, { t: 4, v: 5 }];
    for (const T of [0, 1, 1.5, 2, 2.9, 3, 3.5, 5]) assert.ok(Math.abs(run(keyExpr(list, 'T', 0), T) - keyValue(list, T, 0)) < 1e-6, `${e} at ${T}`);
  }
  assert.equal(keyValue([{ t: 0, v: 0, e: 'inOut' }, { t: 2, v: 1 }], 1, 9), 0.5, 'in-out is half way at the middle');
  assert.ok(keyValue([{ t: 0, v: 0, e: 'in' }, { t: 2, v: 1 }], 1, 9) < 0.5, 'ease in starts slow');
  assert.equal(keyValue([{ t: 0, v: 0, e: 'hold' }, { t: 2, v: 1 }], 1.99, 9), 0, 'hold stays until the next keyframe');
  assert.deepEqual(keySettings({ zoom: [{ t: 0, v: 1, e: 'inOut' }, { t: 1, v: 2, e: 'nonsense' }], cropLeft: [{ t: 0, v: 0.9 }] }), { zoom: [{ t: 0, v: 1, e: 'inOut' }, { t: 1, v: 2 }], cropLeft: [{ t: 0, v: 0.45 }] });
  assert.match(cropMask({ cropLeft: [{ t: 0, v: 0 }, { t: 1, v: 0.2 }] }, { left: 0, right: 0.1, top: 0, bottom: 0 }, 0.5, 1080, 1920), /scale=1080:1:flags=neighbor.*geq=lum='255\*gte\(X,W\*\(if\(lt\(\(0\.5\+T\)/);
  // A clip with crop keys only goes the keyframed way: whole picture, cleared sides, moved by perspective.
  const plan = insertPlan(
    { id: 'c', start: 0, end: 4, from: 0, duration: 10, width: 1920, height: 1080, crop: { left: 0.1 }, keys: { cropLeft: [{ t: 0, v: 0 }, { t: 2, v: 0.3 }] } },
    { start: 0, end: 4, frame: { width: 1280, height: 720 }, fps: 25 }
  );
  assert.ok(plan.filters.some((f) => f.includes('geq=lum=')), 'crop mask');
  assert.ok(!plan.filters.some((f) => f.startsWith('crop=')), 'no fixed crop');
  assert.ok(plan.filters.some((f) => f.includes('perspective=')), 'drawn by perspective');
});

test('pack 5: stills, blur boxes, blend modes and stabilise in the export graph', async () => {
  const { insertSettings, blurPlan, buildExportArgs, insertPlan, filterPath } = await import('./videoExport.js');
  assert.equal(filterPath('C:\\a b\\x.trf'), "'C\\:/a b/x.trf'");
  const s = insertSettings({ still: 'image', blend: 'screen', stabilise: true });
  assert.equal(s.still, 'image');
  assert.equal(s.freeze, true, 'a still is held');
  assert.equal(s.blend, 'screen');
  assert.equal(s.stabilise, undefined, 'no stabilise on a still');
  assert.equal(insertSettings({ blend: 'bogus' }).blend, undefined);
  const b = insertSettings({ still: 'blur', box: { w: 2, h: 0.5 }, blur: 1, blend: 'screen' });
  assert.deepEqual(b.box, { w: 1, h: 0.5 });
  assert.equal(b.blend, undefined, 'a blur box has no blend');
  const frame = { width: 1280, height: 720 };
  const plan = blurPlan({ start: 2, end: 6, ...b, keys: { x: [{ t: 0, v: -0.2 }, { t: 4, v: 0.2 }] } }, { start: 1, end: 10, frame });
  assert.match(plan.filters[0], /^crop=w=1280:h=360:x='clip\(1280\*\(0\.5\+\(if\(lt\(\(t-1\),0\)/);
  assert.match(plan.filters[1], /^gblur=sigma=20/);
  assert.match(plan.overlay, /enable='gte\(t,1\)\*lt\(t,5\)'/);
  assert.equal(blurPlan({ start: 2, end: 3, ...b }, { start: 5, end: 10, frame }), null, 'outside the export');
  // A blur box takes no input; a blended clip goes through blend + maskedmerge.
  const clipA = { file: 'logo.png', start: 0, end: 4, from: 0, width: 200, height: 100, ...insertSettings({ still: 'image', blend: 'multiply' }) };
  const blurC = { file: 'clear.png', start: 0, end: 4, from: 0, width: 16, height: 16, ...b };
  const args = buildExportArgs({ video: 'v.mp4', dub: 'd.wav', inserts: [clipA, blurC], fps: 25, duration: 4, width: 1280, height: 720, encoder: { name: 'libx264' }, output: 'o.mp4' });
  const inputs = args.filter((a, i) => args[i - 1] === '-i');
  assert.deepEqual(inputs, ['v.mp4', 'd.wav', 'logo.png'], 'only the picture is an input');
  const graph = args[args.indexOf('-filter_complex') + 1];
  assert.match(graph, /blend=all_mode=multiply/);
  assert.match(graph, /maskedmerge\[picture0\]/);
  assert.match(graph, /\[picture0\]split=2\[bp1\]\[bq1\]/);
  assert.match(graph, /gblur=sigma=/);
  // Stabilise: the detect pass's file undone first.
  const steady = insertPlan({ file: 'f.mp4', start: 0, end: 2, from: 0, width: 640, height: 360, ...insertSettings({}), stabFile: 'C:\\t\\s.trf' }, { start: 0, end: 2, frame, fps: 25 });
  assert.match(steady.filters[0], /^vidstabtransform=input='C\\:\/t\/s\.trf'/);
  assert.ok(steady.fileSpan > 1.9);
});

test('loudness target (pack 6): measured once, then one straight loudnorm; off adds nothing', async () => {
  const { buildExportArgs, loudnormReport, LOUDNESS_TARGETS } = await import('./videoExport.js');
  const log = 'stuff\n[Parsed_loudnorm_0 @ x]\n{\n\t"input_i" : "-23.50",\n\t"input_tp" : "-4.10",\n\t"input_lra" : "5.20",\n\t"input_thresh" : "-33.80",\n\t"target_offset" : "0.30"\n}\n';
  assert.deepEqual(loudnormReport(log), { I: -23.5, TP: -4.1, LRA: 5.2, thresh: -33.8, offset: 0.3 });
  assert.equal(loudnormReport('{ "input_i" : "-inf", "input_tp": "-inf", "input_lra": "0", "input_thresh": "-inf", "target_offset": "0" }'), null, 'silence');
  const base = { video: 'v.mp4', dub: 'd.wav', duration: 4, width: 640, height: 360, encoder: { name: 'libx264' }, output: 'o.mp4' };
  const measure = buildExportArgs({ ...base, copyVideo: true, loudness: LOUDNESS_TARGETS.youtube, measureOnly: true, output: '-' });
  assert.equal(measure[measure.indexOf('-loglevel') + 1], 'info');
  assert.deepEqual(measure.slice(-5), ['[aln]', '-vn', '-f', 'null', '-']);
  assert.match(measure[measure.indexOf('-filter_complex') + 1], /\[1:a:0\]loudnorm=I=-14:TP=-1:LRA=11:print_format=json,aresample=48000\[aln\]/);
  const final = buildExportArgs({ ...base, audioArgs: ['-c:a', 'aac', '-ar', '44100'], loudness: { ...LOUDNESS_TARGETS.broadcast, measured: { I: -30, TP: -9, LRA: 4, thresh: -40, offset: 0.1 } } });
  assert.match(final[final.indexOf('-filter_complex') + 1], /loudnorm=I=-23:TP=-1:LRA=7:measured_I=-30:measured_TP=-9:measured_LRA=4:measured_thresh=-40:offset=0\.1:linear=true,aresample=44100\[aln\]/);
  const plain = buildExportArgs(base);
  assert.ok(!plain.join(' ').includes('loudnorm'), 'off: nothing added');
});

test('looks (pack 7): a LUT is written as a .cube and runs first, curves run last; bad ones are refused', async () => {
  const { lookSettings, lookFilter, cubeFromPacked } = await import('./videoExport.js');
  const n = 2;
  const bytes = Buffer.alloc(n ** 3 * 6);
  for (let i = 0; i < n ** 3 * 3; i++) bytes.writeUInt16LE(65535, i * 2);
  const base = { start: 0, end: 2, matrix: [1, 0, 0, 0, 1, 0, 0, 0, 1], slope: [1, 1, 1], intercept: [0, 0, 0] };
  const [look] = lookSettings([{ ...base, lut: { size: n, data: bytes.toString('base64'), strength: 0.5 }, curves: { master: [[0, 0], [1, 0.9]], r: [[0, 0], [1, 1]], g: [[0, 0], [1, 1]], b: [[0, 0], [1, 1]] } }], 0, 2);
  assert.equal(look.lut.strength, 0.5);
  const text = cubeFromPacked(look.lut);
  assert.match(text, /^LUT_3D_SIZE 2\n0\.500000 0\.500000 0\.500000\n/, 'mixed half way with no change');
  look.lutFile = 'C:\\x\\look_0.cube';
  const vf = lookFilter(look, 0);
  assert.match(vf, /^format=rgb24[^,]*,lut3d=file='C\\:\/x\/look_0\.cube':interp=tetrahedral:enable=/);
  assert.match(vf, /,curves=interp=pchip:m='0\/0 1\/0\.9':r='0\/0 1\/1'/);
  assert.throws(() => lookSettings([{ ...base, lut: { size: 2, data: 'AAAA', strength: 1 } }], 0, 2));
  assert.throws(() => lookSettings([{ ...base, curves: { master: [[0, 0]] } }], 0, 2));
  assert.doesNotMatch(lookFilter(lookSettings([base], 0, 2)[0], 0), /lut3d|curves/, 'a plain look is as before');
});

test('a clip file is known for a picture by its own first bytes, whatever its name', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dhvani-pic-'));
  const write = (name, bytes) => {
    const file = path.join(dir, name);
    fs.writeFileSync(file, Buffer.from(bytes));
    return file;
  };
  try {
    assert.equal(await isPictureFile(write('a.media', [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13])), true);
    assert.equal(await isPictureFile(write('b.media', [0xff, 0xd8, 0xff, 0xe0, 0, 0x10])), true);
    assert.equal(await isPictureFile(write('c.media', [...Buffer.from('GIF89a'), 0, 0])), true);
    assert.equal(await isPictureFile(write('d.media', [...Buffer.from('RIFF'), 0, 0, 0, 0, ...Buffer.from('WEBP')])), true);
    assert.equal(await isPictureFile(write('e.media', [...Buffer.from('BM'), 0x36, 0, 0, 0, 0, 0, 0, 0, 0x36, 0])), true);
    // An MP4 (ftyp), a WebM (EBML) and an AVI (RIFF … AVI) are not.
    assert.equal(await isPictureFile(write('f.media', [0, 0, 0, 0x20, ...Buffer.from('ftypisom')])), false);
    assert.equal(await isPictureFile(write('g.media', [0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0])), false);
    assert.equal(await isPictureFile(write('h.media', [...Buffer.from('RIFF'), 0, 0, 0, 0, ...Buffer.from('AVI ')])), false);
    assert.equal(await isPictureFile(path.join(dir, 'missing.media')), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('dub bus feeds ducking and the master is processed before loudness',()=>{
 const args=buildExportArgs({video:'v.mp4',dub:'d.wav',output:'a.mp4',copyVideo:true,original:-10,duration:5,duck:true,master:{voice:4,bass:18,mid:-3,treble:2,threshold:-18,startDb:-12,endDb:0},loudness:{I:-16,TP:-1,LRA:11}})
 const graph=args[args.indexOf('-filter_complex')+1]
 assert.match(graph,/volume=4dB.*voice.*asplit.*bass=f=120:g=12.*equalizer.*treble.*acompressor.*pow.*loudnorm/)
})

test('bed gain is applied after summing the bed and before sidechain compression',()=>{
 const args=buildExportArgs({video:'v.mp4',dub:'d.wav',output:'a.mp4',copyVideo:true,original:-10,duration:5,duck:true,master:{bed:-8}})
 const chain=args[args.indexOf('-filter_complex')+1]
 assert.ok(chain.includes('[tr]volume=-8dB[bed_bus]'))
 assert.ok(chain.includes('[bed_bus][key]sidechaincompress'))
})

test('export includes three-digit audio track numbers and pads the original under appended media', () => {
  const id = '12345678-1234-1234-1234-123456789abc';
  assert.ok(jobFile(id, 'track_100.wav'));
  assert.equal(jobFile(id, 'track_1.wav'), null);
  const options = { video: 'src.mp4', sourceDuration: 1, dub: 'dub.wav', tracks: ['music.wav'], width: 160, height: 90, encoder: X264, output: 'out.mp4' };
  const args = buildExportArgs({ ...options, start: 0, duration: 3 }).join(' ');
  assert.match(args, /tpad=stop_mode=clone:stop_duration=3.000/);
  assert.match(args, /apad=whole_dur=3.000,atrim=duration=3.000/);
  const tail = buildExportArgs({ ...options, start: 2, duration: 1, original: 0 }).join(' ');
  assert.match(tail, /-sseof -1 -i src.mp4 -ss 2.000 -i dub.wav/);
  assert.doesNotMatch(tail, /\[0:a\]/);
});

test('surround export keeps the voice centred and controls rear and height sends independently', () => {
  const options = { video:'base.mp4', dub:'dub.wav', start:0, duration:4, width:160, height:90, encoder:X264, tracks:['bed.wav'], output:'out.mov' };
  const args = buildExportArgs({ ...options, master:{ layout:'7.1.4', gateDb:-42, highPass:80, ceilingDb:-2, heightDb:-60 } }).join(' ');
  assert.match(args, /pan=7\.1\.4\|FC=c0/);
  assert.match(args, /TFL=0\*FL/);
  assert.match(args, /BL=0\.251189\*FL/);
  assert.match(args, /highpass=f=80,agate/);
  assert.match(args, /alimiter=limit=0\.794328/);
  assert.doesNotMatch(buildExportArgs(options).join(' '), /pan=|alimiter|agate/);
});

test('V1 fades: on its own picture under the clips, and the video is not copied', () => {
  const fades = v1FadeSettings([{ side: 'in', start: 0, end: 1, until: 1 }, { side: 'out', start: 8, end: 10, until: 12 }, { side: 'in', start: 40, end: 41, until: 41 }, { side: 'out', start: 'x', end: 2, until: 2 }], 0, 12);
  assert.equal(fades.length, 2);
  assert.deepEqual(v1FadeFilters(fades), ["fade=t=in:st=0:d=1:enable='gte(t,0)*lt(t,0.9995)'", "fade=t=out:st=8:d=2:enable='gte(t,8)*lt(t,11.9995)'"]);
  // An export that starts inside a fade: the clock is moved on by whole seconds and back.
  assert.deepEqual(v1FadeFilters(fades.slice(1), 9.5), ['setpts=PTS+2/TB', "fade=t=out:st=0.5:d=2:enable='gte(t,0.5)*lt(t,4.4995)'", 'setpts=PTS-2/TB']);
  const clip = { file: 'c.mp4', start: 1, end: 3, from: 0, width: 640, height: 360, ...insertSettings({}) };
  const graph = (more) => { const a = buildExportArgs({ video: 'v.mp4', dub: 'd.wav', inserts: [clip], v1Fades: fades, duration: 12, width: 640, height: 360, encoder: { args: ['-c:v', 'libx264'] }, output: 'o.mp4', ...more }); return a[a.indexOf('-filter_complex') + 1]; };
  assert.ok(graph().indexOf('[v1faded]') < graph().indexOf('overlay'));
  // A 10-bit file has its 10 bits before the picture darkens.
  assert.match(graph({ encoder: { args: ['-c:v', 'libx265'], pix: 'yuv420p10le' } }), /\[base\]format=yuv420p10le\|[^,]*,fade=/);
  assert.match(graph(), /\[base\]fade=/);
  // V1 off has no picture to fade.
  assert.ok(!graph({ blank: true }).includes('v1faded'));
  assert.throws(() => v1FadeSettings('all'), /fades on V1/);
});

test('real ffmpeg: a film look on a clip the page drew on, whose picture came back at another size than its file', { timeout: 60_000 }, async (t) => {
  const binary = await ffmpegBinary();
  if (!binary) return t.skip('no ffmpeg');
  // A phone's photo is 4032 by 3024; drawn on, it comes back 3840 by 2880, twice as tall with how solid it is below.
  const clip = { id: 'a', file: 'photo.jpg', madeFile: 'made.mp4', width: 4032, height: 3024, start: 0, end: 1, grade: { start: 0, end: 1e6, matrix: [1, 0, 0, 0, 1, 0, 0, 0, 1], slope: [1, 1, 1], intercept: [0, 0, 0], gamma: [1, 1, 1], fx: { halation: 0.4, bloom: 0.2, grain: 0.2, grainSize: 0.4 } } };
  const plan = insertPlan(clip, { start: 0, end: 1, frame: { width: 1280, height: 720 } });
  const chain = plan.filters.join(',');
  assert.match(chain, /scale=3840:2880/);
  assert.doesNotMatch(chain, /scale=4032:3024/);
  const { stderr } = await promisify(execFile)(binary, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=gray:s=3840x5760:r=30:d=0.07', '-vf', chain, '-frames:v', '1', '-f', 'null', '-']);
  assert.equal(stderr, '');
});

test('wide pixels and an upright picture come out in the shape they are shown in, as V1 and as a clip', async (t) => {
  const binary = await ffmpegBinary();
  if (!binary) return t.skip('no ffmpeg');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'shape-'));
  const run = promisify(execFile);
  const ff = (...args) => run(binary, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { encoding: 'buffer', maxBuffer: 1e8 });
  // The left half white, the right half black, by how it is shown.
  const half = (w, h) => `color=black:s=${w}x${h}:r=25:d=1,drawbox=x=0:y=0:w=${w / 2}:h=${h}:c=white:t=fill`;
  const light = async (file, x, y) => (await ff('-ss', '0.4', '-i', file, '-frames:v', '1', '-vf', `crop=8:8:${x}:${y}`, '-f', 'rawvideo', '-pix_fmt', 'gray', '-')).stdout[20];
  try {
    const wide = path.join(root, 'wide.mpg');
    await ff('-f', 'lavfi', '-i', `${half(480, 360)},setsar=4/3`, '-c:v', 'mpeg2video', '-b:v', '4M', wide);
    const plain = path.join(root, 'plain.mp4');
    await ff('-f', 'lavfi', '-i', 'color=gray:s=640x360:r=25:d=1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', plain);
    const render = async (video, request, insert) => {
      const id = await startJob(root);
      const dir = jobDir(id, root);
      fs.copyFileSync(video, path.join(dir, 'video.mp4'));
      await ff('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono', '-t', '1', path.join(dir, 'dub.wav'));
      if (insert) fs.copyFileSync(insert, path.join(dir, 'insert_00000.media'));
      return (await renderVideoExport(id, { name: 'shape', codec: 'h264', start: 0, end: 1, quality: 'high', originalDb: null, duck: false, autoDialogue: false, captions: [], ...request }, { root, folder: path.join(root, 'out') })).path;
    };
    const v1 = await render(wide, { width: 640, height: 360 });
    assert.deepEqual([await light(v1, 300, 100), await light(v1, 332, 100)].map((v) => v > 128), [true, false], 'V1 whole');
    // The right part of it, in the pixels it is shown in.
    const framed = await render(wide, { width: 320, height: 360, crop: { width: 320, height: 360, path: [{ t: 0, x: 300, y: 0 }] } });
    assert.deepEqual([await light(framed, 4, 100), await light(framed, 40, 100)].map((v) => v > 128), [true, false], 'V1 in a frame');
    const clip = await render(plain, { width: 640, height: 360, inserts: [{ file: 'insert_00000.media', start: 0, end: 1, from: 0 }] }, wide);
    assert.deepEqual([await light(clip, 4, 100), await light(clip, 300, 100), await light(clip, 332, 100), await light(clip, 628, 100)].map((v) => (v > 200 ? 'white' : v < 50 ? 'black' : 'grey')), ['white', 'white', 'black', 'black'], 'a clip fills the frame as it is shown');
    // Filmed upright: its picture lies on its side in the file.
    const side = path.join(root, 'side.mp4');
    await ff('-f', 'lavfi', '-i', `color=black:s=640x360:r=25:d=1,drawbox=x=0:y=0:w=320:h=360:c=white:t=fill`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', side);
    const upright = path.join(root, 'upright.mp4');
    await ff('-display_rotation', '-90', '-i', side, '-c', 'copy', upright);
    const tall = await render(upright, { width: 360, height: 640 });
    assert.deepEqual([await light(tall, 180, 290), await light(tall, 180, 342)].map((v) => v > 128), [true, false], 'upright');
    const part = await render(upright, { width: 360, height: 450, crop: { width: 360, height: 450, path: [{ t: 0, x: 0, y: 100 }] } });
    assert.deepEqual([await light(part, 180, 200), await light(part, 180, 236)].map((v) => v > 128), [true, false], 'upright, in a frame taller than the file is stored');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
