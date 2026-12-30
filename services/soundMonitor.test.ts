import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LiveLevels, METER_FLOOR, dbOf, meterFall, meterPlace } from './soundMonitor.ts';

test('the meters read the latest levels, and silence once nothing comes any more', () => {
  const levels = new LiveLevels();
  assert.deepEqual(levels.read(0).sides, [0, 0]);
  levels.add({ sides: [0.5, 0.25], tracks: { dub: 0.5, original: 0, music: 0.1 } }, 1000);
  assert.deepEqual(levels.read(1050).sides, [0.5, 0.25]);
  assert.equal(levels.read(1050).tracks.dub, 0.5);
  assert.deepEqual(levels.read(1200).sides, [0, 0]);
});

test('a bar rises at once and falls by itself', () => {
  assert.equal(meterFall(-30, -6, 16), -6);
  assert.ok(Math.abs(meterFall(-6, -60, 1000) - -32) < 1e-9);
  assert.equal(meterFall(-59, -60, 1000), METER_FLOOR);
});

test('a level has its place on the scale: silence at the foot, 0 dB at the top, always rising', () => {
  assert.equal(dbOf(0), METER_FLOOR);
  assert.equal(dbOf(1), 0);
  assert.equal(meterPlace(METER_FLOOR), 0);
  assert.equal(meterPlace(0), 1);
  assert.equal(meterPlace(3), 1);
  let was = -1;
  for (let db = -60; db <= 0; db += 0.5) {
    assert.ok(meterPlace(db) >= was);
    was = meterPlace(db);
  }
});
