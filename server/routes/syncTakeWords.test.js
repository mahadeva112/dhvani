import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { syncRouter } from './sync.js';
import { pcmToWav } from '../lib/wav.js';

const RATE = 8000;

/** 16-bit PCM: "one" from 0.3 to 0.6 s and "two" from 1.2 to 1.5 s, silence around and between. */
const voicePcm = () => {
  const pcm = Buffer.alloc(2 * Math.round(1.8 * RATE));
  for (const [from, to] of [[0.3, 0.6], [1.2, 1.5]]) {
    for (let i = Math.round(from * RATE); i < Math.round(to * RATE); i++) pcm.writeInt16LE(Math.round(9000 * Math.sin(i * 0.3)), 2 * i);
  }
  return pcm;
};

test('a retake comes back with its words and where to cut between them, from the voice timing, with no alignment asked for', async () => {
  const app = express();
  app.use(express.json({ limit: '32mb' }));
  app.use('/api', syncRouter);
  app.use((err, req, res, next) => res.status(err.status || 500).json({ error: { code: err.code, message: err.message } }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const local = `http://127.0.0.1:${server.address().port}`;
  const fetchLocal = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async (url) => {
    const path = String(url);
    asked.push(path.replace(/\?.*$/, ''));
    if (path.includes('/forced-alignment')) throw new Error('no alignment should be asked for');
    if (path.includes('/settings')) return Response.json({ stability: 0.5, similarity_boost: 0.75, style: 0, use_speaker_boost: true, speed: 1 });
    assert.ok(path.includes('/with-timestamps'), `asked ${path}`);
    // Its timing is a little off, as the voice's is.
    const chars = [...'one two.'];
    const starts = [0.33, 0.43, 0.53, 0.6, 1.25, 1.33, 1.42, 1.48];
    return Response.json({
      audio_base64: voicePcm().toString('base64'),
      alignment: { characters: chars, character_start_times_seconds: starts, character_end_times_seconds: starts.map((t) => t + 0.08) },
    });
  };
  try {
    const bank = pcmToWav(voicePcm(), { sampleRate: RATE });
    assert.equal((await fetchLocal(`${local}/api/sync/edit/banks/words-test-bank`, { method: 'PUT', headers: { 'content-type': 'audio/wav' }, body: bank })).status, 200);
    const res = await fetchLocal(`${local}/api/sync/takes`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-elevenlabs-key': 'test-only' },
      body: JSON.stringify({
        bankId: 'words-test-bank',
        line: { bankStart: 0, length: Math.round(1.8 * RATE), gain: 1, text: 'one two.', speaker: 'A', readCount: 1 },
        seeds: [7],
        voiceId: 'voice-for-words-test',
        modelId: 'eleven_v4',
        outputFormat: `pcm_${RATE}`,
        join: {},
      }),
    });
    const body = await res.json();
    assert.equal(res.status, 200, JSON.stringify(body));
    const [take] = body.takes;
    assert.equal(take.words.length, 2);
    assert.equal(take.gaps.length, 1);
    // Seconds into the take as it is in the bank, trimmed to a little before its first sound.
    const first = take.lead;
    assert.ok(Math.abs(take.words[0][0] - first) < 1e-3, `"one" starts on its sound, ${take.words[0][0]} s`);
    assert.ok(take.gaps[0] > take.words[0][1] && take.gaps[0] < take.words[1][0], `cut at ${take.gaps[0]} s, between ${take.words[0][1]} and ${take.words[1][0]}`);
    assert.ok(Math.abs(take.words[1][0] - take.words[0][0] - 0.9) < 0.01, 'the second word starts 0.9 s after the first, as it is said');
    assert.ok(!asked.some((path) => path.includes('forced-alignment')));
  } finally {
    globalThis.fetch = fetchLocal;
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});

/** 16-bit PCM of a continuous read: "zero" 0.2–0.5 s, "one" 0.9–1.2, "two" 1.8–2.1, "three" 2.6–2.9, silence between. */
const readPcm = () => {
  const pcm = Buffer.alloc(2 * Math.round(3.2 * RATE));
  for (const [from, to] of [[0.2, 0.5], [0.9, 1.2], [1.8, 2.1], [2.6, 2.9]]) {
    for (let i = Math.round(from * RATE); i < Math.round(to * RATE); i++) pcm.writeInt16LE(Math.round(9000 * Math.sin(i * 0.3)), 2 * i);
  }
  return pcm;
};

test('a continuous retake reads the lines either side with the line, and keeps only the line, words and all', async () => {
  const app = express();
  app.use(express.json({ limit: '32mb' }));
  app.use('/api', syncRouter);
  app.use((err, req, res, next) => res.status(err.status || 500).json({ error: { code: err.code, message: err.message } }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const local = `http://127.0.0.1:${server.address().port}`;
  const fetchLocal = globalThis.fetch;
  const sent = [];
  globalThis.fetch = async (url, init) => {
    const path = String(url);
    if (path.includes('/forced-alignment')) throw new Error('no alignment should be asked for');
    if (path.includes('/settings')) return Response.json({ stability: 0.5, similarity_boost: 0.75, style: 0, use_speaker_boost: true, speed: 1 });
    sent.push(JSON.parse(init.body));
    // The voice's timing, a little off: "zero. one two three."
    const chars = [...'zero. one two three.'];
    const at = { 0: 0.22, 6: 0.93, 10: 1.78, 14: 2.62 };
    const starts = [];
    let word = 0;
    chars.forEach((ch, i) => {
      if (at[i] !== undefined) word = at[i];
      starts.push(word + (i - (Object.keys(at).map(Number).filter((k) => k <= i).pop() ?? 0)) * 0.06);
    });
    return Response.json({
      audio_base64: readPcm().toString('base64'),
      alignment: { characters: chars, character_start_times_seconds: starts, character_end_times_seconds: starts.map((t) => t + 0.06) },
    });
  };
  try {
    const bank = pcmToWav(voicePcm(), { sampleRate: RATE });
    assert.equal((await fetchLocal(`${local}/api/sync/edit/banks/continuous-test-bank`, { method: 'PUT', headers: { 'content-type': 'audio/wav' }, body: bank })).status, 200);
    const res = await fetchLocal(`${local}/api/sync/takes`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-elevenlabs-key': 'test-only' },
      body: JSON.stringify({
        bankId: 'continuous-test-bank',
        line: { bankStart: 0, length: Math.round(1.8 * RATE), gain: 1, text: 'one two', speaker: 'A', previousText: 'zero.', nextText: 'three.', readCount: 3 },
        continuous: { before: 'zero.', after: 'three.' },
        seeds: [7],
        voiceId: 'voice-for-continuous-test',
        modelId: 'eleven_multilingual_v2',
        outputFormat: `pcm_${RATE}`,
        join: {},
      }),
    });
    const body = await res.json();
    assert.equal(res.status, 200, JSON.stringify(body));
    assert.equal(sent.length, 1);
    assert.equal(sent[0].text, 'zero. one two three.', 'the three lines are read in one go');
    assert.equal(sent[0].previous_text, undefined, 'the read is its own context');
    assert.equal(sent[0].next_text, undefined);
    const [take] = body.takes;
    // Only "one" (0.9–1.2) and "two" (1.8–2.1): about 1.2 s of speech, not the 2.7 s of the read.
    assert.ok(Math.abs(take.speech - 1.2) < 0.03, `the line alone is kept: ${take.speech} s of speech`);
    assert.equal(take.words.length, 2, 'the line has its own two words');
    assert.ok(Math.abs(take.words[0][0] - take.lead) < 1e-3, '"one" starts on its sound');
    assert.ok(Math.abs(take.words[1][0] - take.words[0][0] - 0.9) < 0.01, 'the second word starts 0.9 s after the first, as it was read');
  } finally {
    globalThis.fetch = fetchLocal;
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});

/** 16-bit PCM with a tone of its own level in each stretch (`[from, to, level]`, seconds), silence around them. */
const tones = (seconds, stretches) => {
  const pcm = Buffer.alloc(2 * Math.round(seconds * RATE));
  for (const [from, to, level] of stretches) {
    for (let i = Math.round(from * RATE); i < Math.round(to * RATE); i++) pcm.writeInt16LE(Math.round(level * Math.sin(i * 0.3)), 2 * i);
  }
  return pcm;
};

test('a retake of some words says where they are in the take, and every other sample and the line gain stay', async () => {
  const app = express();
  app.use(express.json({ limit: '32mb' }));
  app.use('/api', syncRouter);
  app.use((err, req, res, next) => res.status(err.status || 500).json({ error: { code: err.code, message: err.message } }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const local = `http://127.0.0.1:${server.address().port}`;
  const fetchLocal = globalThis.fetch;
  // The line: "one" 0.1–0.4 s, "two" 0.8–1.1, "three" 1.5–1.8. "two" is read again louder, and longer.
  const words = [[0.1, 0.4], [0.8, 1.1], [1.5, 1.8]];
  const lineSeconds = 1.9;
  globalThis.fetch = async (url) => {
    const path = String(url);
    if (path.includes('/forced-alignment')) {
      return Response.json({ characters: [], words: ['one', 'two', 'three'].map((text, i) => ({ text, start: words[i][0], end: words[i][1], loss: 0 })), loss: 0 });
    }
    if (path.includes('/settings')) return Response.json({ stability: 0.5, similarity_boost: 0.75, style: 0, use_speaker_boost: true, speed: 1 });
    return Response.json({
      audio_base64: tones(1, [[0.2, 0.8, 16000]]).toString('base64'),
      alignment: { characters: ['t', 'w', 'o'], character_start_times_seconds: [0.2, 0.4, 0.6], character_end_times_seconds: [0.4, 0.6, 0.8] },
    });
  };
  try {
    const old = tones(lineSeconds, words.map(([from, to]) => [from, to, 8000]));
    const put = await fetchLocal(`${local}/api/sync/edit/banks/part-test-bank`, { method: 'PUT', headers: { 'content-type': 'audio/wav' }, body: pcmToWav(old, { sampleRate: RATE }) });
    assert.equal(put.status, 200);
    const res = await fetchLocal(`${local}/api/sync/takes`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-elevenlabs-key': 'test-only' },
      body: JSON.stringify({
        bankId: 'part-test-bank',
        line: { bankStart: 0, length: Math.round(lineSeconds * RATE), gain: 0.8, text: 'one two three', speaker: 'A', readCount: 1, words },
        phrase: { before: 'one', words: 'two', after: 'three' },
        seeds: [7],
        matchLoudness: true,
        voiceId: 'voice-for-part-test',
        modelId: 'eleven_v4',
        outputFormat: `pcm_${RATE}`,
        join: {},
      }),
    });
    const body = await res.json();
    assert.equal(res.status, 200, JSON.stringify(body));
    const [take] = body.takes;
    assert.equal(take.gain, 0.8, 'the words not voiced again play at the level they had');
    const { from, to, newFrom, newTo } = take.splice;
    assert.ok(from > 0.4 && from <= 0.8 && to >= 1.1 && to < 1.5, `"two" alone: ${from} to ${to}`);
    const wav = Buffer.from(await (await fetchLocal(`${local}/api/sync/audio/${body.audioId}`)).arrayBuffer());
    const samples = wav.subarray(44);
    const at = (t) => Math.round(t * RATE);
    // Before it and after it: the old line's samples, one for one.
    const head = Math.min(at(from), at(newFrom));
    assert.ok(samples.subarray(2 * (at(newFrom) - head), 2 * at(newFrom)).equals(old.subarray(2 * (at(from) - head), 2 * at(from))), 'the words before are untouched');
    const tail = Math.min(at(lineSeconds) - at(to), take.length - at(newTo));
    assert.ok(at(to) + tail >= at(1.8), "three is whole");
    assert.ok(samples.subarray(2 * at(newTo), 2 * (at(newTo) + tail)).equals(old.subarray(2 * at(to), 2 * (at(to) + tail))), 'the words after are untouched');
    assert.equal(take.words.length, 3);
    assert.ok(take.words[1][0] >= newFrom && take.words[1][1] <= newTo, 'the new words are inside the stretch');
  } finally {
    globalThis.fetch = fetchLocal;
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});
