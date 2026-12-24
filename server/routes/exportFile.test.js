import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { videoExportRouter } from './videoExport.js';

const listen = async () => {
  const app = express();
  app.use(express.json());
  app.use('/api', videoExportRouter);
  app.use((err, req, res, next) => res.status(err.status || 500).json({ error: { code: err.code, message: err.message } }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const put = (query, body, headers = {}) => fetch(`http://127.0.0.1:${server.address().port}/api/export/file?${new URLSearchParams(query)}`, { method: 'PUT', body, headers });
  return { put, close: () => (server.closeAllConnections(), new Promise((resolve) => server.close(resolve))) };
};
const folder = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dhvani-export-'));

test('a file goes into the folder as it is, and one already there is never replaced', async () => {
  const { put, close } = await listen();
  const dir = path.join(folder(), 'new', 'Priya');
  try {
    const first = await (await put({ folder: dir, name: 'Priya - Hindi.srt' }, 'one')).json();
    assert.equal(first.path, path.join(dir, 'Priya - Hindi.srt'));
    assert.equal(first.bytes, 3);
    const second = await (await put({ folder: dir, name: 'Priya - Hindi.srt' }, 'second')).json();
    assert.equal(path.basename(second.path), 'Priya - Hindi 2.srt');
    assert.equal(fs.readFileSync(first.path, 'utf8'), 'one');
    assert.equal(fs.readFileSync(second.path, 'utf8'), 'second');
    // Nothing half written is left beside them.
    assert.deepEqual(fs.readdirSync(dir).sort(), ['Priya - Hindi 2.srt', 'Priya - Hindi.srt']);
  } finally {
    await close();
  }
});

test('two exports at once of the same name both arrive whole', async () => {
  const { put, close } = await listen();
  const dir = folder();
  try {
    const made = await Promise.all(['a', 'bb', 'ccc'].map((text) => put({ folder: dir, name: 'talk.wav' }, text).then((r) => r.json())));
    assert.equal(new Set(made.map((m) => m.path)).size, 3);
    assert.deepEqual(made.map((m) => fs.readFileSync(m.path, 'utf8')), ['a', 'bb', 'ccc']);
  } finally {
    await close();
  }
});

test('only what an export saves, only inside the folder, only from this app', async () => {
  const { put, close } = await listen();
  const dir = folder();
  try {
    assert.equal((await put({ folder: dir, name: 'run.exe' }, 'x')).status, 400);
    assert.equal((await put({ folder: 'Videos', name: 'talk.srt' }, 'x')).status, 400);
    assert.equal((await put({ folder: dir, name: 'talk.srt' }, 'x', { 'sec-fetch-site': 'cross-site' })).status, 403);
    const out = await (await put({ folder: dir, name: '../../evil.srt' }, 'x')).json();
    assert.equal(path.dirname(out.path), dir);
  } finally {
    await close();
  }
});
