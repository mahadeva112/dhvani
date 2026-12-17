import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  languageTag,
  speakersOf,
  estimateCredits,
  estimateMinutes,
  freeFolder,
  checkVoices,
  syncSegments,
  syncedCues,
  readNdjson,
  planDub,
  planSettled,
  getPlan,
  startDub,
  jobStatus,
  importData,
  claimImport,
  cancelDub,
  jobFile,
  _reset,
} from './agentDub.js';

const cues = [
  { id: '1', startTime: 0, endTime: 4, speaker: 'Speaker 1', text: 'Hello there, welcome.', words: [{ start: 0, end: 0.5, text: 'Hello', type: 'word' }] },
  { id: '2', startTime: 4.5, endTime: 6, speaker: 'Speaker 2', text: 'Thank you.' },
  { id: '3', startTime: 6.5, endTime: 12, speaker: 'Speaker 1', text: 'Let us begin.' },
];

test('small helpers', () => {
  assert.equal(languageTag('Hindi'), 'hi');
  assert.equal(languageTag('Klingon'), 'kli');
  const speakers = speakersOf(cues);
  assert.deepEqual(speakers.map((s) => [s.name, s.seconds, s.lines]), [['Speaker 1', 10, 2], ['Speaker 2', 2, 1]]);
  assert.equal(estimateCredits(cues) % 100, 0);
  assert.ok(estimateCredits(cues) >= 100);
  const [lo, hi] = estimateMinutes(760);
  assert.ok(lo >= 2 && hi > lo);
  const taken = new Set([path.join('x', 'a'), path.join('x', 'a-2')]);
  assert.equal(freeFolder('x', 'a', (p) => taken.has(p)), path.join('x', 'a-3'));
  assert.deepEqual(checkVoices(speakers, { 'Speaker 1': 'v1', Ghost: 'v9' }), { missing: ['Speaker 2'], unknown: ['Ghost'] });
});

test('syncSegments and syncedCues follow the app', () => {
  const translated = cues.map((c) => ({ ...c, translatedText: `T${c.id} ${'x'.repeat(Number(c.id) * 3)}` }));
  const segs = syncSegments(translated);
  assert.equal(segs[0].textTarget, translated[0].translatedText);
  assert.deepEqual(segs[0].words, [{ start: 0, end: 0.5, text: 'Hello' }]);
  assert.equal(segs[1].words, undefined);
  const report = { units: [{ index: 0, cueIds: ['1', '2'], placedStart: 0, placedEnd: 6 }, { index: 1, cueIds: ['3'], placedStart: 7, placedEnd: 11 }, { index: 2, cueIds: ['9'], placedStart: null, placedEnd: null }] };
  const out = syncedCues(translated, report);
  assert.equal(out.length, 3);
  assert.equal(out[0].startTime, 0);
  assert.ok(Math.abs(out[1].endTime - 6) < 1e-9);
  assert.equal(out[2].startTime, 7);
});

test('readNdjson returns the last event and throws a streamed error', async () => {
  const seen = [];
  const last = await readNdjson([Buffer.from('{"type":"progress","n":1}\n{"ty'), Buffer.from('pe":"result","ok":true}\n')], (e) => seen.push(e.type));
  assert.deepEqual(seen, ['progress', 'result']);
  assert.equal(last.ok, true);
  await assert.rejects(readNdjson([Buffer.from('{"type":"error","message":"nope","code":"x"}')]), /nope/);
});

const fakeApi = ({ refuseWav = false, failSync = null, slowSync = null } = {}) => {
  const calls = [];
  return {
    calls,
    stream: async (route, options, onEvent) => {
      calls.push(route);
      if (route === '/pipeline/subtitles') return { type: 'result', cues, detectedLanguage: 'English', originalSrt: 'SRT' };
      if (route === '/pipeline/retranslate') {
        calls.push(`sized:${options.json.voiceRate}:${Object.keys(options.json.speakerRates || {}).join('|')}`);
        onEvent?.({ type: 'progress', batch: 1, batchCount: 2 });
        return { type: 'result', cues: options.json.cues.map((c) => ({ ...c, translatedText: `हिंदी ${c.id}` })), translatedSrt: 'TSRT' };
      }
      if (route === '/translation/align') {
        calls.push(`align:${options.json.pastedScript}`);
        onEvent?.({ type: 'progress', done: 1, total: 2 });
        return { type: 'result', alignedCues: options.json.segments.map((c) => ({ id: c.id, targetText: `लिखा ${c.id}`, fit: 'full' })) };
      }
      throw new Error(`unexpected ${route}`);
    },
    json: async (route, options) => {
      calls.push(route);
      if (route === '/sync/voice-rate') {
        calls.push(`rate:${options.json.voiceId}:${options.json.language}`);
        return { characters: 140, speech: 10, length: 10.4 };
      }
      if (route === '/elevenlabs/user') return { isValid: true, user: { subscription: { character_limit: 100000, character_count: 1000 } } };
      if (route === '/sync') {
        if (slowSync) await slowSync;
        if (failSync) throw failSync;
        if (refuseWav && options.json.outputFormat === 'pcm_48000') throw Object.assign(new Error('plan'), { code: 'output_format_not_allowed' });
        calls.push(`join:${Boolean(options.json.join)}`, `refit:${Object.keys(options.json.refit?.candidates || {}).join('|')}`);
        calls.push(`format:${options.json.outputFormat}`, `multi:${Boolean(options.json.multiSpeaker)}`, `cast:${Object.keys(options.json.cast || {}).join('|')}`);
        return {
          audioId: 'mix',
          contentType: 'audio/wav',
          stems: [{ speaker: 'Speaker 1', audioId: 's1', contentType: 'audio/wav' }],
          report: { summary: { lines: 2, inSync: 2, exceeded: 0 }, units: [{ index: 0, cueIds: ['1', '2'], placedStart: 0, placedEnd: 6 }, { index: 1, cueIds: ['3'], placedStart: 6.5, placedEnd: 11 }] },
          bank: { audioId: 'bank', sampleRate: 48000, lines: [] },
        };
      }
      if (route.startsWith('/sync/jobs/')) return { phase: 'voicing', unitsVoiced: 1, unitsToVoice: 2, step: 2 };
      if (route.startsWith('/pipeline/retranslate/')) return { stopped: true };
      throw new Error(`unexpected ${route}`);
    },
    buffer: async (route) => {
      calls.push(route);
      return { buffer: Buffer.from(`audio:${route}`), contentType: refuseWav ? 'audio/mpeg' : 'audio/wav' };
    },
  };
};

const readyPlan = async (args, ctx) => {
  const started = await planDub(args, ctx);
  assert.equal(started.state, 'transcribing');
  await planSettled(started.planId);
  return getPlan(started.planId);
};

const tmpSource = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dhvani-agent-test-'));
  const file = path.join(dir, 'talk.wav');
  fs.writeFileSync(file, 'not really audio');
  return { dir, file };
};

const waitFor = async (check, ms = 3000) => {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error('timed out');
};

test('plan → start → done writes the files and keeps the import data', async () => {
  _reset();
  const { dir, file } = tmpSource();
  const api = fakeApi();
  const plan = await readyPlan({ filePath: file, targetLanguage: 'Hindi' }, { api });
  assert.equal(plan.lines, 3);
  assert.equal(plan.speakers.length, 2);
  assert.equal(plan.estimate.enough, true);
  assert.equal(plan.outputFolder, path.join(dir, 'DHVANI', 'talk-hi'));

  assert.throws(() => startDub({ planId: plan.planId, voices: { 'Speaker 1': 'v1' } }, { api }), /Missing: Speaker 2/);
  const started = startDub({ planId: plan.planId, voices: { 'Speaker 1': 'v1', 'Speaker 2': 'v2' }, client: 'Codex' }, { api, defaults: { modelId: 'eleven_v4' } });
  assert.equal(started.state, 'running');
  assert.equal(started.client, 'Codex');
  await waitFor(() => jobStatus(started.jobId).state !== 'running');
  const done = jobStatus(started.jobId);
  assert.equal(done.state, 'done', done.error);
  assert.equal(done.percent, 100);
  assert.ok(api.calls.includes('format:pcm_48000'));
  assert.ok(api.calls.includes('multi:true'));
  assert.ok(api.calls.includes('cast:Speaker 1|Speaker 2'));
  // As the app: each voice's pace read once, the translation sized for it, the join fitted and refit offered.
  assert.equal(api.calls.filter((c) => c.startsWith('rate:')).length, 2);
  assert.ok(api.calls.some((c) => /^sized:\d/.test(c) && c.endsWith(':Speaker 1|Speaker 2')));
  assert.ok(api.calls.includes('join:true'));
  assert.ok(api.calls.includes('refit:short|natural|long|vlong'));
  assert.equal(fs.readFileSync(done.files.audio, 'utf8'), 'audio:/sync/audio/mix');
  assert.match(done.files.audio, /talk\.hi\.wav$/);
  const srt = fs.readFileSync(done.files.subtitles, 'utf8');
  assert.match(srt, /हिंदी 1/);
  assert.equal(done.files.video, undefined);

  const data = importData(started.jobId);
  assert.equal(data.cues[0].translatedText, 'हिंदी 1');
  assert.equal(data.sync.bank.outputFormat, 'pcm_48000');
  assert.equal(data.voices['Speaker 2'], 'v2');
  assert.equal(fs.readFileSync(jobFile(started.jobId, 'bank').file, 'utf8'), 'audio:/sync/audio/bank');
  assert.equal(fs.readFileSync(jobFile(started.jobId, 'stem-0').file, 'utf8'), 'audio:/sync/audio/s1');
  assert.equal(jobFile(started.jobId, 'source').file, file);
  assert.equal(claimImport(started.jobId), true);
  assert.equal(claimImport(started.jobId), false);

  // A second dub of the same file never touches the first folder.
  const again = await readyPlan({ filePath: file, targetLanguage: 'Hindi' }, { api });
  const second = startDub({ planId: again.planId, voices: { 'Speaker 1': 'v1', 'Speaker 2': 'v2' } }, { api, defaults: {} });
  await waitFor(() => jobStatus(second.jobId).state !== 'running');
  assert.equal(jobStatus(second.jobId).outputFolder, path.join(dir, 'DHVANI', 'talk-hi-2'));
});

test('a plan refusing WAV falls back to MP3', async () => {
  _reset();
  const { file } = tmpSource();
  const api = fakeApi({ refuseWav: true });
  const plan = await readyPlan({ filePath: file, targetLanguage: 'Tamil' }, { api });
  const job = startDub({ planId: plan.planId, voices: { 'Speaker 1': 'v1', 'Speaker 2': 'v2' } }, { api, defaults: {} });
  await waitFor(() => jobStatus(job.jobId).state !== 'running');
  const done = jobStatus(job.jobId);
  assert.equal(done.state, 'done', done.error);
  assert.equal(done.summary.outputFormat, 'mp3_44100_192');
  assert.match(done.files.audio, /talk\.ta\.mp3$/);
});

test('a failure is reported and a stop ends as cancelled', async () => {
  _reset();
  const { file } = tmpSource();
  const failing = fakeApi({ failSync: new Error('voice not found') });
  const plan = await readyPlan({ filePath: file, targetLanguage: 'Hindi' }, { api: failing });
  const job = startDub({ planId: plan.planId, voices: { 'Speaker 1': 'v1', 'Speaker 2': 'v2' } }, { api: failing, defaults: {} });
  await waitFor(() => jobStatus(job.jobId).state !== 'running');
  assert.equal(jobStatus(job.jobId).state, 'failed');
  assert.match(jobStatus(job.jobId).error, /voice not found/);

  let release;
  const slow = fakeApi({ slowSync: new Promise((r) => (release = r)) });
  const plan2 = await readyPlan({ filePath: file, targetLanguage: 'Hindi' }, { api: slow });
  const job2 = startDub({ planId: plan2.planId, voices: { 'Speaker 1': 'v1', 'Speaker 2': 'v2' } }, { api: slow, defaults: {} });
  assert.throws(() => startDub({ planId: plan2.planId, voices: { 'Speaker 1': 'v1', 'Speaker 2': 'v2' } }, { api: slow }), /still running/);
  await cancelDub(job2.jobId, { api: slow });
  release();
  await waitFor(() => jobStatus(job2.jobId).state !== 'running');
  assert.equal(jobStatus(job2.jobId).state, 'cancelled');
});

test('plan refuses a missing file and a non-media file', async () => {
  _reset();
  await assert.rejects(planDub({ filePath: path.join(os.tmpdir(), 'nope-404.mp4'), targetLanguage: 'Hindi' }, { api: fakeApi() }), /No file at/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dhvani-agent-test-'));
  const txt = path.join(dir, 'notes.txt');
  fs.writeFileSync(txt, 'x');
  await assert.rejects(planDub({ filePath: txt, targetLanguage: 'Hindi' }, { api: fakeApi() }), /not a video or audio/);
});

test('a proofread script is placed on the lines instead of a translation', async () => {
  _reset();
  const { file } = tmpSource();
  const api = fakeApi();
  const plan = await readyPlan({ filePath: file, targetLanguage: 'Hindi' }, { api });
  const started = startDub({ planId: plan.planId, voices: { 'Speaker 1': 'v1', 'Speaker 2': 'v2' }, targetScript: 'मेरी लिखी स्क्रिप्ट\r\nदूसरी पंक्ति' }, { api, defaults: { modelId: 'eleven_v4' } });
  await waitFor(() => jobStatus(started.jobId).state !== 'running');
  const done = jobStatus(started.jobId);
  assert.equal(done.state, 'done', done.error);
  assert.ok(api.calls.includes('align:मेरी लिखी स्क्रिप्ट\nदूसरी पंक्ति'));
  assert.ok(!api.calls.includes('/pipeline/retranslate'));
  assert.match(fs.readFileSync(done.files.subtitles, 'utf8'), /लिखा 1/);
  assert.equal(importData(started.jobId).cues[2].translatedText, 'लिखा 3');
});

test('a video goes to transcription as its sound only, taken from the file here, then deleted', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dhvani-agent-test-'));
  const video = path.join(dir, 'big talk.mp4');
  fs.writeFileSync(video, 'not really video');
  const made = path.join(dir, 'dhvani-sound.flac');
  const sent = [];
  const api = fakeApi();
  const stream = api.stream;
  api.stream = async (route, options, onEvent) => {
    if (route === '/pipeline/subtitles') sent.push({ ...options.file, there: fs.existsSync(options.file.path) });
    return stream(route, options, onEvent);
  };
  const extract = async (input) => {
    assert.equal(input, video);
    fs.writeFileSync(made, 'sound');
    return made;
  };
  const plan = await readyPlan({ filePath: video, targetLanguage: 'Hindi' }, { api, extract });
  assert.equal(plan.state, 'ready');
  assert.deepEqual(sent, [{ field: 'file', path: made, name: 'big talk.flac', there: true }]);
  assert.equal(fs.existsSync(made), false);

  // No ffmpeg: the video goes as it is, as before.
  sent.length = 0;
  await readyPlan({ filePath: video, targetLanguage: 'Hindi' }, { api, extract: async () => null });
  assert.deepEqual(sent, [{ field: 'file', path: video, name: 'big talk.mp4', there: true }]);
  fs.rmSync(dir, { recursive: true, force: true });
});
