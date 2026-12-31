import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { syncRouter } from './sync.js';
import { clearClipCache } from '../lib/syncDub.js';
import { syncJoinPreset } from '../lib/joinPresets.js';
import { pcmToWav } from '../lib/wav.js';
import { listenLocal } from '../../scripts/testPort.mjs';

const RATE = 16000;
const LETTER = 0.08;
const long = (word) => word.replace(/[^a-z]/gi, '').length * LETTER;
const stop = (word) => (/[.,]$/.test(word) ? 0.3 : 0.06);

/** 16-bit PCM of `text` read at a steady pace, and when each word is said. */
const read = (text) => {
  const words = text.split(/\s+/).filter(Boolean);
  const pcm = Buffer.alloc(2 * Math.round((0.4 + words.reduce((sum, w) => sum + long(w) + stop(w), 0)) * RATE));
  const times = [];
  let at = 0.2;
  for (const word of words) {
    for (let i = Math.round(at * RATE); i < Math.round((at + long(word)) * RATE); i++) pcm.writeInt16LE(Math.round(9000 * Math.sin(i * 0.17)), 2 * i);
    times.push({ text: word, start: at, end: at + long(word) });
    at += long(word) + stop(word);
  }
  return { pcm, times };
};
/** Forced alignment as the provider gives it: each stretch of sound is the next word, and the silence between two is a word of its own, a space. */
const alignWav = (wav, text) => {
  const pcm = wav.subarray(44);
  const hop = RATE / 100;
  const regions = [];
  for (let i = 0; 2 * (i + hop) <= pcm.length; i += hop) {
    let peak = 0;
    for (let j = i; j < i + hop; j++) peak = Math.max(peak, Math.abs(pcm.readInt16LE(2 * j)));
    const last = regions.at(-1);
    if (peak > 300) {
      if (last && i - last.end <= 3 * hop) last.end = i + hop;
      else regions.push({ start: i, end: i + hop });
    }
  }
  return text.split(/\s+/).filter(Boolean).flatMap((word, n) => [
    ...(n > 0 ? [{ text: ' ', start: regions[n - 1].end / RATE, end: regions[n].start / RATE }] : []),
    { text: word, start: regions[n].start / RATE, end: regions[n].end / RATE },
  ]);
};

const cue = (id, startTime, endTime, textTarget) => ({ id, startTime, endTime, textTarget, textSource: `source ${id}`, words: [{ text: 'X', start: startTime, end: endTime }] });
/** A sentence the speaker stops inside, twice, over a dub that is much shorter. */
const segments = [cue(1, 1, 3, 'aaaaaa bbbbbb,'), cue(2, 3.7, 6, 'cccccc dddddd,'), cue(3, 6.8, 9, 'eeeeee ffffff.'), cue(4, 11, 12, 'gggggg.')];
const body = { segments, sourceDuration: 14, voiceId: 'voice', modelId: 'eleven_multilingual_v2', outputFormat: 'pcm_16000', language: 'Hindi', seed: 7 };

/** `align(wav, text)` stands in for forced alignment. */
const withServer = async (work, { align = alignWav } = {}) => {
  const app = express();
  app.use(express.json({ limit: '20mb' }));
  app.use('/api', syncRouter);
  app.use((err, _req, res, _next) => res.status(err.status || 500).json({ error: { code: err.code, message: err.message } }));
  const server = await listenLocal(app);
  const local = `http://127.0.0.1:${server.address().port}`;
  const fetchLocal = globalThis.fetch;
  const paid = { voiced: 0, aligned: 0 };
  globalThis.fetch = async (url, init) => {
    const to = String(url);
    if (to.includes('/forced-alignment')) {
      paid.aligned++;
      const file = init.body.get('file');
      return Response.json({ words: align(Buffer.from(await file.arrayBuffer()), String(init.body.get('text'))) });
    }
    if (to.includes('/text-to-speech/')) {
      paid.voiced++;
      return new Response(read(JSON.parse(init.body).text).pcm, { headers: { 'content-type': 'audio/pcm' } });
    }
    return Response.json({});
  };
  const post = async (path, sent) => {
    const res = await fetchLocal(`${local}/api${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-elevenlabs-key': 'test-only' }, body: JSON.stringify(sent) });
    return { status: res.status, body: await res.json() };
  };
  const put = (path, blob) => fetchLocal(`${local}/api${path}`, { method: 'PUT', headers: { 'content-type': 'audio/wav' }, body: blob });
  try {
    await work({ post, put, paid });
  } finally {
    globalThis.fetch = fetchLocal;
    await new Promise((resolve) => server.close(resolve));
  }
};

test('Best sync finds closer settings for a finished dub and spends nothing on it', async () => {
  clearClipCache();
  await withServer(async ({ post, paid }) => {
    const synced = await post('/sync', body);
    assert.equal(synced.status, 200, JSON.stringify(synced.body));
    const { report } = synced.body;
    assert.ok(report.syncRun);
    assert.ok(report.summary.drift.overHalf > 0);
    const spent = { ...paid };
    const tuned = await post('/sync/tune', { syncRun: report.syncRun, join: report.join });
    assert.equal(tuned.status, 200, JSON.stringify(tuned.body));
    assert.deepEqual(paid, spent, 'nothing voiced and nothing aligned');
    assert.equal(tuned.body.before.drift.cost, report.summary.drift.cost);
    assert.ok(tuned.body.after.cost < tuned.body.before.cost);
    assert.ok(tuned.body.needsVoice > 0, 'a line voiced as one has no takes of its parts');

    // Put in: the same takes placed anew, with voicing forbidden.
    const applied = await post('/sync', { ...body, join: tuned.body.join, voiceNothing: true });
    assert.equal(applied.status, 200, JSON.stringify(applied.body));
    assert.deepEqual(applied.body.report.summary.drift, tuned.body.after.drift);
    assert.deepEqual(paid, spent);
    // A line whose words changed has no take: refused before anything is paid for.
    const changed = await post('/sync', { ...body, segments: [...segments.slice(0, 3), cue(4, 11, 12, 'hhhhhh.')], voiceNothing: true });
    assert.deepEqual([changed.status, changed.body.error.code], [409, 'would_voice']);
    assert.deepEqual(paid, spent);

    const gone = await post('/sync/tune', { syncRun: 'another-server', join: report.join });
    assert.deepEqual([gone.status, gone.body.error.code], [409, 'sync_run_missing']);
  });
});

test('Another setting that cuts the pauses differently needs no word times of its own', async () => {
  clearClipCache();
  await withServer(async ({ post, paid }) => {
    // The voice stops 0.3 s after "bbbbbb," where the original doesn't: cut down to the setting's own length.
    const one = { ...body, segments: [cue(1, 1, 4, 'aaaaaa bbbbbb, cccccc dddddd.')], join: { ...syncJoinPreset('natural'), unmatchedPause: 0.15 } };
    const synced = await post('/sync', one);
    assert.equal(synced.status, 200, JSON.stringify(synced.body));
    assert.ok(synced.body.report.summary.pauseTrimmed > 0);
    const spent = { ...paid };
    const again = await post('/sync', { ...one, join: { ...one.join, unmatchedPause: 0.05 }, voiceNothing: true });
    assert.equal(again.status, 200, JSON.stringify(again.body));
    assert.equal(again.body.report.summary.drift.untimed, 0);
    assert.deepEqual(paid, spent, 'the times of the take as voiced are used');
  });
});

test('A dub read in one take can also have its long pauses kept: its lines are cut again from the read', async () => {
  clearClipCache();
  await withServer(async ({ post, put, paid }) => {
    const script = segments.map((segment) => segment.textTarget).join(' ');
    assert.equal((await put('/sync/dubs/dub-read-one', pcmToWav(read(script).pcm, { sampleRate: RATE }))).status, 200);
    const synced = await post('/sync', { ...body, dub: { dubId: 'dub-read-one', cues: segments.map(({ id, textTarget }) => ({ id, text: textTarget })) } });
    assert.equal(synced.status, 200, JSON.stringify(synced.body));
    const { report } = synced.body;
    assert.equal(report.summary.fromDub, report.summary.lines);
    const spent = { ...paid };
    const tuned = await post('/sync/tune', { syncRun: report.syncRun, join: report.join });
    assert.equal(tuned.status, 200, JSON.stringify(tuned.body));
    assert.deepEqual(paid, spent);
    assert.equal(tuned.body.needsVoice, 0);
    assert.equal(tuned.body.after.drift.untimed, 0);
    assert.ok(tuned.body.after.cost < tuned.body.before.cost);
    const applied = await post('/sync', { ...body, join: tuned.body.join, voiceNothing: true, dub: { dubId: 'dub-read-one', cues: segments.map(({ id, textTarget }) => ({ id, text: textTarget })) } });
    assert.equal(applied.status, 200, JSON.stringify(applied.body));
    assert.deepEqual(paid, spent, 'its lines are other lines now, timed by the read itself');
    assert.deepEqual(applied.body.report.summary.drift, tuned.body.after.drift);
  });
});

test('lines missing from a read that stopped early are voiced on their own, once, and Best sync still spends nothing', async () => {
  clearClipCache();
  const lines = [cue(1, 1, 2.2, 'aaaaaa bbbbbb.'), cue(2, 3.7, 5, 'cccccc dddddd eeeeee.'), cue(3, 6.8, 8, 'ffffff gggggg.'), cue(4, 9.5, 10.5, 'hhhhhh iiiiii.'), cue(5, 12, 13, 'jjjjjj kkkkkk.')];
  const script = lines.map((line) => line.textTarget).join(' ');
  // The first passage stops after "cccccc": two words of line 2 and all of lines 3 and 4 are not in it; the next begins at line 5.
  const lost = ['dddddd', 'eeeeee.', 'ffffff', 'gggggg.', 'hhhhhh', 'iiiiii.'];
  const heard = read(script.split(' ').filter((word) => !lost.includes(word)).join(' ').replace('cccccc', 'cccccc,'));
  // As measured: every word gets a time, those not said none, one after another in the silence, with a high loss.
  const align = (wav, text) => {
    if (!text.includes('dddddd eeeeee. ffffff')) return alignWav(wav, text).map((word) => ({ ...word, loss: 1 }));
    const said = alignWav(wav, text.split(' ').filter((word) => !lost.includes(word)).join(' ')).filter((word) => word.text.trim());
    const stopped = said.find((word) => word.text === 'cccccc').end + 0.1;
    return text.split(' ').map((word) => (lost.includes(word) ? { text: word, start: stopped, end: stopped + 0.001, loss: 9 } : { ...said.find((one) => one.text === word), loss: 1 }));
  };
  await withServer(async ({ post, put, paid }) => {
    const dubId = 'read-that-stopped-early';
    assert.equal((await put(`/sync/dubs/${dubId}`, pcmToWav(heard.pcm, { sampleRate: RATE }))).status, 200);
    const request = { ...body, segments: lines, dub: { dubId, cues: lines.map(({ id, textTarget }) => ({ id, text: textTarget })) } };
    const synced = await post('/sync', request);
    assert.equal(synced.status, 200, JSON.stringify(synced.body));
    const { report } = synced.body;
    assert.deepEqual(report.units.map((unit) => unit.cueIds), [[1], [2], [3], [4], [5]]);
    assert.deepEqual(report.units.map((unit) => unit.fromDub), [true, false, false, false, true]);
    assert.equal(report.summary.silent, 0);
    // Line 2 is whole again: three words, not the one the read had.
    assert.ok(report.units[1].speech > 3 * 6 * LETTER, `line 2 is ${report.units[1].speech} s`);
    assert.equal(paid.voiced, 3);

    const spent = { ...paid };
    const tuned = await post('/sync/tune', { syncRun: report.syncRun, join: report.join });
    assert.equal(tuned.status, 200, JSON.stringify(tuned.body));
    const again = await post('/sync', { ...request, voiceNothing: true });
    assert.equal(again.status, 200, JSON.stringify(again.body));
    assert.equal(again.body.report.summary.silent, 0);
    assert.equal(paid.voiced, spent.voiced, 'nothing is voiced twice');
  }, { align });
});

test('a line locked where the user moved it is measured there, and placed for real as it was measured', async () => {
  clearClipCache();
  await withServer(async ({ post, paid }) => {
    const synced = await post('/sync', body);
    const { report, bank } = synced.body;
    const line = bank.lines[0];
    const unit = report.units.find((one) => one.key === line.key);
    assert.ok(unit.cueIds.length > 1);
    const start = unit.placedStart + 0.2;
    const locked = { [line.key]: { hash: line.hash, cuts: line.cuts, crossfade: line.crossfade, start, end: start + unit.placedEnd - unit.placedStart + 0.2 } };
    const spent = { ...paid };
    // Measured before the lock, placed after it: another dub than the one measured, which is what went wrong.
    const early = await post('/sync/tune', { syncRun: report.syncRun, join: report.join, locked: {} });
    const mixed = await post('/sync', { ...body, join: early.body.join, voiceNothing: true, locked });
    assert.notDeepEqual(mixed.body.report.summary.drift, early.body.after.drift);
    // Measured with it, they are the same.
    const tuned = await post('/sync/tune', { syncRun: report.syncRun, join: report.join, locked });
    assert.equal(tuned.status, 200, JSON.stringify(tuned.body));
    const placed = await post('/sync', { ...body, join: tuned.body.join, voiceNothing: true, locked });
    assert.deepEqual(placed.body.report.summary.drift, tuned.body.after.drift);
    assert.equal(placed.body.report.locksMissed, undefined);
    // The locked line plays another take since: the sync is not the dub any more, so nothing is measured on it.
    const other = await post('/sync/tune', { syncRun: report.syncRun, join: report.join, locked: { [line.key]: { ...locked[line.key], hash: 'another-take' } } });
    assert.deepEqual([other.status, other.body.error.code], [409, 'sync_run_old']);
    assert.deepEqual(paid, spent);
  });
});
