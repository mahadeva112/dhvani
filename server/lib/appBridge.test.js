import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { callWindow, nextCommand, replyTo, offerMedia, mediaFile, windowOpen, _reset } from './appBridge.js';

beforeEach(() => _reset());

test('no window open: a call fails at once with a plain reason', async () => {
  assert.equal(windowOpen(), false);
  await assert.rejects(callWindow('list_projects'), (err) => err.status === 503 && /not open/.test(err.message));
});

test('the waiting window takes the call and its answer comes back', async () => {
  const taken = nextCommand(5000);
  const call = callWindow('read_lines', { from: 2 }, { client: 'Claude' });
  const command = await taken;
  assert.equal(command.tool, 'read_lines');
  assert.deepEqual(command.args, { from: 2 });
  assert.equal(command.client, 'Claude');
  assert.equal(replyTo(command.id, { ok: true, result: { lines: [] } }), true);
  assert.deepEqual(await call, { lines: [] });
  // An answer comes once.
  assert.equal(replyTo(command.id, { ok: true }), false);
});

test('a call made between the window asking goes to its next ask', async () => {
  await nextCommand(0);
  assert.equal(windowOpen(), true);
  const call = callWindow('list_projects');
  const command = await nextCommand(5000);
  replyTo(command.id, { ok: false, error: 'Turned off in DHVANI.' });
  await assert.rejects(call, (err) => err.status === 422 && err.message === 'Turned off in DHVANI.');
});

test('a window that gave up does not swallow a call', async () => {
  let stop;
  void nextCommand(5000, (fn) => (stop = fn));
  stop();
  const call = callWindow('list_projects');
  const command = await nextCommand(5000);
  assert.equal(command.tool, 'list_projects');
  replyTo(command.id, { ok: true, result: 1 });
  assert.equal(await call, 1);
});

test('no answer in time: the call fails, the late answer is dropped', async () => {
  await nextCommand(0);
  const call = callWindow('list_projects', {}, { timeoutMs: 20 });
  await assert.rejects(call, (err) => err.status === 504);
  const command = await nextCommand(10);
  assert.equal(command, null);
});

test('media: only an existing audio or video file, read back by token', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dhvani-bridge-'));
  const video = path.join(dir, 'talk.mp4');
  fs.writeFileSync(video, 'x');
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'x');
  const offered = offerMedia(video);
  assert.equal(offered.name, 'talk.mp4');
  assert.equal(offered.size, 1);
  assert.equal(mediaFile(offered.token), video);
  assert.throws(() => offerMedia(path.join(dir, 'notes.txt')), (err) => err.status === 415);
  assert.throws(() => offerMedia(path.join(dir, 'gone.mp4')), (err) => err.status === 404);
  assert.throws(() => offerMedia('talk.mp4'), (err) => err.status === 400);
  assert.throws(() => mediaFile('nope'), (err) => err.status === 404);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a command handed to a request that was dropped on the way comes back when that window asks again', async () => {
  const lost = nextCommand(5000, undefined, 'w1');
  const call = callWindow('list_projects');
  assert.equal((await lost).tool, 'list_projects');
  // Another window asking does not take it from w1…
  assert.equal(await nextCommand(10, undefined, 'w2'), null);
  // …but w1 asking again (it never got it) does.
  const again = await nextCommand(5000, undefined, 'w1');
  assert.equal(again.tool, 'list_projects');
  replyTo(again.id, { ok: true, result: 'ok' });
  assert.equal(await call, 'ok');
});

test('a project file never writes over one there: the next free name', async () => {
  const { projectFileTarget } = await import('./appBridge.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dhvani-proj-'));
  assert.equal(projectFileTarget(dir, 'Talk: Hindi'), path.join(dir, 'Talk_ Hindi.dhvani'));
  fs.writeFileSync(path.join(dir, 'Talk.dhvani'), 'x');
  assert.equal(projectFileTarget(dir, 'Talk.dhvani'), path.join(dir, 'Talk 2.dhvani'));
  assert.throws(() => projectFileTarget('relative/dir', 'x'), (e) => e.status === 400);
  assert.throws(() => projectFileTarget(path.join(dir, 'nope'), 'x'), (e) => e.status === 404);
  fs.rmSync(dir, { recursive: true, force: true });
});
