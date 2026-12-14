import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clipFrames, clipName } from './screenTextClips.ts';
import type { TextItem } from './textOverlay.ts';

const item = (over: Partial<TextItem> = {}) => ({ id: 't', text: 'Inner Engineering', start: 10, end: 14, animIn: 'fade', animSeconds: 0.5, animOut: 'fade', outSeconds: 0.5, loop: 'none', x: 0.5, y: 0.5, size: 0.06, font: 'Inter', ...over }) as unknown as TextItem;

test('a clip holds the frames that look the same: coming in and going are drawn frame by frame, the still middle once', () => {
  const frames = clipFrames(item(), 25);
  const total = frames.reduce((s, f) => s + f.seconds, 0);
  assert.ok(Math.abs(total - 4) < 1e-6);
  // 0.5 s in (13 frames incl. the first whole one), one long hold, 0.5 s out.
  assert.ok(frames.length < 30, `${frames.length} pictures`);
  const longest = Math.max(...frames.map((f) => f.seconds));
  assert.ok(longest > 2.9 && longest < 3.1, `held ${longest} s`);
  assert.equal(frames[0].at, 0);
});

test('a text that just cuts in and out is one picture', () => {
  const frames = clipFrames(item({ animIn: 'none', animOut: 'none' } as Partial<TextItem>), 30);
  assert.equal(frames.length, 1);
  assert.ok(Math.abs(frames[0].seconds - 4) < 1e-6);
});

test('a clip is named after the project, its number and its first words', () => {
  assert.equal(clipName('Talk', 3, { text: '  Be   joyful  ' }), 'Talk - screen text 3 - Be joyful');
});
