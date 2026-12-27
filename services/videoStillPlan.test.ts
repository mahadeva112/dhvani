import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changesProject } from './appBridge.ts';
import { onScreenAt, stillSize, stillStretch, stillTimes } from './videoStillPlan.ts';
import { overlayAt, overlayRun } from './videoExportPlan.ts';
import type { TextItem } from './textOverlay.ts';

test('the picture keeps its shape on the long side, in even numbers, and never grows', () => {
  assert.deepEqual(stillSize({ width: 1920, height: 1080 }, 'normal'), { width: 1024, height: 576 });
  assert.deepEqual(stillSize({ width: 1080, height: 1920 }, 'large'), { width: 882, height: 1568 });
  assert.deepEqual(stillSize({ width: 641, height: 361 }, 'large'), { width: 642, height: 362 });
});

test('times are checked, and the very end is the last frame', () => {
  assert.deepEqual(stillTimes([3, 1.23456, 10], 10), [3, 1.235, 9.95]);
  assert.throws(() => stillTimes([11], 10), /10 s long/);
  assert.throws(() => stillTimes([], 10), /list of seconds/);
  assert.throws(() => stillTimes(['x'], 10), /list of seconds/);
  assert.throws(() => stillTimes([1, 2, 3, 4, 5, 6, 7, 8, 9], 10), /8 frames/);
});

test('what is cut out goes along for a Smooth Cut, but not at a moment inside it', () => {
  const trim = { start: 0, end: 20, removed: [{ start: 5, end: 8 }] };
  assert.deepEqual(stillStretch(8.1, trim).removed, trim.removed);
  assert.equal(stillStretch(6, trim).removed, undefined);
  assert.equal(stillStretch(0.1, null).start, 0);
});

const file = { name: 'a.mp4' } as File;
const item = (over: Partial<TextItem>) => ({ id: 't', text: 'Hello', start: 1, end: 3, animIn: 'none', animOut: 'none', animSeconds: 0.3, ...over }) as TextItem;

test('what is on screen is named by its id, and a moment not in the MP4 says so', () => {
  const parts = {
    captions: [{ start: 0, end: 2, text: 'নমস্কার' }], insertLimit: 20, trim: { start: 0, end: 10, removed: [{ start: 5, end: 8 }] },
    texts: [item({}), item({ id: 'c', text: ' ', comp: { w: 1, h: 1, fps: 30, duration: 2, layers: [{ id: 'x', type: 'text', name: 'Title', text: { text: 'শান্তি' } }, { id: 'y', type: 'shape', particles: { shape: 'fire' } }] } as never })],
    inserts: [{ id: 'v', file, duration: 9, start: 1, track: 2 }, { id: 'hidden', file, duration: 9, start: 1, track: 3 }],
    videoTracks: { hidden: [3] } as never,
  };
  const now = onScreenAt(parts, 1.5);
  assert.equal(now.caption, 'নমস্কার');
  assert.deepEqual(now.texts, [{ id: 't', text: 'Hello' }, { id: 'c', comp: 'শান্তি, particles' }]);
  assert.deepEqual(now.clips, [{ id: 'v', file: 'a.mp4', track: 2 }]);
  assert.equal(now.note, undefined);
  assert.match(onScreenAt(parts, 6).note!, /cut out/);
  assert.match(onScreenAt(parts, 12).note!, /Outside the trim/);
});

test('the picture drawn over a frame is the one the MP4 has at that moment', () => {
  const style = { highlight: false, animIn: 'none' as const, animOut: 'none' as const, animSeconds: 0.2 };
  const cues = [{ start: 0, end: 2, text: 'One' }, { start: 2, end: 4, text: 'Two' }];
  const texts = [item({ animIn: 'fade' })];
  const trim = { start: 0, end: 5 };
  const whole = overlayRun(cues, [], style, texts, trim);
  for (const at of [0.5, 1.1, 1.99, 2, 2.5, 3.2, 4.5]) {
    let t = 0;
    const entry = whole.entries.find((e) => (t += e.duration) > at + 1e-9)!;
    const want = whole.frames[entry.frame];
    const { frames, entries } = overlayAt(cues, [], style, texts, { start: at - 0.3, end: at + 0.1 }, at);
    assert.equal(frames.length, 1);
    assert.equal(frames[0].caption?.text, want.caption?.text, String(at));
    assert.deepEqual(frames[0].texts.map((x) => x.id), want.texts.map((x) => x.id), String(at));
    // A picture of the MP4 stands for a thirtieth of a second.
    if (want.texts[0]) assert.ok(Math.abs(frames[0].texts[0].inShare - want.texts[0].inShare) < 0.12, String(at));
    assert.ok(Math.abs(entries[0].duration - 0.4) < 1e-9);
  }
});

test('looking changes nothing, so it is open to an AI app that may only look', () => assert.equal(changesProject('frames', { times: [1] }), false));

test('so is trying an effect; keeping, changing and deleting one is not', () => {
  for (const action of [undefined, 'read', 'try']) assert.equal(changesProject('effects', { action }), false, String(action));
  for (const action of ['make', 'change', 'delete']) assert.equal(changesProject('effects', { action }), true, action);
});
