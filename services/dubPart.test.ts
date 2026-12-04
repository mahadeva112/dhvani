import test from 'node:test';
import assert from 'node:assert/strict';
import { clampPart, cuesInPart, parseClock, partClock, partSpan, shiftToPart } from './dubPart.ts';
import type { AudioSegment } from '../types.ts';

const cue = (id: string, startTime: number, endTime: number) => ({ id, startTime, endTime, duration: endTime - startTime }) as AudioSegment;
const cues = [cue('a', 0, 4), cue('b', 5, 9), cue('c', 9.5, 14), cue('d', 20, 25)];

test('a cue is in the part when most of it is', () => {
  assert.deepEqual(
    cuesInPart(cues, { start: 6, end: 13 }).map((c) => c.id),
    ['b', 'c']
  );
  assert.equal(cuesInPart(cues, null).length, 4);
});

test('the downloads are cut wide enough to hold every line in the part', () => {
  assert.deepEqual(partSpan(cues, { start: 6, end: 13 }), { start: 5, end: 14 });
  assert.deepEqual(partSpan(cues, { start: 15, end: 18 }), { start: 15, end: 18 });
});

test('a part is held inside the video; the whole video is no part', () => {
  assert.deepEqual(clampPart({ start: -3, end: 12.34567 }, 60), { start: 0, end: 12.346 });
  assert.deepEqual(clampPart({ start: 59.5, end: 59.6 }, 60), { start: 59, end: 60 });
  assert.equal(clampPart({ start: 0, end: 60 }, 60), null);
  assert.equal(clampPart(null, 60), null);
});

test('subtitles of the cut video run on its own clock', () => {
  const shifted = shiftToPart(cues, { start: 5, end: 14 });
  assert.deepEqual(
    shifted.map((c) => [c.id, c.startTime, c.endTime]),
    [
      ['b', 0, 4],
      ['c', 4.5, 9],
    ]
  );
});

test('times are typed and shown as m:ss', () => {
  assert.equal(parseClock('1:05'), 65);
  assert.equal(parseClock('1:02:03'), 3723);
  assert.equal(parseClock('90'), 90);
  assert.equal(parseClock('1:x'), null);
  assert.equal(parseClock(''), null);
  assert.equal(partClock(65.4), '1:05');
});
