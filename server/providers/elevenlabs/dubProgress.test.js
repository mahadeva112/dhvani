import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { synthesizeScript, synthesizeLines, secondsOfAudio, speechToSpeech, readSettings } from './speech.js';
import { ffmpegAvailable } from '../../lib/media.js';
import { pcmToWav } from '../../lib/wav.js';
import { startDubJob, updateDubJob, finishDubJob, getDubProgress, cancelDubJob } from '../../lib/dubJobs.js';

const SETTINGS = { stability: 0.5, similarity_boost: 0.75, style: 0, use_speaker_boost: true, speed: 1 };
// pcm_16000 is 32,000 bytes a second and joins without ffmpeg.
const FORMAT = 'pcm_16000';
const LONG_TEXT = 'The mind is restless, but you can watch it without judgement. '.repeat(120);

/** A fake ElevenLabs: streams each passage in `pieces` chunks, or refuses streaming. */
const mockFetch = ({ refuseStream = false, pieces = 4, bytes = 32000, onRequest = () => {} } = {}) => {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push(url);
    onRequest(url, init);
    if (init.signal?.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    if (refuseStream && url.includes('/stream')) {
      return new Response(JSON.stringify({ detail: { message: 'Streaming is not supported for this model' } }), {
        status: 422,
        headers: { 'content-type': 'application/json' },
      });
    }
    // Non-zero samples: the joiner trims silence, and all-zero audio is nothing but silence.
    const chunk = new Uint8Array(bytes / pieces).fill(64);
    let sent = 0;
    const body = new ReadableStream({
      pull(controller) {
        if (sent++ < pieces) controller.enqueue(chunk);
        else controller.close();
      },
    });
    return new Response(body, { status: 200, headers: { 'content-type': 'audio/pcm', 'request-id': `r${calls.length}` } });
  };
  return calls;
};

test('bytes convert to seconds for mp3, pcm and ulaw formats', () => {
  assert.equal(secondsOfAudio(16000, 'mp3_44100_128'), 1);
  assert.equal(secondsOfAudio(32000, 'pcm_16000'), 1);
  assert.equal(secondsOfAudio(8000, 'ulaw_8000'), 1);
  assert.equal(secondsOfAudio(100, 'opus_48000'), null);
});

test('a dub streams its passages and reports progress until every passage is done', async () => {
  const calls = mockFetch();
  const updates = [];
  const { buffer } = await synthesizeScript(
    { voiceId: 'v1', text: LONG_TEXT, modelId: 'eleven_multilingual_v2', outputFormat: FORMAT, voiceSettings: SETTINGS },
    { apiKey: 'test-key', onProgress: (p) => updates.push({ ...p }) }
  );

  assert.ok(buffer.length > 0);
  assert.ok(calls.every((url) => url.includes('/stream')), 'every passage uses the streaming endpoint');
  const voicing = updates.filter((u) => u.phase === 'voicing');
  const last = voicing.at(-1);
  assert.ok(last.passageCount > 1, 'the long script is split into passages');
  assert.equal(last.passagesDone, last.passageCount);
  assert.equal(last.charsDone, last.totalChars);
  // Seconds only ever grow, and arrive in steps smaller than a whole passage.
  const seconds = voicing.map((u) => u.secondsGenerated);
  assert.deepEqual(seconds, [...seconds].sort((a, b) => a - b));
  assert.ok(seconds.some((s) => s % 1 !== 0), 'progress arrives mid-passage');
  assert.equal(updates.at(-1).phase, 'joining');
});

test('when streaming is refused the dub still completes without live progress', async () => {
  const calls = mockFetch({ refuseStream: true });
  const updates = [];
  await synthesizeScript(
    { voiceId: 'v1', text: LONG_TEXT, modelId: 'eleven_multilingual_v2', outputFormat: FORMAT, voiceSettings: SETTINGS },
    { apiKey: 'test-key', onProgress: (p) => updates.push({ ...p }) }
  );
  assert.equal(calls.filter((url) => url.includes('/stream')).length, 1, 'streaming is only tried once');
  const last = updates.filter((u) => u.phase === 'voicing').at(-1);
  assert.equal(last.streaming, false);
  assert.equal(last.passagesDone, last.passageCount);
});

test('cancelling stops the dub before the remaining passages are requested', async () => {
  const controller = new AbortController();
  let requests = 0;
  mockFetch({
    onRequest: () => {
      requests += 1;
      if (requests === 1) queueMicrotask(() => controller.abort());
    },
  });
  await assert.rejects(
    synthesizeScript(
      { voiceId: 'v1', text: LONG_TEXT, modelId: 'eleven_multilingual_v2', outputFormat: FORMAT, voiceSettings: SETTINGS },
      { apiKey: 'test-key', signal: controller.signal }
    ),
    (err) => err.code === 'cancelled' && err.status === 499
  );
  assert.equal(requests, 1, 'no passage after the cancel is requested');
});

test('dub jobs track progress, cancel once, and reject malformed ids', () => {
  assert.equal(startDubJob('bad id!'), null);
  const job = startDubJob('job-12345678');
  updateDubJob('job-12345678', { phase: 'voicing', passagesDone: 1 });
  assert.equal(getDubProgress('job-12345678').passagesDone, 1);
  assert.equal(cancelDubJob('job-12345678'), true);
  assert.equal(job.controller.signal.aborted, true);
  assert.equal(cancelDubJob('job-12345678'), false);
  finishDubJob('job-12345678', 'cancelled');
  assert.equal(getDubProgress('job-12345678').phase, 'cancelled');
  assert.equal(getDubProgress('nope-12345678'), null);
});

test('a given seed is sent with every passage, so a take can be repeated', async () => {
  const bodies = [];
  mockFetch({ onRequest: (url, init) => bodies.push(JSON.parse(init.body)) });
  await synthesizeScript(
    { voiceId: 'v1', text: LONG_TEXT, modelId: 'eleven_multilingual_v2', outputFormat: FORMAT, voiceSettings: SETTINGS, seed: 1234 },
    { apiKey: 'test-key' }
  );
  assert.ok(bodies.length > 1);
  assert.ok(bodies.every((body) => body.seed === 1234));
});

test('with audioTags, v3 keeps the tags the author typed and still drops unknown ones', async () => {
  const bodies = [];
  mockFetch({ onRequest: (url, init) => bodies.push(JSON.parse(init.body)) });
  const text = '[whispers] Come closer. [music] Listen.';
  await synthesizeScript(
    { voiceId: 'v1', text, modelId: 'eleven_v3', outputFormat: FORMAT, voiceSettings: SETTINGS, audioTags: true },
    { apiKey: 'test-key' }
  );
  assert.match(bodies[0].text, /\[whispers\]/);
  assert.doesNotMatch(bodies[0].text, /\[music\]/);

  bodies.length = 0;
  await synthesizeScript(
    { voiceId: 'v1', text, modelId: 'eleven_v3', outputFormat: FORMAT, voiceSettings: SETTINGS },
    { apiKey: 'test-key' }
  );
  assert.doesNotMatch(bodies[0].text, /\[whispers\]/, 'a dub script keeps stripping tags by default');
});

test('v4 keeps audio tags and is told the text either side of each passage', async () => {
  const bodies = [];
  mockFetch({ onRequest: (url, init) => bodies.push(JSON.parse(init.body)) });
  await synthesizeScript(
    { voiceId: 'v1', text: `[whispers] ${LONG_TEXT}`, modelId: 'eleven_v4', outputFormat: FORMAT, voiceSettings: SETTINGS, audioTags: true },
    { apiKey: 'test-key' }
  );
  assert.ok(bodies.length > 1);
  assert.match(bodies[0].text, /\[whispers\]/);
  assert.ok(bodies[0].next_text, 'the first passage is told what follows');
  assert.ok(bodies[1].previous_text, 'the second passage is told what came before');
  assert.deepEqual(bodies[1].previous_request_ids, ['r1'], 'passages are stitched to the audio before them');
});

test('when ElevenLabs refuses the neighbouring text the dub completes without it', async () => {
  const bodies = [];
  mockFetch();
  const accept = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    bodies.push(body);
    if (body.previous_text || body.next_text || body.previous_request_ids) {
      return new Response(JSON.stringify({ detail: { message: 'previous_text is not supported for this model' } }), {
        status: 400,
        headers: { 'content-type': 'application/json' },
      });
    }
    return accept(url, init);
  };
  const updates = [];
  const { buffer } = await synthesizeScript(
    { voiceId: 'v1', text: LONG_TEXT, modelId: 'eleven_v4', outputFormat: FORMAT, voiceSettings: SETTINGS },
    { apiKey: 'test-key', onProgress: (p) => updates.push({ ...p }) }
  );
  assert.ok(buffer.length > 0);
  const last = updates.filter((u) => u.phase === 'voicing').at(-1);
  assert.equal(last.passagesDone, last.passageCount);
  assert.equal(last.streaming, true, 'the refusal does not turn off live progress');
  const refused = bodies.filter((b) => b.previous_text || b.next_text || b.previous_request_ids);
  assert.ok(refused.length <= 2, 'context is only tried on the first passage');
});

test('the voice changer sends the output format, seed and every voice setting', async () => {
  const file = { path: path.join(os.tmpdir(), `sts-${process.pid}.wav`), mimetype: 'audio/wav', originalname: 'a.wav' };
  fs.writeFileSync(file.path, Buffer.alloc(64));
  let request;
  globalThis.fetch = async (url, init) => {
    request = { url, form: init.body };
    return new Response(new Uint8Array(8), { status: 200, headers: { 'content-type': 'audio/wav' } });
  };
  try {
    await speechToSpeech(
      {
        voiceId: 'v1',
        file,
        voiceSettings: { stability: 0.4, similarity_boost: 0.9, style: 0.3, use_speaker_boost: false },
        removeBackgroundNoise: true,
        outputFormat: 'wav_24000',
        seed: 42,
      },
      { apiKey: 'test-key' }
    );
    assert.match(request.url, /output_format=wav_24000/);
    assert.equal(request.form.get('seed'), '42');
    assert.equal(request.form.get('remove_background_noise'), 'true');
    assert.deepEqual(JSON.parse(request.form.get('voice_settings')), {
      stability: 0.4,
      similarity_boost: 0.9,
      style: 0.3,
      use_speaker_boost: false,
    });

    await speechToSpeech({ voiceId: 'v1', file, outputFormat: 'not_a_format' }, { apiKey: 'test-key' });
    assert.match(request.url, /output_format=mp3_44100_128/, 'an unknown format falls back to the default');
    assert.equal(request.form.get('seed'), null);
  } finally {
    fs.rmSync(file.path, { force: true });
  }
});

test('a long read on the voice’s saved settings is held steady; explicit settings are kept', async () => {
  const bodies = [];
  mockFetch({ onRequest: (url, init) => url.includes('/text-to-speech/') && bodies.push(JSON.parse(init.body)) });
  // The fake ElevenLabs has no voice settings, so the defaults (stability 0.5) stand in for the saved ones.
  await synthesizeScript({ voiceId: 'v1', text: LONG_TEXT, modelId: 'eleven_v4', outputFormat: FORMAT }, { apiKey: 'test-key' });
  assert.ok(bodies.length > 1);
  assert.ok(bodies.every((body) => body.voice_settings.stability === 0.6));
  assert.ok(bodies.every((body) => body.text.length <= 2500), 'stitched passages are at most 2500 characters');

  bodies.length = 0;
  await synthesizeScript(
    { voiceId: 'v1', text: LONG_TEXT, modelId: 'eleven_v4', outputFormat: FORMAT, voiceSettings: { ...SETTINGS, stability: 0.3 } },
    { apiKey: 'test-key' }
  );
  assert.ok(bodies.every((body) => body.voice_settings.stability === 0.3));
});

test('a changed stability is reported, and auto-tune off sends the saved value as it is', async () => {
  const bodies = [];
  mockFetch({ onRequest: (url, init) => url.includes('/text-to-speech/') && bodies.push(JSON.parse(init.body)) });
  const tuned = await synthesizeScript({ voiceId: 'v1', text: LONG_TEXT, modelId: 'eleven_v4', outputFormat: FORMAT }, { apiKey: 'test-key' });
  assert.deepEqual(tuned.stabilityAdjustment, { from: 0.5, to: 0.6, reason: 'steady_script', count: bodies.length });

  bodies.length = 0;
  const exact = await synthesizeScript(
    { voiceId: 'v1', text: LONG_TEXT, modelId: 'eleven_v4', outputFormat: FORMAT, tuneStability: false },
    { apiKey: 'test-key' }
  );
  assert.equal(exact.stabilityAdjustment, null);
  assert.ok(bodies.length > 1 && bodies.every((body) => body.voice_settings.stability === 0.5));
});

test('stability is only tuned on saved settings, and v3 is held at Natural', () => {
  const saved = { ...SETTINGS, stability: 0.8 };
  assert.deepEqual(readSettings(saved, 'eleven_v3', { explicit: false, count: 1 }).stabilityAdjustment, {
    from: 0.8,
    to: 0.5,
    reason: 'v3_natural',
    count: 1,
  });
  assert.equal(readSettings(saved, 'eleven_v3', { explicit: true, count: 1 }).settings, saved, 'settings the user chose are kept');
  assert.equal(readSettings(saved, 'eleven_v3', { explicit: false, count: 1, tune: false }).settings, saved);
  // One passage on a stitched model has no joins to keep steady.
  assert.equal(readSettings({ ...SETTINGS, stability: 0.3 }, 'eleven_v4', { explicit: false, count: 1 }).stabilityAdjustment, null);
});

test('a retake of one synced line is voiced with the settings the rest of the dub had', async () => {
  const bodies = [];
  mockFetch({ onRequest: (url, init) => url.includes('/text-to-speech/') && bodies.push(JSON.parse(init.body)) });
  const lines = [{ text: 'Only this line is voiced again.' }];
  await synthesizeLines({ voiceId: 'v1', lines, modelId: 'eleven_v4', outputFormat: FORMAT, readCount: 12 }, { apiKey: 'test-key' });
  assert.equal(bodies[0].voice_settings.stability, 0.6, 'held steady like the other eleven lines');
});

test('audio effects go with every passage and line, and a read without them asks for none', async () => {
  const bodies = [];
  mockFetch({ onRequest: (url, init) => url.includes('/text-to-speech/') && bodies.push(JSON.parse(init.body)) });
  const medium = { distance: 0.6 };
  await synthesizeScript({ voiceId: 'v1', text: LONG_TEXT, modelId: 'eleven_v4', outputFormat: FORMAT, voiceSettings: SETTINGS, audioEffects: medium }, { apiKey: 'test-key' });
  await synthesizeLines({ voiceId: 'v1', lines: [{ text: 'One.' }, { text: 'Two.' }], modelId: 'eleven_v4', outputFormat: FORMAT, voiceSettings: SETTINGS, audioEffects: medium }, { apiKey: 'test-key' });
  assert.ok(bodies.length > 3);
  for (const body of bodies) assert.deepEqual(body.audio_effects, medium);

  bodies.length = 0;
  await synthesizeScript({ voiceId: 'v1', text: 'One.', modelId: 'eleven_v4', outputFormat: FORMAT, voiceSettings: SETTINGS }, { apiKey: 'test-key' });
  assert.ok(!('audio_effects' in bodies[0]));
});

test('a read with a noise behind it is kept as it was made: nothing trimmed, nothing put between', async () => {
  const audioEffects = { background_noise_id: 'cafe' };
  const calls = mockFetch({ bytes: 32000 });
  const one = await synthesizeScript({ voiceId: 'v1', text: 'One.', modelId: 'eleven_v4', outputFormat: FORMAT, voiceSettings: SETTINGS, audioEffects }, { apiKey: 'test-key' });
  assert.equal(one.buffer.length, 32000);
  assert.ok(one.buffer.every((byte) => byte === 64));

  calls.length = 0;
  const long = await synthesizeScript({ voiceId: 'v1', text: LONG_TEXT, modelId: 'eleven_v4', outputFormat: FORMAT, voiceSettings: SETTINGS, audioEffects }, { apiKey: 'test-key' });
  assert.ok(calls.length > 1);
  assert.equal(long.contentType, 'audio/wav');
  assert.equal(long.buffer.length, 44 + 32000 * calls.length);
});

test('a read in a room is asked for as WAV and stays stereo when its passages are joined', async (t) => {
  if (!(await ffmpegAvailable())) return t.skip('needs ffmpeg');
  // Left and right differ, so a mix down to one channel would show.
  const pcm = Buffer.alloc(16000 * 4);
  for (let i = 0; i < 16000; i++) {
    pcm.writeInt16LE(8000, i * 4);
    pcm.writeInt16LE(-4000, i * 4 + 2);
  }
  const wav = pcmToWav(pcm, { sampleRate: 16000, channels: 2 });
  const urls = [];
  globalThis.fetch = async (url) => {
    urls.push(url);
    return new Response(wav, { status: 200, headers: { 'content-type': 'audio/wav', 'request-id': `r${urls.length}` } });
  };
  const { buffer } = await synthesizeScript({ voiceId: 'v1', text: LONG_TEXT, modelId: 'eleven_v4', outputFormat: FORMAT, voiceSettings: SETTINGS, audioEffects: { environment_id: 'hall' } }, { apiKey: 'test-key' });
  assert.ok(urls.length > 1);
  assert.ok(urls.every((url) => url.includes('output_format=wav_16000') && !url.includes('/stream')));
  assert.equal(buffer.readUInt16LE(22), 2, 'two channels');
  assert.equal(buffer.length, 44 + pcm.length * urls.length);
  assert.deepEqual(buffer.subarray(44, 44 + pcm.length), pcm);
});
