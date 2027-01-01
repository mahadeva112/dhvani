import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { syncRouter, keepResult, keptResultCount, keepBank, bankFor, grownBank } from './sync.js';
import { pcmToWav } from '../lib/wav.js';
import { listenLocal } from '../../scripts/testPort.mjs';

const listen = async () => {
  const app = express();
  app.use(express.json());
  app.use('/api', syncRouter);
  app.use((err, req, res, next) => res.status(err.status || 500).json({ error: { code: err.code, message: err.message } }));
  const server = await listenLocal(app);
  const close = async () => {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  };
  return { local: `http://127.0.0.1:${server.address().port}`, close };
};

test('kept results over the byte budget drop the oldest, never ones kept in the last minute', async () => {
  const { local, close } = await listen();
  // Counted as 200 MB each without holding that much.
  const big = (text) => Object.defineProperty(Buffer.from(text), 'byteLength', { value: 200 * 1024 * 1024 });
  const get = (id) => fetch(`${local}/api/sync/audio/${id}`);
  try {
    const t = 1_000_000;
    const first = keepResult(big('first'), 'audio/wav', t);
    const second = keepResult(big('second'), 'audio/wav', t + 10_000);
    keepResult(Buffer.from('small'), 'audio/wav', t + 20_000);
    // 400 MB over a 256 MB budget, but all of it from one reply's minute.
    assert.equal(await (await get(first)).text(), 'first');
    const later = keepResult(big('later'), 'audio/wav', t + 120_000);
    assert.equal((await get(second)).status, 404, 'the oldest goes once it is past the minute');
    assert.equal(await (await get(later)).text(), 'later');
  } finally {
    await close();
  }
});

test('banks over the byte budget never push out one used in the last half hour', () => {
  // Counted as 500 MB each without holding that much.
  const big = () => ({ sampleRate: 48000, float: true, samples: Object.defineProperty(new Float32Array(4), 'byteLength', { value: 500 * 1024 * 1024 }) });
  const now = Date.now();
  keepBank('bank-test-stale', big(), now - 60 * 60 * 1000);
  keepBank('bank-test-dub', big(), now - 5 * 60 * 1000);
  // The clips of the original, sent for the same render as the dub's bank: the stale one goes, the dub's stays.
  keepBank('original-test-clips', big(), now);
  assert.equal(bankFor('bank-test-stale'), null);
  assert.ok(bankFor('bank-test-dub'), 'the long dub\'s bank in use is kept');
  assert.ok(bankFor('original-test-clips'));
  // Sending the dub's bank again does not push out the clips of the original either.
  keepBank('bank-test-dub', big(), now);
  assert.ok(bankFor('original-test-clips'));
});

test('edit renders sent together all finish, one at a time, and a failed one does not stop the rest', async () => {
  const { local, close } = await listen();
  const sampleRate = 8000;
  const samples = Buffer.alloc(sampleRate * 2 * 2);
  for (let i = 0; i < samples.length / 2; i++) samples.writeInt16LE(Math.round(8000 * Math.sin(i / 10)), i * 2);
  try {
    const uploaded = await fetch(`${local}/api/sync/edit/banks/render-queue-bank`, { method: 'PUT', headers: { 'content-type': 'audio/wav' }, body: pcmToWav(samples, { sampleRate }) });
    assert.equal(uploaded.status, 200);
    const lines = [{ bankStart: 0, length: sampleRate }, { bankStart: sampleRate, length: sampleRate }];
    const render = (bankId, rate = 1) => fetch(`${local}/api/sync/edit/render`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        bankId, sampleRate, lines, sourceDuration: 3,
        parts: [{ line: 0, from: 0, to: sampleRate, startSample: 0 }, { line: 1, from: 0, to: sampleRate, startSample: sampleRate, rate }],
      }),
    });
    const replies = await Promise.all([render('render-queue-bank'), render('missing-bank-id'), render('render-queue-bank', 1.1), render('render-queue-bank', 0.9)]);
    assert.deepEqual(replies.map(reply => reply.status), [200, 404, 200, 200]);
    assert.equal((await replies[1].json()).error.code, 'edit_bank_missing');
    // Only the newest render's audio is kept: the app aborts the older ones and never fetches them.
    const fetched = [];
    for (const reply of [replies[0], replies[2], replies[3]]) {
      const { audioId } = await reply.json();
      fetched.push(await fetch(`${local}/api/sync/audio/${audioId}`));
    }
    assert.deepEqual(fetched.map(audio => audio.status), [404, 404, 200]);
    assert.ok((await fetched[2].arrayBuffer()).byteLength > 44);
  } finally {
    await close();
  }
});

test('an edit render the app aborted keeps no audio on the server', async () => {
  const { local, close } = await listen();
  const sampleRate = 8000;
  const samples = Buffer.alloc(sampleRate * 2 * 2, 1);
  try {
    await fetch(`${local}/api/sync/edit/banks/aborted-render-bank`, { method: 'PUT', headers: { 'content-type': 'audio/wav' }, body: pcmToWav(samples, { sampleRate }) });
    const render = (signal) => fetch(`${local}/api/sync/edit/render`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        bankId: 'aborted-render-bank', sampleRate, lines: [{ bankStart: 0, length: sampleRate * 2 }], sourceDuration: 2,
        parts: [{ line: 0, from: 0, to: sampleRate * 2, startSample: 0, rate: 1.2 }],
      }),
      signal,
    });
    const before = keptResultCount();
    const controller = new AbortController();
    const aborted = render(controller.signal).catch(() => null);
    controller.abort();
    await aborted;
    // The next render waits behind the aborted one, so by its reply that one has finished or been skipped.
    const { audioId } = await (await render()).json();
    assert.equal((await fetch(`${local}/api/sync/audio/${audioId}`)).status, 200);
    assert.equal(keptResultCount(), before, 'nothing is left behind once the newest render is fetched');
  } finally {
    await close();
  }
});

test('a clip from a track renders as its track, with a stem of its own', async () => {
  const { local, close } = await listen();
  const sampleRate = 8000;
  const tone = (amp) => {
    const out = Buffer.alloc(sampleRate * 2);
    for (let i = 0; i < sampleRate; i++) out.writeInt16LE(Math.round(amp * Math.sin(i / 10)), i * 2);
    return out;
  };
  const put = (id, samples) => fetch(`${local}/api/sync/edit/banks/${id}`, { method: 'PUT', headers: { 'content-type': 'audio/wav' }, body: pcmToWav(samples, { sampleRate }) });
  try {
    assert.equal((await put('track-test-dub', tone(6000))).status, 200);
    assert.equal((await put('original-track-test-clips', tone(3000))).status, 200);
    const reply = await fetch(`${local}/api/sync/edit/render`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        bankId: 'track-test-dub',
        sampleRate,
        lines: [{ bankStart: 0, length: sampleRate, speaker: 'Narrator' }],
        original: { bankId: 'original-track-test-clips', lines: [{ bankStart: 0, length: sampleRate, speaker: 'Music' }] },
        parts: [{ line: 0, from: 0, to: sampleRate, startSample: 0 }, { line: 1, from: 0, to: sampleRate, startSample: sampleRate / 2 }],
        sourceDuration: 2,
        multiSpeaker: true,
        peak: 'float',
      }),
    });
    assert.equal(reply.status, 200);
    const { stems } = await reply.json();
    assert.deepEqual(stems.map((stem) => stem.speaker).sort(), ['Music', 'Narrator']);
  } finally {
    await close();
  }
});

test('a render replaced halfway makes way for the newest at once', async () => {
  const { local, close } = await listen();
  const sampleRate = 8000;
  const count = 60;
  const samples = Buffer.alloc(sampleRate * 2 * count, 1);
  try {
    await fetch(`${local}/api/sync/edit/banks/replaced-render-bank`, { method: 'PUT', headers: { 'content-type': 'audio/wav' }, body: pcmToWav(samples, { sampleRate }) });
    const lines = Array.from({ length: count }, (_, i) => ({ bankStart: i * sampleRate, length: sampleRate }));
    const render = (parts, signal) => fetch(`${local}/api/sync/edit/render`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ bankId: 'replaced-render-bank', sampleRate, lines, sourceDuration: count, parts }),
      signal,
    });
    const all = lines.map((_, line) => ({ line, from: 0, to: sampleRate, startSample: line * sampleRate, rate: 1.1 }));
    const timed = async (run) => { const from = performance.now(); await run(); return performance.now() - from; };
    const whole = await timed(async () => assert.equal((await render(all.map((p) => ({ ...p, rate: 1.2 })))).status, 200));
    const controller = new AbortController();
    const replaced = render(all, controller.signal).catch(() => null);
    await new Promise((done) => setTimeout(done, Math.min(40, whole / 10)));
    controller.abort();
    // Nothing to stretch in the newest: all it can wait for is the one it replaced.
    const newest = await timed(async () => assert.equal((await render(all.slice(0, 1).map((p) => ({ ...p, rate: 1 })))).status, 200));
    await replaced;
    assert.ok(newest < whole * 0.6, `the newest took ${Math.round(newest)} ms, a whole render ${Math.round(whole)} ms`);
  } finally {
    await close();
  }
});

test('a bank grows where it is for its next takes, and two retakes of one bank never write over each other', () => {
  const samples = Float32Array.from({ length: 50 }, (_, i) => i);
  const entry = { sampleRate: 100, float: true, samples, room: null };
  const first = grownBank(entry, Float32Array.of(1, 2, 3));
  assert.deepEqual([...first.samples], [...samples, 1, 2, 3]);
  assert.deepEqual([first.sampleRate, first.float], [100, true]);
  const second = grownBank(first, Float32Array.of(4, 5));
  assert.equal(second.samples.buffer, first.samples.buffer, 'the bank itself is not copied again');
  assert.deepEqual([...second.samples], [...samples, 1, 2, 3, 4, 5]);
  assert.equal(first.samples.length, 53, 'the bank before it is as it was');
  // The same bank retaken twice at once: the later one goes to memory of its own.
  const other = grownBank(first, Float32Array.of(8, 9));
  assert.notEqual(other.samples.buffer, second.samples.buffer);
  assert.deepEqual([...other.samples.slice(53)], [8, 9]);
  assert.deepEqual([...second.samples.slice(53)], [4, 5]);
  // Out of room: everything moves, and there is room again.
  const big = grownBank(second, new Float32Array(120 * 100).fill(7));
  assert.equal(big.samples.length, 55 + 12000);
  assert.deepEqual([...big.samples.slice(0, 56)], [...second.samples, 7]);
  assert.equal(grownBank(big, Float32Array.of(1)).samples.buffer, big.samples.buffer);
});
