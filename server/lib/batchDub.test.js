import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { castSpeakers, createBatchQueue, linesToHear, sharedVoiceNote, voiceLanes, voicedCredits } from './batchDub.js';
import { measureEdits } from './batchShared.js';
import { creditsLeft } from './agentDub.js';
import { pcmToWav, parseWav } from './wav.js';
import { upToDate } from '../../scripts/build-batch-shared.mjs';

const RATE = 1000;
const SPOKEN = 'सूरज ढलने से पहले हमें निकलना होगा।';
const cues = [
  { id: '1', startTime: 1, endTime: 4, speaker: 'Speaker 1', text: 'We should leave before sunset.' },
  { id: '2', startTime: 5, endTime: 8, speaker: 'Speaker 1', text: 'It is a long way.' },
  { id: '3', startTime: 9, endTime: 11, speaker: 'Speaker 1', text: 'Come.' },
];
const voices = [
  { voice_id: 'sgHi', name: 'Sadhguru Hindi', labels: { gender: 'male' } },
  { voice_id: 'sgTa', name: 'Sadhguru Tamil', labels: { gender: 'male' } },
  { voice_id: 'm1', name: 'Arun', labels: { gender: 'male' } },
  { voice_id: 'm2', name: 'Dev', labels: { gender: 'male' } },
  { voice_id: 'w1', name: 'Meera', labels: { gender: 'female' } },
  { voice_id: 'w2', name: 'Lata', labels: { gender: 'female' } },
];

const line = (key, first, speech, at) => ({ key, speaker: 'Speaker 1', bankStart: at, length: Math.round((speech + 0.2) * RATE), startSample: Math.round((first - 0.1) * RATE), lead: 0.1, speech, gain: 1, hash: `h${key}`, cuts: [], crossfade: 0, dropped: 0, locked: false });
const unit = (key, index, srcStart, srcEnd) => ({ index, key, cueIds: [key], speaker: null, text: SPOKEN, sourceText: '', srcStart, srcEnd, placedStart: null, placedEnd: null, offset: null, overrun: null, inSync: false, silent: false, exceeded: false, exceededBy: 0, short: false, shortBy: 0, speech: srcEnd - srcStart, targetChars: null, suggestion: null, pauseTrimmed: 0, joinAfter: -999, tightJoin: false });

/** What /sync answers: line 2 runs far into line 3 unless `good`. */
const syncAnswer = (good) => {
  const long = good ? 2.8 : 6;
  const lines = [line('1', 1, 2.8, 0), line('2', 5, long, 3000), line('3', 9, 1.8, 3000 + Math.round((long + 0.2) * RATE))];
  const bank = { bankId: 'bank-0000', sampleRate: RATE, float: false, lines, speakerGains: {} };
  const units = [unit('1', 0, 1, 4), unit('2', 1, 5, 8), unit('3', 2, 9, 11)];
  const raw = { precision: 'phrase', join: { flagJoin: 0.15, maxLateStart: 0.25 }, tolerance: 0.15, duration: 12, summary: { lines: 3 }, units };
  return { audioId: 'mix', contentType: 'audio/wav', stems: [], report: measureEdits(raw, bank, null, units.map((u) => u.key)), bank: { ...bank, audioId: 'bank' } };
};
const silence = (samples) => pcmToWav(Buffer.alloc(samples * 2), { sampleRate: RATE });

const makeApi = ({ good = true, failLanguage = null, holdSync = null, tier = 'enterprise', takeSpeech = 2.9 } = {}) => {
  const seen = { transcribed: 0, translated: [], synced: [], takes: 0, rendered: 0, cancelled: 0, strayCancels: 0, banks: 0, most: 0, now: 0 };
  let bankSamples = 0;
  let refuseBank = true;
  /** Syncs held now, by their job, as the server knows them: a cancel stops the one it names and no other. */
  const held = new Map();
  const api = {
    seen,
    failLanguage,
    stream: async (route, { json }, onEvent) => {
      if (route === '/pipeline/subtitles') {
        seen.transcribed += 1;
        onEvent?.({ type: 'progress', progress: 0.5 });
        return { type: 'result', cues, detectedLanguage: 'English', originalSrt: 'SRT' };
      }
      seen.translated.push(json.targetLanguage);
      return { type: 'result', cues: json.cues.map((c) => ({ ...c, translatedText: SPOKEN, pausedText: SPOKEN })), translatedSrt: 'T' };
    },
    json: async (route, { json, method, raw } = {}) => {
      if (route === '/elevenlabs/voices') return { voices };
      if (route === '/elevenlabs/models') return { models: [{ model_id: 'eleven_v4', token_cost_factor: 1 }, { model_id: 'half', token_cost_factor: 0.5 }] };
      if (route === '/elevenlabs/user') return { isValid: true, user: { subscription: { tier } } };
      if (route === '/gemini/speaker-voice') return { voice: 'man', kind: 'man', sure: 0.9, sadhguru: 0.95 };
      if (route === '/sync/voice-rate') return { characters: 140, speech: 10 };
      if (route === '/sync') {
        seen.now += 1;
        seen.most = Math.max(seen.most, seen.now);
        try {
          if (json.language === api.failLanguage) throw Object.assign(new Error('ElevenLabs stopped answering.'), { code: 'upstream' });
          if (holdSync) await Promise.race([holdSync(), new Promise((_, no) => held.set(json.jobId, () => no(Object.assign(new Error('stopped'), { code: 'cancelled' }))))]);
          // A voice takes longer than what else is done for a dub: the next one is always there before it is over.
          else await new Promise((r) => setTimeout(r, api.voiceTakes ?? 15));
        } finally {
          seen.now -= 1;
          held.delete(json.jobId);
        }
        seen.synced.push({ language: json.language, seed: json.seed, voiceId: json.voiceId, words: json.segments.map((s) => s.textTarget) });
        const made = syncAnswer(good);
        bankSamples = made.bank.lines.reduce((sum, l) => sum + l.length, 0);
        return made;
      }
      if (route.endsWith('/cancel')) {
        const stop = held.get(decodeURIComponent(route.split('/').at(-2)));
        if (!stop) {
          seen.strayCancels += 1;
          throw Object.assign(new Error('No sync with that id is running.'), { code: 'sync_not_found' });
        }
        seen.cancelled += 1;
        stop();
        return {};
      }
      if (route.startsWith('/sync/jobs/')) return { phase: 'voicing', unitsVoiced: 1, unitsToVoice: 3 };
      if (route.startsWith('/sync/edit/banks/')) {
        assert.equal(method, 'PUT');
        assert.equal(parseWav(raw.data).samples.length, bankSamples);
        seen.banks += 1;
        refuseBank = false;
        return {};
      }
      if (route === '/sync/takes') {
        if (refuseBank) throw Object.assign(new Error('gone'), { code: 'edit_bank_missing' });
        seen.takes += 1;
        const length = Math.round((takeSpeech + 0.2) * RATE);
        const base = bankSamples;
        bankSamples += length;
        return { bankId: `bank-take-${seen.takes}`, baseLength: base, audioId: `take:${length}`, takes: [{ seed: json.seeds[0], bankStart: base, length, lead: 0.1, speech: takeSpeech, cutOff: false, gain: 1, hash: `t${seen.takes}` }] };
      }
      if (route === '/sync/edit/render') {
        seen.rendered += 1;
        assert.equal(json.keep, true);
        return { audioId: 'fixed', contentType: 'audio/wav', stems: [], report: {} };
      }
      throw new Error(`unexpected ${route}`);
    },
    buffer: async (route) => {
      const id = decodeURIComponent(route.split('/').pop());
      if (id === 'bank') return { buffer: silence(bankSamples), contentType: 'audio/wav' };
      if (id.startsWith('take:')) return { buffer: silence(Number(id.slice(5))), contentType: 'audio/wav' };
      return { buffer: Buffer.from(`sound:${id}`), contentType: 'audio/wav' };
    },
  };
  return api;
};

/** Every queue a test made. One still holding a voice asks after it for ever, so a test that fails half way would never let the file end. */
const made = [];
afterEach(() => Promise.all(made.splice(0).map((queue) => queue.clear())));

const setup = (names = ['talk.mp4'], options = {}) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dhvani-batch-test-'));
  const files = names.map((name) => {
    const file = path.join(root, name);
    fs.writeFileSync(file, 'media');
    return file;
  });
  const api = makeApi(options);
  const make = (over = api) => {
    const queue = createBatchQueue({
      dir: path.join(root, 'queue'),
      api: over,
      extract: async () => null,
      defaults: { modelId: 'eleven_v4' },
      tools: { sound: async () => Buffer.alloc(32000), mux: async (_video, _audio, out) => fs.writeFileSync(out, 'mp4'), probe: async () => 12, space: async () => null },
    });
    made.push(queue);
    return queue;
  };
  return { root, files, api, make, queue: make() };
};
const until = async (check, what = 'it', ms = 5000) => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 5));
  }
};
const over = (queue) => until(() => queue.state().over, 'the batch');

test('the bundle the server runs is the app’s own code as it is now', async () => {
  assert.equal(await upToDate(), true, 'run: node scripts/build-batch-shared.mjs');
});

test('voices: Sadhguru has his own in each language, picked ones go to the most heard, no voice is given twice', () => {
  const speakers = [{ name: 'S1' }, { name: 'S2' }, { name: 'S3' }, { name: 'S4' }];
  const heard = { S1: { kind: 'man', voice: 'man', sure: 0.9, sadhguru: 0.95 }, S2: { kind: 'woman', voice: 'woman', sure: 0.9, sadhguru: 0 }, S3: { kind: 'man', voice: 'man', sure: 0.9, sadhguru: 0 }, S4: null };
  const hindi = castSpeakers({ speakers, heard, voices, language: 'Hindi', men: 'm2', women: 'w2' });
  assert.deepEqual(hindi, { S1: 'sgHi', S2: 'w2', S3: 'm2', S4: 'sgHi' });
  assert.equal(castSpeakers({ speakers, heard, voices, language: 'Hindi', women: 'fromLibrary' }).S2, 'fromLibrary');
  assert.equal(sharedVoiceNote(speakers, heard, hindi), 'S4 reads in S1’s voice: Dhvani could not tell who that is.');
  assert.equal(sharedVoiceNote(speakers.slice(0, 3), heard, hindi), null);
  assert.equal(castSpeakers({ speakers, heard, voices, language: 'Tamil' }).S1, 'sgTa');
  // The main voice is Sadhguru's Hindi one and the model could not say who speaks: Tamil still gets the Tamil one.
  assert.deepEqual(castSpeakers({ speakers: [{ name: 'S1' }], heard: {}, voices, language: 'Tamil', mainVoice: 'sgHi' }), { S1: 'sgTa' });
  // The one last used for him in the language comes before one that only has its name.
  const two = [...voices, { voice_id: 'sgMine', name: 'Sadhguru Clip', labels: { gender: 'male', language: 'hi' } }];
  assert.equal(castSpeakers({ speakers, heard, voices: two, language: 'Hindi', used: ['sgMine'] }).S1, 'sgMine');
  assert.throws(() => castSpeakers({ speakers, heard, voices: voices.slice(2), language: 'Hindi' }), /no Sadhguru voice/);
  assert.throws(() => castSpeakers({ speakers: [{ name: 'S1' }], heard: {}, voices, language: 'Hindi' }), /could not tell who S1 is/);
});

test('small rules', () => {
  assert.equal(voiceLanes({ user: { subscription: { tier: 'creator' } } }), 1);
  assert.equal(voiceLanes({ user: { subscription: { tier: 'enterprise' } } }), 2);
  assert.equal(voicedCredits(['abcde', 'abcde'], 1), 10);
  assert.equal(voicedCredits(['abcde', 'abcde'], 0.5, 1), 8);
  const sub = { character_limit: 100, character_count: 140 };
  assert.equal(creditsLeft({ isValid: true, user: { subscription: sub } }), 0);
  assert.equal(creditsLeft({ isValid: true, user: { subscription: { ...sub, can_extend_character_limit: true, allowed_to_extend_character_limit: true } } }), null);
  const report = { tolerance: 0.15, units: [{ ...unit('1', 0, 1, 4), offset: 0.3, overrun: 0, inSync: false }, { ...unit('2', 1, 5, 8), offset: 0.9, overrun: 0 }, { ...unit('3', 2, 9, 11), offset: 0, overrun: 1.2 }, { ...unit('4', 3, 12, 15), offset: 0, overrun: 0, short: true, shortBy: 1.1 }] };
  const flags = linesToHear(report, [...cues, { id: '9', startTime: 20, endTime: 21, text: 'Left out', translatedText: '' }].map((c) => ({ translatedText: 'x', ...c })));
  assert.deepEqual(flags.map((f) => f.why), ['Not translated', 'Starts 0.9 s late', '1.2 s too long']);
  assert.equal(flags[1].source, 'It is a long way.');
});

test('two files into three languages: each file is transcribed once, two dubs voiced at a time, files beside the source', async () => {
  const { root, files, api, queue } = setup(['talk.mp4', 'song.wav']);
  api.voiceTakes = 400;
  await queue.start({ files: [{ path: files[0], languages: ['Hindi', 'Tamil'] }, { path: files[1], languages: ['Hindi'] }], options: {} });
  await over(queue);
  const state = queue.state();
  assert.deepEqual(state.dubs.map((d) => d.state), ['done', 'done', 'done'], JSON.stringify(state.dubs.map((d) => d.error)));
  assert.equal(api.seen.transcribed, 2);
  assert.deepEqual([...api.seen.translated].sort(), ['Hindi', 'Hindi', 'Tamil']);
  assert.equal(api.seen.most, 2);
  assert.equal(api.seen.synced.find((s) => s.language === 'Tamil').voiceId, 'sgTa');
  const folder = path.join(root, 'DHVANI', 'talk-hi');
  assert.deepEqual(fs.readdirSync(folder).sort(), ['talk.hi.mp4', 'talk.hi.srt', 'talk.hi.wav']);
  assert.deepEqual(fs.readdirSync(path.join(root, 'DHVANI', 'song-hi')).sort(), ['song.hi.srt', 'song.hi.wav']);
  assert.match(fs.readFileSync(path.join(folder, 'talk.hi.srt'), 'utf8'), /सूरज/);
  assert.equal(state.dubs[0].fit, 100);
  assert.equal(state.dubs[0].flags.length, 0);
  assert.equal(state.dubs[0].needsProject, true);
  assert.equal(state.spent, SPOKEN.length * 9);
  await queue.keepProject(state.dubs[0].id, (to) => fs.promises.writeFile(to, 'zip'));
  assert.equal(fs.readFileSync(path.join(folder, 'talk.hi.dhvani'), 'utf8'), 'zip');
  assert.equal(queue.state().dubs[0].needsProject, false);
  const data = await queue.importData(state.dubs[0].id);
  assert.equal(data.sync.bank.outputFormat, 'pcm_48000');
  assert.equal(data.cues[0].translatedText, SPOKEN);
  // Starting another takes the first one's working files away, never the dubs.
  await queue.start({ files: [{ path: files[0], languages: ['Hindi'] }], options: { kinds: ['srt'] } });
  await over(queue);
  assert.deepEqual(fs.readdirSync(path.join(root, 'DHVANI', 'talk-hi-2')), ['talk.hi.srt']);
  assert.ok(fs.existsSync(path.join(folder, 'talk.hi.wav')));
  await queue.settled();
  assert.equal(fs.readdirSync(path.join(root, 'queue')).filter((n) => n !== 'state.json').length, 1);
});

test('a file sent from a browser has its dubs beside it, with no second DHVANI folder', async () => {
  const { root, files, queue } = setup(['talk.wav']);
  const folder = path.join(root, 'DHVANI', 'Dub many');
  fs.mkdirSync(folder, { recursive: true });
  const sent = path.join(folder, 'talk.wav');
  fs.copyFileSync(files[0], sent);
  await queue.start({ files: [{ path: sent, languages: ['Hindi'] }], options: { kinds: ['srt'] } });
  assert.equal(queue.uses(sent), true);
  assert.equal(queue.uses(files[0]), false);
  await over(queue);
  assert.deepEqual(fs.readdirSync(folder).sort(), ['talk-hi', 'talk.wav']);
});

test('several AI apps at once: each has its own settings and limit, one transcript a file, nothing made twice', async () => {
  const { root, files, api, queue } = setup(['talk.wav', 'song.wav']);
  const [talk, song] = files;
  const [claude, codex, same] = await Promise.allSettled([
    queue.start({ client: 'Claude', files: [{ path: talk, languages: ['Hindi', 'Tamil'] }], options: { kinds: ['srt'], limit: 50000 } }),
    queue.start({ client: 'Codex', files: [{ path: talk, languages: ['Telugu', 'Hindi'] }, { path: song, languages: ['Hindi'] }], options: { kinds: ['wav'], limit: 5 } }),
    queue.start({ client: 'Claude', files: [{ path: talk, languages: ['Tamil'] }], options: {} }),
  ]);
  assert.equal(claude.status, 'fulfilled', claude.reason?.message);
  assert.equal(codex.status, 'fulfilled', codex.reason?.message);
  assert.match(same.reason.message, /being dubbed already/);
  await over(queue);
  const state = queue.state();
  assert.deepEqual(state.orders.map((o) => o.client), ['Claude', 'Codex']);
  assert.deepEqual(state.dubs.map((d) => [d.language, d.state]), [['Hindi', 'done'], ['Tamil', 'done'], ['Telugu', 'fail'], ['Hindi', 'fail'], ['Hindi', 'fail']]);
  assert.equal(state.dubs[2].errorCode, 'batch_limit');
  assert.equal(api.seen.transcribed, 2);
  assert.deepEqual(fs.readdirSync(path.join(root, 'DHVANI', 'talk-hi')), ['talk.hi.srt']);
  assert.deepEqual(Object.keys(state.dubs[0].paths), ['srt']);
  // Codex's limit is its own: Claude's order is as it was.
  queue.setLimit(state.orders[1].id, 5000);
  await over(queue);
  assert.ok(queue.state().dubs.every((d) => d.state === 'done'));
  // Each app has what it asked for, the same dub in two folders.
  assert.deepEqual(fs.readdirSync(path.join(root, 'DHVANI', 'talk-hi-2')), ['talk.hi.wav']);
  assert.equal(queue.state().orders[0].spent, SPOKEN.length * 6);
  assert.deepEqual(fs.readdirSync(path.join(root, 'DHVANI', 'song-hi')), ['song.hi.wav']);
});

test('a file asked for again uses the transcript it has; stopping one order leaves the other', async () => {
  let hold = true;
  const { files, api, queue } = setup(['talk.wav', 'song.wav'], { good: false, holdSync: () => (hold ? new Promise(() => {}) : Promise.resolve()), tier: 'free' });
  await queue.start({ client: 'Claude', files: [{ path: files[0], languages: ['Hindi'] }], options: { retake: false } });
  await until(() => queue.state().dubs[0].state === 'voicing');
  const second = await queue.start({ client: 'Codex', files: [{ path: files[0], languages: ['Tamil'] }], options: { retake: false } });
  await until(() => queue.state().dubs[1].state === 'queued');
  assert.equal(api.seen.transcribed, 1);
  hold = false;
  queue.stopOrder(queue.state().orders[0].id);
  await over(queue);
  assert.deepEqual(queue.state().dubs.map((d) => d.state), ['skip', 'done']);
  // Lines still to hear: that order stays when more is asked for, the stopped one goes.
  assert.ok(queue.state().dubs[1].flags.length > 0);
  await queue.start({ files: [{ path: files[1], languages: ['Hindi'] }], options: { retake: false } });
  assert.deepEqual(queue.state().orders.map((o) => o.client), ['Codex', null]);
  assert.equal(queue.state().orders[0].id, second.started.order);
  await over(queue);
});

test('an estimate says what each file takes and why one cannot be dubbed, and spends nothing', async () => {
  const { files, api, queue } = setup(['talk.wav']);
  const said = await queue.estimate({ files: [{ path: files[0], languages: ['Hindi', 'Tamil'] }, { path: files[0] + '.gone', languages: ['Hindi'] }], options: { modelId: 'half', retake: false } });
  assert.equal(said.dubs, 2);
  assert.equal(said.credits, 270);
  assert.equal(said.suggestedLimit, 1000);
  assert.match(said.files[1].problem, /no file at/);
  assert.equal(api.seen.transcribed, 0);
  assert.equal(queue.state(), null);
});

test('no voice for the speaker: stopped before anything is voiced, and goes on once one is picked', async () => {
  const { files, api, queue } = setup(['talk.wav']);
  const json = api.json;
  api.json = (route, options) => (route === '/gemini/speaker-voice' ? Promise.resolve({ voice: null, kind: null, sure: 0, sadhguru: 0 }) : json(route, options));
  await queue.start({ files: [{ path: files[0], languages: ['Hindi'] }], options: {} });
  await over(queue);
  assert.equal(queue.state().dubs[0].errorCode, 'no_voice');
  assert.equal(api.seen.synced.length, 0);
  queue.retry(queue.state().dubs[0].id, { mainVoice: 'w1' });
  await over(queue);
  assert.equal(queue.state().dubs[0].state, 'done');
  assert.equal(api.seen.synced[0].voiceId, 'w1');
});

test('one dub failing leaves the others, and Try again goes on with the same seed', async () => {
  const { files, api, queue } = setup(['talk.wav'], { failLanguage: 'Tamil' });
  await queue.start({ files: [{ path: files[0], languages: ['Hindi', 'Tamil', 'Telugu'] }], options: {} });
  await over(queue);
  const [hindi, tamil, telugu] = queue.state().dubs;
  assert.deepEqual([hindi.state, tamil.state, telugu.state], ['done', 'fail', 'done']);
  assert.match(tamil.error, /stopped answering/);
  api.failLanguage = null;
  queue.retry(tamil.id);
  await over(queue);
  assert.equal(queue.state().dubs[1].state, 'done');
  assert.equal(api.seen.translated.length, 3, 'the translation is kept');
});

test('a line that does not fit is read again in the same words; one that still does not is to hear', async () => {
  const fixed = setup(['talk.wav'], { good: false });
  await fixed.queue.start({ files: [{ path: fixed.files[0], languages: ['Hindi'] }], options: {} });
  await over(fixed.queue);
  let [dub] = fixed.queue.state().dubs;
  assert.equal(dub.state, 'done', dub.error);
  assert.ok(fixed.api.seen.takes >= 1);
  assert.equal(dub.flags.some((f) => f.key === '2'), false, JSON.stringify(dub.flags));

  const { root, files, api, queue } = setup(['talk.wav'], { good: false });
  await queue.start({ files: [{ path: files[0], languages: ['Hindi'] }], options: { retake: false } });
  await over(queue);
  [dub] = queue.state().dubs;
  const flag = dub.flags.find((f) => f.key === '2');
  assert.match(flag.why, /too long/);
  const wav = path.join(root, 'DHVANI', 'talk-hi', 'talk.hi.wav');
  const srt = path.join(root, 'DHVANI', 'talk-hi', 'talk.hi.srt');
  fs.writeFileSync(srt, 'the user changed this');
  await queue.readFlagged(dub.id, '2');
  [dub] = queue.state().dubs;
  assert.equal(api.seen.takes, 1);
  assert.equal(api.seen.banks, 1, 'the bank was sent again');
  assert.equal(dub.flags.some((f) => f.key === '2'), false, JSON.stringify(dub.flags));
  assert.equal(fs.readFileSync(wav, 'utf8'), 'sound:fixed');
  assert.equal(fs.readFileSync(srt, 'utf8'), 'the user changed this');
  assert.ok(fs.existsSync(path.join(root, 'DHVANI', 'talk-hi', 'talk.hi-2.srt')));
  const { sync } = await queue.importData(dub.id);
  assert.equal(sync.takes['2'].takes.length, 2);
  queue.setProject(dub.id, 'p1');
  await assert.rejects(queue.readFlagged(dub.id, '3'), /open in Dhvani/);
});

test('stop for my check: the words wait, the user’s own changes are what is voiced', async () => {
  const { files, api, queue } = setup(['talk.wav']);
  await queue.start({ files: [{ path: files[0], languages: ['Hindi'] }], options: { ask: true } });
  await until(() => queue.state().dubs[0].state === 'ask');
  assert.equal(api.seen.synced.length, 0);
  const { id } = queue.state().dubs[0];
  const words = await queue.setWords(id, { 2: 'बहुत लंबा रास्ता है।' });
  assert.equal(words.lines[1].dub, 'बहुत लंबा रास्ता है।');
  queue.allow();
  await over(queue);
  assert.equal(api.seen.synced[0].words[1], 'बहुत लंबा रास्ता है।');
  await assert.rejects(queue.setWords(id, { 1: 'x' }), /already being voiced/);
});

test('the credit limit stops a dub before it is voiced; a higher one lets it go on', async () => {
  const { files, queue, api } = setup(['talk.wav']);
  await queue.start({ files: [{ path: files[0], languages: ['Hindi', 'Tamil'] }], options: { limit: SPOKEN.length * 3 + 20 } });
  await over(queue);
  // Both ask for the voice at once; whichever is first takes what is left.
  const states = queue.state().dubs.map((d) => d.state).sort();
  assert.deepEqual(states, ['done', 'fail']);
  assert.equal(queue.state().dubs.find((d) => d.state === 'fail').errorCode, 'batch_limit');
  assert.equal(api.seen.synced.length, 1);
  const [order] = queue.state().orders;
  assert.throws(() => queue.setLimit('gone', 100000), /not here any more/);
  queue.setLimit(order.id, 100000);
  await over(queue);
  assert.deepEqual(queue.state().dubs.map((d) => d.state), ['done', 'done']);
});

test('pause stops the voice, resume goes on; a restart does too', async () => {
  const { files, api, queue, make } = setup(['talk.wav'], { holdSync: () => new Promise(() => {}), tier: 'creator' });
  await queue.start({ files: [{ path: files[0], languages: ['Hindi', 'Tamil'] }], options: {} });
  // Either may be translated first, and so have the one voice.
  const states = () => queue.state().dubs.map((d) => d.state).sort().join();
  await until(() => states() === 'queued,voicing', 'one voice, one waiting: a small plan voices one at a time');
  queue.pause();
  await until(() => states() === 'queued,queued', 'the voice to stop');
  assert.ok(api.seen.cancelled <= 1);
  queue.resume();
  await until(() => states() === 'queued,voicing', 'the voice to go on');
  await new Promise((r) => setTimeout(r, 700));
  await queue.settled();

  const later = makeApi();
  const next = make(later);
  await next.open();
  await over(next);
  assert.deepEqual(next.state().dubs.map((d) => d.state), ['done', 'done']);
  assert.equal(later.seen.transcribed, 0);
  assert.equal(later.seen.translated.length, 0);
});

test('paused before anything is asked of the voice: nothing is there to stop, and it goes on when resumed', async () => {
  const { files, api, queue } = setup(['talk.wav']);
  await queue.start({ files: [{ path: files[0], languages: ['Hindi'] }], options: { ask: true } });
  await until(() => queue.state().dubs[0].state === 'ask');
  // In one go, so the pause comes while the voice's words are still being read.
  queue.allow();
  assert.equal(queue.state().dubs[0].state, 'voicing');
  queue.pause();
  await until(() => queue.state().dubs[0].state === 'queued', 'the voice to stop');
  assert.equal(api.seen.synced.length, 0);
  queue.resume();
  await over(queue);
  assert.equal(queue.state().dubs[0].state, 'done', queue.state().dubs[0].error);
  assert.equal(api.seen.synced.length, 1);
  assert.equal(api.seen.cancelled + api.seen.strayCancels, 0, 'no other job was asked to stop');
});

test('a dub left out while it is voiced lets the next one in', async () => {
  let hold = true;
  const { files, queue } = setup(['talk.wav'], { holdSync: () => (hold ? new Promise(() => {}) : Promise.resolve()), tier: 'free' });
  await queue.start({ files: [{ path: files[0], languages: ['Hindi', 'Tamil'] }], options: {} });
  await until(() => queue.state().dubs.some((d) => d.state === 'voicing'));
  const { id } = queue.state().dubs.find((d) => d.state === 'voicing');
  hold = false;
  queue.skip(id);
  await over(queue);
  assert.deepEqual(queue.state().dubs.map((d) => d.state).sort(), ['done', 'skip']);
  assert.equal(queue.state().dubs.find((d) => d.id === id).state, 'skip');
  await assert.rejects(queue.start({ files: [] }), /at least one file/);
  assert.deepEqual(queue.state().paused, false);
  await assert.rejects(queue.start({ files: [{ path: path.join(os.tmpdir(), 'gone-1.mp4'), languages: ['Hindi'] }] }), /no file at/);
  assert.equal(await queue.clear(), null);
  assert.equal(queue.state(), null);
});

test('the MP4 is made with the user’s end slide where one goes on, how the original ends is found once, and one that moves is said', async () => {
  const asked = [];
  const endings = { 'talk.mp4': { kind: 'slide', start: 9, end: 12 }, 'logo.mp4': { kind: 'moving', start: 9, end: 12 } };
  const { files, root, api } = setup(['talk.mp4', 'logo.mp4']);
  const queue = createBatchQueue({
    dir: path.join(root, 'queue2'),
    api,
    extract: async () => null,
    defaults: { modelId: 'eleven_v4' },
    tools: {
      sound: async () => Buffer.alloc(32000), mux: async (_video, _audio, out) => fs.writeFileSync(out, 'plain'), probe: async () => 12, space: async () => null,
      withSlide: async ({ video, out, language, ending }) => {
        const name = path.basename(video);
        asked.push([name, language, Boolean(ending)]);
        const made = endings[name].kind === 'slide';
        if (made) fs.writeFileSync(out, 'with slide');
        return { made, ending: endings[name], ...(!made && language === 'Hindi' && { why: 'moving' }) };
      },
    },
  });
  made.push(queue);
  await queue.start({ files: files.map((file) => ({ path: file, languages: ['Hindi', 'Tamil'] })), options: { kinds: ['mp4'] } });
  await over(queue);
  const dubs = queue.state().dubs;
  const mp4 = (d) => fs.readFileSync(path.join(d.folder, fs.readdirSync(d.folder).find((n) => n.endsWith('.mp4'))), 'utf8');
  assert.deepEqual(dubs.map(mp4).sort(), ['plain', 'plain', 'with slide', 'with slide']);
  assert.deepEqual(asked.filter(([name]) => name === 'talk.mp4').map(([, , known]) => known).sort(), [false, true]);
  // Only the language that has a slide is told it is not on.
  assert.deepEqual(dubs.filter((d) => /moving picture/.test(d.note ?? '')).map((d) => d.language), ['Hindi']);
});

test('a dub left out while its MP4 is made stops that at once, and nothing of it is there', async () => {
  const { files, root, api } = setup(['talk.mp4']);
  let begun;
  const started = new Promise((go) => (begun = go));
  let stopped = false;
  const queue = createBatchQueue({
    dir: path.join(root, 'queue3'),
    api,
    extract: async () => null,
    defaults: { modelId: 'eleven_v4' },
    tools: {
      sound: async () => Buffer.alloc(32000), mux: async (_video, _audio, out) => fs.writeFileSync(out, 'plain'), probe: async () => 12, space: async () => null,
      withSlide: ({ out, signal, onProgress }) =>
        new Promise((_done, no) => {
          fs.writeFileSync(out, 'half');
          onProgress(0.5);
          signal.addEventListener('abort', () => {
            stopped = true;
            no(signal.reason);
          });
          begun();
        }),
    },
  });
  made.push(queue);
  await queue.start({ files: [{ path: files[0], languages: ['Hindi'] }], options: { kinds: ['mp4'] } });
  await started;
  const [dub] = queue.state().dubs;
  assert.deepEqual([dub.state, Math.round(dub.progress * 100)], ['writing', 65]);
  queue.skip(dub.id);
  await over(queue);
  await new Promise((done) => setTimeout(done, 50));
  const now = queue.state().dubs[0];
  assert.deepEqual([stopped, now.state, now.note, fs.readdirSync(now.folder).filter((n) => n.endsWith('.mp4'))], [true, 'skip', null, []]);
});

test('a line read again while its MP4 takes long: let go, the project file stays; closed, the files are made after the next start', async () => {
  const { files, root, api } = setup(['talk.mp4'], { good: false });
  let hold = false;
  let begun = () => {};
  const tools = {
    sound: async () => Buffer.alloc(32000), mux: async (_video, _audio, out) => fs.writeFileSync(out, 'plain'), probe: async () => 12, space: async () => null,
    withSlide: async ({ out, signal }) => {
      fs.writeFileSync(out, hold ? 'half' : 'with slide');
      if (!hold) return { made: true, ending: { kind: 'slide', start: 9, end: 12 } };
      begun();
      return new Promise((_done, no) => signal.addEventListener('abort', () => no(signal.reason)));
    },
  };
  const start = async (dir) => {
    hold = false;
    const queue = createBatchQueue({ dir: path.join(root, dir), api, extract: async () => null, defaults: { modelId: 'eleven_v4' }, tools });
    made.push(queue);
    await queue.start({ files: [{ path: files[0], languages: ['Hindi'] }], options: { kinds: ['mp4', 'project'], retake: false } });
    await over(queue);
    const [dub] = queue.state().dubs;
    const project = await queue.keepProject(dub.id, async (to) => fs.writeFileSync(to, 'project'));
    // The line read again, as far as its MP4.
    hold = true;
    const there = new Promise((go) => (begun = go));
    void queue.readFlagged(dub.id, '2').catch(() => {});
    await there;
    return { queue, project, folder: dub.folder };
  };

  const one = await start('queue4');
  await one.queue.clear();
  await new Promise((go) => setTimeout(go, 50));
  assert.equal(fs.readFileSync(one.project, 'utf8'), 'project');
  assert.equal(fs.readFileSync(path.join(one.folder, 'talk.hi.mp4'), 'utf8'), 'with slide');

  const two = await start('queue5');
  await two.queue.settled();
  hold = false;
  fs.writeFileSync(path.join(two.folder, 'made.txt'), '');
  const again = createBatchQueue({ dir: path.join(root, 'queue5'), api, extract: async () => null, defaults: { modelId: 'eleven_v4' }, tools });
  made.push(again);
  await again.open();
  await over(again);
  const [dub] = again.state().dubs;
  assert.deepEqual([dub.state, dub.needsProject, dub.busy, fs.existsSync(two.project)], ['done', true, null, false]);
  assert.equal(dub.flags.some((f) => f.key === '2'), false);
});
