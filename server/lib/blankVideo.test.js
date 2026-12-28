import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { blankPlan, makeBlankVideo } from './blankVideo.js';
import { ffmpegBinary } from './media.js';

test('what is not said has a default, and sizes are even', () => {
  assert.deepEqual(blankPlan(), { width: 1920, height: 1080, seconds: 10, fps: 30, color: '#000000', name: 'Animation' });
  const reel = blankPlan({ shape: '9:16', seconds: 42.5, color: '#0A1B2C', name: ' ../দীপাবলি: "রিল"?. ' });
  assert.deepEqual([reel.width, reel.height, reel.seconds, reel.color, reel.name], [1080, 1920, 42.5, '#0a1b2c', 'দীপাবলি রিল']);
  assert.deepEqual([blankPlan({ width: 1001, height: 501 }).width, blankPlan({ width: 1001, height: 501 }).height], [1002, 502]);
});

test('what cannot be made says why', () => {
  assert.throws(() => blankPlan({ shape: '21:9' }), /there are: 16:9/);
  assert.throws(() => blankPlan({ width: 1000 }), /together/);
  assert.throws(() => blankPlan({ seconds: 5000 }), (err) => err.status === 400 && /from 1 to 600/.test(err.message));
  assert.throws(() => blankPlan({ color: 'red' }), /#rrggbb/);
});

test('the video is as long and as big as asked, silent sound with it, and is taken away again', async (t) => {
  const binary = await ffmpegBinary();
  if (!binary) return t.skip('no ffmpeg here');
  const { file, is, remove } = await makeBlankVideo({ width: 320, height: 180, seconds: 12.4, name: 'ছোট' });
  assert.equal(path.basename(file), 'ছোট.mp4');
  assert.equal(is.seconds, 12.4);
  const said = spawnSync(binary, ['-hide_banner', '-i', file], { encoding: 'utf8' }).stderr;
  const [, h, m, s] = /Duration: (\d+):(\d+):([\d.]+)/.exec(said);
  assert.ok(Math.abs(Number(h) * 3600 + Number(m) * 60 + Number(s) - 12.4) < 0.1, said);
  assert.match(said, /Video: h264.*320x180.*30 fps/);
  assert.match(said, /Audio: aac/);
  await remove();
  assert.equal(fs.existsSync(path.dirname(file)), false);
});
