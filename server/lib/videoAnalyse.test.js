import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { ffmpegBinary } from './media.js';
import { clearProxyArgs, cleanSceneCuts, hasClearParts, lightRate, lightSound, makeProxyVideo, proxyArgs, sceneArgs, showinfoTimes } from './videoAnalyse.js';

test('scene detect: frame times read from showinfo lines', () => {
  const text = [
    '[Parsed_showinfo_2 @ 000001] n:   0 pts:  76800 pts_time:3       duration:512',
    'frame=  2 fps=0.0 q=-0.0 size=N/A',
    '[Parsed_showinfo_2 @ 000001] n:   1 pts: 153600 pts_time:6.04    duration:512',
  ].join('\n');
  assert.deepEqual(showinfoTimes(text), [3, 6.04]);
});

test('scene detect: changes near the ends and in a burst are one', () => {
  assert.deepEqual(cleanSceneCuts([0.2, 3, 3.04, 3.08, 6.0004, 8.8], 9), [3, 6]);
});

test('scene detect and light copy: ffmpeg arguments', () => {
  assert.ok(sceneArgs('in.mp4', 0.32).join(' ').includes("select='gt(scene,0.32)',showinfo"));
  const args = proxyArgs('in.mp4', 'out.mp4', { side: 720, rate: 4e6, colour: ['-colorspace', 'bt709'], encoder: { name: 'libx264', pix: 'yuv420p', args: () => ['-crf', '26'] } });
  assert.ok(args.includes('-an'), 'no sound');
  assert.equal(args[args.indexOf('-g') + 1], '6', 'quick to seek');
  // The shorter side, whichever way round the picture is.
  assert.ok(args.join(' ').includes("scale=w='if(gt(iw,ih),-2,720)':h='if(gt(iw,ih),720,-2)'"));
  assert.ok(args.indexOf('-colorspace') > args.indexOf('-i'), 'it says its colours');
});

test('light copy: its sound goes along unchanged, or not at all', () => {
  const of = (...codecs) => lightSound(codecs.map((c, n) => `  Stream #0:${n + 1}[0x2](und): Audio: ${c}, 48000 Hz, stereo`).join('\n'));
  assert.deepEqual(of('aac (LC) (mp4a / 0x6134706D)'), ['-c:a', 'copy']);
  assert.deepEqual(of('pcm_s24le (in24 / 0x34326E69)'), ['-c:a', 'flac', '-strict', '-2']);
  assert.equal(of('ac3'), null);
  assert.equal(of('aac', 'aac'), null, 'two sounds: which one is not ours to say');
  assert.equal(of(), null);
  assert.equal(lightSound('  Stream #0:1[0x2](und): Audio: pcm_s16le (sowt / 0x74776F73), 48000 Hz, 16 channels, s16, 12288 kb/s'), null, 'more than an MP4 takes');
  assert.deepEqual(lightSound('  Stream #0:1[0x2](und): Audio: pcm_s16le (sowt / 0x74776F73), 48000 Hz, 8 channels, s16'), ['-c:a', 'flac', '-strict', '-2']);
  const args = proxyArgs('i', 'o', { side: 720, rate: 1, sound: ['-c:a', 'copy'], encoder: { name: 'libx264', pix: 'yuv420p', args: () => [] } });
  assert.ok(args.join(' ').includes('-map 0:a:0 -c:a copy') && !args.includes('-an'));
});

test('light copy: clear parts are seen in the report, and the rate goes by the size and the frames', () => {
  assert.equal(hasClearParts('Stream #0:0: Video: prores (4444) (ap4h / 0x68347061), yuva444p12le(tv, bt709), 1920x1080, 25 fps'), true);
  assert.equal(hasClearParts('Stream #0:0: Video: qtrle (rle  / 0x20656C72), argb(progressive), 1920x1080'), true);
  assert.equal(hasClearParts('Stream #0:0: Video: vp9 (Profile 0), yuv420p(tv), 320x240\n    Metadata:\n      alpha_mode      : 1'), true);
  assert.equal(hasClearParts('Stream #0:0: Video: h264 (High) (avc1 / 0x31637661), yuv420p(tv, bt709), 1080x1920, 25 fps'), false);
  assert.equal(hasClearParts('Stream #0:0: Video: h264 (High), yuv420p(tv, bt709), 1080x1920, 25 fps\n  Stream #0:2: Video: png, rgba(pc), 600x600, 90k tbr (attached pic)'), false, 'its cover picture');
  assert.equal(lightRate(1280, 720, 25), 4_000_000);
  assert.ok(lightRate(1280, 720, 60) > 5_000_000 && lightRate(960, 540, 25) < 2_500_000);
});

test('a picture with clear parts the page has nothing else to show of is copied as a WebM that keeps them', () => {
  const args = clearProxyArgs('in.mov', 'out.mp4', { side: 720, rate: 4e6 });
  assert.ok(args.some((a) => a.includes('out_color_matrix=bt709') && a.includes('format=yuva420p,setparams=colorspace=bt709')), 'and says its colours');
  assert.equal(args[args.indexOf('-f') + 1], 'webm');
  assert.equal(args[args.indexOf('-fps_mode') + 1], 'passthrough');
  assert.equal(args.at(-1), 'out.mp4');
});

test('light copy, made: every frame at its own time, its colours and its sound as they were', async (t) => {
  const binary = await ffmpegBinary();
  if (!binary) return t.skip('no ffmpeg');
  const run = promisify(execFile);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'light-'));
  const file = (name) => path.join(dir, name);
  const ffmpeg = (...args) => run(binary, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { encoding: 'buffer', maxBuffer: 1 << 28 });
  const times = async (name) => showinfoTimes((await run(binary, ['-hide_banner', '-copyts', '-i', file(name), '-an', '-fps_mode', 'passthrough', '-vf', 'showinfo', '-f', 'null', '-'], { maxBuffer: 1 << 28 })).stderr).sort((a, b) => a - b);
  const colour = async (name) => {
    const { stdout: px } = await ffmpeg('-i', file(name), '-frames:v', '1', '-vf', 'crop=16:16:400:400', '-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-');
    return [px[0], px[256], px[320]];
  };
  const x264 = ['-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '12', '-pix_fmt', 'yuv420p'];
  try {
    // A screen recorded: 5 frames in its first second, then 60; HD that does not say its colours.
    await ffmpeg('-f', 'lavfi', '-i', "color=c=black:size=1280x720:rate=60:duration=2,format=yuv420p,geq=lum=63:cb=102:cr=240,select='gte(t,1)+not(mod(n,12))'", '-f', 'lavfi', '-i', 'sine=duration=2', '-fps_mode', 'passthrough', ...x264, '-c:a', 'aac', file('screen.mp4'));
    const made = await makeProxyVideo(file('screen.mp4'), file('light.mp4'), { side: 480 });
    t.diagnostic(`made by ${made.encoder}`);
    const [was, is] = [await times('screen.mp4'), await times('light.mp4')];
    assert.ok(was.length > 60);
    assert.equal(is.length, was.length);
    assert.ok(was.every((at, n) => Math.abs(at - is[n]) < 0.002), `${was.slice(0, 12)} | ${is.slice(0, 12)}`);
    const [a, b] = [await colour('screen.mp4'), await colour('light.mp4')];
    assert.ok(a.every((v, n) => Math.abs(v - b[n]) <= 2), `${a} became ${b}`);
    // Cut out of a longer recording: it starts at 0.48 s, and so does its copy.
    await ffmpeg('-i', file('screen.mp4'), '-c', 'copy', '-output_ts_offset', '0.48', file('late.mkv'));
    assert.equal((await makeProxyVideo(file('late.mkv'), file('late.mp4'), { side: 480 })).sound, true);
    const [late, copy] = [await times('late.mkv'), await times('late.mp4')];
    assert.ok(late[0] > 0.4 && late.every((at, n) => Math.abs(at - copy[n]) < 0.002), `${late.slice(0, 3)} | ${copy.slice(0, 3)}`);
    // A sound no MP4 takes: the picture alone.
    await ffmpeg('-i', file('screen.mp4'), '-c:v', 'copy', '-c:a', 'libmp3lame', '-ar', '11025', file('odd.mkv'));
    assert.equal((await makeProxyVideo(file('odd.mkv'), file('odd.mp4'), { side: 480 })).sound, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
