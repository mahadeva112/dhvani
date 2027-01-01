import assert from 'node:assert/strict';
import test from 'node:test';
import { START_PANELS, lineBegun, lineSaid, meterFill, openingPanels, readPanels, topHeight } from './audioEditPanels.ts';

test('what was kept of the panels comes back, and anything missing or broken starts afresh', () => {
  assert.deepEqual(readPanels(null), START_PANELS);
  assert.deepEqual(readPanels('not json'), START_PANELS);
  assert.deepEqual(readPanels('{"mixer":true,"share":0.5}'), { ...START_PANELS, mixer: true, share: 0.5 });
  assert.deepEqual(readPanels('{"lines":"no","share":7}'), START_PANELS);
});

test('two tracks leave the top its full share; more tracks take room from it, down to its least', () => {
  assert.equal(topHeight(1000, null, 200), 420);
  assert.ok(topHeight(1000, null, 400) < 420);
  assert.equal(topHeight(1000, null, 400) + 400 + 226, 1000);
  assert.equal(topHeight(1000, null, 900), 280);
});

test('dragged however far, the tracks keep the ruler and two of them', () => {
  assert.equal(topHeight(700, 0.95), 700 - 226 - 158);
  assert.equal(topHeight(700, 0.01), 140);
});

const lines = [
  { start: 1, end: 3 },
  { start: null, end: null },
  { start: 4, end: 6 },
  { start: 5, end: 7 },
];
test('the line said, and the one just said in a pause between lines', () => {
  assert.equal(lineSaid(lines, 0.5), -1);
  assert.equal(lineSaid(lines, 2), 0);
  assert.equal(lineSaid(lines, 3.5), -1);
  assert.equal(lineBegun(lines, 0.5), -1);
  assert.equal(lineBegun(lines, 3.5), 0);
  assert.equal(lineBegun(lines, 9), 3);
});

test('a meter: empty at silence and −48 dBFS, full at 0, never over', () => {
  assert.equal(meterFill(0), 0);
  assert.ok(Math.abs(meterFill(10 ** (-48 / 20))) < 1e-9);
  assert.equal(meterFill(1), 1);
  assert.equal(meterFill(3), 1);
  assert.ok(Math.abs(meterFill(0.5) - (48 - 6.0206) / 48) < 1e-3);
});

test('the list of lines and the Mixer are put away once with the update, and stay as the user has them after', () => {
  assert.equal(openingPanels(null, null).lines, false);
  // Kept before the update: the list and the Mixer go, everything else stays.
  assert.deepEqual(openingPanels(null, '{"lines":true,"meters":false,"mixer":true,"share":0.5}'), { ...START_PANELS, lines: false, meters: false, mixer: false, share: 0.5 });
  // Opened again by the user since: it stays open, whatever was kept before.
  assert.equal(openingPanels('{"lines":true}', '{"lines":false}').lines, true);
  assert.equal(openingPanels('{"mixer":true}', null).mixer, true);
});
