import assert from 'node:assert/strict';
import test from 'node:test';
import { LINE_ROOM, PLAYER_MIN, playerWidth } from './playerWidth.ts';

const screen = { height: 808, room: 1840 };

test('an upright video is as wide as its full height needs, and the script gets the rest', () => {
  const { width, max } = playerWidth({ ...screen, aspect: 9 / 16 });
  assert.equal(width, Math.round((808 - LINE_ROOM) * (9 / 16)));
  assert.equal(max, width, 'wider would only add black sides');
});

test('a wide video takes up to half the page, and can be dragged wider', () => {
  const { width, max } = playerWidth({ ...screen, aspect: 16 / 9 });
  assert.equal(width, Math.round(1840 * 0.49));
  assert.equal(max, Math.round(1840 * 0.56));
});

test('the picture and its line always fit the height', () => {
  for (const aspect of [9 / 16, 4 / 5, 1, 4 / 3, 16 / 9, 2.39])
    for (const height of [600, 808, 1200])
      for (const room of [980, 1320, 1840, 2500]) {
        const { width, max } = playerWidth({ aspect, height, room });
        assert.ok(width <= max);
        if (max > PLAYER_MIN) assert.ok(max / aspect <= height - LINE_ROOM + 1, `${aspect} ${height} ${room}`);
      }
});

test('on a small window the list keeps its room', () => {
  const { width } = playerWidth({ aspect: 16 / 9, height: 600, room: 980 });
  assert.equal(width, 980 - 16 - 620);
});

test('with the script lines off, the picture takes their room', () => {
  const on = playerWidth({ ...screen, aspect: 9 / 16 }).width;
  const off = playerWidth({ ...screen, aspect: 9 / 16, lineRoom: 0 }).width;
  assert.ok(off > on);
});
