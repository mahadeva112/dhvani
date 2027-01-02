import { fitJoin, measureVoiceRates, translationRates } from './agentFit.js';
import { planCueCommas } from './voiceCommas.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import http from 'node:http';
import { isSupportedMedia, isVideoFile, ffmpegBinary, probeDuration, extractAudioTrack } from './media.js';
import { config } from '../env.js';
import { makeWithEndSlide, noSlideNote } from './endSlideVideo.js';
import { serializeSrt } from './srt.js';
import { logger } from '../logger.js';

/**
 * A whole dub asked for by an AI app (the dhvani MCP server's dub tools):
 * plan, start, follow, stop, collect the files.
 *
 * It runs the same steps the app runs, on the backend's own routes, with the
 * app's default settings: transcribe with speakers (stray voices folded),
 * Full translation, Dub & sync one line at a time (phrase precision, Natural
 * joins, Neutral expression, WAV 48 kHz or the best the plan allows). Sync
 * never changes a word. The files go in a new folder beside the source; no
 * file is ever replaced. The open Dhvani window picks the finished dub up as
 * a project (GET .../import), so it can be reviewed and fixed there.
 *
 * Plans and jobs live in memory: a backend restart forgets them.
 */

const PLAN_TTL_MS = 6 * 60 * 60 * 1000;
const JOB_TTL_MS = 24 * 60 * 60 * 1000;
const POLL_MS = 1000;
/** Characters voiced for each source character: the dub language's length, plus retakes of lines cut off or too long. */
export const CREDIT_FACTOR = 1.5;
const OUTPUT_FORMATS = ['pcm_48000', 'mp3_44100_192', 'mp3_44100_128'];
/** File-name codes for the common dub languages. */
const ISO = { english: 'en', hindi: 'hi', bengali: 'bn', tamil: 'ta', telugu: 'te', kannada: 'kn', malayalam: 'ml', marathi: 'mr', gujarati: 'gu', punjabi: 'pa', odia: 'or', assamese: 'as', urdu: 'ur', nepali: 'ne', sanskrit: 'sa' };

const plans = new Map();
const jobs = new Map();

// ---------------------------------------------------------------- helpers (pure, tested)

/** Short code for a language in file names: Hindi → hi; unknown → its first letters. */
export const languageTag = (language = '') => {
  const key = String(language).trim().toLowerCase();
  return ISO[key] || key.replace(/[^a-z]/g, '').slice(0, 3) || 'dub';
};

/** Who speaks, how long and how many lines, the most heard first. */
export const speakersOf = (cues) => {
  const by = new Map();
  for (const cue of cues) {
    const name = cue.speaker || 'Speaker';
    const entry = by.get(name) || { name, seconds: 0, lines: 0, sample: '' };
    entry.seconds += Math.max(0, (Number(cue.endTime) || 0) - (Number(cue.startTime) || 0));
    entry.lines += 1;
    if (!entry.sample && cue.text) entry.sample = String(cue.text).slice(0, 120);
    by.set(name, entry);
  }
  return [...by.values()].map((s) => ({ ...s, seconds: Math.round(s.seconds) })).sort((a, b) => b.seconds - a.seconds);
};

/** Rough ElevenLabs characters for voicing these cues, rounded up to the next hundred. */
export const estimateCredits = (cues) => {
  const chars = cues.reduce((sum, cue) => sum + String(cue.text || '').length, 0);
  return Math.ceil((chars * CREDIT_FACTOR) / 100) * 100;
};

/**
 * ElevenLabs characters left on the account, from /elevenlabs/user: null when
 * it is not known, or when the plan lets the account go past its limit (then
 * a full allowance stops nothing).
 */
export const creditsLeft = (user) => {
  const sub = user?.user?.subscription;
  if (!user?.isValid || !sub || !Number.isFinite(sub.character_limit)) return null;
  if (sub.can_extend_character_limit && sub.allowed_to_extend_character_limit) return null;
  return Math.max(0, sub.character_limit - (sub.character_count || 0));
};

/** Minutes a dub of this length usually takes, low and high. */
export const estimateMinutes = (seconds) => {
  const minutes = Math.max(0, Number(seconds) || 0) / 60;
  return [Math.max(2, Math.round(minutes * 0.6 + 1)), Math.max(3, Math.round(minutes * 1.2 + 3))];
};

/** A folder name not taken yet under `parent`: name, name-2, name-3… */
export const freeFolder = (parent, name, exists = fs.existsSync) => {
  for (let n = 1; n < 1000; n += 1) {
    const candidate = path.join(parent, n === 1 ? name : `${name}-${n}`);
    if (!exists(candidate)) return candidate;
  }
  throw new Error(`No free folder name for ${name} in ${parent}.`);
};

/** Every speaker needs a voice: the ones without, and keys that name no speaker. */
export const checkVoices = (speakers, voices) => {
  const names = new Set(speakers.map((s) => s.name));
  const given = voices && typeof voices === 'object' ? voices : {};
  const missing = [...names].filter((name) => typeof given[name] !== 'string' || !given[name].trim());
  const unknown = Object.keys(given).filter((name) => !names.has(name));
  return { missing, unknown };
};

/** The cues as /sync reads them (services/syncService.ts slimSegment). */
export const syncSegments = (cues) =>
  cues.map((cue) => ({
    id: String(cue.id),
    startTime: cue.startTime,
    endTime: cue.endTime,
    speaker: cue.speaker || 'Speaker',
    textTarget: cue.translatedText || '',
    textSource: cue.text || '',
    ...(Array.isArray(cue.words) && cue.words.length > 0 && { words: cue.words.map(({ start, end, text }) => ({ start, end, text })) }),
    ...(cue.pausedText && { pausedTarget: cue.pausedText }),
  }));

/**
 * Cues timed to the synced dub (services/syncService.ts syncedSegments):
 * each line's cues share its placed span by text length.
 */
export const syncedCues = (cues, report) => {
  const byId = new Map(cues.map((cue) => [String(cue.id), cue]));
  const out = [];
  for (const unit of report?.units || []) {
    if (unit.placedStart == null || unit.placedEnd == null) continue;
    const span = Math.max(0.01, unit.placedEnd - unit.placedStart);
    const own = (unit.cueIds || []).map((id) => byId.get(String(id))).filter(Boolean);
    if (own.length === 0) {
      out.push({ id: `sync-${unit.index}`, startTime: unit.placedStart, endTime: unit.placedEnd, translatedText: unit.text || '' });
      continue;
    }
    const lengths = own.map((cue) => Math.max(1, String(cue.translatedText || '').length));
    const total = lengths.reduce((a, b) => a + b, 0);
    let at = unit.placedStart;
    own.forEach((cue, n) => {
      const length = (lengths[n] / total) * span;
      out.push({ id: cue.id, startTime: at, endTime: at + length, translatedText: cue.translatedText || '' });
      at += length;
    });
  }
  return out.sort((a, b) => a.startTime - b.startTime);
};

/** Reads an NDJSON stream (any async iterable of chunks) line by line; returns the last event. */
export const readNdjson = async (chunks, onEvent) => {
  const decoder = new TextDecoder();
  let buffered = '';
  let last = null;
  const take = (line) => {
    if (!line.trim()) return;
    const event = JSON.parse(line);
    last = event;
    onEvent?.(event);
  };
  for await (const chunk of chunks) {
    buffered += decoder.decode(chunk, { stream: true });
    let at;
    while ((at = buffered.indexOf('\n')) >= 0) {
      take(buffered.slice(0, at));
      buffered = buffered.slice(at + 1);
    }
  }
  take(buffered + decoder.decode());
  if (!last) throw new Error('The backend closed the stream without a result.');
  if (last.type === 'error') throw Object.assign(new Error(last.message || 'The backend reported an error.'), { code: last.code });
  return last;
};

const readAll = async (stream) => {
  const parts = [];
  for await (const chunk of stream) parts.push(chunk);
  return Buffer.concat(parts);
};

// ---------------------------------------------------------------- the backend's own routes

/**
 * Calls this backend's own routes over loopback, as the app does. Plain
 * node:http, not fetch: fetch gives up on a reply that takes over five
 * minutes, and a long Sync answers only when it is done.
 */
export const loopback = (port) => {
  const send = (route, { method = 'GET', json, fields, file, raw } = {}) =>
    new Promise((resolve, reject) => {
      const boundary = `----dhvani${randomUUID().replace(/-/g, '')}`;
      const headers = {};
      let body = null;
      if (json !== undefined) {
        body = Buffer.from(JSON.stringify(json));
        headers['Content-Type'] = 'application/json';
        headers['Content-Length'] = body.length;
      } else if (raw) {
        // A body sent as it is, such as a sync's bank.
        body = raw.data;
        headers['Content-Type'] = raw.type;
        headers['Content-Length'] = body.length;
      } else if (fields || file) {
        headers['Content-Type'] = `multipart/form-data; boundary=${boundary}`;
      }
      const req = http.request({ host: '127.0.0.1', port, path: `/api${route}`, method, headers }, async (res) => {
        if (res.statusCode >= 200 && res.statusCode < 300) return resolve(res);
        try {
          const text = (await readAll(res)).toString('utf8');
          let parsed = null;
          try {
            parsed = JSON.parse(text);
          } catch {
            // Not JSON.
          }
          const error = parsed?.error || parsed || {};
          reject(Object.assign(new Error(error.message || text || `HTTP ${res.statusCode}`), { code: error.code, status: res.statusCode }));
        } catch (err) {
          reject(err);
        }
      });
      req.on('error', reject);
      if (body) return req.end(body);
      if (!fields && !file) return req.end();
      // Multipart, the file streamed from disk so a long recording is never read into memory.
      for (const [name, value] of Object.entries(fields || {})) {
        req.write(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`);
      }
      if (!file) return req.end(`--${boundary}--\r\n`);
      const fileName = path.basename(file.name || file.path).replace(/"/g, '');
      req.write(`--${boundary}\r\nContent-Disposition: form-data; name="${file.field}"; filename="${fileName}"\r\nContent-Type: application/octet-stream\r\n\r\n`);
      const stream = fs.createReadStream(file.path);
      stream.on('error', (err) => req.destroy(err));
      stream.on('end', () => req.end(`\r\n--${boundary}--\r\n`));
      stream.pipe(req, { end: false });
    });
  return {
    json: async (route, options) => JSON.parse((await readAll(await send(route, options))).toString('utf8') || 'null'),
    stream: async (route, options, onEvent) => readNdjson(await send(route, options), onEvent),
    buffer: async (route, options) => {
      const res = await send(route, options);
      return { buffer: await readAll(res), contentType: res.headers['content-type'] || '' };
    },
  };
};

// ---------------------------------------------------------------- plan

const sweep = () => {
  const now = Date.now();
  for (const [id, plan] of plans) if (now - plan.createdAt > PLAN_TTL_MS) plans.delete(id);
  for (const [id, job] of jobs) {
    if (job.finishedAt && now - job.finishedAt > JOB_TTL_MS) {
      jobs.delete(id);
      fs.rm(job.work, { recursive: true, force: true }, () => {});
    }
  }
};

/**
 * Starts listening to the file (transcription with speakers) and returns at
 * once; getPlan says what the dub would take when it is ready. Spends only
 * the transcription; nothing is voiced or translated yet.
 */
export const planDub = async ({ filePath, targetLanguage, sourceLanguage = '' }, { api, extract = extractAudioTrack }) => {
  sweep();
  if (typeof filePath !== 'string' || !filePath.trim()) throw Object.assign(new Error('Give the absolute path of the video or audio to dub.'), { status: 400 });
  if (typeof targetLanguage !== 'string' || !targetLanguage.trim()) throw Object.assign(new Error('Say which language to dub into.'), { status: 400 });
  const file = path.resolve(filePath);
  const stat = await fs.promises.stat(file).catch(() => null);
  if (!stat?.isFile()) throw Object.assign(new Error(`No file at ${file}.`), { status: 400 });
  if (!isSupportedMedia(path.basename(file))) throw Object.assign(new Error(`${path.basename(file)} is not a video or audio file Dhvani reads.`), { status: 400 });

  const id = randomUUID();
  const plan = {
    id,
    state: 'transcribing',
    error: null,
    createdAt: Date.now(),
    file,
    name: path.parse(file).name,
    isVideo: isVideoFile(path.basename(file)),
    size: stat.size,
    sourceLanguage: typeof sourceLanguage === 'string' ? sourceLanguage : '',
    detectedLanguage: '',
    targetLanguage: targetLanguage.trim(),
    cues: [],
    originalSrt: '',
    duration: 0,
    speakers: [],
    credits: 0,
    remaining: null,
  };
  plans.set(id, plan);
  plan.done = listen(plan, { api, extract }).catch((err) => {
    plan.state = 'failed';
    plan.error = err.message || String(err);
  });
  return publicPlan(plan);
};

/**
 * What goes to the transcription: a video's sound only (or an audio file over
 * the upload limit), taken here from the file on disk, so a video of any size
 * is never sent whole. It is the track the server would take from the video
 * anyway (extractAudioTrack: mono 16 kHz, the upload format set), so the
 * transcript is the same. Anything else, or no ffmpeg, goes as it is.
 */
const transcriptionSource = async (plan, extract) => {
  if (!plan.isVideo && plan.size <= config.maxUploadBytes) return { path: plan.file, name: path.basename(plan.file), made: null };
  const made = await extract(plan.file);
  if (!made) return { path: plan.file, name: path.basename(plan.file), made: null };
  return { path: made, name: `${plan.name}${path.extname(made)}`, made };
};

/**
 * Transcribes `plan` ({ file, name, isVideo, size, sourceLanguage }) with its
 * speakers: { cues, detectedLanguage, originalSrt, duration }.
 */
export const transcribeFile = async (plan, { api, extract = extractAudioTrack, onProgress }) => {
  const fields = {
    sourceLanguage: plan.sourceLanguage,
    targetLanguage: '',
    customPrompt: '',
    translate: 'false',
    diarize: 'true',
    // As the app does: listen closer, the server folds back a voice heard only for a moment.
    diarizationThreshold: '0.12',
  };
  const source = await transcriptionSource(plan, extract);
  let result;
  try {
    result = await api.stream('/pipeline/subtitles', { method: 'POST', fields, file: { field: 'file', path: source.path, name: source.name } }, onProgress);
  } finally {
    if (source.made) await fs.promises.rm(source.made, { force: true }).catch(() => {});
  }
  const cues = Array.isArray(result.cues) ? result.cues.filter((cue) => String(cue.text || '').trim()) : [];
  if (cues.length === 0) throw new Error('No speech was found in that file.');
  return {
    cues,
    detectedLanguage: result.detectedLanguage || '',
    originalSrt: result.originalSrt || '',
    duration: (await probeDuration(plan.file).catch(() => 0)) || Math.max(...cues.map((cue) => Number(cue.endTime) || 0)),
  };
};

const listen = async (plan, { api, extract }) => {
  Object.assign(plan, await transcribeFile(plan, { api, extract }));
  plan.speakers = speakersOf(plan.cues);
  plan.credits = estimateCredits(plan.cues);
  try {
    plan.remaining = creditsLeft(await api.json('/elevenlabs/user'));
  } catch {
    // Not known; the dub can still start.
  }
  plan.state = 'ready';
};

/** The plan as it is now: transcribing, ready (with speakers and the estimate) or failed. */
export const getPlan = (id) => {
  const plan = plans.get(id);
  if (!plan) throw Object.assign(new Error('That plan is not here any more. Run dhvani_dub_plan again.'), { status: 404 });
  return publicPlan(plan);
};

/** Waits for the plan's transcription (tests and callers that can wait). */
export const planSettled = (id) => plans.get(id)?.done;

const publicPlan = (plan) => ({
  planId: plan.id,
  state: plan.state,
  error: plan.error,
  file: plan.file,
  targetLanguage: plan.targetLanguage,
  ...(plan.state === 'ready' && {
    duration: Math.round(plan.duration),
    sourceLanguage: plan.detectedLanguage || plan.sourceLanguage || 'auto',
    lines: plan.cues.length,
    speakers: plan.speakers,
    estimate: {
      elevenLabsCredits: plan.credits,
      remaining: plan.remaining,
      enough: plan.remaining === null ? null : plan.remaining >= plan.credits,
      minutes: estimateMinutes(plan.duration),
    },
  }),
  outputFolder: path.join(path.dirname(plan.file), 'DHVANI', `${plan.name}-${languageTag(plan.targetLanguage)}`),
});

// ---------------------------------------------------------------- jobs

const publicJob = (job) => ({
  jobId: job.id,
  client: job.client,
  name: job.name,
  targetLanguage: job.targetLanguage,
  state: job.state,
  phase: job.phase,
  percent: Math.round(job.percent),
  message: job.message,
  steps: job.steps,
  startedAt: job.startedAt,
  finishedAt: job.finishedAt,
  outputFolder: job.outputDir,
  files: job.files,
  ...(job.note && { note: job.note }),
  summary: job.summary,
  error: job.error,
  imported: job.importedAs !== null,
  projectId: job.importedAs,
});

export const listJobs = () => {
  sweep();
  return [...jobs.values()].sort((a, b) => b.startedAt - a.startedAt).map(publicJob);
};

export const getJob = (id) => {
  const job = jobs.get(id);
  if (!job) throw Object.assign(new Error('No such dub job. Jobs are forgotten when Dhvani restarts.'), { status: 404 });
  return job;
};

export const jobStatus = (id) => publicJob(getJob(id));

const setStep = (job, phase, percent, message) => {
  job.phase = phase;
  job.percent = Math.max(job.percent, Math.min(100, percent));
  job.message = message;
  const last = job.steps.at(-1);
  if (!last || last.phase !== phase) {
    if (last) last.done = true;
    job.steps.push({ phase, label: STEP_LABELS[phase] || phase, done: false });
  }
};

const STEP_LABELS = {
  translating: 'Translating (Full)',
  voicing: 'Dub & sync',
  files: 'Writing the files',
};

const checkCancelled = (job) => {
  if (job.cancelled) throw Object.assign(new Error('The dub was stopped.'), { code: 'agent_cancelled' });
};

/** Starts the dub of a plan. Returns at once; the work goes on here. */
export const startDub = ({ planId, voices, modelId, client, targetScript }, { api, defaults = {} }) => {
  sweep();
  const plan = plans.get(planId);
  if (!plan) throw Object.assign(new Error('That plan is not here any more. Run dhvani_dub_plan again.'), { status: 404 });
  if (plan.state !== 'ready') throw Object.assign(new Error(plan.state === 'failed' ? `The plan failed: ${plan.error}` : 'The file is still being transcribed. Ask for the plan again in a moment.'), { status: 409 });
  const running = [...jobs.values()].find((job) => job.state === 'running');
  if (running) throw Object.assign(new Error(`Another dub (${running.name}) is still running. Wait for it, or stop it first.`), { status: 409 });
  const { missing, unknown } = checkVoices(plan.speakers, voices);
  if (unknown.length) throw Object.assign(new Error(`These are not speakers in the file: ${unknown.join(', ')}. The speakers are: ${plan.speakers.map((s) => s.name).join(', ')}.`), { status: 400 });
  if (missing.length) throw Object.assign(new Error(`Pick a voice for every speaker first. Missing: ${missing.join(', ')}. Ask the user; never guess from the voice.`), { status: 400 });
  if (plan.remaining !== null && plan.remaining < plan.credits) {
    throw Object.assign(new Error(`ElevenLabs has ${plan.remaining} characters left; this dub needs about ${plan.credits}.`), { status: 402 });
  }

  const id = randomUUID();
  const outputDir = freeFolder(path.join(path.dirname(plan.file), 'DHVANI'), `${plan.name}-${languageTag(plan.targetLanguage)}`);
  const job = {
    id,
    plan,
    client: typeof client === 'string' && client.trim() ? client.trim().slice(0, 40) : 'AI app',
    name: plan.name,
    targetLanguage: plan.targetLanguage,
    voices: Object.fromEntries(plan.speakers.map((s) => [s.name, voices[s.name].trim()])),
    modelId: typeof modelId === 'string' && modelId.trim() ? modelId.trim() : defaults.modelId,
    // A proofread dub script, placed on the lines instead of a translation (its words are never changed).
    targetScript: typeof targetScript === 'string' && targetScript.trim() ? targetScript.replace(/\r\n?/g, '\n').trim() : null,
    state: 'running',
    phase: 'translating',
    percent: 2,
    message: 'Starting…',
    steps: [],
    startedAt: Date.now(),
    finishedAt: null,
    outputDir,
    work: path.join(os.tmpdir(), 'dhvani-agent', id),
    files: {},
    summary: null,
    error: null,
    cancelled: false,
    importedAs: null,
    claimed: false,
    // Kept for the window's import.
    translated: null,
    translatedSrt: '',
    sync: null,
    translationJobId: `agent-tr-${id}`,
    syncJobId: `agent-sync-${id}`,
  };
  jobs.set(id, job);
  void runDub(job, { api }).catch(() => {});
  return publicJob(job);
};

/** The dubs whose MP4 is being made, by job: it can be stopped. */
const writing = new Map();
export const cancelDub = async (id, { api }) => {
  const job = getJob(id);
  if (job.state !== 'running') return publicJob(job);
  job.cancelled = true;
  writing.get(id)?.abort();
  job.message = 'Stopping…';
  await Promise.allSettled([
    api.json(`/pipeline/retranslate/${encodeURIComponent(job.translationJobId)}`, { method: 'DELETE' }),
    api.json(`/sync/jobs/${encodeURIComponent(job.syncJobId)}/cancel`, { method: 'POST', json: {} }),
  ]);
  return publicJob(job);
};

const writeNew = async (file, data) => {
  await fs.promises.writeFile(file, data, { flag: 'wx' });
  return file;
};

const runFfmpeg = (args) =>
  new Promise((resolve, reject) => {
    ffmpegBinary().then((bin) => {
      if (!bin) return reject(new Error('ffmpeg is not available.'));
      const child = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe'] });
      let err = '';
      child.stderr.on('data', (d) => {
        err = (err + d).slice(-2000);
      });
      child.on('error', reject);
      child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(err.trim().split('\n').at(-1) || `ffmpeg exited ${code}`))));
    }, reject);
  });

/** The source video with the dub as its sound. The picture is copied as it is when MP4 can hold it. */
export const muxVideo = async (video, audio, out) => {
  const common = ['-hide_banner', '-loglevel', 'error', '-n', '-i', video, '-i', audio, '-map', '0:v:0', '-map', '1:a:0'];
  try {
    await runFfmpeg([...common, '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', out]);
  } catch {
    await fs.promises.rm(out, { force: true });
    await runFfmpeg([...common, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', out]);
  }
};

export const extensionOf = (contentType) => (/mpeg|mp3/.test(contentType) ? '.mp3' : '.wav');

/** The cues translated in full, sized for each voice's pace, as the app does. `onProgress(share, message)`. */
export const translateCues = ({ cues, sourceLanguage, targetLanguage, voices, mainVoice, several, rates, jobId, people = [] }, { api, onProgress }) => {
  const sized = translationRates({ rates, voices, mainVoice, several });
  return api.stream(
    '/pipeline/retranslate',
    {
      method: 'POST',
      json: {
        cues,
        sourceLanguage: sourceLanguage || '',
        targetLanguage,
        jobId,
        // Who is known to speak, beside the cues' own names: the memory kept for them is used.
        ...(people.length > 0 && { people }),
        ...(sized.voiceRate && { voiceRate: sized.voiceRate }),
        ...(sized.speakerRates && { speakerRates: sized.speakerRates }),
      },
    },
    (event) => {
      if (event.type === 'progress') onProgress?.(event.batchCount ? event.batch / event.batchCount : 0, event.message);
    }
  );
};

const SYNC_PHASES = { units: 'Reading source timings', fitting: 'Checking which lines fit', placing: 'Placing every line', rendering: 'Rendering one file', checking: 'Checking the result' };

/**
 * Dub & sync with the app's default settings: { synced, outputFormat, fit }.
 * `seed` the same as before reads the lines already voiced from the clips kept
 * on disk. `onProgress(share, message, progress)`.
 */
export const syncTranslated = async (
  { segments, duration, language, voices, mainVoice, several, rates, modelId, jobId, seed = Math.floor(Math.random() * 2 ** 31) },
  { api, onProgress, log }
) => {
  // The join settings fitted to this video, as the app's Auto length does before a Sync.
  const fitted = fitJoin({ segments, rates, voices, mainVoice, several, sourceDuration: duration });
  // Lines the voice would read well short of the original get commas only it hears (voiceCommas.js), as in the app.
  // By the voice's own measured pace: with none, nothing is guessed.
  const paceOf = (speaker) => rates?.[(several && voices[speaker || 'Speaker']) || mainVoice]?.charsPerSecond;
  const commas = planCueCommas({
    segments,
    join: fitted.join,
    language,
    readOf: (unit) => (paceOf(unit.speaker) > 0 ? unit.text.length / paceOf(unit.speaker) : null),
  });
  const voiced = segments.map((cue) => (commas.has(String(cue.id)) ? { ...cue, voiceCommas: commas.get(String(cue.id)) } : cue));
  const body = (outputFormat) => ({
    segments: voiced,
    sourceDuration: duration,
    voiceId: mainVoice,
    modelId,
    outputFormat,
    voiceSettings: null,
    language,
    seed,
    precision: 'phrase',
    join: fitted.join,
    ...(fitted.refit && { refit: fitted.refit }),
    suggest: false,
    suggestLonger: false,
    matchLoudness: false,
    verifyWords: false,
    timingProtection: 'warn',
    steady: true,
    tuneStability: true,
    jobId,
    ...(several && {
      multiSpeaker: true,
      cast: Object.fromEntries(Object.entries(voices).map(([speaker, voiceId]) => [speaker, { voiceId, modelId }])),
    }),
  });
  const poll = setInterval(() => {
    api
      .json(`/sync/jobs/${encodeURIComponent(jobId)}`)
      .then((progress) => {
        if (!progress) return;
        const voiced = progress.unitsToVoice ? progress.unitsVoiced / progress.unitsToVoice : 0;
        const share = progress.phase === 'voicing' ? voiced * 0.8 : Math.min(1, ((progress.step || 1) - 1) / 6);
        onProgress?.(share, progress.phase === 'voicing' && progress.unitsToVoice ? `Voicing ${progress.unitsVoiced} / ${progress.unitsToVoice} lines` : SYNC_PHASES[progress.phase], progress);
      })
      .catch(() => {});
  }, POLL_MS);
  try {
    for (const format of OUTPUT_FORMATS) {
      try {
        const synced = await api.json('/sync', { method: 'POST', json: body(format) });
        return { synced, outputFormat: format, fit: { preset: fitted.preset, kept: fitted.kept } };
      } catch (err) {
        if (err.code !== 'output_format_not_allowed' || format === OUTPUT_FORMATS.at(-1)) throw err;
        log?.(`the plan refused ${format}; trying the next quality.`);
      }
    }
  } finally {
    clearInterval(poll);
  }
};

/** A sync's dub, bank and stems written into `work`: what the window makes the project from. */
export const saveSynced = async (synced, work, { api, outputFormat }) => {
  const fetch = (audioId) => api.buffer(`/sync/audio/${encodeURIComponent(audioId)}`);
  const mix = await fetch(synced.audioId);
  const mixFile = `mix${extensionOf(mix.contentType)}`;
  await fs.promises.writeFile(path.join(work, mixFile), mix.buffer);
  const { audioId: bankAudioId, ...bank } = synced.bank || {};
  const bankAudio = bankAudioId ? await fetch(bankAudioId) : null;
  if (bankAudio) await fs.promises.writeFile(path.join(work, 'bank.bin'), bankAudio.buffer);
  const stems = [];
  for (const [n, stem] of (synced.stems || []).entries()) {
    const audio = await fetch(stem.audioId);
    const file = `stem-${n}${extensionOf(audio.contentType)}`;
    await fs.promises.writeFile(path.join(work, file), audio.buffer);
    stems.push({ speaker: stem.speaker, file, contentType: audio.contentType });
  }
  return {
    report: synced.report,
    bank: { ...bank, outputFormat },
    bankContentType: bankAudio?.contentType || null,
    mix: { file: mixFile, contentType: mix.contentType },
    stems,
    outputFormat,
  };
};

const runDub = async (job, { api }) => {
  const { plan } = job;
  const tag = languageTag(plan.targetLanguage);
  const base = `${plan.name}.${tag}`;
  try {
    await fs.promises.mkdir(job.outputDir, { recursive: true });
    await fs.promises.mkdir(job.work, { recursive: true });

    // 1. Each voice's pace (the app reads it when a voice is picked), then the
    // Full translation sized for it, the app's defaults.
    setStep(job, 'translating', 2, "Reading each voice's pace…");
    const mainVoice = job.voices[plan.speakers[0].name];
    const several = new Set(plan.cues.map((cue) => cue.speaker || 'Speaker')).size > 1;
    const rates = await measureVoiceRates(
      { voiceIds: several ? Object.values(job.voices) : [mainVoice], language: plan.targetLanguage, modelId: job.modelId },
      { api, log: (line) => logger.warn(`Agent dub ${job.id}: ${line}`) }
    );
    job.rates = rates;
    checkCancelled(job);
    if (job.targetScript) {
      // The user's own script: placed on the lines as Paste script does, word for word.
      job.message = 'Placing your script on the lines…';
      const aligned = await api.stream(
        '/translation/align',
        { method: 'POST', json: { segments: plan.cues, pastedScript: job.targetScript, targetLanguage: plan.targetLanguage } },
        (event) => {
          if (event.type !== 'progress') return;
          const share = event.total ? event.done / event.total : 0;
          job.percent = Math.max(job.percent, 3 + share * 27);
          if (event.message) job.message = event.message;
        }
      );
      checkCancelled(job);
      const byId = new Map((aligned.alignedCues || []).map((cue) => [String(cue.id), cue.targetText]));
      if (!byId.size) throw new Error('The script could not be placed on the lines.');
      job.translated = plan.cues.map((cue) => ({ ...cue, translatedText: byId.get(String(cue.id)) ?? '' }));
      job.translatedSrt = serializeSrt(job.translated, { field: 'translatedText' });
      job.scriptFlags = (aligned.alignedCues || []).filter((cue) => cue.flag || cue.fit === 'none').length;
    }
    job.message = job.targetScript ? job.message : 'Translating…';
    const translated = job.targetScript
      ? null
      : await translateCues(
          { cues: plan.cues, sourceLanguage: plan.sourceLanguage, targetLanguage: plan.targetLanguage, voices: job.voices, mainVoice, several, rates, jobId: job.translationJobId },
          {
            api,
            onProgress: (share, message) => {
              job.percent = Math.max(job.percent, 3 + share * 27);
              if (message) job.message = message;
            },
          }
        );
    checkCancelled(job);
    if (translated) {
      job.translated = translated.cues;
      job.translatedSrt = translated.translatedSrt || '';
    }

    // 2. Dub & sync, the app's default settings.
    setStep(job, 'voicing', 30, 'Voicing each line…');
    const segments = syncSegments(job.translated);
    const modelId = job.modelId;
    const { synced, outputFormat, fit } = await syncTranslated(
      { segments, duration: plan.duration, language: plan.targetLanguage, voices: job.voices, mainVoice, several, rates, modelId, jobId: job.syncJobId },
      {
        api,
        log: (line) => logger.info(`Agent dub ${job.id}: ${line}`),
        onProgress: (share, message) => {
          if (job.phase !== 'voicing') return;
          job.percent = Math.max(job.percent, 30 + share * 60);
          job.message = message || job.message;
        },
      }
    );
    job.fit = fit;
    checkCancelled(job);

    // 3. Files: the dub, its stems and bank for the project, subtitles, the video.
    setStep(job, 'files', 91, 'Writing the files…');
    job.sync = { ...(await saveSynced(synced, job.work, { api, outputFormat })), modelId, mainVoice };
    const mixFile = path.join(job.work, job.sync.mix.file);
    const audioOut = path.join(job.outputDir, `${base}${extensionOf(job.sync.mix.contentType)}`);
    await fs.promises.copyFile(mixFile, audioOut, fs.constants.COPYFILE_EXCL);
    job.files.audio = audioOut;

    const subtitleCues = syncedCues(job.translated, synced.report);
    job.files.subtitles = await writeNew(path.join(job.outputDir, `${base}.srt`), serializeSrt(subtitleCues, { field: 'translatedText' }));

    if (plan.isVideo) {
      job.message = 'Putting the dub on the video…';
      const out = path.join(job.outputDir, `${base}.mp4`);
      const stop = new AbortController();
      writing.set(job.id, stop);
      try {
        checkCancelled(job);
        const { made, why } = await makeWithEndSlide({
          video: plan.file, audio: job.files.audio, out, language: plan.targetLanguage, cues: job.translated, report: synced.report,
          signal: stop.signal, onProgress: (share) => (job.percent = Math.max(job.percent, Math.round(91 + share * 8))),
        });
        checkCancelled(job);
        if (!made) await muxVideo(plan.file, job.files.audio, out);
        if (!made && why) job.note = noSlideNote(why);
        job.files.video = out;
      } catch (err) {
        checkCancelled(job);
        logger.warn(`Agent dub ${job.id}: the MP4 could not be made: ${err.message}`);
        job.files.videoError = err.message;
      } finally {
        writing.delete(job.id);
      }
    }

    const summary = synced.report?.summary || {};
    job.summary = {
      lines: summary.lines ?? segments.length,
      inSync: summary.inSync ?? null,
      tooLong: summary.exceeded ?? 0,
      outputFormat,
      speakers: [...new Set(segments.map((s) => s.speaker))],
    };
    job.steps.forEach((step) => (step.done = true));
    job.state = 'done';
    job.phase = 'done';
    job.percent = 100;
    job.message = 'Done';
    logger.info(`Agent dub ${job.id} (${job.client}): ${plan.name} → ${plan.targetLanguage} done in ${job.outputDir}.`);
  } catch (err) {
    const cancelled = job.cancelled || err.code === 'agent_cancelled' || err.code === 'translation_cancelled' || err.code === 'sync_cancelled';
    job.state = cancelled ? 'cancelled' : 'failed';
    job.phase = job.state;
    job.error = cancelled ? 'Stopped.' : err.message || String(err);
    job.message = cancelled ? 'Stopped' : 'Failed';
    if (!cancelled) logger.error(`Agent dub ${job.id} failed: ${job.error}`);
  } finally {
    job.finishedAt = Date.now();
  }
};

// ---------------------------------------------------------------- the window's import

/** Everything the window needs to make the project, once the dub is done. */
export const importData = (id) => {
  const job = getJob(id);
  if (job.state !== 'done') throw Object.assign(new Error('The dub is not finished.'), { status: 409 });
  const { plan } = job;
  return {
    job: publicJob(job),
    plan: {
      name: plan.name,
      fileName: path.basename(plan.file),
      isVideo: plan.isVideo,
      size: plan.size,
      duration: plan.duration,
      sourceLanguage: plan.sourceLanguage,
      detectedLanguage: plan.detectedLanguage,
      targetLanguage: plan.targetLanguage,
      originalSrt: plan.originalSrt,
    },
    cues: job.translated,
    translatedSrt: job.translatedSrt,
    voices: job.voices,
    sync: job.sync,
  };
};

/** First caller gets true: only one window imports a dub. */
export const claimImport = (id) => {
  const job = getJob(id);
  if (job.state !== 'done' || job.claimed) return false;
  job.claimed = true;
  return true;
};

export const markImported = (id, projectId) => {
  const job = getJob(id);
  job.importedAs = typeof projectId === 'string' ? projectId.slice(0, 80) : 'imported';
  return publicJob(job);
};

/** A file of the job the window may read: the source, the mix, the bank, a stem. */
export const jobFile = (id, kind) => {
  const job = getJob(id);
  if (kind === 'source') return { file: job.plan.file, contentType: null };
  if (!job.sync) throw Object.assign(new Error('The dub is not finished.'), { status: 409 });
  if (kind === 'mix') return { file: path.join(job.work, job.sync.mix.file), contentType: job.sync.mix.contentType };
  if (kind === 'bank') return { file: path.join(job.work, 'bank.bin'), contentType: job.sync.bankContentType || 'application/octet-stream' };
  const stem = /^stem-(\d+)$/.exec(kind);
  const entry = stem && job.sync.stems[Number(stem[1])];
  if (entry) return { file: path.join(job.work, entry.file), contentType: entry.contentType };
  throw Object.assign(new Error('No such file.'), { status: 404 });
};

/** Where the project file the window made goes, in the dub's folder; null when it is there already. */
export const projectFileTarget = (id) => {
  const job = getJob(id);
  if (job.state !== 'done') throw Object.assign(new Error('The dub is not finished.'), { status: 409 });
  const file = path.join(job.outputDir, `${job.plan.name}.${languageTag(job.plan.targetLanguage)}.dhvani`);
  return fs.existsSync(file) ? null : file;
};

export const setProjectFile = (id, file) => {
  getJob(id).files.project = file;
};

/** For tests. */
export const _reset = () => {
  plans.clear();
  jobs.clear();
};
export const _jobs = jobs;
export const _plans = plans;
