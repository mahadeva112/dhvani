import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MEDIA, mediaFiles, orderReport, registerBatchTools } from './batchTools.js';
import { SUPPORTED_AUDIO_EXTENSIONS, SUPPORTED_VIDEO_EXTENSIONS } from '../server/lib/media.js';

const folder = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dhvani-batch-tools-'));
  for (const name of ['Talk 10.mp4', 'Talk 2.mp4', 'notes.txt', '.hidden.mp4']) fs.writeFileSync(path.join(root, name), 'x');
  fs.mkdirSync(path.join(root, 'DHVANI'));
  fs.writeFileSync(path.join(root, 'DHVANI', 'old.mp4'), 'x');
  return root;
};

const dub = (patch) => ({ id: 'd1', fileId: 'f1', language: 'Hindi', state: 'done', count: null, fit: 96, flags: [], error: null, errorCode: null, note: null, folder: 'C:/x', paths: { mp4: 'C:/x/a.mp4' }, projectId: null, ...patch });
const batchOf = (dubs, patch = {}) => ({
  paused: false,
  orders: [{ id: 'o1', client: 'Claude', spent: 120, options: { limit: 5000 } }, { id: 'o2', client: 'Codex', spent: 0, options: { limit: null } }],
  files: [{ id: 'f1', order: 'o1', name: 'Talk', state: 'done' }, { id: 'f2', order: 'o2', name: 'Other', state: 'now' }],
  dubs,
  ...patch,
});

/** The tools as an AI app calls them, on a made-up backend. */
const tools = (answers, { remaining = null, client = 'Claude' } = {}) => {
  const made = {};
  const calls = [];
  registerBatchTools(
    { registerTool: (name, _about, run) => (made[name] = run) },
    {
      tool: (run) => run,
      text: (value) => value,
      api: async (route, { method = 'GET', json } = {}) => {
        calls.push([method, route, json]);
        const answer = answers[route];
        if (answer instanceof Error) throw answer;
        return typeof answer === 'function' ? answer(json) : answer ?? {};
      },
      charged: async (cost, _what, work) => work(cost),
      budgetState: () => ({ remaining }),
      progressFor: () => async () => {},
      clientLabel: () => client,
      FREE: {},
      PAID: {},
    }
  );
  return { ...made, calls };
};
const health = { languages: [{ name: 'Auto Detect' }, { name: 'Hindi' }, { name: 'Bengali' }] };

test('a folder stands for its own media files, in order; the extensions are the app’s', () => {
  const root = folder();
  assert.deepEqual(mediaFiles([root]).map((f) => path.basename(f)), ['Talk 2.mp4', 'Talk 10.mp4']);
  assert.equal(mediaFiles([root, path.join(root, 'Talk 2.mp4')]).length, 2);
  assert.throws(() => mediaFiles(['talk.mp4']), /full path/);
  assert.throws(() => mediaFiles([path.join(root, 'gone.mp4')]), /no file or folder/);
  for (const ext of [...SUPPORTED_AUDIO_EXTENSIONS, ...SUPPORTED_VIDEO_EXTENSIONS]) assert.ok(MEDIA.test(`a${ext}`), ext);
  assert.equal(MEDIA.test('a.txt'), false);
});

test('a report holds one app’s order only, and says what the user must do', () => {
  const flag = { key: 'c2', at: 3.84, why: '0.5 s too long', source: 'a', dub: 'b', read: 'faster', ok: false };
  const batch = batchOf([dub({ flags: [flag, { ...flag, ok: true }] }), dub({ id: 'd2', language: 'Bengali', state: 'fail', error: 'No voice', errorCode: 'no_voice' }), dub({ id: 'd3', fileId: 'f2', state: 'wait' })]);
  const report = orderReport(batch, 'o1', { lines: true });
  assert.equal(report.state, 'finished');
  assert.deepEqual([report.ready, report.of, report.stopped, report.linesToHear], [1, 2, 1, 1]);
  assert.deepEqual(report.dubs[0].files, { mp4: 'C:/x/a.mp4' });
  assert.equal(report.dubs[0].toHear[0].canReadAgain, true);
  assert.equal(report.dubs[1].why, 'No voice');
  assert.equal(orderReport(batch, 'o2').dubs[0].state, 'being transcribed');
  assert.equal(orderReport(batch, 'gone'), null);
  assert.equal(orderReport(batchOf([dub({ state: 'ask' }), dub({ id: 'd2' })]), 'o1').state, 'waiting for the user');
  assert.equal(orderReport(batchOf([dub({ state: 'voicing', count: [2, 9] })]), 'o1').dubs[0].voiced, '2 of 9 lines');
});

test('start: one call for all of them, nothing started over the limit or with a file missing', async () => {
  const root = folder();
  const estimate = { files: [{}, {}], dubs: 3, credits: 900, creditsLeft: null };
  const batch = { ...batchOf([dub({ state: 'wait' })]), started: { order: 'o1', already: 1 } };
  const t = tools({ '/health': health, '/batch': { batch: null }, '/batch/estimate': estimate, '/batch/start': { batch } });
  const asked = { files: [root], languages: ['hindi', 'Bengali'], leaveOut: [{ file: 'talk 2', language: 'bengali' }], checkWords: false, readAgain: true, make: ['mp4'] };
  const said = await t.dhvani_batch_start({ ...asked, creditLimit: 2000 });
  assert.equal(said.batchId, 'o1');
  assert.match(said.note, /not made twice/);
  const [, , sent] = t.calls.find(([, route]) => route === '/batch/start');
  assert.deepEqual(sent.files.map((f) => f.languages), [['Hindi'], ['Hindi', 'Bengali']]);
  assert.equal(sent.client, 'Claude');
  assert.equal(sent.options.limit, 2000);
  await assert.rejects(t.dhvani_batch_start({ ...asked, creditLimit: 500 }), /over the limit of 500/);
  await assert.rejects(t.dhvani_batch_start({ ...asked, languages: ['Klingon'], creditLimit: 2000 }), /does not know Klingon/);
  const broken = tools({ '/health': health, '/batch': { batch: null }, '/batch/estimate': { ...estimate, files: [{ problem: 'It is not a video.' }] } });
  await assert.rejects(broken.dhvani_batch_start({ ...asked, creditLimit: 2000 }), /Nothing was started. It is not a video/);
  assert.equal(broken.calls.some(([, route]) => route === '/batch/start'), false);
  // The ceiling of the whole chat is under what was asked for: that is the batch's.
  const tight = tools({ '/health': health, '/batch': { batch: null }, '/batch/estimate': estimate, '/batch/start': { batch } }, { remaining: 1500 });
  await tight.dhvani_batch_start({ ...asked, creditLimit: 9000 });
  assert.equal(tight.calls.find(([, route]) => route === '/batch/start')[2].options.limit, 1500);
});

test('an app steers its own order, and is told when Dhvani is too old', async () => {
  const batch = batchOf([dub({ state: 'ask' }), dub({ id: 'd3', fileId: 'f2', state: 'ask' })]);
  const t = tools({ '/batch': { batch } });
  assert.equal((await t.dhvani_batch_status({ waitSeconds: 0 })).batchId, 'o1');
  await t.dhvani_batch_control({ action: 'approve_words' });
  assert.deepEqual(t.calls.find(([, route]) => route === '/batch/allow')[2], { ids: ['d1'] });
  await assert.rejects(t.dhvani_batch_control({ action: 'retry', dubId: 'd3' }), /no dub d3 in this batch/);
  await assert.rejects(t.dhvani_batch_control({ action: 'read_again', dubId: 'd1' }), /which line/);
  await t.dhvani_batch_control({ action: 'stop' });
  assert.ok(t.calls.some(([, route]) => route === '/batch/orders/o1/stop'));
  assert.equal((await tools({ '/batch': { batch } }, { client: 'Codex' }).dhvani_batch_status({ waitSeconds: 0 })).batchId, 'o2');
  await assert.rejects(tools({ '/batch': new Error('No route matches GET /api/batch.') }).dhvani_batch_status({ waitSeconds: 0 }), /update Dhvani/);
});
