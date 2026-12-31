import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { AI_MODELS, fetchModels, modelFile, modelState, removeModels, stopModels } from './aiModels.js';

const bytes = Buffer.alloc(300000, 7);
AI_MODELS.tried = { name: 'Tried', license: 'MIT', files: ['one.bin', 'two.bin'].map((name) => ({ name, from: `a/b/${name}`, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') })) };
const body = (data) => ({ ok: true, status: 200, body: (async function* () { for (let i = 0; i < data.length; i += 65536) yield data.subarray(i, i + 65536); })() });
const folder = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dhvani-models-'));

test('every model says where it comes from at one fixed version, its size and its checksum', () => {
  for (const { files, license } of Object.values(AI_MODELS)) {
    assert.ok(['MIT', 'Apache-2.0'].includes(license));
    for (const f of files) {
      assert.match(f.sha256, /^[0-9a-f]{64}$/);
      assert.ok(f.bytes > 0);
      if (!f.from.startsWith('a/b')) assert.match(f.from, /^[\w.-]+\/[\w.-]+\/resolve\/[0-9a-f]{40}\//);
    }
  }
});

test('a set is fetched once, whole, and then it is there', async () => {
  const dir = folder();
  const asked = [];
  assert.deepEqual([(await modelState('tried', dir)).ready, (await modelState('tried', dir)).have], [false, 0]);
  const get = async (url) => { asked.push(url); return body(bytes); };
  await Promise.all([fetchModels('tried', { dir, get }), fetchModels('tried', { dir, get })]);
  assert.deepEqual(asked, ['https://huggingface.co/a/b/one.bin', 'https://huggingface.co/a/b/two.bin']);
  const now = await modelState('tried', dir);
  assert.deepEqual([now.ready, now.have, now.going], [true, 600000, false]);
  assert.equal(await modelFile('tried', 'one.bin', dir), path.join(dir, 'one.bin'));
  await assert.rejects(modelFile('tried', '../settings.json', dir), /not on this computer/);
  await removeModels('tried', dir);
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('a file that is not what it should be is not kept, and can be asked for again', async () => {
  const dir = folder();
  const wrong = Buffer.from(bytes);
  wrong[5] = 8;
  await fetchModels('tried', { dir, get: async () => body(wrong) });
  const bad = await modelState('tried', dir);
  assert.equal(bad.ready, false);
  assert.match(bad.error, /could not be downloaded/);
  assert.deepEqual(fs.readdirSync(dir), []);
  // Too long, cut short, and no connection.
  for (const get of [async () => body(Buffer.concat([bytes, bytes])), async () => body(bytes.subarray(0, 1000)), async () => { throw new Error('offline'); }]) {
    await fetchModels('tried', { dir, get });
    assert.deepEqual(fs.readdirSync(dir), []);
  }
  await fetchModels('tried', { dir, get: async () => body(bytes) });
  assert.equal((await modelState('tried', dir)).ready, true);
});

test('stopping leaves nothing half done', async () => {
  const dir = folder();
  const slow = async (_url, { signal }) => ({ ok: true, status: 200, body: (async function* () { yield bytes.subarray(0, 65536); await new Promise((_, no) => signal.addEventListener('abort', () => no(signal.reason))); })() });
  void fetchModels('tried', { dir, get: slow });
  while (!(await modelState('tried', dir)).have) await new Promise((r) => setTimeout(r, 5));
  assert.equal((await modelState('tried', dir)).going, true);
  await stopModels('tried');
  const now = await modelState('tried', dir);
  assert.deepEqual([now.ready, now.going, now.error, fs.readdirSync(dir).length], [false, false, undefined, 0]);
  await assert.rejects(modelState('constructor', dir), /no such AI part/);
});

test('the half of a download left by an app that was closed is cleared away; one still coming is not', async () => {
  const dir = folder();
  const gone = path.join(dir, 'lama.onnx.999999999.part');
  const coming = path.join(dir, `lama.onnx.${process.ppid}.part`);
  fs.writeFileSync(gone, 'x');
  fs.writeFileSync(coming, 'x');
  await fetchModels('tried', { dir, get: async () => body(bytes) });
  assert.deepEqual([fs.existsSync(gone), fs.existsSync(coming)], [false, true]);
  fs.rmSync(dir, { recursive: true, force: true });
});
