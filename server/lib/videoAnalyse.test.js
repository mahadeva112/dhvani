import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanSceneCuts, proxyArgs, sceneArgs, showinfoTimes } from './videoAnalyse.js';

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

test('scene detect and proxy: ffmpeg arguments', () => {
  assert.ok(sceneArgs('in.mp4', 0.32).join(' ').includes("select='gt(scene,0.32)',showinfo"));
  const args = proxyArgs('in.mp4', 'out.mp4', 540, { name: 'libx264', pix: 'yuv420p', args: () => ['-crf', '26'] });
  assert.ok(args.includes('-an'), 'no sound');
  assert.equal(args[args.indexOf('-g') + 1], '12', 'quick to seek');
  assert.ok(args.join(' ').includes('scale=-2:540'));
});
