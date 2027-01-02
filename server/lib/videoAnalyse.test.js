import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clearProxyArgs, cleanSceneCuts, hasClearParts, lightRate, lightSound, proxyArgs, sceneArgs, showinfoTimes } from './videoAnalyse.js';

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
  assert.equal(args[args.indexOf('-g') + 1], '12', 'quick to seek');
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
  const args = proxyArgs('i', 'o', { side: 720, rate: 1, sound: ['-c:a', 'copy'], encoder: { name: 'libx264', pix: 'yuv420p', args: () => [] } });
  assert.ok(args.join(' ').includes('-map 0:a:0 -c:a copy') && !args.includes('-an'));
});

test('light copy: clear parts are seen in the report, and the rate goes by the size and the frames', () => {
  assert.equal(hasClearParts('Stream #0:0: Video: prores (4444) (ap4h / 0x68347061), yuva444p12le(tv, bt709), 1920x1080, 25 fps'), true);
  assert.equal(hasClearParts('Stream #0:0: Video: qtrle (rle  / 0x20656C72), argb(progressive), 1920x1080'), true);
  assert.equal(hasClearParts('Stream #0:0: Video: vp9 (Profile 0), yuv420p(tv), 320x240\n    Metadata:\n      alpha_mode      : 1'), true);
  assert.equal(hasClearParts('Stream #0:0: Video: h264 (High) (avc1 / 0x31637661), yuv420p(tv, bt709), 1080x1920, 25 fps'), false);
  assert.equal(lightRate(1280, 720, 25), 4_000_000);
  assert.ok(lightRate(1280, 720, 60) > 5_000_000 && lightRate(960, 540, 25) < 2_500_000);
});

test('a picture with clear parts the page has nothing else to show of is copied as a WebM that keeps them', () => {
  const args = clearProxyArgs('in.mov', 'out.mp4', { side: 720, rate: 4e6 });
  assert.ok(args.some((a) => a.endsWith('format=yuva420p')));
  assert.equal(args[args.indexOf('-f') + 1], 'webm');
  assert.equal(args[args.indexOf('-fps_mode') + 1], 'passthrough');
  assert.equal(args.at(-1), 'out.mp4');
});
