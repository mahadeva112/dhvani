import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { elevenLabsRouter } from './elevenlabs.js';

/** The ElevenLabs routes on a port of their own; any request to ElevenLabs fails the test. */
const serve = async () => {
  const app = express();
  app.use('/api', elevenLabsRouter);
  app.use((err, req, res, next) => res.status(err.status || 500).json({ error: { code: err.code, message: err.message } }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const local = `http://127.0.0.1:${server.address().port}`;
  const fetchLocal = globalThis.fetch;
  globalThis.fetch = async (url) => assert.fail(`nothing goes to ElevenLabs: ${url}`);
  const post = (fields) => {
    const form = new FormData();
    for (const [name, value] of Object.entries(fields)) form.append(name, value);
    return fetchLocal(`${local}/api/elevenlabs/dub-translate`, { method: 'POST', headers: { 'x-elevenlabs-key': 'test-only' }, body: form });
  };
  const close = () => {
    globalThis.fetch = fetchLocal;
    server.close();
  };
  return { post, close };
};

test('a translation from an original the server no longer keeps is refused before ElevenLabs, so the page sends the file', async () => {
  const { post, close } = await serve();
  try {
    const reply = await post({ originalId: 'gone-original', fileName: 'talk.mp4', fileType: 'video/mp4', targetLanguage: 'Hindi' });
    assert.equal(reply.status, 404);
    assert.equal((await reply.json()).error.code, 'original_missing');
  } finally {
    close();
  }
});

test('a translation with neither a file nor an original is refused', async () => {
  const { post, close } = await serve();
  try {
    const reply = await post({ targetLanguage: 'Hindi' });
    assert.equal(reply.status, 400);
    assert.equal((await reply.json()).error.code, 'no_file');
  } finally {
    close();
  }
});
