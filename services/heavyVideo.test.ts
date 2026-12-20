import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isHeavyPicture } from './heavyVideo.ts';

test('4K and up is heavy either way round; 1440p, 1080p and an unread picture are not', () => {
  assert.equal(isHeavyPicture({ width: 3840, height: 2160 }), true);
  assert.equal(isHeavyPicture({ width: 2160, height: 3840 }), true, 'a phone held upright');
  assert.equal(isHeavyPicture({ width: 4096, height: 2160 }), true);
  assert.equal(isHeavyPicture({ width: 2560, height: 1440 }), false);
  assert.equal(isHeavyPicture({ width: 1920, height: 1080 }), false);
  assert.equal(isHeavyPicture({ width: 1080, height: 1920 }), false);
  assert.equal(isHeavyPicture(null), false);
});
