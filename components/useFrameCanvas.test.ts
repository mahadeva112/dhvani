import { test } from 'node:test';
import assert from 'node:assert/strict';
import { frameWidth } from './useFrameCanvas.ts';

test('a clip is drawn as wide as it is seen, never wider than its file', () => {
  assert.equal(frameWidth(0, 480, 1920), 552);
  assert.equal(frameWidth(0, 3000, 1920), 1920);
  assert.equal(frameWidth(0, 1919, 1920), 1920);
  assert.equal(frameWidth(0, 5, 1920), 74);
});

test('its size stays through small changes, and follows large ones', () => {
  assert.equal(frameWidth(552, 500, 1920), 552);
  assert.equal(frameWidth(552, 560, 1920), 644);
  assert.equal(frameWidth(1920, 480, 1920), 552);
  assert.equal(frameWidth(1920, 1920, 1920), 1920);
  assert.equal(frameWidth(1920, 1000, 960), 960, 'another file, smaller');
});
