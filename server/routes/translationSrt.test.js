import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { listenLocal } from '../../scripts/testPort.mjs';

const listen = async (server) => {
  await listenLocal(server);
  return `http://127.0.0.1:${server.address().port}`;
};

/** What the stand-in model was asked, and what it writes for each English sentence. */
const prompts = [];
const SAID = {
  'This is a man ¦ who has never seen ¦ the ocean.': 'এই মানুষটা ¦ কখনও সমুদ্র ¦ দেখেনি।',
  'He is here.': 'সে এখানে।',
};
const answer = (prompt) => {
  if (prompt.includes('{"falseStops":')) return { falseStops: [] };
  if (!prompt.includes('INPUT SENTENCES')) return { sentences: [], translations: [], terms: [] };
  const rows = JSON.parse(prompt.split('INPUT SENTENCES (JSON):')[1].split('Respond with ONLY')[0]);
  return { sentences: rows.map(({ id, english }) => ({ id, natural: SAID[english]?.replace(/ ¦/g, ''), split: SAID[english] })), terms: [] };
};
const model = http.createServer((req, res) => {
  let body = '';
  req.on('data', (chunk) => (body += chunk));
  req.on('end', () => {
    const prompt = JSON.parse(body).messages.at(-1).content;
    prompts.push(prompt);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(answer(prompt)) } }] }));
  });
});

// A config folder of its own, and the stand-in model as the gateway: set before the app's settings are read.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dhvani-srt-route-'));
process.env.DHVANI_CONFIG_DIR = dir;
process.env.LLM_GATEWAY_URL = `${await listen(model)}/v1`;
process.env.LLM_GATEWAY_KEY = 'test-only';
process.env.LLM_GATEWAY_PROTOCOL = 'openai';
const { default: express } = await import('express');
const { translationRouter } = await import('./translation.js');
const { learnedRouter } = await import('./learned.js');
const app = express();
app.use(express.json());
app.use('/api', translationRouter, learnedRouter);
app.use((err, req, res, next) => res.status(err.status || 500).json({ error: { message: err.message } }));
const server = http.createServer(app);
const local = await listen(server);
const post = async (url, body) => {
  const reply = await fetch(`${local}/api${url}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal(reply.status, 200, await reply.clone().text());
  return reply.json();
};

test.after(() => {
  server.close();
  model.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('an SRT is translated by whole sentences, with its times and its style tags as they were', async () => {
  const srt = [
    ['00:00:01,000 --> 00:00:02,000', '<i>This is a man</i>'],
    ['00:00:02,100 --> 00:00:03,500', '<i>who has never seen</i>'],
    ['00:00:03,600 --> 00:00:05,000', '<i>the ocean.</i>'],
    ['00:00:06,000 --> 00:00:07,000', '{\\an8}He is here.'],
  ].map((lines, i) => [i + 1, ...lines].join('\n')).join('\n\n');
  const out = await post('/translation/srt', { srt, targetLanguage: 'Bengali', sourceLanguage: 'English' });
  assert.equal(
    out.srt.trim(),
    srt
      .replace('This is a man', 'এই মানুষটা')
      .replace('who has never seen', 'কখনও সমুদ্র')
      .replace('the ocean.', 'দেখেনি।')
      .replace('He is here.', 'সে এখানে।')
  );
  assert.deepEqual(out.untranslatedCueIds, []);
  assert.equal(out.cueCount, 4);
  assert.ok(prompts.length && prompts.every((prompt) => !/<i>|an8|-->|00:00/.test(prompt)), 'no tag and no time reaches the model');
});

test('a sentence written past a false full stop teaches whole, never as two halves', async () => {
  const cue = (id, text, line, startTime) => ({ id, text, line, startTime, endTime: startTime + 1.5, speaker: 'A' });
  const cues = [
    cue('1', 'If you do not know.', 'নিজের মন কীভাবে', 0),
    cue('2', 'How to handle your own mind.', 'সামলাতে হয় না জানলে', 2),
    cue('3', 'You will suffer.', 'কষ্ট পাবে।', 4),
    cue('4', 'This is not a philosophy.', 'এটা কোনো দর্শন নয়।', 6),
    cue('5', 'It is a fact.', 'এটা সত্যি।', 8),
    cue('6', 'You can see it.', 'তুমি দেখতে পাবে।', 10),
  ];
  assert.deepEqual(await post('/translation/learned', { language: 'Bengali', cues, all: true, check: true }), { ready: 4, fresh: 4, corrected: 0 });
  // A script that never ends its lines says nothing about where the original's stops are wrong.
  const bare = cues.map((c) => ({ ...c, line: c.line.replace('।', '') }));
  assert.equal((await post('/translation/learned', { language: 'Bengali', cues: bare, all: true, check: true })).ready, 6);
});
