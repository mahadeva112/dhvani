import assert from 'node:assert/strict';
import test from 'node:test';
import { LIST_KEEPS, PREVIEW_MAX, PREVIEW_MIN, subtitlePreviewWidth } from './subtitlePreviewWidth.ts';

const screen = { height: 645, padding: 40, room: 1266 };

test('a reel is as wide as its full height needs, and the subtitles get the rest', () => {
  assert.equal(subtitlePreviewWidth({ ...screen, aspect: 9 / 16 }), Math.round(645 * (9 / 16) + 40));
});

test('a landscape picture stops where the words need the room', () => {
  assert.equal(subtitlePreviewWidth({ ...screen, aspect: 16 / 9 }), PREVIEW_MAX);
});

test('on a small window the list keeps its room, and the player its switch', () => {
  assert.equal(subtitlePreviewWidth({ ...screen, room: 1000, aspect: 16 / 9 }), 1000 - LIST_KEEPS);
  assert.equal(subtitlePreviewWidth({ ...screen, room: 800, aspect: 16 / 9 }), PREVIEW_MIN);
  assert.equal(subtitlePreviewWidth({ ...screen, height: -20, aspect: 9 / 16 }), PREVIEW_MIN);
});
