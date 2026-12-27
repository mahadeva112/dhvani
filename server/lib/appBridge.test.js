import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { callWindow, nextCommand, windowGone, windowUsed, chosenWindow, replyTo, offerMedia, mediaFile, windowOpen, _reset } from './appBridge.js';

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
  replyTo(command.id, { ok: false, error: 'Turned off in Dhvani.' });
  await assert.rejects(call, (err) => err.status === 422 && err.message === 'Turned off in Dhvani.');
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
  assert.equal(projectFileTarget(dir, 'Talk.srt', '.srt'), path.join(dir, 'Talk.srt'));
  assert.throws(() => projectFileTarget(dir, 'x', '.exe'), (e) => e.status === 400);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('two windows: every command goes to the one used last, never shared out between them', async () => {
  // Both wait; w2 was opened second but is the one in front.
  const a = nextCommand(5000, undefined, 'w1');
  const b = nextCommand(5000, undefined, 'w2', { used: true });
  assert.equal(chosenWindow(), 'w2');
  const first = callWindow('open_project', { id: 'p1' });
  const got = await b;
  assert.equal(got.tool, 'open_project');
  replyTo(got.id, { ok: true, result: 'opened' });
  assert.equal(await first, 'opened');
  // The next call waits for w2 to ask again, even with w1 waiting all along.
  const second = callWindow('edit_lines', { lines: [] });
  const again = await nextCommand(5000, undefined, 'w2');
  assert.equal(again.tool, 'edit_lines');
  replyTo(again.id, { ok: true, result: 'edited' });
  assert.equal(await second, 'edited');
  // w1 got nothing.
  let w1Got = 'nothing yet';
  void a.then((c) => (w1Got = c));
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(w1Got, 'nothing yet');
});

test('two windows never used: the first one open takes the commands', async () => {
  void nextCommand(5000, undefined, 'first');
  void nextCommand(5000, undefined, 'second');
  assert.equal(chosenWindow(), 'first');
});

test('the user brings the other window to the front: commands follow it', async () => {
  const a = nextCommand(5000, undefined, 'w1', { used: true });
  const b = nextCommand(5000, undefined, 'w2');
  assert.equal(chosenWindow(), 'w1');
  windowUsed('w2');
  const call = callWindow('list_projects');
  const got = await b;
  assert.equal(got.tool, 'list_projects');
  replyTo(got.id, { ok: true, result: 2 });
  assert.equal(await call, 2);
  void a;
});

test('a window busy with a long command keeps the next one; it is not handed to the other window', async () => {
  const w1 = nextCommand(5000, undefined, 'w1', { used: true });
  const slow = callWindow('export_video');
  const busy = await w1;
  // w1 is exporting; w2 asks.
  const w2 = nextCommand(30, undefined, 'w2');
  const next = callWindow('project_status');
  assert.equal(await w2, null);
  replyTo(busy.id, { ok: true, result: 'mp4' });
  assert.equal(await slow, 'mp4');
  const got = await nextCommand(5000, undefined, 'w1');
  assert.equal(got.tool, 'project_status');
  replyTo(got.id, { ok: true, result: 'ok' });
  assert.equal(await next, 'ok');
});

test('a reloaded window says it is gone: the next command goes to the new one at once', async () => {
  _reset();
  const old = nextCommand(5000, undefined, 'old', { used: true });
  const fresh = nextCommand(5000, undefined, 'new');
  windowGone('old');
  assert.equal(await old, null);
  // Its request can arrive after the news that it is gone (a proxy between them).
  assert.equal(await nextCommand(5000, undefined, 'old', { used: true }), null);
  const call = callWindow('projects', {});
  const command = await fresh;
  assert.equal(command.tool, 'projects');
  replyTo(command.id, { ok: true, result: 1 });
  assert.equal(await call, 1);
});

test('a window that goes while busy keeps its command: it is not done twice', async () => {
  _reset();
  const taken = nextCommand(5000, undefined, 'busy');
  const call = callWindow('v1_cut', {});
  const command = await taken;
  windowGone('busy');
  assert.equal(await nextCommand(20, undefined, 'new'), null);
  replyTo(command.id, { ok: true, result: 'done' });
  assert.equal(await call, 'done');
});

test('a window that took long over a command is there for the next one, at once', async (t) => {
  _reset();
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  await nextCommand(0, undefined, 'w1');
  const first = callWindow('frames');
  const command = await nextCommand(1000, undefined, 'w1');
  t.mock.timers.setTime(1_000_000 + 60_000);
  assert.equal(windowOpen(), true, 'busy with it');
  replyTo(command.id, { ok: true, result: 1 });
  assert.equal(await first, 1);
  assert.equal(windowOpen(), true, 'just answered');
  t.mock.timers.setTime(1_000_000 + 75_000);
  assert.equal(windowOpen(), false, 'gone quiet');
  _reset();
});
