import assert from 'node:assert/strict';
import test from 'node:test';
import { SHUT, dropPage, leaveProject, nextTab, openBehind, showPage } from './exportView.ts';

test('a page opened once stays while others are looked at', () => {
  let view = showPage(SHUT, 'video');
  view = showPage(view, 'srt');
  view = showPage(view, 'video');
  assert.deepEqual(view, { kind: 'video', opened: ['video', 'srt'], closing: false });
});

test('opening again while the window goes starts afresh', () => {
  const going = { kind: 'video' as const, opened: ['video' as const, 'srt' as const], closing: true };
  assert.deepEqual(showPage(going, 'audio'), { kind: 'audio', opened: ['audio'], closing: false });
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

test('dropping a page that is not open changes nothing', () => {
  const view = showPage(SHUT, 'srt');
  assert.equal(dropPage(view, 'video'), view);
});

test('another project shuts the window, but for the render queue', () => {
  assert.deepEqual(leaveProject(showPage(SHUT, 'davinci')), SHUT);
  const queue = openBehind(showPage(SHUT, 'queue'), 'video');
  assert.deepEqual(leaveProject(queue), { kind: 'queue', opened: ['queue'], closing: false });
});

test('the arrow keys go round the tabs and over the ones that are off', () => {
  assert.equal(nextTab('video', 1, {}), 'davinci');
  assert.equal(nextTab('video', -1, {}), 'queue');
  assert.equal(nextTab('queue', 1, {}), 'video');
  assert.equal(nextTab('video', 1, { davinci: 'no', srt: 'no' }), 'audio');
  assert.equal(nextTab('video', -1, { queue: 'no' }), 'project');
  assert.equal(nextTab('edl', 1, { video: 'x', davinci: 'x', srt: 'x', audio: 'x', project: 'x', queue: 'x' }), 'edl');
});
