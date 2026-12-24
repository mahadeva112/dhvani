import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { CREDIT_FACTOR, creditsLeft, extensionOf, freeFolder, languageTag, muxVideo, saveSynced, speakersOf, syncSegments, syncTranslated, syncedCues, transcribeFile, translateCues } from './agentDub.js';
import { measureVoiceRates } from './agentFit.js';
import {
  appendToBank,
  autoCastPlan,
  autoDirect,
  firstWordAt,
  genderOfPitch,
  hasEdits,
  isSadhguruVoice,
  madeForOtherLanguage,
  middlePitch,
  notSameRead,
  planRetakes,
  readNeighbours,
  renderPayload,
  sadhguruVoiceFor,
  speakerClipRanges,
  speakerIsSadhguru,
  takeFit,
  takeSamples,
  takesOf,
} from './batchShared.js';
import { ffmpegBinary, isSupportedMedia, isVideoFile, probeDuration } from './media.js';
import { pcmToWav } from './wav.js';
import { diskSpace } from './diskSpace.js';
import { serializeSrt } from './srt.js';
import { logger } from '../logger.js';

/**
 * "Dub many": several files into several languages, start to finish, on the
 * backend. One yes at the start (files, languages, voices, a credit limit),
 * then every dub goes through the steps the app itself runs: transcribe (once
 * a file, whatever the number of languages), pick voices by who speaks,
 * translate, Dub & sync, Auto-fix, the last check, files.
 *
 * A dub that stops never holds up the others. Everything done is on disk at
 * once, so after a restart the work goes on from where it was, and the voice's
 * own clips are kept (clipStore.js), so a line already paid for is not read
 * again. No word is ever changed here: lines that still do not fit are listed
 * for the user to hear.
 *
 * There is one batch at a time. It stays, with what the window needs to open
 * its dubs, until the user starts another.
 */

/** Files listened to, and dubs translated, at the same time. */
const LISTEN_LANES = 2;
const TRANSLATE_LANES = 2;
/** Plans that allow few requests at once voice one dub at a time (each reads two lines at once). */
const SMALL_TIERS = new Set(['free', 'starter', 'creator']);
const VOICE_LANES = 2;
/** Retakes: reads a line may get, and the share of a dub's credits they may take. */
const RETAKES_PER_LINE = 2;
const RETAKE_SHARE = 0.1;
/** A short dub's tenth is less than one line: it may always spend this much. */
const RETAKE_LEAST = 300;
/** Past the tolerance a line is let off by this many seconds before the user is asked to hear it. */
const NOTICED_SECONDS = 0.3;
/** A line that is over this long before the speaker stops leaves them talking in silence; less is only a shorter language. */
const EARLY_SECONDS = 2;
const MAX_FILES = 100;
const MAX_LANGUAGES = 12;
export const FILE_KINDS = ['mp4', 'wav', 'srt', 'project'];

const fail = (message, status = 400, code = 'batch_error') => Object.assign(new Error(message), { status, code });
const ENDED = new Set(['done', 'fail', 'skip']);
/** What a state goes back to when its work was cut short (a pause, a restart). */
const REDO = { translating: 'wait', voicing: 'queued', fitting: 'queued', checking: 'queued', writing: 'queued' };

/* ---------- Small rules (pure, tested) ---------- */

/** How many dubs may be voiced at once on this account. */
export const voiceLanes = (user) => (SMALL_TIERS.has(String(user?.user?.subscription?.tier || '').toLowerCase()) ? 1 : VOICE_LANES);

const kindName = { man: 'man', woman: 'woman', child: 'child', crowd: 'crowd', sadhguru: 'Sadhguru' };

/**
 * A voice for every speaker of one file in one language. Sadhguru has the
 * account's Sadhguru voice; `men` and `women`, when the user picked them, go to
 * the man and the woman heard most; everyone else gets a voice of their kind.
 * The one heard most may keep the app's main voice; a speaker nobody could
 * tell anything about reads in that one's voice, as in the app. Throws, before
 * anything is spent, when Sadhguru or the main speaker would have no voice.
 */
export const castSpeakers = ({ speakers, heard, voices, language, mainVoice = null, men = null, women = null, used = [] }) => {
  const known = new Set(voices.map((v) => v.voice_id));
  const main = known.has(mainVoice) ? mainVoice : null;
  const options = { language, engine: 'elevenlabs', used };
  const list = speakers.map((s, i) => ({ name: s.name, heard: heard?.[s.name] ?? null, ...(i === 0 && main && { voiceId: main }) }));
  for (const [kind, voiceId] of [['man', men], ['woman', women]]) {
    // One from ElevenLabs' public library is not on the account's list yet; it is added when it first reads.
    if (!voiceId) continue;
    const first = list.find((s) => s.heard?.kind === kind && !speakerIsSadhguru(s.name, s.heard));
    if (first) Object.assign(first, { voiceId, picked: true });
  }
  const plan = autoCastPlan(list, voices, options);
  if (plan.missing.some((m) => m.kind === 'sadhguru')) throw fail('This account has no Sadhguru voice. Add it in ElevenLabs, then try again.', 409, 'no_sadhguru_voice');
  const lead = list[0];
  let leadVoice = plan.voices[lead.name] ?? lead.voiceId ?? null;
  // The app's main voice may be Sadhguru's in another language: the dub language's own is taken.
  const leadIs = voices.find((v) => v.voice_id === leadVoice);
  if (leadIs && isSadhguruVoice(leadIs) && madeForOtherLanguage(leadIs, language)) leadVoice = sadhguruVoiceFor(voices, options)?.voice_id ?? leadVoice;
  if (!leadVoice) {
    const missing = plan.missing.find((m) => m.name === lead.name);
    throw fail(missing ? `No ${kindName[missing.kind]}'s voice was found for ${lead.name}. Pick a main voice in Dhvani, then try again.` : `Dhvani could not tell who ${lead.name} is. Pick a main voice in Dhvani, then try again.`, 409, 'no_voice');
  }
  return Object.fromEntries(list.map((s) => [s.name, s === lead ? leadVoice : plan.voices[s.name] ?? (s.picked ? s.voiceId : null) ?? leadVoice]));
};

/** Speakers who read in the main speaker's voice for want of knowing who they are: said with the dub. Null when there are none. */
export const sharedVoiceNote = (speakers, heard, voices) => {
  const lead = speakers[0]?.name;
  const same = speakers.slice(1).map((s) => s.name).filter((name) => voices[name] === voices[lead] && !heard?.[name]?.kind);
  if (!same.length) return null;
  const who = same.length > 1 ? `${same.slice(0, -1).join(', ')} and ${same.at(-1)}` : same[0];
  return `${who} ${same.length > 1 ? 'read' : 'reads'} in ${lead}’s voice: Dhvani could not tell who ${same.length > 1 ? 'they are' : 'that is'}.`;
};

const cueText = (cues, ids, field) => ids.map((id) => cues.find((c) => String(c.id) === String(id))?.[field] || '').filter(Boolean).join(' ');

/**
 * The lines a person should hear: silent, cut off, or off by more than an ear
 * lets pass. Lines the dub has no words for come first of all.
 */
export const linesToHear = (report, cues) => {
  const flags = cues
    .filter((cue) => String(cue.text || '').trim() && !String(cue.translatedText || '').trim())
    .map((cue) => ({ key: `cue:${cue.id}`, why: 'Not translated', at: cue.startTime, from: cue.startTime, to: cue.endTime, dubFrom: null, dubTo: null, source: cue.text, dub: '', read: null }));
  const limit = (report.tolerance ?? 0) + NOTICED_SECONDS;
  for (const unit of report.units || []) {
    const offset = unit.offset ?? 0;
    const [why, read] = unit.silent
      ? ['No sound', 'same']
      : unit.cutOff
        ? ['The last word is cut off', 'same']
        : (unit.overrun ?? 0) > limit
          ? [`${unit.overrun.toFixed(1)} s too long`, 'faster']
          : Math.abs(offset) > limit
            ? [`Starts ${Math.abs(offset).toFixed(1)} s ${offset > 0 ? 'late' : 'early'}`, 'same']
            : unit.short && unit.shortBy > EARLY_SECONDS
              ? [`Ends ${unit.shortBy.toFixed(1)} s early`, 'slower']
              : [null, null];
    if (!why) continue;
    const ids = unit.cueIds || [];
    flags.push({
      key: unit.key,
      why,
      at: unit.srcStart,
      from: unit.srcStart,
      to: unit.srcEnd,
      dubFrom: unit.placedStart ?? null,
      dubTo: unit.placedEnd ?? null,
      source: cueText(cues, ids, 'text'),
      dub: unit.text || cueText(cues, ids, 'translatedText'),
      read,
    });
  }
  return flags;
};

/** Credits for voicing these dub words once, with the few lines Sync reads twice. */
export const voicedCredits = (texts, factor = 1, retaken = 0) => {
  const chars = texts.reduce((sum, t) => sum + String(t || '').length, 0);
  return Math.ceil(chars * factor * (1 + (texts.length ? Math.min(1, retaken / texts.length) : 0)));
};

const cleanOptions = (given = {}) => {
  const id = (value) => (typeof value === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(value) ? value : null);
  const limit = Math.floor(Number(given.limit));
  const factor = Number(given.creditFactor);
  const kinds = (Array.isArray(given.kinds) ? given.kinds : FILE_KINDS).filter((kind) => FILE_KINDS.includes(kind));
  return {
    ask: given.ask === true,
    retake: given.retake !== false,
    limit: Number.isFinite(limit) && limit > 0 ? limit : null,
    kinds,
    men: id(given.men),
    women: id(given.women),
    mainVoice: id(given.mainVoice),
    modelId: typeof given.modelId === 'string' && /^[A-Za-z0-9_.-]{1,64}$/.test(given.modelId) ? given.modelId : null,
    creditFactor: Number.isFinite(factor) && factor > 0 && factor <= 5 ? factor : 1,
    used: Object.fromEntries(
      Object.entries(given.used && typeof given.used === 'object' ? given.used : {}).map(([language, ids]) => [language, (Array.isArray(ids) ? ids : []).map(id).filter(Boolean).slice(0, 200)])
    ),
  };
};

/* ---------- Sound ---------- */

/** Mono samples of `file` from `start`, `seconds` long, at `rate`. */
const readSound = async (file, start, seconds, rate = 16000) => {
  const bin = await ffmpegBinary();
  if (!bin) throw fail('ffmpeg is not available.', 501, 'ffmpeg_missing');
  return new Promise((resolve, reject) => {
    const child = spawn(bin, ['-hide_banner', '-loglevel', 'error', '-ss', String(Math.max(0, start)), '-t', String(seconds), '-i', file, '-vn', '-ac', '1', '-ar', String(rate), '-f', 's16le', '-'], { stdio: ['ignore', 'pipe', 'pipe'] });
    const parts = [];
    let err = '';
    child.stdout.on('data', (d) => parts.push(d));
    child.stderr.on('data', (d) => (err = (err + d).slice(-500)));
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve(Buffer.concat(parts)) : reject(new Error(err.trim() || `ffmpeg exited ${code}`))));
  });
};

const floats = (pcm) => {
  const out = new Float32Array(Math.floor(pcm.length / 2));
  for (let i = 0; i < out.length; i += 1) out[i] = pcm.readInt16LE(i * 2) / 32768;
  return out;
};

/* ---------- The queue ---------- */

export const createBatchQueue = ({ dir, api, extract, defaults = {}, tools = {} }) => {
  const { sound = readSound, mux = muxVideo, probe = probeDuration, space = diskSpace } = tools;
  /** The batch as it is on disk (state.json), or null. */
  let S = null;
  /** What each dub and file is doing now, to tell stale work from its successor. */
  const work = new Map();
  let voicesList = null;
  let lanes = 1;
  let saving = null;
  let opened = null;

  const stateFile = path.join(dir, 'state.json');
  const placeOf = (...rest) => path.join(dir, S.id, ...rest);
  const readJson = async (file) => JSON.parse(await fs.promises.readFile(file, 'utf8'));
  /** Written beside, then put in place: a crash half way leaves the file before it. */
  const writeWhole = async (file, data) => {
    const part = `${file}.${randomUUID().slice(0, 8)}.part`;
    await fs.promises.writeFile(part, data);
    await fs.promises.rename(part, file);
  };
  const writeJson = (file, value) => writeWhole(file, JSON.stringify(value));

  let writes = Promise.resolve();
  const save = () => {
    clearTimeout(saving);
    saving = null;
    const now = S && JSON.stringify(S);
    writes = writes
      .then(async () => {
        await fs.promises.mkdir(dir, { recursive: true });
        if (now) await writeWhole(stateFile, now);
        else await fs.promises.rm(stateFile, { force: true });
      })
      .catch((err) => logger.error(`Dub many: its state could not be saved: ${err.message}`));
    return writes;
  };
  const touch = () => {
    saving ??= setTimeout(save, 500);
    saving.unref?.();
  };

  const fileOf = (dub) => S.files.find((f) => f.id === dub.fileId);
  const dubOf = (id) => {
    const dub = S?.dubs.find((d) => d.id === id);
    if (!dub) throw fail('That dub is not here any more.', 404, 'batch_dub_gone');
    return dub;
  };
  const cuesFile = (file) => placeOf(`${file.id}.json`);
  const dubDir = (dub) => placeOf(dub.id);
  const needsFile = (file) => S.dubs.some((d) => d.fileId === file.id && !ENDED.has(d.state));

  const voices = () => {
    voicesList ??= api.json('/elevenlabs/voices').then(
      ({ voices: list }) => (Array.isArray(list) ? list : []),
      (err) => {
        voicesList = null;
        throw err;
      }
    );
    return voicesList;
  };

  /**
   * Runs one step of a dub or file. `at` is the state while it runs. Work the
   * user stopped, or that a pause sent back, is dropped quietly; a failure is
   * the dub's own and the rest go on.
   */
  const run = (item, at, step) => {
    const token = {};
    work.set(item.id, token);
    const live = () => S && work.get(item.id) === token;
    item.state = at;
    item.progress = 0;
    item.error = null;
    item.errorCode = null;
    touch();
    const check = () => {
      if (!live()) throw Object.assign(new Error('stopped'), { stopped: true });
    };
    void step(check)
      .catch((err) => {
        if (!live()) return;
        // Stopped by a pause: back to where it can go on from, whether or not the pause is over by now.
        if (token.paused && REDO[item.state]) {
          item.state = REDO[item.state];
          return;
        }
        logger.error(`Dub many: ${item.name || `${fileOf(item)?.name} → ${item.language}`} stopped while ${item.state}: ${err.message}`);
        item.failedAt = item.state;
        item.state = 'fail';
        item.error = err.message || String(err);
        item.errorCode = err.code || null;
        if (item.path) for (const dub of S.dubs) if (dub.fileId === item.id && !ENDED.has(dub.state)) Object.assign(dub, { state: 'fail', failedAt: 'listening', error: item.error, errorCode: item.errorCode });
      })
      .finally(() => {
        if (!live()) return;
        work.delete(item.id);
        void save();
        pump();
      });
  };

  const count = (state) => S.dubs.filter((d) => d.state === state).length;
  const pump = () => {
    if (!S || S.paused) return;
    let listening = S.files.filter((f) => f.state === 'now').length;
    for (const file of S.files) {
      if (listening >= LISTEN_LANES) break;
      if (file.state !== 'wait' || !needsFile(file)) continue;
      listening += 1;
      run(file, 'now', (check) => listen(file, check));
    }
    for (const dub of S.dubs) {
      if (work.has(dub.id)) continue;
      if (dub.state === 'wait' && fileOf(dub).state === 'done' && count('translating') < TRANSLATE_LANES) run(dub, 'translating', (check) => translate(dub, check));
      else if (dub.state === 'queued' && dub.voiced) run(dub, 'fitting', (check) => finish(dub, check));
      else if (dub.state === 'queued' && count('voicing') < lanes) run(dub, 'voicing', (check) => voice(dub, check));
    }
  };

  /* ---------- A file: its transcript, and who its speakers are ---------- */

  const hear = async (file, cues, name) => {
    const ranges = speakerClipRanges(cues, name);
    if (!ranges.length) return null;
    const gap = Buffer.alloc(8000);
    const parts = [];
    for (const range of ranges) parts.push(await sound(file.path, range.start, range.end - range.start), gap);
    const pcm = Buffer.concat(parts);
    const clip = placeOf(`hear-${randomUUID()}.wav`);
    try {
      await fs.promises.writeFile(clip, pcmToWav(pcm, { sampleRate: 16000 }));
      const heard = await api.json('/gemini/speaker-voice', { method: 'POST', file: { field: 'file', path: clip, name: 'speaker.wav' } });
      const gender = heard.voice === 'man' || heard.voice === 'woman' ? heard.voice : null;
      return { voice: gender, kind: ['man', 'woman', 'child', 'crowd'].includes(heard.kind) ? heard.kind : gender, sure: Number(heard.sure) || 0, sadhguru: Number(heard.sadhguru) || 0 };
    } catch (err) {
      logger.warn(`Dub many: ${file.name}, ${name} is told by pitch, the model could not be asked: ${err.message}`);
      const gender = genderOfPitch(middlePitch(floats(pcm), 16000));
      return gender ? { voice: gender, kind: gender, sure: 0.7, sadhguru: 0, byPitch: true } : null;
    } finally {
      await fs.promises.rm(clip, { force: true }).catch(() => {});
    }
  };

  const listen = async (file, check) => {
    const made = await transcribeFile(
      { file: file.path, name: file.name, isVideo: file.isVideo, size: file.size, sourceLanguage: '' },
      { api, ...(extract && { extract }), onProgress: (event) => {
        if (event.type === 'progress' && Number.isFinite(event.progress)) file.progress = Math.min(0.95, Math.max(file.progress, event.progress * 0.95));
      } }
    );
    check();
    const speakers = speakersOf(made.cues);
    const heard = {};
    for (const s of speakers) {
      heard[s.name] = await hear(file, made.cues, s.name);
      check();
    }
    await writeJson(cuesFile(file), { ...made, speakers, heard });
    check();
    Object.assign(file, { state: 'done', progress: 1, duration: made.duration || file.duration, lines: made.cues.length, speakers: speakers.length, chars: made.cues.reduce((sum, c) => sum + String(c.text || '').length, 0) });
  };

  /* ---------- A dub: words ---------- */

  const translate = async (dub, check) => {
    const file = fileOf(dub);
    const source = await readJson(cuesFile(file));
    dub.voices = castSpeakers({
      speakers: source.speakers,
      heard: source.heard,
      voices: await voices(),
      language: dub.language,
      mainVoice: S.options.mainVoice,
      men: S.options.men,
      women: S.options.women,
      used: S.options.used[dub.language],
    });
    dub.castNote = sharedVoiceNote(source.speakers, source.heard, dub.voices);
    check();
    const ids = [...new Set(Object.values(dub.voices))];
    const key = (id) => `${dub.language}:${id}`;
    const unread = ids.filter((id) => !S.rates[key(id)]);
    if (unread.length) {
      const read = await measureVoiceRates({ voiceIds: unread, language: dub.language, modelId: S.options.modelId }, { api, log: (line) => logger.warn(`Dub many: ${line}`) });
      for (const [id, rate] of Object.entries(read)) S.rates[key(id)] = rate;
      check();
    }
    dub.jobId = `batch-${randomUUID()}`;
    const translated = await translateCues(
      { cues: source.cues, sourceLanguage: source.detectedLanguage || '', targetLanguage: dub.language, voices: dub.voices, mainVoice: dub.voices[source.speakers[0].name], several: source.speakers.length > 1, rates: ratesOf(dub), jobId: dub.jobId },
      { api, onProgress: (share) => (dub.progress = Math.max(dub.progress, share)) }
    );
    check();
    await fs.promises.mkdir(dubDir(dub), { recursive: true });
    await writeJson(path.join(dubDir(dub), 'words.json'), { cues: translated.cues, srt: translated.translatedSrt || '' });
    check();
    dub.state = S.options.ask ? 'ask' : 'queued';
    dub.progress = 0;
  };

  const ratesOf = (dub) => Object.fromEntries(Object.values(dub.voices).flatMap((id) => (S.rates[`${dub.language}:${id}`] ? [[id, S.rates[`${dub.language}:${id}`]]] : [])));

  /* ---------- A dub: voice ---------- */

  const committed = (except) =>
    S.dubs.filter((d) => d !== except && d.state === 'voicing').reduce((sum, d) => sum + (d.expected || 0), 0);

  const voice = async (dub, check) => {
    const file = fileOf(dub);
    const [source, words] = await Promise.all([readJson(cuesFile(file)), readJson(path.join(dubDir(dub), 'words.json'))]);
    const texts = words.cues.map((c) => c.translatedText || '');
    const factor = S.options.creditFactor;
    dub.expected = voicedCredits(texts, factor) + (S.options.retake ? Math.ceil(voicedCredits(texts, factor) * RETAKE_SHARE) : 0);
    const free = S.options.limit === null ? Infinity : S.options.limit - S.spent - committed(dub);
    if (dub.expected > free) throw fail(`This dub needs about ${dub.expected.toLocaleString('en-US')} credits and ${Math.max(0, Math.round(free)).toLocaleString('en-US')} are left of your limit.`, 402, 'batch_limit');
    dub.seed ??= Math.floor(Math.random() * 2 ** 31);
    // Paused or left out while its words were read: nothing is asked of the voice.
    check();
    if (work.get(dub.id)?.paused) throw fail('Paused.', 499, 'cancelled');
    dub.jobId = `batch-${randomUUID()}`;
    const mainVoice = dub.voices[source.speakers[0].name];
    const several = source.speakers.length > 1;
    const { synced, outputFormat } = await syncTranslated(
      { segments: syncSegments(words.cues), duration: file.duration, language: dub.language, voices: dub.voices, mainVoice, several, rates: ratesOf(dub), modelId: S.options.modelId, jobId: dub.jobId, seed: dub.seed },
      {
        api,
        log: (line) => logger.info(`Dub many: ${file.name} → ${dub.language}: ${line}`),
        onProgress: (share, _message, progress) => {
          if (dub.state !== 'voicing') return;
          dub.progress = Math.max(dub.progress, share);
          if (progress?.unitsToVoice) dub.count = [progress.unitsVoiced || 0, progress.unitsToVoice];
        },
      }
    );
    // Paid for whatever happens next, so it is counted even when the user has just stopped it.
    if (S?.dubs.includes(dub)) S.spent += voicedCredits((synced.report?.units || []).map((u) => u.text), factor, synced.report?.summary?.retaken || 0);
    check();
    const kept = await saveSynced(synced, dubDir(dub), { api, outputFormat });
    await writeJson(path.join(dubDir(dub), 'dub.json'), { ...kept, baseReport: kept.report, edits: null, takes: null, modelId: S.options.modelId, mainVoice, several });
    check();
    dub.voiced = true;
    if (dub.count) dub.count = [dub.count[1], dub.count[1]];
    dub.state = 'fitting';
    dub.progress = 0;
    void save();
    // The voice is free: the next dub starts while this one is fitted.
    pump();
    await finish(dub, check);
  };

  /* ---------- A dub: fit, check, files ---------- */

  const openDub = async (dub) => {
    const kept = await readJson(path.join(dubDir(dub), 'dub.json'));
    const bankBlob = new Blob([await fs.promises.readFile(path.join(dubDir(dub), 'bank.bin'))], { type: 'audio/wav' });
    return { ...kept, bankBlob };
  };

  /** A call that needs the dub's lines on the server: sent again when it no longer has them. */
  const withBank = async (d, call) => {
    try {
      return await call();
    } catch (err) {
      if (err.code !== 'edit_bank_missing') throw err;
      await api.json(`/sync/edit/banks/${encodeURIComponent(d.bank.bankId)}`, { method: 'PUT', raw: { data: Buffer.from(await d.bankBlob.arrayBuffer()), type: 'audio/wav' } });
      return call();
    }
  };

  const direct = (d, more = {}) => {
    const { outcome, updates } = autoDirect({ syncBank: d.bank, syncBaseReport: d.baseReport, syncEdits: d.edits, syncTakes: d.takes, ...more });
    if (updates) Object.assign(d, { bank: updates.syncBank, baseReport: updates.syncBaseReport, edits: updates.syncEdits, report: updates.syncReport, takes: updates.syncTakes, changed: true });
    return outcome;
  };

  /**
   * One new read of a line, in its own words, kept with the line's takes.
   * Answers { fits, rejected } or null when the line has no sound to go by.
   */
  const readLine = async (dub, d, key, { direction, text }, nth) => {
    const n = d.baseReport.units.findIndex((u) => u.key === key);
    const unit = d.baseReport.units[n];
    const line = d.bank.lines.find((l) => l.key === key);
    if (!unit || !line) return null;
    const near = readNeighbours(d.baseReport.units, n, d.several);
    const said = (at) => (at === null ? undefined : d.baseReport.units[at].text);
    const words = text || unit.pausedText || unit.text;
    const voiced = await withBank(d, () =>
      api.json('/sync/takes', {
        method: 'POST',
        json: {
          bankId: d.bank.bankId,
          line: { bankStart: line.bankStart, length: line.length, gain: line.gain, text: words, speaker: line.speaker, previousText: said(near.before)?.slice(-300), nextText: said(near.after)?.slice(0, 300), readCount: d.baseReport.units.length },
          // From the dub's own seed, so a read cut short by a restart comes from the clips kept.
          seeds: [((dub.seed || 1) + 7919 * (n + 1) + 104729 * (nth + 1)) % 2 ** 31],
          direction,
          join: d.baseReport.join,
          matchLoudness: false,
          voiceId: d.mainVoice,
          modelId: d.modelId,
          outputFormat: d.bank.outputFormat,
          language: dub.language,
          tuneStability: true,
          steady: true,
          ...(d.several && { multiSpeaker: true, cast: Object.fromEntries(Object.entries(dub.voices).map(([speaker, voiceId]) => [speaker, { voiceId, modelId: d.modelId }])) }),
        },
      })
    );
    S.spent += voicedCredits([words], S.options.creditFactor);
    const added = await api.buffer(`/sync/audio/${encodeURIComponent(voiced.audioId)}`);
    const { sampleRate, float } = d.bank;
    const had = takesOf(d.takes, line, unit, sampleRate);
    d.bankBlob = await appendToBank(d.bankBlob, new Blob([added.buffer]), { sampleRate, float, baseLength: voiced.baseLength });
    d.bank = { ...d.bank, bankId: voiced.bankId };
    d.changed = true;
    const takes = voiced.takes.map((take) => ({
      id: `${take.seed.toString(36)}-${take.bankStart.toString(36)}`,
      kind: 'line',
      bankStart: take.bankStart,
      length: take.length,
      lead: take.lead,
      speech: take.speech,
      gain: take.gain,
      hash: take.hash,
      cutOff: take.cutOff,
      cuts: [],
      crossfade: 0,
      dropped: 0,
      seed: take.seed,
      direction,
      ...(take.words?.length && { words: take.words, ...(take.gaps && { gaps: take.gaps }) }),
      ...(line.speaker && { speaker: line.speaker }),
      text: unit.text,
      ...(words !== unit.text && { spoken: words }),
    }));
    d.takes = { ...(d.takes || {}), [key]: { takes: [...had.takes, ...takes], active: had.active } };
    const playing = had.takes.find((t) => t.id === had.active);
    const was = playing ? await takeSamples(d.bankBlob, playing, float) : null;
    const rejected = [];
    for (const take of takes) if (was && notSameRead(was, await takeSamples(d.bankBlob, take, float), sampleRate)) rejected.push(take.id);
    const nextStart = d.baseReport.units[n + 1]?.srcStart ?? null;
    const fits = takes.some((take) => !rejected.includes(take.id) && takeFit(take, unit, firstWordAt(line, d.edits, sampleRate), nextStart, d.baseReport.tolerance).tone === 'fits');
    return { fits, rejected };
  };

  /** Lines a new read could bring in, read again in the same words, up to their share of the credits. */
  const readAgain = async (dub, d, outcome, check) => {
    const factor = S.options.creditFactor;
    const share = Math.max(RETAKE_LEAST, Math.ceil(voicedCredits(d.baseReport.units.map((u) => u.text), factor) * RETAKE_SHARE));
    const ceiling = Math.min(share, S.options.limit === null ? Infinity : S.options.limit - S.spent - committed(dub));
    const plans = planRetakes(outcome.left, d.baseReport, { perLine: RETAKES_PER_LINE, ceiling }, factor);
    const rejected = [];
    const retaken = {};
    let credits = 0;
    for (const [i, plan] of plans.entries()) {
      for (const [nth, ask] of plan.asks.entries()) {
        if (credits + plan.creditsEach > ceiling) break;
        const read = await readLine(dub, d, plan.key, ask, nth).catch((err) => {
          logger.warn(`Dub many: a line of ${fileOf(dub)?.name} → ${dub.language} could not be read again: ${err.message}`);
          return null;
        });
        check();
        if (!read) break;
        credits += plan.creditsEach;
        retaken[plan.key] = (retaken[plan.key] ?? 0) + 1;
        rejected.push(...read.rejected);
        if (read.fits) break;
      }
      dub.progress = Math.max(dub.progress, ((i + 1) / plans.length) * 0.9);
    }
    return Object.keys(retaken).length ? direct(d, { rejectedTakes: rejected, retaken }) : outcome;
  };

  /** The dub rendered with what was changed, and all of it kept. */
  const keepDub = async (dub, d) => {
    const at = dubDir(dub);
    if (d.changed) {
      const { lines, parts } = renderPayload(d.bank, d.edits);
      const several = Boolean(d.baseReport.mix);
      const rendered = await withBank(d, () =>
        api.json('/sync/edit/render', {
          method: 'POST',
          json: { bankId: d.bank.bankId, sampleRate: d.bank.sampleRate, lines, speakerGains: d.bank.speakerGains, parts, sourceDuration: fileOf(dub).duration, edgeFade: d.baseReport.join?.edgeFade ?? 0, multiSpeaker: several, peak: d.baseReport.mix?.peak, keep: true },
        })
      );
      const kept = await saveSynced({ ...rendered, bank: null }, at, { api, outputFormat: d.bank.outputFormat });
      if (rendered.report?.mix) d.report = { ...d.report, mix: rendered.report.mix };
      Object.assign(d, { mix: kept.mix, stems: kept.stems });
      await writeWhole(path.join(at, 'bank.bin'), Buffer.from(await d.bankBlob.arrayBuffer()));
    }
    const { bankBlob: _blob, changed: _changed, ...plain } = d;
    await writeJson(path.join(at, 'dub.json'), plain);
    d.changed = false;
  };

  const measure = (dub, d, cues) => {
    const units = d.report.units || [];
    const ok = new Set((dub.flags || []).filter((f) => f.ok).map((f) => f.key));
    dub.flags = linesToHear(d.report, cues).map((flag) => ({ ...flag, ok: ok.has(flag.key) }));
    dub.fit = units.length ? Math.round((units.filter((u) => u.inSync).length / units.length) * 100) : null;
  };

  const finish = async (dub, check) => {
    const words = await readJson(path.join(dubDir(dub), 'words.json'));
    const d = await openDub(dub);
    if (!d.edits && !d.takes) {
      const outcome = direct(d);
      check();
      if (S.options.retake) await readAgain(dub, d, outcome, check);
    }
    check();
    dub.state = 'checking';
    dub.progress = 0.3;
    await keepDub(dub, d);
    check();
    measure(dub, d, words.cues);
    dub.state = 'writing';
    dub.progress = 0;
    await writeFiles(dub, d, words.cues);
    check();
    dub.state = 'done';
    dub.progress = 1;
    dub.finishedAt = Date.now();
    logger.info(`Dub many: ${fileOf(dub).name} → ${dub.language} done, ${dub.fit ?? 0}% in sync, ${dub.flags.length} to hear.`);
  };

  /**
   * A file of the dub in its folder. The one written before is replaced only
   * while it is as it was left here; one the user has changed stays, and the
   * new one goes beside it.
   */
  const put = async (dub, kind, ext, make) => {
    dub.files ??= {};
    const file = fileOf(dub);
    const name = `${file.name}.${languageTag(dub.language)}`;
    const before = dub.files[kind];
    const stat = before && (await fs.promises.stat(before.path).catch(() => null));
    const ours = stat && stat.size === before.size && stat.mtimeMs === before.time;
    let target = ours ? before.path : null;
    for (let n = 1; !target; n += 1) {
      const candidate = path.join(dub.folder, `${name}${n > 1 ? `-${n}` : ''}${ext}`);
      if (!fs.existsSync(candidate)) target = candidate;
    }
    const part = path.join(dub.folder, `${name}.part${ext}`);
    try {
      await fs.promises.rm(part, { force: true });
      await make(part);
      await fs.promises.rename(part, target);
    } finally {
      await fs.promises.rm(part, { force: true }).catch(() => {});
    }
    const made = await fs.promises.stat(target);
    dub.files[kind] = { path: target, size: made.size, time: made.mtimeMs };
  };

  const writeFiles = async (dub, d, cues) => {
    const file = fileOf(dub);
    const mix = path.join(dubDir(dub), d.mix.file);
    if (!dub.folder || !fs.existsSync(dub.folder)) {
      // A file sent from a browser is in a folder of ours already (routes/batch.js): no second one inside it.
      const beside = path.dirname(file.path);
      const parent = path.basename(path.dirname(beside)) === 'DHVANI' ? beside : path.join(beside, 'DHVANI');
      dub.folder = freeFolder(parent, `${file.name}-${languageTag(dub.language)}`);
      await fs.promises.mkdir(dub.folder, { recursive: true });
      dub.files = {};
    }
    const kinds = new Set(S.options.kinds);
    if (kinds.has('wav')) await put(dub, 'wav', extensionOf(d.mix.contentType), (to) => fs.promises.copyFile(mix, to));
    dub.progress = 0.3;
    if (kinds.has('srt')) await put(dub, 'srt', '.srt', (to) => fs.promises.writeFile(to, serializeSrt(syncedCues(cues, d.report), { field: 'translatedText' })));
    dub.note = null;
    if (kinds.has('mp4') && file.isVideo) {
      try {
        await put(dub, 'mp4', '.mp4', (to) => mux(file.path, mix, to));
      } catch (err) {
        logger.warn(`Dub many: the MP4 of ${file.name} → ${dub.language} could not be made: ${err.message}`);
        dub.note = `The MP4 could not be made: ${err.message}`;
      }
    }
    // The window makes the project file (the app's own format) and hands it over: see projectTarget.
    dub.wantsProject = kinds.has('project');
  };

  /* ---------- What the user does ---------- */

  const describe = async (given) => {
    if (typeof given !== 'string' || !given.trim()) throw fail('Give the file to dub.');
    const file = path.resolve(given);
    const stat = await fs.promises.stat(file).catch(() => null);
    if (!stat?.isFile()) throw fail(`There is no file at ${file}.`, 404, 'no_file');
    if (!isSupportedMedia(path.basename(file))) throw fail(`${path.basename(file)} is not a video or audio file Dhvani reads.`, 400, 'bad_file');
    return { path: file, name: path.parse(file).name, isVideo: isVideoFile(path.basename(file)), size: stat.size, duration: (await probe(file).catch(() => 0)) || 0 };
  };

  /** Stops a sync; asked in the moment before it has begun, there is nothing to stop yet, so it is asked again. */
  const cancelSync = async (jobId) => {
    for (let n = 0; n < 5; n += 1) {
      try {
        await api.json(`/sync/jobs/${encodeURIComponent(jobId)}/cancel`, { method: 'POST', json: {} });
        return;
      } catch {
        await new Promise((r) => setTimeout(r, 400));
        if (!S?.dubs.some((d) => d.jobId === jobId && d.state === 'voicing') && n > 1) return;
      }
    }
  };

  const stopWork = (dub) => {
    const state = dub.state;
    if (state === 'translating' && dub.jobId) void api.json(`/pipeline/retranslate/${encodeURIComponent(dub.jobId)}`, { method: 'DELETE' }).catch(() => {});
    if (state === 'voicing' && dub.jobId) void cancelSync(dub.jobId);
  };

  const refreshLanes = async () => {
    const user = await api.json('/elevenlabs/user').catch(() => null);
    lanes = voiceLanes(user);
    return user;
  };

  const publicDub = (d) => ({
    id: d.id,
    fileId: d.fileId,
    language: d.language,
    state: d.state,
    progress: d.progress || 0,
    count: d.count || null,
    voices: d.voices || null,
    fit: d.fit ?? null,
    flags: d.flags || [],
    error: d.error || null,
    errorCode: d.errorCode || null,
    failedAt: d.failedAt || null,
    note: [d.castNote, d.note].filter(Boolean).join(' ') || null,
    busy: d.busy || null,
    folder: d.folder || null,
    files: Object.keys(d.files || {}),
    needsProject: d.state === 'done' && Boolean(d.wantsProject) && !d.files?.project,
    projectId: d.projectId || null,
  });

  const state = () =>
    S && {
      id: S.id,
      startedAt: S.startedAt,
      paused: S.paused,
      over: S.dubs.every((d) => ENDED.has(d.state)),
      spent: S.spent,
      lanes,
      options: { ask: S.options.ask, retake: S.options.retake, limit: S.options.limit, kinds: S.options.kinds, creditFactor: S.options.creditFactor },
      files: S.files.map((f) => ({ id: f.id, name: f.name, isVideo: f.isVideo, duration: f.duration, state: f.state, progress: f.progress || 0, lines: f.lines ?? null, speakers: f.speakers ?? null, chars: f.chars ?? null, error: f.error || null })),
      dubs: S.dubs.map(publicDub),
    };

  let starting = false;
  const start = async (given = {}) => {
    if (starting) throw fail('Dub many is already starting.', 409, 'batch_running');
    starting = true;
    try {
      return await begin(given);
    } finally {
      starting = false;
    }
  };

  const begin = async ({ files, options }) => {
    if (S && !S.dubs.every((d) => ENDED.has(d.state))) throw fail('Dub many is still working. Wait for it, or stop it first.', 409, 'batch_running');
    const asked = (Array.isArray(files) ? files : []).slice(0, MAX_FILES);
    const listed = [];
    for (const [n, item] of asked.entries()) {
      const languages = [...new Set((Array.isArray(item?.languages) ? item.languages : []).filter((l) => typeof l === 'string' && /^[\p{L} ()-]{2,40}$/u.test(l)))].slice(0, MAX_LANGUAGES);
      if (languages.length) listed.push({ ...(await describe(item.path)), id: `f${n + 1}`, state: 'wait', progress: 0, languages });
    }
    if (!listed.length) throw fail('Pick at least one file and one language.');
    const clean = cleanOptions(options);
    if (!clean.kinds.length) throw fail('Pick at least one kind of file to make.');
    clean.modelId ??= defaults.modelId || null;
    const room = await space(path.dirname(dir));
    if (room?.low) throw fail(`${room.drive} is almost full. Make some room on it first: dubs are large files.`, 507, 'disk_full');
    const old = S;
    voicesList = null;
    const dubs = listed.flatMap((f) => f.languages.map((language, n) => ({ id: `${f.id}-${n + 1}-${languageTag(language)}`, fileId: f.id, language, state: 'wait', progress: 0 })));
    S = { version: 1, id: randomUUID(), startedAt: Date.now(), paused: false, spent: 0, rates: {}, options: clean, files: listed.map(({ languages: _l, ...f }) => f), dubs };
    await fs.promises.mkdir(placeOf(), { recursive: true });
    await save();
    if (old) await fs.promises.rm(path.join(dir, old.id), { recursive: true, force: true }).catch(() => {});
    await refreshLanes();
    pump();
    return state();
  };

  const pause = () => {
    if (!S) return null;
    S.paused = true;
    // What is being voiced stops now; its finished lines are kept. Listening and translating end by themselves.
    for (const dub of S.dubs) {
      if (dub.state !== 'voicing') continue;
      if (work.has(dub.id)) work.get(dub.id).paused = true;
      stopWork(dub);
    }
    void save();
    return state();
  };

  const resume = () => {
    if (!S) return null;
    S.paused = false;
    void save();
    void refreshLanes().finally(pump);
    return state();
  };

  const skip = (id) => {
    const dub = dubOf(id);
    if (dub.state === 'done') throw fail('This dub is already made.', 409);
    stopWork(dub);
    work.delete(dub.id);
    dub.state = 'skip';
    void save();
    pump();
    return state();
  };

  const retry = (id) => {
    const dub = dubOf(id);
    if (dub.state !== 'fail') return state();
    const file = fileOf(dub);
    if (file.state === 'fail') {
      // The file itself was the trouble: every dub of it goes on.
      file.state = 'wait';
      for (const other of S.dubs) if (other.fileId === file.id && other.failedAt === 'listening' && other.state === 'fail') Object.assign(other, { state: 'wait', error: null, errorCode: null });
    }
    if (dub.state === 'fail') {
      dub.state = dub.failedAt === 'translating' || dub.failedAt === 'listening' ? 'wait' : 'queued';
      dub.error = null;
      dub.errorCode = null;
    }
    // A voice added or changed on the account since is seen.
    voicesList = null;
    void save();
    pump();
    return state();
  };

  const allow = (ids) => {
    for (const dub of S?.dubs || []) if (dub.state === 'ask' && (!ids || ids.includes(dub.id))) dub.state = 'queued';
    void save();
    pump();
    return state();
  };

  /** A higher limit, and the dubs it had stopped go on. */
  const setLimit = (value) => {
    if (!S) return null;
    const limit = Math.floor(Number(value));
    if (!(limit > 0)) throw fail('Give the credit limit as a number.');
    S.options.limit = limit;
    for (const dub of S.dubs) if (dub.state === 'fail' && dub.errorCode === 'batch_limit') Object.assign(dub, { state: 'queued', error: null, errorCode: null });
    void save();
    pump();
    return state();
  };

  const wordsOf = async (id) => {
    const { cues } = await readJson(path.join(dubDir(dubOf(id)), 'words.json'));
    return { lines: cues.map((c) => ({ id: String(c.id), start: c.startTime, speaker: c.speaker || '', source: c.text || '', dub: c.translatedText || '' })) };
  };

  /** The user's own changes to the words, before they are voiced. */
  const setWords = async (id, changes) => {
    const dub = dubOf(id);
    if (dub.state !== 'ask') throw fail('These words are already being voiced.', 409, 'words_in_use');
    const file = path.join(dubDir(dub), 'words.json');
    const words = await readJson(file);
    const given = new Map(Object.entries(changes && typeof changes === 'object' ? changes : {}).filter(([, text]) => typeof text === 'string'));
    words.cues = words.cues.map((cue) => {
      const text = given.get(String(cue.id))?.replace(/\s+/g, ' ').trim().slice(0, 4000);
      if (text === undefined || text === cue.translatedText) return cue;
      // Pause marks were placed in the old words.
      const { pausedText: _marks, ...rest } = cue;
      return { ...rest, translatedText: text };
    });
    words.srt = serializeSrt(words.cues, { field: 'translatedText' });
    await writeJson(file, words);
    return wordsOf(id);
  };

  const soundsRight = (id, key) => {
    const flag = dubOf(id).flags?.find((f) => f.key === key);
    if (flag) flag.ok = true;
    void save();
    return state();
  };

  /** One line of a finished dub read again, put in when it is better, and the files made anew. */
  const readFlagged = async (id, key) => {
    const dub = dubOf(id);
    if (dub.state !== 'done') throw fail('This dub is not finished yet.', 409);
    if (dub.projectId) throw fail('This dub is open in Dhvani as a project: read the line again there.', 409, 'batch_opened');
    if (dub.busy) throw fail('Another line of this dub is being read. Wait a moment.', 409, 'batch_busy');
    const flag = dub.flags.find((f) => f.key === key);
    if (!flag?.read) throw fail('This line cannot be read again here. Open the dub in Dhvani.', 409);
    dub.busy = key;
    try {
      const words = await readJson(path.join(dubDir(dub), 'words.json'));
      const d = await openDub(dub);
      flag.reads = (flag.reads || 0) + 1;
      const read = await readLine(dub, d, key, { direction: flag.read }, 10 + flag.reads);
      if (!read) throw fail('This line has no sound to read from. Open the dub in Dhvani and Sync it again.', 409);
      direct(d, { rejectedTakes: read.rejected, retaken: { [key]: flag.reads } });
      const { reads } = flag;
      await keepDub(dub, d);
      measure(dub, d, words.cues);
      const still = dub.flags.find((f) => f.key === key);
      if (still) still.reads = reads;
      await writeFiles(dub, d, words.cues);
      // The project file beside them is of the dub before: the window makes it again.
      if (dub.files.project) {
        await fs.promises.rm(dub.files.project.path, { force: true });
        delete dub.files.project;
      }
    } finally {
      dub.busy = null;
      void save();
    }
    return state();
  };

  /** A few seconds to hear: the original's, or the dub's. */
  const clip = async (id, which, from, to) => {
    const dub = dubOf(id);
    const start = Math.max(0, Number(from) || 0);
    const seconds = Math.min(60, Math.max(0.2, (Number(to) || 0) - start));
    const file = which === 'original' ? fileOf(dub).path : path.join(dubDir(dub), (await readJson(path.join(dubDir(dub), 'dub.json'))).mix.file);
    return pcmToWav(await sound(file, Math.max(0, start - 0.15), seconds + 0.3, 24000), { sampleRate: 24000 });
  };

  /** Everything the window needs to make the project (services/agentJobs.ts AgentImportData). */
  const importData = async (id) => {
    const dub = dubOf(id);
    if (dub.state !== 'done') throw fail('The dub is not finished.', 409);
    const file = fileOf(dub);
    const [source, words, d] = await Promise.all([readJson(cuesFile(file)), readJson(path.join(dubDir(dub), 'words.json')), readJson(path.join(dubDir(dub), 'dub.json'))]);
    return {
      job: { jobId: dub.id, client: 'Dub many', name: file.name, targetLanguage: dub.language },
      plan: { name: file.name, fileName: path.basename(file.path), isVideo: file.isVideo, size: file.size, duration: file.duration, sourceLanguage: '', detectedLanguage: source.detectedLanguage || '', targetLanguage: dub.language, originalSrt: source.originalSrt || '' },
      cues: words.cues,
      translatedSrt: words.srt,
      voices: dub.voices,
      sync: { report: d.report, baseReport: d.baseReport, edits: hasEdits(d.edits) ? d.edits : null, takes: d.takes, bank: d.bank, bankContentType: d.bankContentType, mix: d.mix, stems: d.stems, outputFormat: d.bank.outputFormat, modelId: d.modelId, mainVoice: d.mainVoice },
    };
  };

  /** A file of the dub the window may read: the source, the mix, the bank, a stem. */
  const fileFor = async (id, kind) => {
    const dub = dubOf(id);
    if (kind === 'source') return { file: fileOf(dub).path, contentType: null };
    const d = await readJson(path.join(dubDir(dub), 'dub.json'));
    if (kind === 'mix') return { file: path.join(dubDir(dub), d.mix.file), contentType: d.mix.contentType };
    if (kind === 'bank') return { file: path.join(dubDir(dub), 'bank.bin'), contentType: 'audio/wav' };
    const stem = d.stems[Number(/^stem-(\d+)$/.exec(kind)?.[1] ?? NaN)];
    if (!stem) throw fail('No such file.', 404);
    return { file: path.join(dubDir(dub), stem.file), contentType: stem.contentType };
  };

  /** The project file the window made, put with the dub's other files. */
  const keepProject = async (id, write) => {
    const dub = dubOf(id);
    if (dub.state !== 'done' || !dub.folder) throw fail('The dub is not finished.', 409);
    await put(dub, 'project', '.dhvani', write);
    void save();
    return dub.files.project.path;
  };

  const setProject = (id, projectId) => {
    dubOf(id).projectId = typeof projectId === 'string' ? projectId.slice(0, 80) : null;
    void save();
    return state();
  };

  const folderOf = (id) => {
    const { folder } = dubOf(id);
    if (!folder || !fs.existsSync(folder)) throw fail('That folder is not there any more.', 410, 'folder_gone');
    return folder;
  };

  /** Stops what is running and lets go of the batch. The files made stay where they are. */
  const clear = async () => {
    if (!S) return null;
    for (const dub of S.dubs) stopWork(dub);
    const { id } = S;
    work.clear();
    S = null;
    await save();
    await fs.promises.rm(path.join(dir, id), { recursive: true, force: true }).catch(() => {});
    return null;
  };

  /** After a start: what was being done goes on from its last finished step. */
  const open = () =>
    (opened ??= (async () => {
      const kept = await readJson(stateFile).catch(() => null);
      if (!kept || kept.version !== 1 || S) return;
      S = kept;
      for (const file of S.files) if (file.state === 'now') file.state = 'wait';
      for (const dub of S.dubs) {
        dub.busy = null;
        if (REDO[dub.state]) dub.state = REDO[dub.state];
      }
      if (S.dubs.every((d) => ENDED.has(d.state))) return;
      logger.info(`Dub many: ${S.dubs.filter((d) => !ENDED.has(d.state)).length} dubs left from before${S.paused ? ', paused' : ' go on'}.`);
      await refreshLanes();
      pump();
    })());

  /** Whether the batch has a dub made from this file. */
  const uses = (file) => Boolean(S?.files.some((f) => f.path === file));

  return { open, state, uses, describe, start, pause, resume, skip, retry, allow, setLimit, wordsOf, setWords, soundsRight, readFlagged, clip, importData, fileFor, keepProject, setProject, folderOf, clear, settled: () => writes };
};

/** Credits still on the account, null when it may go past its limit: for the window's estimate. */
export { creditsLeft, CREDIT_FACTOR };
