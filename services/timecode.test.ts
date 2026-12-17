import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatTimecodeAt, nextShuttleSpeed, parseTimecode, setTimecodeFps, stepFrames, timecodeFps } from './timecode.ts';

test('formats at the video rate', () => {
  assert.equal(formatTimecodeAt(3725.4, 25), '01:02:05:10');
  assert.equal(formatTimecodeAt(1.5, 30), '00:00:01:15');
  assert.equal(formatTimecodeAt(0.999, 29.97), '00:00:00:29');
  // Non-drop, as Resolve: frame 1800 at 29.97 is one minute of timecode.
  assert.equal(formatTimecodeAt(1800 / 29.97, 29.97), '00:01:00:00');
  assert.equal(formatTimecodeAt(-3, 25), '00:00:00:00');
});

test('steps whole frames from where the picture is', () => {
  assert.equal(stepFrames(1, 1, 25), 1.04);
  assert.ok(Math.abs(stepFrames(1.03, -1, 25) - 0.96) < 1e-9);
  assert.equal(stepFrames(0.01, -1, 25), 0);
  // A step forward from a frame's start lands on the next one, then the one after.
  const a = stepFrames(0, 1, 29.97);
  assert.ok(Math.abs(stepFrames(a, 1, 29.97) - 2 / 29.97) < 1e-9);
  // Every step moves the 29.97 timecode by one frame.
  let t = 20;
  const seen = new Set<string>();
  for (let n = 0; n < 40; n++) {
    t = stepFrames(t, 1, 29.97);
    seen.add(formatTimecodeAt(t, 29.97));
  }
  assert.equal(seen.size, 40);
});

test('reads typed timecodes as Resolve does', () => {
  assert.equal(parseTimecode('01:02:03:04', 25), 3723 + 4 / 25);
  assert.equal(parseTimecode('2:10:00', 25), 130);
  assert.equal(parseTimecode('1000', 25), 10);
  assert.equal(parseTimecode('5', 25), 0.2);
  assert.equal(parseTimecode('1.2.3.4', 25), 3723 + 0.16);
  assert.equal(parseTimecode('+2:10', 25, 10), 12.4);
  assert.equal(parseTimecode('-100', 25, 10), 9);
  assert.equal(parseTimecode('-100', 25, 0.5), 0);
  assert.equal(formatTimecodeAt(parseTimecode('00:01:00:00', 29.97)!, 29.97), '00:01:00:00');
  assert.equal(parseTimecode('00:00:00:25', 25), null);
  assert.equal(parseTimecode('abc', 25), null);
  assert.equal(parseTimecode('', 25), null);
});

test('shuttle speeds climb and stop at the top', () => {
  assert.equal(nextShuttleSpeed(1), 2);
  assert.equal(nextShuttleSpeed(1.25), 2);
  assert.equal(nextShuttleSpeed(4), 8);
  assert.equal(nextShuttleSpeed(8), 8);
});

test('the shared rate refuses nonsense', () => {
  setTimecodeFps(29.97);
  assert.equal(timecodeFps(), 29.97);
  setTimecodeFps(NaN);
  assert.equal(timecodeFps(), 25);
});
