import assert from 'node:assert/strict';
import test from 'node:test';
import { SHUT, dropPage, leaveProject, nextKind, openBehind, openTicked, showPage } from './exportView.ts';

test('one opened stays while others are looked at', () => {
  let view = showPage(SHUT, 'video');
  view = showPage(view, 'srt');
  view = showPage(view, 'video');
  assert.deepEqual(view, { kind: 'video', from: 'video', opened: ['video', 'srt'], closing: false });
});

test('opening again while the window goes starts afresh', () => {
  const going = { kind: 'video' as const, from: 'video' as const, opened: ['video' as const, 'srt' as const], closing: true };
  assert.deepEqual(showPage(going, 'audio'), { kind: 'audio', from: 'audio', opened: ['audio'], closing: false });
});

test('the ticked ones are opened behind the one in view', () => {
  const view = openTicked(showPage(SHUT, 'video'), ['video', 'srt', 'audio']);
  assert.deepEqual(view, { kind: 'video', from: 'video', opened: ['video', 'srt', 'audio'], closing: false });
  assert.equal(openTicked(view, ['srt']), view);
  assert.equal(openTicked(SHUT, ['srt']), SHUT);
});

test('back from the large subtitles goes to the one they were opened from', () => {
  const view = showPage(showPage(SHUT, 'srt'), 'cues');
  assert.equal(view.kind, 'cues');
  assert.equal(view.from, 'srt');
  // Opened on its own, from Tools, the queue has nowhere to go back to.
  assert.equal(showPage(SHUT, 'queue').from, null);
});

test('the render queue makes its files behind its own list', () => {
  const queue = showPage(SHUT, 'queue');
  const making = openBehind(queue, 'video');
  assert.equal(making.kind, 'queue');
  assert.deepEqual(making.opened, ['queue', 'video']);
  assert.deepEqual(dropPage(making, 'video'), queue);
  // With the window shut, the file being made is what shows, and the window goes with it.
  const alone = openBehind(SHUT, 'video');
  assert.equal(alone.kind, 'video');
  assert.equal(dropPage(alone, 'video').closing, true);
});

test('dropping one that is not open changes nothing', () => {
  const view = showPage(SHUT, 'srt');
  assert.equal(dropPage(view, 'video'), view);
});

test('another project shuts the window, but for the render queue', () => {
  assert.deepEqual(leaveProject(showPage(SHUT, 'davinci')), SHUT);
  const queue = openBehind(showPage(showPage(SHUT, 'audio'), 'queue'), 'video');
  assert.deepEqual(leaveProject(queue), { kind: 'queue', from: null, opened: ['queue'], closing: false });
});

test('the arrow keys go round the list and over what is off', () => {
  assert.equal(nextKind('video', 1, {}), 'srt');
  assert.equal(nextKind('video', -1, {}), 'edl');
  assert.equal(nextKind('edl', 1, {}), 'video');
  assert.equal(nextKind('video', 1, { srt: 'no', audio: 'no' }), 'davinci');
  assert.equal(nextKind('edl', 1, { video: 'x', davinci: 'x', srt: 'x', audio: 'x', project: 'x', script: 'x' }), 'edl');
});
