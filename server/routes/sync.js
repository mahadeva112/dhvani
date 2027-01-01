import { createHash, randomUUID } from 'node:crypto';
import os from 'node:os';
import { cancelledError } from '../lib/http.js';
import express, { Router } from 'express';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { ApiError } from '../errors.js';
import {
  synthesizeLines,
  cleanTextForNaturalSpeech,
  performsTags,
  getVoiceSettings,
  readSettings,
  DEFAULT_VOICE_SETTINGS,
  speechToSpeech,
} from '../providers/elevenlabs/speech.js';
import { synthesizeLines as synthesizeCartesiaLines, toCartesiaOutputFormat } from '../providers/cartesia/speech.js';
import { decodeAudio, encodeAudio, ffmpegAvailable, parseOutputFormat, timeStretch, wavToMp3 } from '../lib/media.js';
import { pcmToWav, floatToWav, parseWav } from '../lib/wav.js';
import { runSync, cachedClip, rememberClip, clipHash, lineKey } from '../lib/syncDub.js';
import { tuneSync } from '../lib/syncTune.js';
import { readStoredClip, storeClip } from '../lib/clipStore.js';
import { TAKE_DIRECTIONS, MAX_TAKES_PER_REQUEST, continuousCut, directedSettings, fitTake, phraseCut, phraseWords, readSpans, splicePhrase, takeGain } from '../lib/syncTakes.js';
import { resolveJoinSettings } from '../lib/syncSettings.js';
import { prepareClip, silenceLevel } from '../lib/syncRender.js';
import { TTS_CONTEXT_CHARS, withSentenceEnd } from '../lib/ttsText.js';
import { checkParts, lineArrays, ORIGINAL_SPEAKER, renderEdits } from '../lib/syncEdit.js';
import { createStretchCache } from '../lib/stretchCache.js';
import { runConversation } from '../lib/conversationDub.js';
import { MIX_PEAK_MODES } from '../lib/speakerMix.js';
import { checkGrammar } from '../lib/grammarCheck.js';
import { shortenLine, lengthenLine, suggestLine, suggestLines, quickLine, checkWording, rewordLimit, MAX_OPTIONS } from '../lib/syncRewrite.js';
import { stripPauses } from '../lib/linePauses.js';
import { audioEffectsBody } from '../lib/audioEffects.js';
import { previewSync } from '../lib/syncPreview.js';
import { fitJoinSettings } from '../lib/syncFit.js';
import { startDubJob, updateDubJob, finishDubJob, getDubProgress, cancelDubJob, detachDubJob, dubJobOutcome } from '../lib/dubJobs.js';
import { logger } from '../logger.js';
import { config } from '../env.js';
import { addDeliveryCuesToPassages } from '../lib/deliveryCues.js';
import { alignmentText, cueSpans, cutDubTakes, lettersOf, unreadCues } from '../lib/dubTakes.js';
import { forceAlign } from '../providers/elevenlabs/alignment.js';
import { buildSyncUnits } from '../lib/syncUnits.js';
import { cleanCommas, stillAsRead } from '../lib/voiceCommas.js';
import { validateAlignedWords } from '../lib/syncWordTiming.js';
import { placeTake, placeOfCue } from '../lib/placeTake.js';
import { refineWords, sayWords, splicedWords, wordsFromAlignment } from '../lib/takeWords.js';
import { fitToLength, lineOutOf, missingStretch, STS_PCM_RATES, withNeighbours } from '../lib/voiceChange.js';

export const syncRouter = Router();

/** Only whole-number seeds ElevenLabs accepts, keyed by line. */
/**
 * The takes the user chose in Review for lines that ran long, by line key:
 * `{ seed, speedScale?, pace?, text }`, `text` the line's words when it was
 * chosen, so a line reworded since is voiced afresh.
 */
const cleanTakeChoices = (value) =>
  Object.fromEntries(
    Object.entries(value && typeof value === 'object' ? value : {})
      .slice(0, 20000)
      .filter(([key, choice]) => key.length <= 128 && choice && Number.isInteger(choice.seed) && choice.seed >= 0 && choice.seed < 2 ** 32 && typeof choice.text === 'string' && choice.text.length <= 5000)
      .map(([key, choice]) => [
        key,
        {
          seed: choice.seed,
          text: choice.text,
          ...(Number.isFinite(choice.speedScale) && choice.speedScale >= 1 && choice.speedScale <= 1.2 && { speedScale: choice.speedScale }),
          ...(choice.pace === '[calm, fast]' && { pace: choice.pace }),
        },
      ])
  );

/**
 * Fit to this video after voicing (syncRefit.js): the band the settings were
 * made for, and for each band the join settings to use. Each is resolved to
 * the server's own ranges when it is used; anything else is dropped.
 */
const REFIT_BANDS = ['short', 'natural', 'long', 'vlong'];
const cleanRefit = (value) => {
  if (!value || typeof value !== 'object' || !REFIT_BANDS.includes(value.from)) return null;
  const candidates = Object.fromEntries(
    REFIT_BANDS.filter((band) => value.candidates?.[band] && typeof value.candidates[band] === 'object').map((band) => [band, value.candidates[band]])
  );
  return Object.keys(candidates).length > 0 ? { from: value.from, candidates } : null;
};

/** Takes asked of each retaken line, by key: whole numbers, clamped in runSync. */
const cleanLineTakes = (value) =>
  Object.fromEntries(
    Object.entries(value && typeof value === 'object' ? value : {}).filter(([key, n]) => key.length <= 128 && Number.isInteger(n) && n >= 1)
  );

/** Speakers with rules of their own, by name: how close their lines are, and the length their dub runs at. */
const cleanSpeakerRules = (value) =>
  Object.fromEntries(
    Object.entries(value && typeof value === 'object' && !Array.isArray(value) ? value : {})
      .slice(0, 100)
      .flatMap(([name, rule]) => {
        const precision = ['lipsync', 'phrase', 'loose'].includes(rule?.precision) ? rule.precision : null;
        const length = ['short', 'natural', 'long', 'vlong'].includes(rule?.length) ? rule.length : null;
        return name.length <= 200 && (precision || length) ? [[name, { ...(precision && { precision }), ...(length && { length }) }]] : [];
      })
  );

const cleanLineSeeds = (value) =>
  Object.fromEntries(
    Object.entries(value && typeof value === 'object' ? value : {}).filter(
      ([key, seed]) => key.length <= 128 && Number.isInteger(seed) && seed >= 0 && seed < 2 ** 32
    )
  );

/**
 * The last stability adjustment per voice and settings. A sync whose lines all
 * come from the clip cache voices nothing, but its clips still carry it.
 */
const adjustments = new Map();
const adjustmentKey = (voice) => JSON.stringify([voice.voiceId, voice.modelId, voice.voiceSettings ?? null, voice.tuneStability]);

/** Clips are requested in this format when the dub's own can't be decoded here. */
const FALLBACK_FORMAT = 'mp3_44100_128';

const isCartesiaVoice = (voiceId) => String(voiceId || '').startsWith('cartesia:');

/**
 * The delivery a Cartesia voice is synced with: speed, volume and emotion, as
 * in a Cartesia dub. Anything else (ElevenLabs stability, style...) is dropped;
 * the provider clamps the values and ignores them on models that don't take them.
 */
export const cartesiaSettings = (settings) => {
  if (!settings || typeof settings !== 'object') return undefined;
  const out = {};
  for (const key of ['speed', 'volume']) {
    if (typeof settings[key] === 'number' && Number.isFinite(settings[key])) out[key] = settings[key];
  }
  if (typeof settings.emotion === 'string' && settings.emotion.trim()) out.emotion = settings.emotion.trim();
  return Object.keys(out).length ? out : undefined;
};

/**
 * One voice of a dub: what it is voiced with, in the format its engine
 * returns. An ElevenLabs model name on a Cartesia voice (or the other way
 * round) means no model was picked for that engine, so its default is used.
 */
const makeVoice = ({ voiceId, modelId, voiceSettings, audioEffects }, { requested, seed, steady = false, tuneStability = true }) => {
  const cleanSeed = Number.isInteger(seed) ? seed : undefined;
  if (isCartesiaVoice(voiceId)) {
    return {
      voiceId,
      cartesia: true,
      modelId: modelId && !/^eleven_/.test(modelId) ? modelId : undefined,
      outputFormat: toCartesiaOutputFormat(requested).format,
      // Voice expression Neutral: the sonic-3 emotion is held at neutral.
      voiceSettings: steady ? { ...cartesiaSettings(voiceSettings), emotion: 'neutral' } : cartesiaSettings(voiceSettings),
      // Cartesia takes no seed, but a retake still needs its own cache entry.
      seed: cleanSeed,
    };
  }
  return {
    voiceId,
    cartesia: false,
    modelId: modelId && /^eleven_/.test(modelId) ? modelId : undefined,
    outputFormat: requested,
    voiceSettings: voiceSettings && typeof voiceSettings === 'object' ? voiceSettings : undefined,
    // Distance and filter only: a dub's lines are cut and moved (see lib/audioEffects.js).
    audioEffects: audioEffectsBody(audioEffects, { dub: true }),
    seed: cleanSeed,
    // Voice expression Neutral: a calm, even read (see NEUTRAL_VOICE in speech.js).
    ...(steady && { steady: true }),
    // Off: the saved stability is used as it is (see readSettings in speech.js).
    tuneStability,
  };
};

/** Speakers allowed in one cast; Scribe tells apart at most 32. */
const MAX_CAST = 32;

/**
 * The voice for each speaker: `cast` maps a speaker's name to
 * `{ voiceId, modelId, voiceSettings, audioEffects }`; a speaker not in it, or with no
 * voice, is voiced by `main`. Every voice must decode at one sample rate,
 * since nothing is resampled.
 */
const castVoices = (cast, main, { requested, seed, steady, tuneStability }) => {
  const voices = new Map();
  for (const [speaker, entry] of Object.entries(cast && typeof cast === 'object' ? cast : {}).slice(0, MAX_CAST)) {
    if (typeof speaker !== 'string' || speaker.length > 128 || !entry || typeof entry.voiceId !== 'string' || !entry.voiceId.trim()) continue;
    voices.set(speaker, makeVoice(entry, { requested, seed, steady, tuneStability }));
  }
  const rates = new Set([main, ...voices.values()].map((voice) => parseOutputFormat(voice.outputFormat)?.sampleRate));
  if (rates.size > 1) {
    throw new ApiError(
      'These voices come back at different sample rates, and Dhvani never resamples a voice. Pick voices from one engine, or a PCM output format both engines produce.',
      { status: 400, code: 'cast_sample_rates' }
    );
  }
  const voiceOf = (speaker) => voices.get(speaker) || main;
  // Every voice a speaker has of their own, for what applies to all of them (tags).
  voiceOf.voices = [...voices.values()];
  return voiceOf;
};

/** Whether a voice performs tags: an Eleven v3/v4 model (ElevenLabs) or sonic-3 (Cartesia). */
const voiceTakesTags = (voice) =>
  voice.cartesia ? /^sonic-3/.test(voice.modelId || config.cartesia.ttsModel) : performsTags(voice.modelId || config.elevenlabs.ttsModel);

/**
 * Delivery cues already added to a set of lines, by language and text. The
 * text model words its cues a little differently each time, so a second Sync
 * reuses the first one's cues and finds its takes in the clip cache.
 */
const CUE_CACHE_LIMIT = 50;
const cueCache = new Map();

/** Voice expression Expressive for a sync: `texts` with delivery cues, cued as one script as a dub is (see deliveryCues.js). */
const cueLinesWith = ({ language, apiKey }) => async (texts) => {
  const key = createHash('sha256').update(JSON.stringify([language || '', texts])).digest('hex');
  if (cueCache.has(key)) return cueCache.get(key);
  const cued = await addDeliveryCuesToPassages(texts, { language, apiKey });
  // Lines left as written (the text model failed or added nothing) are asked again next time.
  if (cued.some((text, i) => text !== texts[i])) cueCache.set(key, cued);
  if (cueCache.size > CUE_CACHE_LIMIT) cueCache.delete(cueCache.keys().next().value);
  return cued;
};

/**
 * Voices lines with whichever engine `voice` belongs to. `readCount` is how
 * many lines the whole dub has, and `onStabilityAdjustment` hears what an
 * ElevenLabs voice's saved stability was changed to (see readSettings).
 */
const voiceLinesWith = ({ apiKey, cartesiaKey, language, signal }) => async (lines, { voice, onLine, readCount, onStabilityAdjustment }) =>
  voice.cartesia
    ? (await synthesizeCartesiaLines({ ...voice, lines, language }, { apiKey: cartesiaKey, signal, onLine })).map((r) => r.buffer)
    : (await synthesizeLines({ ...voice, lines, readCount }, { apiKey, signal, onLine, onStabilityAdjustment })).map((r) => r.buffer);

/** One lossless write at the clips' own rate; `float` keeps a mix above full scale exactly as summed. */
const encodeWav = (sampleRate) => async (samples, { float = false } = {}) =>
  float
    ? { buffer: floatToWav(samples, { sampleRate }), contentType: 'audio/wav' }
    : { buffer: pcmToWav(await encodeAudio(samples, `pcm_${sampleRate}`), { sampleRate }), contentType: 'audio/wav' };

/**
 * Finished dubs waiting to be fetched, by id. The dub is lossless WAV, too big
 * to carry as base64 inside JSON for a long source, so it is fetched on its
 * own (GET /api/sync/audio/:audioId) and dropped once sent or after RESULT_TTL_MS.
 */
const RESULT_TTL_MS = 10 * 60 * 1000;
const RESULT_BYTES_LIMIT = 256 * 1024 * 1024;
const RESULT_GRACE_MS = 60 * 1000;
const results = new Map();
export const keepResult = (buffer, contentType, now = Date.now()) => {
  const id = randomUUID();
  const timer = setTimeout(() => results.delete(id), RESULT_TTL_MS);
  timer.unref?.();
  results.set(id, { buffer, contentType, timer, at: now });
  // Edit renders the app has since replaced are never fetched; keep only the newest few within a byte budget.
  // Results younger than RESULT_GRACE_MS stay: one reply keeps its mix, stems and bank together and the app fetches them next.
  let bytes = 0;
  for (const entry of results.values()) bytes += entry.buffer.byteLength;
  for (const [oldId, entry] of results) {
    if (bytes <= RESULT_BYTES_LIMIT || now - entry.at < RESULT_GRACE_MS) break;
    bytes -= entry.buffer.byteLength;
    clearTimeout(entry.timer);
    results.delete(oldId);
  }
  return id;
};

/** How many results are waiting to be fetched (for tests). */
export const keptResultCount = () => results.size;

/**
 * Banks for Edit timing, by id: every placed line of a sync, exactly as the
 * render took it (see runSync). The app keeps its own copy with the project
 * and sends it again (PUT /api/sync/edit/banks/:bankId) when this one has
 * gone: dropped after BANK_TTL_MS unused, or the oldest first past
 * BANK_BYTES_LIMIT, or with the server. A bank used in the last
 * BANK_IN_USE_MS is never dropped for room: a long dub's bank and the clips
 * of the original rendered with it would otherwise push each other out, and
 * every render would find one of them gone.
 */
const BANK_TTL_MS = 3 * 60 * 60 * 1000;
const BANK_BYTES_LIMIT = 768 * 1024 * 1024;
const BANK_IN_USE_MS = 30 * 60 * 1000;
const banks = new Map();
/** The banks' lines as they play at another speed, kept from one edit render to the next. */
const stretches = createStretchCache();
/** ffmpegs an edit render runs at once: half the computer, so playing and drawing go on beside it. */
const STRETCH_TOGETHER = Math.min(8, Math.max(2, Math.floor(os.cpus().length / 2)));
const dropBank = (bankId) => {
  banks.delete(bankId);
  stretches.drop(bankId);
};

const BANK_ID = /^[A-Za-z0-9-]{8,64}$/;

export const keepBank = (bankId, { sampleRate, float, samples, room = null }, now = Date.now()) => {
  dropBank(bankId);
  banks.set(bankId, { sampleRate, float, samples, room, usedAt: now });
  let bytes = 0;
  for (const entry of banks.values()) bytes += entry.samples.byteLength;
  for (const [id, entry] of [...banks]) {
    if (bytes <= BANK_BYTES_LIMIT) break;
    if (id === bankId || now - entry.usedAt < BANK_IN_USE_MS) continue;
    bytes -= entry.samples.byteLength;
    dropBank(id);
  }
};

/** Room kept after a bank's last sample for its next takes: two minutes of sound, some twenty lines. */
const BANK_ROOM_SECONDS = 120;

/**
 * Bank `entry`'s samples with `more` on the end, as keepBank takes them. They
 * go into the room kept after the bank's own, so a run of retakes doesn't
 * copy a long dub's whole bank once a line. Without room, or with it used by
 * another retake of the same bank, all of it moves to memory with new room.
 * What was there never changes: the older bank plays on from the same memory.
 */
export const grownBank = (entry, more) => {
  const from = entry.samples.length;
  const length = from + more.length;
  let { room } = entry;
  if (!room || room.used !== from || length > room.samples.length) {
    room = { samples: new Float32Array(length + BANK_ROOM_SECONDS * entry.sampleRate), used: from };
    room.samples.set(entry.samples);
  }
  room.samples.set(more, from);
  room.used = length;
  return { sampleRate: entry.sampleRate, float: entry.float, samples: room.samples.subarray(0, length), room };
};

/** The bank kept under `bankId`, or null (exported for tests). */
export const bankFor = (bankId) => {
  const now = Date.now();
  for (const [id, entry] of banks) if (now - entry.usedAt > BANK_TTL_MS) dropBank(id);
  const entry = banks.get(bankId);
  if (!entry) return null;
  entry.usedAt = now;
  banks.delete(bankId);
  banks.set(bankId, entry);
  return entry;
};

/**
 * Final dubs a sync may cut its lines from (see dubTakes.js), by id. The app
 * sends its dub (PUT /api/sync/dubs/:dubId) when the server doesn't have it;
 * each is kept with the word times forced alignment found in it, so the
 * alignment is paid for once per script.
 */
const DUB_TTL_MS = 3 * 60 * 60 * 1000;
const DUB_BYTES_LIMIT = 768 * 1024 * 1024;
const dubs = new Map();

const dubBytes = (entry) => entry.buffer.byteLength + entry.samples.byteLength;

const keepDub = (dubId, buffer, { sampleRate, samples }) => {
  dubs.delete(dubId);
  dubs.set(dubId, { buffer, sampleRate, samples, usedAt: Date.now(), spans: new Map() });
  let bytes = 0;
  for (const entry of dubs.values()) bytes += dubBytes(entry);
  for (const [id, entry] of dubs) {
    if (bytes <= DUB_BYTES_LIMIT || id === dubId) break;
    bytes -= dubBytes(entry);
    dubs.delete(id);
  }
};

const dubFor = (dubId) => {
  const now = Date.now();
  for (const [id, entry] of dubs) if (now - entry.usedAt > DUB_TTL_MS) dubs.delete(id);
  const entry = dubs.get(dubId);
  if (entry) entry.usedAt = now;
  return entry || null;
};

/** The dub a sync was asked to cut from: `{ dubId, cues: [{ id, text }] }`, the cues as the dub said them, in order. */
const cleanDub = (value) => {
  if (!value || typeof value !== 'object' || !BANK_ID.test(String(value.dubId || '')) || !Array.isArray(value.cues)) return null;
  const cues = value.cues
    .filter((cue) => cue && (typeof cue.id === 'string' || typeof cue.id === 'number') && typeof cue.text === 'string')
    // Commas the read had that its script doesn't (voiceCommas.js); left out when none, so an older dub keeps its key.
    .map((cue) => {
      const commas = cleanCommas(cue.commas, cue.text);
      return { id: String(cue.id), text: cue.text, ...(commas.length > 0 && { commas }) };
    });
  return cues.length ? { dubId: value.dubId, cues } : null;
};

/**
 * `dubTakes` for runSync: each unit cut from dub `dub`, where every cue in it
 * still reads as the dub said it. Any failure (another sample rate, words the
 * alignment can't place) leaves every line to be voiced, as before. Returns
 * `{ takes, unread }`: `unread` are the indexes of the units the dub does not
 * say in full (unreadCues), for runSync to voice again.
 */
const dubTakesWith = ({ dub, segments, sampleRate, apiKey, signal, offline = false, onTakes }) => async (units) => {
  const entry = dubFor(dub.dubId);
  if (!entry) return [];
  if (entry.sampleRate !== sampleRate) {
    logger.info(`The dub is at ${entry.sampleRate} Hz and the sync at ${sampleRate} Hz; every line is voiced again.`);
    return [];
  }
  const key = createHash('sha256').update(JSON.stringify(dub.cues)).digest('hex');
  if (!entry.spans.has(key)) {
    // Aligned before this server started: the times are kept beside the clips, so a whole read is paid for once.
    const storeKey = createHash('sha256').update('dub-words|').update(entry.buffer).update(key).digest('hex');
    const stored = await readStoredClip(storeKey);
    let known = null;
    try {
      known = stored ? JSON.parse(stored.toString('utf8')) : null;
    } catch {}
    // A run that may spend nothing doesn't have the dub aligned either.
    if (offline && !Array.isArray(known)) throw new ApiError('The server no longer has this sync. Sync once more, then try again.', { status: 409, code: 'sync_run_missing' });
    try {
      const words = Array.isArray(known) ? known : (await forceAlign({ buffer: entry.buffer, text: alignmentText(dub.cues) }, { apiKey, signal })).words;
      const spans = cueSpans(words, dub.cues);
      if (spans && words !== known) storeClip(storeKey, Buffer.from(JSON.stringify(words))).catch(() => {});
      (entry.words ??= new Map()).set(key, words);
      if (!spans) logger.info('The dub could not be lined up with its script; every line is voiced again.');
      entry.spans.set(key, spans);
    } catch (err) {
      if (signal?.aborted) throw err;
      logger.warn(`Could not align the dub with its script (${err.message}); every line is voiced again.`);
      return [];
    }
  }
  const spans = entry.spans.get(key);
  if (!spans) return [];
  // The dub's own silence level (room tone for a cloned voice), measured once per dub.
  entry.quiet ??= silenceLevel(entry.samples, sampleRate);
  let unpaused = 0;
  const cutFrom = [];
  const takes = cutDubTakes({
    units,
    spans,
    usable: stillAsRead(dub.cues, segments),
    samples: entry.samples,
    sampleRate,
    quiet: entry.quiet,
    noPause: () => unpaused++,
    onCut: (i, from) => (cutFrom[i] = from),
  });
  onTakes?.(takes, entry.words?.get(key) ?? null, cutFrom, units);
  const missing = unreadCues(entry.words?.get(key), dub.cues);
  const unread = new Set(units.map((_, i) => i).filter((i) => units[i].cueIds.some((id) => missing.has(String(id)))));
  if (unread.size > 0 && !offline) {
    logger.warn(`The read stopped before the end of its script: ${unread.size} line${unread.size === 1 ? ' is' : 's are'} missing from it, whole or in part, and voiced on their own.`);
  }
  if (unpaused > 0 && !offline) {
    logger.info(`${unpaused} line${unpaused === 1 ? '' : 's'} of the read ran into a neighbour with no silence to cut in; voiced again on their own.`);
  }
  return { takes, unread };
};

/**
 * The words of `text` in a take cut from the dub at sample `from`, `length`
 * samples long, by the times forced alignment gave the whole dub; null when
 * the words there don't spell the line.
 */
export const wordsInTake = (words, from, length, sampleRate, text) => {
  const start = from / sampleRate;
  const end = (from + length) / sampleRate;
  const inside = words
    .filter((word) => lettersOf(word.text) && (word.start + word.end) / 2 >= start && (word.start + word.end) / 2 <= end)
    .map((word) => ({ text: word.text, start: Math.max(0, word.start - start), end: Math.min(length / sampleRate, word.end - start) }))
    .filter((word) => word.end > word.start);
  return inside.map((word) => lettersOf(word.text)).join('') === lettersOf(text) ? inside : null;
};

/** Remembers the words of takes cut from a read: `keep` is dubTakesWith's `onTakes`, `of` a take's words or null. */
const wordsOfRead = (sampleRate) => {
  const known = new WeakMap();
  return {
    keep: (takes, words, from, units) => {
      if (words) takes.forEach((take, i) => take && known.set(take, wordsInTake(words, from[i], take.length, sampleRate, units[i].text)));
    },
    of: (samples) => known.get(samples) ?? null,
  };
};

/** A sync's locked lines, as the app sends them back: only what runSync reads. */
const cleanLocked = (value) =>
  Object.fromEntries(
    Object.entries(value && typeof value === 'object' ? value : {})
      .slice(0, 20000)
      .filter(
        ([key, lock]) =>
          key.length <= 128 &&
          lock &&
          typeof lock.hash === 'string' &&
          lock.hash.length <= 64 &&
          Number.isFinite(lock.start) &&
          Number.isFinite(lock.end) &&
          (lock.cuts === undefined || (Array.isArray(lock.cuts) && lock.cuts.length <= 10000))
      )
      .map(([key, lock]) => [key, { hash: lock.hash, cuts: lock.cuts || [], crossfade: Number(lock.crossfade) || 0, start: lock.start, end: lock.end }])
  );

/**
 * The takes the user picked in the takes panel, as the app sends them back:
 * `{ bankId, lines: { [key]: { bankStart, length, lead, speech, cutOff } } }`,
 * each a stretch of that bank. Null when there are none.
 */
const cleanPicked = (value) => {
  if (!value || typeof value !== 'object' || !BANK_ID.test(String(value.bankId || ''))) return null;
  const lines = Object.entries(value.lines && typeof value.lines === 'object' ? value.lines : {})
    .slice(0, 20000)
    .filter(
      ([key, take]) =>
        key.length <= 128 &&
        take &&
        Number.isInteger(take.bankStart) &&
        Number.isInteger(take.length) &&
        take.bankStart >= 0 &&
        take.length > 0 &&
        Number.isFinite(take.lead) &&
        Number.isFinite(take.speech)
    );
  return lines.length ? { bankId: value.bankId, lines: Object.fromEntries(lines) } : null;
};

/** `pickedTakes` for runSync: each unit's picked take, cut from the bank exactly as it was kept. */
const pickedTakesWith = (picked, entry) => (units) =>
  units.map((unit) => {
    const take = picked.lines[lineKey(unit)];
    if (!take || take.bankStart + take.length > entry.samples.length) return null;
    return {
      samples: entry.samples.slice(take.bankStart, take.bankStart + take.length),
      lead: Math.max(0, take.lead),
      speech: Math.max(0, take.speech),
      cutOff: take.cutOff === true,
    };
  });

/** Every cut, placement, gain and fade of a sync, one line each, for tracing an artifact to the step that made it. */
const logAudioDebug = ({ sampleRate, channels, resampled, matchLoudness, output, lines }) => {
  logger.info(
    `[sync audio] ${sampleRate} Hz, ${channels} ch, resampled: ${resampled}, loudness matched: ${matchLoudness}, output ${output.contentType} (${output.samples} samples, ${output.encodes} encode)`
  );
  for (const line of lines) {
    const cuts = line.pauseCuts.map((cut) => `${cut.sourceStartSample}-${cut.sourceEndSample} (join at ${cut.timelineJoinSample}, step ${cut.joinStep.toExponential(1)})`);
    logger.info(
      `[sync audio] line ${line.key}: source ${line.sourceStartSample}-${line.sourceEndSample} of ${line.voicedSamples}` +
        ` -> timeline ${line.timelineStartSample}-${line.timelineEndSample}, gain ${line.gain.toFixed(4)},` +
        ` fade in/out ${line.fadeInSamples}/${line.fadeOutSamples} (micro-fade: ${line.microFade}),` +
        ` edge moved ${line.edgeTrimStartSamples}/${line.edgeTrimEndSamples}, dropped before 0:00 ${line.droppedBeforeZeroSamples} (start delayed ${line.startDelaySamples}),` +
        ` pause cuts: ${cuts.join(', ') || 'none'}`
    );
  }
};

/**
 * POST /api/sync — voices the translated cues line by line and places every
 * line on its source phrase, without stretching the voice, changing its gain or
 * fading it.
 *
 * Body: `{ segments, sourceDuration, voiceId, modelId, outputFormat,
 * voiceSettings, audioEffects, language, seed, lineSeeds, lineTakes, precision, join, suggest,
 * suggestLonger, keep, matchLoudness, expressive, performanceTags, steady, debug, jobId }`.
 * As in a dub, `performanceTags` voices each cue's `voiceText` (its text
 * tagged for voice expression Natural) and `expressive` (Expressive) adds
 * delivery cues first; both only on a model that performs tags, and the
 * words are never changed. `steady` (voice expression Neutral) holds every
 * voice calm and even (a Cartesia one at emotion neutral). With `dub` (`{ dubId, cues }`; with several
 * speakers, each speaker's take of their own lines joined end to end, the
 * cues in that order) every line that still reads as the read said it is cut from it rather
 * than voiced again (see dubTakes.js); a 409 `sync_dub_missing` asks for the
 * dub at PUT /api/sync/dubs/:dubId first. `suggest` and `suggestLonger`
 * (both on unless false) ask for shorter wordings of long lines and fuller
 * wordings of lines that end early, keeping every term in `keep` (the
 * glossary) exactly. `lineSeeds` maps a line's key to the seed
 * of a retake of it and `lineTakes` to how many takes of it to voice;
 * `matchLoudness` evens out the lines' loudness (off unless asked for); `debug`, or DHVANI_AUDIO_DEBUG=1, adds
 * `report.audioDebug` and logs it. Replies with `{ audioId, contentType,
 * report }`; the dub itself, lossless WAV, is fetched from
 * /api/sync/audio/:audioId. A `jobId` makes the run pollable at
 * /api/sync/jobs/:jobId and cancellable; closing the request cancels it.
 */
syncRouter.post(
  '/sync',
  asyncHandler(async (req, res) => {
    const {
      segments,
      sourceDuration,
      voiceId,
      modelId,
      outputFormat,
      voiceSettings,
      audioEffects,
      language,
      seed,
      lineSeeds,
      lineTakes,
      precision,
      join,
      refit,
      verifyWords,
      timingProtection,
      speakerRules,
      suggest,
      suggestLonger,
      keep,
      matchLoudness,
      tuneStability,
      debug,
      jobId,
      multiSpeaker,
      cast,
      peak,
      locked,
      holdLocked,
      expressive,
      performanceTags,
      steady,
      dub,
      picked,
      takeChoices,
      declinedTakes,
      voiceNothing,
    } = req.body || {};

    if (!Array.isArray(segments) || segments.length === 0) {
      throw new ApiError('There are no cues to sync.', { status: 400, code: 'no_segments' });
    }

    const cartesia = isCartesiaVoice(voiceId);
    const requested = parseOutputFormat(outputFormat) ? outputFormat : FALLBACK_FORMAT;
    // Cartesia rounds to the rates it has, so decode what actually comes back.
    const format = cartesia ? toCartesiaOutputFormat(requested).format : requested;
    const { codec, sampleRate } = parseOutputFormat(format);
    const hasFfmpeg = await ffmpegAvailable();
    if (codec !== 'pcm' && !hasFfmpeg) {
      throw new ApiError("Sync needs ffmpeg to read the voice's MP3 clips. Install ffmpeg and try again.", {
        status: 501,
        code: 'ffmpeg_missing',
      });
    }

    // The read to cut lines from (with several speakers, each one's take joined end to end); the app sends it again when this server lost it.
    const fromDub = cleanDub(dub);
    if (fromDub && !dubFor(fromDub.dubId)) {
      throw new ApiError('The server no longer has the dub to sync from.', { status: 409, code: 'sync_dub_missing' });
    }
    // The takes the user picked live in the bank of the last sync; the app sends it again when this server lost it.
    const pickedTakes = cleanPicked(picked);
    const pickedBank = pickedTakes ? bankFor(pickedTakes.bankId) : null;
    if (pickedTakes && !pickedBank) {
      throw new ApiError('The server no longer has the takes you picked.', { status: 409, code: 'sync_bank_missing' });
    }
    if (pickedBank && pickedBank.sampleRate !== sampleRate) {
      throw new ApiError(
        'The takes you picked are at a different sample rate from this voice. Pick the voice and format they were made with, or take them out.',
        { status: 400, code: 'take_sample_rate' }
      );
    }

    const job = startDubJob(jobId, { phase: 'units', step: 1, unitCount: 0, unitsVoiced: 0, unitsToVoice: 0, suggestionsTotal: 0, suggestionsDone: 0 });
    const controller = job?.controller || new AbortController();
    res.on('close', () => {
      if (res.writableFinished) return;
      // A dropped connection with the app still open (sleep, a network change) doesn't throw away a sync minutes in.
      const kept = detachDubJob(jobId, {
        onOrphan: () => logger.warn(`Sync ${jobId}: the app stopped asking about it, so it was stopped.`),
      });
      if (kept) logger.warn(`Sync ${jobId}: the app's connection closed before the sync finished; it keeps running while the app still asks about it.`);
      else controller.abort();
    });

    const apiKey = req.get('x-elevenlabs-key') || undefined;
    const textModelKey = req.get('x-gemini-key') || undefined;
    const audioDebug = debug === true || process.env.DHVANI_AUDIO_DEBUG === '1';
    const cartesiaKey = req.get('x-cartesia-key') || undefined;
    const voiceOptions = { requested, seed, steady: steady === true, tuneStability: tuneStability !== false };
    const voice = cartesia
      ? { ...makeVoice({ voiceId, modelId, voiceSettings }, voiceOptions), outputFormat: format }
      : { ...makeVoice({ voiceId, modelId, voiceSettings, audioEffects }, voiceOptions), modelId, outputFormat: format };
    const several = multiSpeaker === true;
    const voiceFor = several ? castVoices(cast, voice, voiceOptions) : undefined;
    // Emotion follows the dub: every voice on a model that performs tags (ElevenLabs) or takes an emotion (Cartesia sonic-3).
    const tags = [voice, ...(voiceFor?.voices || [])].every(voiceTakesTags);
    const sourceTagged = tags && performanceTags === true;
    if (sourceTagged) for (const each of [voice, ...(voiceFor?.voices || [])]) each.performanceTags = true;
    const lineSegments = sourceTagged ? segments : segments.map((segment) => (segment && typeof segment === 'object' ? { ...segment, voiceText: undefined } : segment));
    // Expressive on Cartesia needs no cues: with no emotion set, sonic-3 takes it from the words.
    const cueLines = tags && !cartesia && !sourceTagged && expressive === true ? cueLinesWith({ language, apiKey: textModelKey }) : undefined;
    const voiceWith = voiceLinesWith({ apiKey, cartesiaKey, language, signal: controller.signal });
    // What was changed about the main voice's saved stability, reported with the sync.
    let stabilityAdjustment = cartesia ? null : adjustments.get(adjustmentKey(voice)) ?? null;
    // Best sync places the takes the dub has: asked for one it doesn't have, it stops before anything is paid for.
    const voiceLines = voiceNothing === true ? refuseToVoice : (lines, { voice: lineVoice, onLine, readCount }) =>
      voiceWith(lines, {
        voice: lineVoice || voice,
        onLine,
        readCount,
        onStabilityAdjustment: (adjustment) => {
          if ((lineVoice || voice) !== voice) return;
          stabilityAdjustment = adjustment;
          adjustments.set(adjustmentKey(voice), adjustment);
        },
      });

    try {
      // As it is run, so Best sync can place the same lines again (keepSyncRun).
      const cued = new Map();
      const readWords = wordsOfRead(sampleRate);
      const run = {
        segments: lineSegments,
        sourceDuration: Number(sourceDuration) || 0,
        sampleRate,
        precision,
        join,
        refit: cleanRefit(refit),
        verifyWords: verifyWords === true,
        timingProtection: timingProtection === 'strict' ? 'strict' : 'warn',
        speakerRules: cleanSpeakerRules(speakerRules),
        suggest: suggest === true,
        suggestLonger: suggestLonger === true,
        keep: keepTermsOf(keep),
        language,
        voice,
        voiceFor,
        multiSpeaker: several,
        peak: MIX_PEAK_MODES.includes(peak) ? peak : 'float',
        lineSeeds: cleanLineSeeds(lineSeeds),
        lineTakes: cleanLineTakes(lineTakes),
        takeChoices: cleanTakeChoices(takeChoices),
        declinedTakes: Array.isArray(declinedTakes) ? declinedTakes.filter((key) => typeof key === 'string' && key.length <= 128).slice(0, 20000) : [],
        matchLoudness: matchLoudness === true,
        locked: cleanLocked(locked),
        holdLocked: holdLocked === true,
        debug: audioDebug,
      };
      const result = await runSync(
        run,
        {
          voiceLines,
          cue: cueLines
            ? async (texts) => {
                const answer = await cueLines(texts);
                if (Array.isArray(answer) && answer.length === texts.length) texts.forEach((text, i) => cued.set(text, answer[i]));
                return answer;
              }
            : undefined,
          dubTakes: fromDub
            ? dubTakesWith({ dub: fromDub, segments, sampleRate, apiKey, signal: controller.signal, onTakes: voiceNothing === true ? readWords.keep : undefined })
            : undefined,
          // Placed again by Best sync: timed by the read's own times, as it was measured, not by a new alignment.
          ...(voiceNothing === true && { wordsOf: readWords.of, voicesNothing: true }),
          pickedTakes: pickedBank ? pickedTakesWith(pickedTakes, pickedBank) : undefined,
          decode: (buffer) => decodeAudio(buffer, format),
          // A line the user stretched on Review's dub lane, read at that speed with its pitch kept.
          // Without ffmpeg the line is placed at the speed it was voiced, as Sync's report says.
          stretch: hasFfmpeg ? (samples, rate) => timeStretch(samples, sampleRate, rate) : undefined,
          // One write at the end, lossless and at the clips' own rate: encoding to
          // MP3 again would be a second lossy generation of every line.
          encode: encodeWav(sampleRate),
          // 16-bit WAV, as every other forced alignment here sends it.
          align: async ({ samples, text, sampleRate: rate }) =>
            forceAlign({ buffer: (await encodeWav(rate)(samples)).buffer, text }, { apiKey, signal: controller.signal }),
          shorten: (request) => shortenLine(request, { apiKey: textModelKey }),
          lengthen: (request) => lengthenLine(request, { apiKey: textModelKey }),
        },
        {
          signal: controller.signal,
          onProgress: (progress) => job && updateDubJob(jobId, progress),
        }
      );
      if (result.report.audioDebug) logAudioDebug(result.report.audioDebug);
      // How the sync came out, one line a run, so a change to Sync can be told better or worse. No words, no names.
      const { summary } = result.report;
      logger.info(
        `Sync result: ${summary.inSync} of ${summary.lines} lines in sync (${summary.lines > 0 ? Math.round((summary.inSync / summary.lines) * 100) : 0}%), ${summary.exceeded} too long, ${summary.late} late, ${summary.short} early, ${summary.cutOff} cut off, ${summary.silent} silent; ${language || 'no language'}.`
      );
      // The bank goes out in the dub's own sample format, and what is kept here
      // is read back from that same file, so a render from this copy and from
      // one the app sends again later are the same.
      const float = Boolean(result.report.mix) && result.report.mix.peak === 'float';
      const bankFile = await encodeWav(sampleRate)(result.bank.samples, { float });
      const bankId = randomUUID();
      keepBank(bankId, parseWav(bankFile.buffer));
      const answer = {
        audioId: keepResult(result.buffer, result.contentType),
        contentType: result.contentType,
        stems: (result.stems || []).map((stem) => ({ speaker: stem.speaker, audioId: keepResult(stem.buffer, stem.contentType), contentType: stem.contentType })),
        report: {
          ...result.report,
          stabilityAdjustment,
          // What Best sync places again with other settings (POST /api/sync/tune).
          syncRun: keepSyncRun({ run, cued, format, hasFfmpeg, dub: fromDub, segments, picked: pickedTakes }),
          // An offered take is fetched on its own, like the dub, to listen to beside the line in the dub.
          units: result.report.units.map((unit) => {
            const offer = (result.offers || []).find((o) => o.key === unit.key && !o.rejected);
            const rejected = (result.offers || []).find((o) => o.key === unit.key && o.rejected);
            return {
              ...unit,
              ...(offer && unit.takeFit && { takeFit: { ...unit.takeFit, audioId: keepResult(offer.buffer, offer.contentType) } }),
              ...(rejected && unit.takeRejected && { takeRejectedAudioId: keepResult(rejected.buffer, rejected.contentType) }),
            };
          }),
        },
        bank: {
          bankId,
          audioId: keepResult(bankFile.buffer, bankFile.contentType),
          sampleRate,
          float,
          lines: result.bank.lines,
          speakerGains: result.bank.speakerGains,
        },
      };
      // Kept with the job too, for an app whose connection dropped meanwhile (GET /api/sync/jobs/:jobId/result).
      if (job) finishDubJob(jobId, 'done', { status: 200, body: answer });
      if (res.writableEnded || res.destroyed) {
        logger.info(`Sync ${jobId} finished after the app's connection closed; its result waits for the app to fetch it.`);
        return;
      }
      res.json(answer);
    } catch (err) {
      if (job) finishDubJob(jobId, controller.signal.aborted ? 'cancelled' : 'failed', syncErrorOutcome(err, controller.signal.aborted));
      if (res.destroyed) {
        logger.warn(`Sync ${jobId} ended after the app's connection closed: ${err?.message || err}`);
        return;
      }
      throw err;
    }
  })
);

/** The voice of a run that may not voice anything. */
const refuseToVoice = async (lines) => {
  throw new ApiError(`${lines.length} line${lines.length === 1 ? ' has' : 's have'} no take for these settings and would have to be voiced.`, { status: 409, code: 'would_voice' });
};

/**
 * The last syncs, as they were asked for, by `report.syncRun`: what Best sync
 * needs to place the same takes again. Words and settings only; the takes
 * are read again from where they are kept.
 */
const SYNC_RUNS_LIMIT = 6;
const syncRuns = new Map();
const keepSyncRun = (entry) => {
  const id = randomUUID();
  syncRuns.set(id, entry);
  if (syncRuns.size > SYNC_RUNS_LIMIT) syncRuns.delete(syncRuns.keys().next().value);
  return id;
};

/**
 * POST /api/sync/tune — Best sync: tries join settings on the takes of a
 * finished sync and says which place it closest to the original (see
 * syncTune.js). Body: `{ syncRun, join, also, locked, jobId }`: `syncRun` from that
 * sync's report, `join` the settings it was made with, `also` other settings
 * to try, `locked` the lines the user holds in place now, as for a sync. Nothing is voiced, aligned or worded, so nothing is spent, and
 * nothing is changed: the app applies what comes back, or not. 409
 * `sync_run_missing` when this server no longer has the sync (it was
 * restarted), and `sync_run_old` when a line held in place plays another
 * take than the sync had: one more Sync, from the takes it has, brings it back.
 */
syncRouter.post(
  '/sync/tune',
  asyncHandler(async (req, res) => {
    const { syncRun, join, also, locked, jobId } = req.body || {};
    const entry = typeof syncRun === 'string' ? syncRuns.get(syncRun) : null;
    const missing = () => new ApiError('The server no longer has this sync. Sync once more, then try again.', { status: 409, code: 'sync_run_missing' });
    if (!entry) throw missing();
    const { run, cued, format, hasFfmpeg, dub, segments, picked } = entry;
    if (dub && !dubFor(dub.dubId)) throw missing();
    const bank = picked ? bankFor(picked.bankId) : null;
    if (picked && !bank) throw missing();

    const job = startDubJob(jobId, { phase: 'tuning', tries: 0, mostTries: 0 });
    const controller = job?.controller || new AbortController();
    res.on('close', () => {
      if (!res.writableFinished && !detachDubJob(jobId, {})) controller.abort();
    });
    const { signal } = controller;
    const { sampleRate } = run;

    // Everything read once and used in every try: the clips decoded, and each take as prepared.
    const decoded = new Map();
    const fitted = new Map();
    const readWords = wordsOfRead(sampleRate);
    const deps = {
      fitted,
      voiceLines: refuseToVoice,
      voicesNothing: true,
      // The cues the lines were voiced with (Expressive); a line made anew by other settings has none, and no take either.
      cue: cued.size > 0 ? async (texts) => texts.map((text) => cued.get(text) ?? text) : undefined,
      wordsOf: readWords.of,
      dubTakes: dub ? dubTakesWith({ dub, segments, sampleRate, signal, offline: true, onTakes: readWords.keep }) : undefined,
      pickedTakes: bank ? pickedTakesWith(picked, bank) : undefined,
      decode: async (buffer) => {
        const key = createHash('sha1').update(buffer).digest('hex');
        if (!decoded.has(key)) decoded.set(key, await decodeAudio(buffer, format));
        return decoded.get(key);
      },
      stretch: hasFfmpeg ? (samples, rate) => timeStretch(samples, sampleRate, rate) : undefined,
      encode: async () => ({}),
      align: async () => {
        throw new Error('The words of this line are not timed.');
      },
    };
    let checkedLocks = false;
    try {
      const result = await tuneSync(
        { join, also: (Array.isArray(also) ? also : []).filter((one) => one && typeof one === 'object').slice(0, 10) },
        async (settings) => {
          // Room for the rest of the server between two tries.
          await new Promise((resolve) => setImmediate(resolve));
          const { report } = await runSync({ ...run, locked: locked === undefined ? run.locked : cleanLocked(locked), join: settings, refit: null, trial: true, verifyWords: false, debug: false }, deps, { signal });
          // Measured with the old take, the settings would be for another dub than the one they are put in.
          if (locked !== undefined && report.locksMissed > 0 && !checkedLocks) throw new ApiError('A locked line plays another take than this sync had. Sync once more, then try again.', { status: 409, code: 'sync_run_old' });
          checkedLocks = true;
          return report;
        },
        {
          checkCancelled: () => {
            if (signal.aborted) throw cancelledError('Best sync');
          },
          onProgress: (progress) => job && updateDubJob(jobId, progress),
        }
      );
      logger.info(
        `Best sync: ${result.tries} tries; cues over 2 s off ${result.before.drift.overTwo} -> ${result.after.drift.overTwo}, on time ${result.before.drift.onTime} -> ${result.after.drift.onTime} of ${result.after.drift.cues}.`
      );
      if (job) finishDubJob(jobId, 'done', { status: 200, body: result });
      if (!res.writableEnded && !res.destroyed) res.json(result);
    } catch (err) {
      if (job) finishDubJob(jobId, signal.aborted ? 'cancelled' : 'failed', syncErrorOutcome(err, signal.aborted));
      if (!res.destroyed) throw err;
    }
  })
);

/** The error answer a sync would have sent, kept for an app whose connection dropped. */
const syncErrorOutcome = (err, cancelled) => {
  const error =
    err instanceof ApiError
      ? err
      : cancelled
        ? new ApiError('The sync was stopped.', { status: 499, code: 'cancelled' })
        : new ApiError(err?.message || 'An unexpected server error occurred.', { status: 500, code: 'internal_error' });
  return { status: error.status, body: error.toJSON() };
};

/** The voice's own timing of takes it voiced, by their audio, for a take voiced again from the clip cache. */
const voicedTimings = new Map();
const timingKey = (buffer) => createHash('sha1').update(buffer).digest('hex');
const rememberTiming = (buffer, alignment) => {
  voicedTimings.set(timingKey(buffer), alignment);
  if (voicedTimings.size > 500) voicedTimings.delete(voicedTimings.keys().next().value);
};

/** Forced alignments of a take, by its samples and the words asked about, so a second phrase retake doesn't pay again. */
const ALIGNMENT_CACHE_LIMIT = 200;
const takeAlignments = new Map();

const textOf = (value, max = 5000) => (typeof value === 'string' ? value.slice(0, max).trim() : '');

/** Word boundaries for waveform selection; alignment only, no voice generation. */
syncRouter.post('/sync/takes/words', asyncHandler(async (req, res) => {
  const { bankId, line } = req.body || {};
  const entry = typeof bankId === 'string' ? bankFor(bankId) : null;
  if (!entry) throw new ApiError('The saved lines of this sync are not on the server.', { status: 404, code: 'edit_bank_missing' });
  const start = line?.bankStart, length = line?.length;
  if (!Number.isInteger(start) || !Number.isInteger(length) || start < 0 || length <= 0 || start + length > entry.samples.length) {
    throw new ApiError('That line is not in this bank.', { status: 400, code: 'bad_bank_line' });
  }
  if (typeof line?.text !== 'string' || !line.text.trim() || line.text.length > 5000) {
    throw new ApiError('This line cannot be aligned. Pick words in Takes instead.', { status: 400, code: 'bad_alignment_text' });
  }
  const tokens = line.text.trim().split(/\s+/);
  const cues = tokens.map((text, id) => ({ id: String(id), text }));
  const samples = entry.samples.subarray(start, start + length);
  const key = createHash('sha256').update(JSON.stringify([entry.sampleRate, clipHash(samples), cues])).digest('hex');
  const controller = new AbortController();
  res.on('close', () => { if (!res.writableFinished) controller.abort(); });
  if (!takeAlignments.has(key)) {
    const wav = await encodeWav(entry.sampleRate)(samples);
    const aligned = await forceAlign({ buffer: wav.buffer, text: alignmentText(cues) }, {
      apiKey: req.get('x-elevenlabs-key') || undefined, signal: controller.signal,
    });
    const spans = cueSpans(aligned.words, cues);
    if (!spans || cues.some(c => !spans.has(c.id))) {
      throw new ApiError('Word boundaries could not be matched reliably. Select the words in Takes instead.', { status: 422, code: 'phrase_not_found' });
    }
    takeAlignments.set(key, spans);
    if (takeAlignments.size > ALIGNMENT_CACHE_LIMIT) takeAlignments.delete(takeAlignments.keys().next().value);
  }
  const spans = takeAlignments.get(key);
  const words = cues.map((cue, index) => ({ index, text: cue.text, ...spans.get(cue.id) }));
  if (words.some((w, i) => !Number.isFinite(w.start) || !Number.isFinite(w.end) || w.start < 0 || w.end <= w.start || w.end > length / entry.sampleRate + 0.02 || (i > 0 && w.start < words[i - 1].start))) {
    takeAlignments.delete(key);
    throw new ApiError('Word timings are incomplete. Select the words in Takes instead.', { status: 422, code: 'phrase_not_found' });
  }
  res.json({ words });
}));

/** A take's words by forced alignment, checked against its text, by its samples and text: a take used again is not aligned again. */
const placeAlignments = new Map();

const finiteSpan = (span) =>
  span && Number.isFinite(span.start) && Number.isFinite(span.end) && span.end >= span.start ? { start: span.start, end: span.end } : null;

/**
 * POST /api/sync/takes/place — a take just put in the dub, cut and placed as
 * Chunk sync places a line (placeTake.js), between the lines either side,
 * which stay where they are. Body: `{ bankId, key, take: { bankStart,
 * length, lead, speech }, segments, join, tolerance, timingProtection,
 * sourceDuration, multiSpeaker, prev, next }`, `prev`/`next` being `{ start,
 * end }` timeline seconds where the neighbours play now, or null. Only the
 * take's words are aligned (ElevenLabs forced alignment); nothing is voiced.
 * Returns `{ chunks, fits, cutNotMade, sourceCuts, wordsError }`.
 */
syncRouter.post('/sync/takes/place', asyncHandler(async (req, res) => {
  const { bankId, key, take, segments, join, tolerance, timingProtection, sourceDuration, multiSpeaker, prev, next } = req.body || {};
  const entry = typeof bankId === 'string' ? bankFor(bankId) : null;
  if (!entry) throw new ApiError('The saved lines of this sync are not on the server.', { status: 404, code: 'edit_bank_missing' });
  const start = take?.bankStart, length = take?.length;
  if (!Number.isInteger(start) || !Number.isInteger(length) || start < 0 || length <= 0 || start + length > entry.samples.length) {
    throw new ApiError('That take is not in this bank.', { status: 400, code: 'bad_bank_line' });
  }
  if (!Number.isFinite(take.lead) || !Number.isFinite(take.speech) || take.lead < 0 || take.speech < 0) {
    throw new ApiError('That take has no words to place.', { status: 400, code: 'bad_take' });
  }
  if (typeof key !== 'string' || !Array.isArray(segments) || segments.length > 20000) {
    throw new ApiError('The line to place was not sent.', { status: 400, code: 'bad_place_request' });
  }
  const settings = resolveJoinSettings(join);
  const units = buildSyncUnits(segments, settings).filter((unit) => /[\p{L}\p{N}]/u.test(unit.text));
  const index = units.findIndex((unit) => lineKey(unit) === key);
  if (index === -1) throw new ApiError('This line is no longer in the script as it was synced.', { status: 409, code: 'line_changed' });
  const unit = units[index];
  const byId = new Map(segments.map((segment) => [segment?.id, segment]));
  const cues = unit.cueIds.map((id) => byId.get(id)).filter(Boolean).sort((a, b) => a.startTime - b.startTime);
  const nextUnit = units[index + 1] ?? null;
  const nextPlace = nextUnit ? placeOfCue(byId.get(nextUnit.cueIds[0]), nextUnit.text) : null;
  const samples = entry.samples.subarray(start, start + length);

  // Its words, so no cut falls inside one; without them, and asked to check, the take stays whole.
  let words = null;
  let wordsError = null;
  const alignKey = `${entry.sampleRate}|${clipHash(samples)}|${unit.text}`;
  if (placeAlignments.has(alignKey)) words = placeAlignments.get(alignKey);
  else {
    const controller = new AbortController();
    res.on('close', () => { if (!res.writableFinished) controller.abort(); });
    try {
      const wav = await encodeWav(entry.sampleRate)(samples);
      const aligned = await forceAlign({ buffer: wav.buffer, text: unit.text }, { apiKey: req.get('x-elevenlabs-key') || undefined, signal: controller.signal });
      words = validateAlignedWords(aligned.words, unit.text, length / entry.sampleRate);
      placeAlignments.set(alignKey, words);
      if (placeAlignments.size > ALIGNMENT_CACHE_LIMIT) placeAlignments.delete(placeAlignments.keys().next().value);
    } catch (error) {
      if (controller.signal.aborted) throw cancelledError();
      wordsError = error?.message || 'Word timing could not be checked.';
    }
  }

  const placed = placeTake({
    samples,
    sampleRate: entry.sampleRate,
    lead: take.lead,
    speech: take.speech,
    unit,
    prevUnit: units[index - 1] ?? null,
    nextUnit,
    cues,
    nextPlacedStart: nextUnit ? nextPlace?.start ?? nextUnit.srcStart : null,
    words,
    prev: finiteSpan(prev),
    next: finiteSpan(next),
    join: settings,
    tolerance: Number.isFinite(tolerance) && tolerance > 0 ? tolerance : 0.15,
    timingProtection: timingProtection === 'strict' ? 'strict' : 'warn',
    sourceDuration: Number(sourceDuration) || 0,
    multiSpeaker: multiSpeaker === true,
  });
  res.json({
    chunks: placed.chunks,
    fits: placed.fits,
    cutNotMade: placed.cutNotMade,
    sourceCuts: placed.sourceCuts ? { made: placed.sourceCuts.made.length, skipped: placed.sourceCuts.skipped.length } : null,
    wordsError,
  });
}));

/**
 * POST /api/sync/takes — new takes of one synced line, voiced now, for the
 * user to hear and pick from (see syncTakes.js). Nothing is placed or
 * rendered: the takes are added to the end of the sync's bank, which is kept
 * under a new id, and Edit timing renders the dub with whichever one is
 * picked. Body: `{ bankId, line, phrase?, seeds, direction, matchLoudness,
 * join }` and the voice as for /sync (`voiceId, modelId, outputFormat,
 * voiceSettings, audioEffects, language, steady, tuneStability, performanceTags,
 * expressive, multiSpeaker, cast`). `ownTags` keeps the tags the user typed
 * in `line.text` (lineTags.js) and adds none; `stability` (0, 0.5 or 1) sets
 * the voice's stability for these takes alone. `line` is `{ bankStart, length, gain,
 * text, voiceText?, speaker, previousText, nextText, readCount }`: where the
 * line's current take is in the bank and what it says. `phrase`, `{ before,
 * words, after, say? }`, voices only `words` (or `say`, other words typed in
 * their place, with `ownTags` for its tags) and puts them in place of those
 * words in the current take. `continuous`, `{ before, after }`, the words of
 * the lines either side (same speaker), reads them and the whole line in one
 * take and keeps only the line, cut between its words and theirs; not with a
 * phrase. Each seed is one take. Replies `{ bankId, baseLength,
 * audioId, takes }`: the new bank's id, how many samples the old bank had,
 * the takes' samples as they were added (a WAV in the bank's own format,
 * fetched from /api/sync/audio/:audioId) and each take's `{ seed, bankStart,
 * length, lead, speech, cutOff, gain, hash, words?, gaps? }`: `words` are its
 * words' `[start, end]` seconds and `gaps` where it may be cut between them,
 * from the timing ElevenLabs gives with the audio (no alignment is paid for;
 * a phrase take needs `line.words`, the old take's). A bank this server no longer
 * has is a 404 with code `edit_bank_missing`: send it again and retry.
 */
syncRouter.post(
  '/sync/takes',
  asyncHandler(async (req, res) => {
    const {
      bankId,
      line,
      phrase,
      continuous,
      seeds,
      direction = 'same',
      voiceId,
      modelId,
      outputFormat,
      voiceSettings,
      audioEffects,
      language,
      steady,
      tuneStability,
      performanceTags,
      ownTags,
      stability,
      expressive,
      multiSpeaker,
      cast,
      join,
      matchLoudness,
    } = req.body || {};
    const entry = typeof bankId === 'string' ? bankFor(bankId) : null;
    if (!entry) throw new ApiError('The saved lines of this sync are not on the server.', { status: 404, code: 'edit_bank_missing' });
    const bankStart = Number(line?.bankStart);
    const length = Number(line?.length);
    if (!Number.isInteger(bankStart) || !Number.isInteger(length) || bankStart < 0 || length <= 0 || bankStart + length > entry.samples.length) {
      throw new ApiError('That line is not in the saved lines of this sync.', { status: 400, code: 'bad_bank_line' });
    }
    const lineText = textOf(line?.text);
    if (!lineText) throw new ApiError('There is no line to retake.', { status: 400, code: 'no_text' });
    const takeSeeds = (Array.isArray(seeds) ? seeds : []).filter((seed) => Number.isInteger(seed) && seed >= 0 && seed < 2 ** 32).slice(0, MAX_TAKES_PER_REQUEST);
    if (takeSeeds.length === 0) throw new ApiError('Say how many takes to voice.', { status: 400, code: 'no_seeds' });
    if (!TAKE_DIRECTIONS.includes(direction)) throw new ApiError('That is not a way to read a take.', { status: 400, code: 'bad_direction' });
    const words = phrase ? textOf(phrase.words) : '';
    const before = phrase ? textOf(phrase.before) : '';
    const after = phrase ? textOf(phrase.after) : '';
    if (phrase && !words) throw new ApiError('Pick the words to retake.', { status: 400, code: 'no_phrase' });
    // Words typed in place of the picked ones are read instead; the picked ones are still what is found in the take.
    const picked = phrase ? phraseWords(words, textOf(phrase.say, 2000)) : null;
    if (phrase && !picked) throw new ApiError('Type the words to say in place of the picked ones.', { status: 400, code: 'no_phrase_words' });

    const cartesia = isCartesiaVoice(voiceId);
    const requested = parseOutputFormat(outputFormat) ? outputFormat : FALLBACK_FORMAT;
    const format = cartesia ? toCartesiaOutputFormat(requested).format : requested;
    const { codec, sampleRate } = parseOutputFormat(format);
    if (codec !== 'pcm' && !(await ffmpegAvailable())) {
      throw new ApiError("Takes need ffmpeg to read the voice's MP3 clips. Install ffmpeg and try again.", { status: 501, code: 'ffmpeg_missing' });
    }
    if (sampleRate !== entry.sampleRate) {
      throw new ApiError(
        `This voice now comes back at ${sampleRate} Hz and the dub was synced at ${entry.sampleRate} Hz, and Dhvani never resamples a voice. Pick the voice and output format the dub was synced with, or Sync again.`,
        { status: 400, code: 'take_sample_rate' }
      );
    }

    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableFinished) controller.abort();
    });
    const { signal } = controller;
    const apiKey = req.get('x-elevenlabs-key') || undefined;
    const cartesiaKey = req.get('x-cartesia-key') || undefined;
    const textModelKey = req.get('x-gemini-key') || undefined;

    // The voice the line was synced with, as /sync makes it.
    const voiceOptions = { requested, steady: steady === true, tuneStability: tuneStability !== false };
    const main = cartesia
      ? { ...makeVoice({ voiceId, modelId, voiceSettings }, voiceOptions), outputFormat: format }
      : { ...makeVoice({ voiceId, modelId, voiceSettings, audioEffects }, voiceOptions), modelId, outputFormat: format };
    const several = multiSpeaker === true;
    let voice = several ? castVoices(cast, main, voiceOptions)(textOf(line?.speaker, 128)) : main;
    const readCount = Number.isInteger(line?.readCount) && line.readCount > 0 ? Math.min(line.readCount, 20000) : 1;
    // The line's own voice: with several speakers, its speaker's.
    const tags = voiceTakesTags(voice);
    const voiceText = textOf(line?.voiceText);
    const sourceTagged = tags && !phrase && performanceTags === true && Boolean(voiceText);
    if (sourceTagged) voice = { ...voice, performanceTags: true };
    // Tags the user typed into the line's words, or into the words said in place of the picked ones, are read as they are, and none are added to them.
    const typedTags = tags && !voice.cartesia && (!phrase || picked.reworded) && ownTags === true;
    if (typedTags) voice = { ...voice, ownTags: true };

    // A direction changes how the voice is asked to read, starting from the settings the line was read with.
    if (direction !== 'same') {
      if (voice.cartesia) voice = { ...voice, voiceSettings: directedSettings(voice.voiceSettings, direction, 'cartesia') };
      else {
        const saved = voice.voiceSettings || (await getVoiceSettings({ voiceId: voice.voiceId, apiKey }).catch(() => null)) || DEFAULT_VOICE_SETTINGS;
        const { settings } = readSettings(saved, voice.modelId || config.elevenlabs.ttsModel, {
          explicit: Boolean(voice.voiceSettings),
          count: readCount,
          steady: voice.steady === true,
          tune: voice.tuneStability !== false,
        });
        voice = { ...voice, voiceSettings: directedSettings(settings, direction, 'elevenlabs'), steady: false, tuneStability: false };
      }
    }
    // A stability picked for this retake (v3's Creative 0, Natural 0.5, Robust 1) is used as it is.
    if (!voice.cartesia && [0, 0.5, 1].includes(stability)) {
      const base = voice.voiceSettings || (await getVoiceSettings({ voiceId: voice.voiceId, apiKey }).catch(() => null)) || DEFAULT_VOICE_SETTINGS;
      voice = { ...voice, voiceSettings: { ...base, stability }, steady: false, tuneStability: false };
    }

    // What is read: the whole line as Sync read it, or only the words picked, ending a sentence only where the line does.
    let text = sourceTagged ? voiceText : lineText;
    if (!phrase && tags && !cartesia && !sourceTagged && !typedTags && expressive === true) {
      const [cued] = await cueLinesWith({ language, apiKey: textModelKey })([text]);
      if (typeof cued === 'string' && cued.trim()) text = cued;
    }
    // A continuous take reads the lines either side with the line, in one take; the line alone is kept.
    const around = !phrase && continuous && typeof continuous === 'object' ? { before: textOf(continuous.before, 2000), after: textOf(continuous.after, 2000) } : null;
    const read = around && (around.before || around.after) ? around : null;
    const spoken = phrase
      ? after
        ? picked.read
        : withSentenceEnd(picked.read)
      : read
        ? withSentenceEnd([read.before, text, read.after].filter(Boolean).join(' '))
        : withSentenceEnd(text);
    // The read is its own context: nothing more is told the voice about the lines around it.
    const previousText = read ? undefined : [textOf(line?.previousText), before].filter(Boolean).join(' ').slice(-TTS_CONTEXT_CHARS) || undefined;
    const nextText = read ? undefined : [after, textOf(line?.nextText)].filter(Boolean).join(' ').slice(0, TTS_CONTEXT_CHARS) || undefined;
    const joinSettings = resolveJoinSettings(join);
    const lineSamples = entry.samples.subarray(bankStart, bankStart + length);

    // A phrase is put in where its words are in the current take: forced alignment finds them.
    let cut = null;
    if (phrase) {
      const cues = [
        { id: 'before', text: before },
        { id: 'phrase', text: words },
        { id: 'after', text: after },
      ].filter((cue) => cue.text);
      const key = createHash('sha256').update(JSON.stringify([clipHash(lineSamples), cues])).digest('hex');
      if (!takeAlignments.has(key)) {
        let aligned;
        try {
          const wav = await encodeWav(sampleRate)(lineSamples);
          aligned = await forceAlign({ buffer: wav.buffer, text: alignmentText(cues) }, { apiKey, signal });
        } catch (err) {
          if (signal.aborted) throw err;
          throw new ApiError(`Retaking some words needs ElevenLabs forced alignment to find them in the take, and it failed: ${err.message}`, {
            status: 502,
            code: 'phrase_align_failed',
          });
        }
        takeAlignments.set(key, cueSpans(aligned.words, cues));
        if (takeAlignments.size > ALIGNMENT_CACHE_LIMIT) takeAlignments.delete(takeAlignments.keys().next().value);
      }
      const spans = takeAlignments.get(key);
      cut = spans ? phraseCut(lineSamples, spans, sampleRate) : null;
      if (!cut) {
        throw new ApiError('Those words could not be found in this take. Retake the whole line instead.', { status: 422, code: 'phrase_not_found' });
      }
    }

    // Each take is voiced on its own, so no take is read as if it followed another.
    const voiceWith = voiceLinesWith({ apiKey, cartesiaKey, language, signal });
    const cacheText = [spoken, previousText || '', nextText || ''].join('\u0000');
    // The old take's words, for a phrase take's words before and after the phrase.
    const oldWords = Array.isArray(line?.words) && line.words.length <= 4000 && line.words.every((w) => Array.isArray(w) && w.length === 2 && w.every(Number.isFinite))
      ? line.words
      : null;
    /**
     * The line in a continuous read: where to cut it from the read (samples)
     * and its words (seconds into the read), from the timing the voice gave
     * with the audio, or by forced alignment when it gave none (Cartesia).
     */
    const lineInRead = async (decoded, alignment) => {
      const all = alignment ? wordsFromAlignment(alignment, spoken) : null;
      let found = all ? readSpans(all, sayWords(read.before).length, sayWords(text).length) : null;
      if (!found) {
        const cues = [
          { id: 'before', text: read.before },
          { id: 'line', text },
          { id: 'after', text: read.after },
        ].filter((cue) => cue.text);
        try {
          const wav = await encodeWav(sampleRate)(decoded);
          const aligned = await forceAlign({ buffer: wav.buffer, text: alignmentText(cues) }, { apiKey, signal });
          const spans = cueSpans(aligned.words, cues);
          found = spans ? { spans, lineWords: null } : null;
        } catch (err) {
          if (signal.aborted) throw err;
        }
      }
      const cut = found ? continuousCut(decoded, found.spans, sampleRate) : null;
      if (!cut) {
        throw new ApiError('The line could not be found in the read of the lines around it. Retake it line by line instead.', {
          status: 422,
          code: 'continuous_not_found',
        });
      }
      return { ...cut, words: found.lineWords };
    };

    const takes = [];
    for (const seed of takeSeeds) {
      if (signal.aborted) throw cancelledError('Takes');
      const seeded = { ...voice, seed };
      let buffer = await cachedClip(seeded, cacheText);
      let alignment = buffer ? voicedTimings.get(timingKey(buffer)) ?? null : null;
      if (!buffer) {
        if (seeded.cartesia) {
          [buffer] = await voiceWith([{ text: spoken, previousText, nextText, seed }], { voice: seeded, readCount, onLine: () => {} });
        } else {
          // When each word is said comes with the audio, in the same request: no alignment is paid for.
          const [voiced] = await synthesizeLines({ ...seeded, lines: [{ text: spoken, previousText, nextText, seed }], readCount, timestamps: true }, { apiKey, signal });
          buffer = voiced.buffer;
          alignment = voiced.alignment;
        }
        rememberClip(seeded, cacheText, buffer);
        if (alignment) rememberTiming(buffer, alignment);
      }
      const decoded = await decodeAudio(buffer, format);
      // A continuous read keeps only the line: the samples between the cuts, as they are.
      const inRead = read ? await lineInRead(decoded, alignment) : null;
      const fitted = fitTake(inRead ? decoded.slice(inRead.from, inRead.to) : decoded, sampleRate, joinSettings);
      const take = fitted && cut ? splicePhrase(lineSamples, cut, fitted, sampleRate, joinSettings) : fitted;
      if (!take) continue;
      // Its words, seconds into the take as it goes in the bank; none when the voice gave no timing.
      const voicedWords = !fitted ? null : inRead ? inRead.words : wordsFromAlignment(alignment, spoken);
      const offset = ((inRead?.from ?? 0) + fitted.start) / sampleRate;
      const shifted = voicedWords ? voicedWords.map((w) => ({ start: Math.max(0, w.start - offset), end: Math.max(0, w.end - offset) })) : null;
      const words = !shifted
        ? null
        : !cut
          ? shifted
          : splicedWords({
              oldWords,
              before: sayWords(before).length,
              after: sayWords(after).length,
              cut,
              phraseWords: shifted,
              phraseLength: fitted.samples.length,
              start: take.start,
              sampleRate,
            });
      // What it reads anew of the take it was made from, seconds into each: the rest is the same samples.
      const splice = cut && {
        from: cut.from / sampleRate,
        to: cut.to / sampleRate,
        newFrom: (cut.from - take.start) / sampleRate,
        newTo: (cut.from + fitted.samples.length - take.start) / sampleRate,
      };
      takes.push({ seed, ...take, ...(splice && { splice }), ...(words && words.length > 0 && refineWords(take.samples, sampleRate, words, { lead: take.lead, speech: take.speech })) });
    }
    if (takes.length === 0) throw new ApiError('The voice gave back no sound for this line. Try again.', { status: 502, code: 'takes_silent' });

    // The takes go on the end of the bank, written once in its own format and read back, as a sync's bank is.
    const lineGain = Number(line?.gain);
    // A phrase take keeps the line's gain: the words not voiced again sound as they did.
    const gains = takes.map((take) =>
      cut ? (lineGain > 0 ? lineGain : 1) : matchLoudness === true && !several ? takeGain(take.samples, lineSamples, lineGain > 0 ? lineGain : 1, sampleRate) : 1
    );
    const all = new Float32Array(takes.reduce((sum, take) => sum + take.samples.length, 0));
    let at = 0;
    for (const take of takes) {
      all.set(take.samples, at);
      at += take.samples.length;
    }
    const file = await encodeWav(sampleRate)(all, { float: entry.float });
    const written = parseWav(file.buffer).samples;
    const baseLength = entry.samples.length;
    const nextBankId = randomUUID();
    keepBank(nextBankId, grownBank(entry, written));
    stretches.move(bankId, nextBankId);
    // The app moves to the new bank; it sends the old one again if a render still asks for it.
    dropBank(bankId);
    at = 0;
    res.json({
      bankId: nextBankId,
      baseLength,
      audioId: keepResult(file.buffer, file.contentType),
      takes: takes.map((take, n) => {
        const out = {
          seed: take.seed,
          bankStart: baseLength + at,
          length: take.samples.length,
          lead: take.lead,
          speech: take.speech,
          cutOff: Boolean(take.cutOff),
          gain: gains[n],
          hash: clipHash(written.subarray(at, at + take.samples.length)),
          ...(take.words && { words: take.words, gaps: take.gaps }),
          ...(take.splice && { splice: take.splice }),
        };
        at += take.samples.length;
        return out;
      }),
    });
  })
);

/**
 * POST /api/sync/voice-change — one line of the bank put through the voice
 * changer and fitted back to its old length (see voiceChange.js), so every
 * edit of it still fits. Body: `{ bankId, line: { bankStart, length, gain },
 * voiceId, modelId, voiceSettings, removeBackgroundNoise, seed, controls,
 * matchLoudness, near: { before, after } }`, `near` being the same speaker's
 * lines either side (`{ bankStart, length }`), sent along with a very short line.
 * Nothing in the bank changes: replies `{ audioId, length, change, missing, gain, hash }`,
 * the new take (a WAV in the bank's own format, fetched from
 * /api/sync/audio/:audioId), how much longer or shorter the voice changer gave
 * it back as a share, where a word went missing (`{ start, end }` seconds into
 * the line, or null), the gain that keeps it at the line's level, and its hash.
 * `{ silent: true }` when the voice changer gave back no sound. A bank this
 * server no longer has is a 404 with code `edit_bank_missing`.
 */
syncRouter.post(
  '/sync/voice-change',
  asyncHandler(async (req, res) => {
    const { bankId, line, voiceId, modelId, voiceSettings, removeBackgroundNoise, seed, controls, matchLoudness, near } = req.body || {};
    const entry = typeof bankId === 'string' ? bankFor(bankId) : null;
    if (!entry) throw new ApiError('The saved lines of this sync are not on the server.', { status: 404, code: 'edit_bank_missing' });
    const bankStart = Number(line?.bankStart);
    const length = Number(line?.length);
    if (!Number.isInteger(bankStart) || !Number.isInteger(length) || bankStart < 0 || length <= 0 || bankStart + length > entry.samples.length) {
      throw new ApiError('That line is not in the saved lines of this sync.', { status: 400, code: 'bad_bank_line' });
    }
    if (typeof voiceId !== 'string' || !voiceId.trim()) throw new ApiError('Pick a voice to change into.', { status: 400, code: 'no_voice' });
    if (isCartesiaVoice(voiceId)) {
      throw new ApiError('Cartesia retired its voice changer. Pick an ElevenLabs voice.', { status: 400, code: 'sts_cartesia' });
    }
    const { sampleRate } = entry;
    if (!STS_PCM_RATES.includes(sampleRate)) {
      throw new ApiError(`The voice changer can't give a voice back at ${sampleRate} Hz, the rate this dub was synced at, and Dhvani never resamples a voice.`, {
        status: 400,
        code: 'sts_sample_rate',
      });
    }

    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableFinished) controller.abort();
    });
    const { signal } = controller;
    const apiKey = req.get('x-elevenlabs-key') || undefined;

    const lineSamples = entry.samples.subarray(bankStart, bankStart + length);
    const stretchOf = (part) => {
      const from = Number(part?.bankStart);
      const count = Number(part?.length);
      return Number.isInteger(from) && Number.isInteger(count) && from >= 0 && count > 0 && from + count <= entry.samples.length ? entry.samples.subarray(from, from + count) : null;
    };
    const together = withNeighbours(lineSamples, { before: stretchOf(near?.before), after: stretchOf(near?.after) }, sampleRate);
    const input = await encodeWav(sampleRate)(together ? together.samples : lineSamples);
    // Raw PCM at the bank's own rate: nothing to decode with ffmpeg and nothing resampled.
    const format = `pcm_${sampleRate}`;
    const response = await speechToSpeech(
      {
        voiceId,
        file: { buffer: input.buffer, mimetype: 'audio/wav', originalname: 'line.wav' },
        modelId: typeof modelId === 'string' && modelId ? modelId : undefined,
        voiceSettings: voiceSettings && typeof voiceSettings === 'object' ? voiceSettings : undefined,
        removeBackgroundNoise: removeBackgroundNoise === true,
        outputFormat: format,
        seed: Number.isInteger(seed) ? seed : undefined,
        controls: controls && typeof controls === 'object' ? controls : undefined,
      },
      { apiKey, signal }
    );
    const answer = await decodeAudio(Buffer.from(await response.arrayBuffer()), format);
    const decoded = together ? lineOutOf(answer, together) : answer;
    if (signal.aborted) throw cancelledError('Voice change');
    if (decoded.length === 0 || !decoded.some((sample) => Math.abs(sample) > 1e-4)) {
      res.json({ silent: true });
      return;
    }
    if (decoded.length !== length && !(await ffmpegAvailable())) {
      throw new ApiError('Fitting a changed line to its old length needs ffmpeg. Install ffmpeg and try again.', { status: 501, code: 'ffmpeg_missing' });
    }
    const fitted = await fitToLength(decoded, length, (samples, rate) => timeStretch(samples, sampleRate, rate), sampleRate);

    // Written once in the bank's own format and read back, as a take is, so its hash is of what the bank will hold.
    const file = await encodeWav(sampleRate)(fitted.samples, { float: entry.float });
    const written = parseWav(file.buffer).samples;
    const lineGain = Number(line?.gain) > 0 ? Number(line.gain) : 1;
    // The line stays at the level it had in the dub: the voice changer gives some voices back louder or quieter.
    const gain = matchLoudness === true ? takeGain(written, lineSamples, lineGain, sampleRate) : lineGain;
    res.json({
      audioId: keepResult(file.buffer, file.contentType),
      length: written.length,
      change: fitted.change,
      missing: missingStretch(lineSamples, written, sampleRate),
      gain,
      hash: clipHash(written),
    });
  })
);

/**
 * POST /api/dub/conversation — a dub with one voice per speaker, not synced:
 * the script read turn by turn, the pause between turns following the
 * original. Body: `{ turns, cast, voiceId, modelId, outputFormat,
 * voiceSettings, audioEffects, language, seed, matchSpeakers, peak, steady, jobId }`, `turns` being
 * `[{ speaker, text, gapAfter }]` in spoken order and `cast` as for /sync.
 * Replies `{ audioId, contentType, stems, report }` as /sync does; progress is
 * polled like a one-voice dub, at /api/elevenlabs/tts/jobs/:jobId.
 */
syncRouter.post(
  '/dub/conversation',
  asyncHandler(async (req, res) => {
    const { turns, cast, voiceId, modelId, outputFormat, voiceSettings, audioEffects, language, seed, matchSpeakers, peak, steady, jobId } = req.body || {};
    if (!Array.isArray(turns) || turns.length === 0) {
      throw new ApiError('There is no dialogue to dub.', { status: 400, code: 'no_turns' });
    }

    const requested = parseOutputFormat(outputFormat) ? outputFormat : FALLBACK_FORMAT;
    const main = makeVoice({ voiceId, modelId, voiceSettings, audioEffects }, { requested, seed, steady: steady === true });
    const voiceFor = castVoices(cast, main, { requested, seed, steady: steady === true });
    const { codec, sampleRate } = parseOutputFormat(main.outputFormat);
    if (codec !== 'pcm' && !(await ffmpegAvailable())) {
      throw new ApiError("A dub with several voices needs ffmpeg to join the voices' MP3 passages. Install ffmpeg and try again.", {
        status: 501,
        code: 'ffmpeg_missing',
      });
    }

    const job = startDubJob(jobId);
    const controller = job?.controller || new AbortController();
    res.on('close', () => {
      if (!res.writableFinished) controller.abort();
    });

    try {
      const result = await runConversation(
        {
          turns: turns.slice(0, 20000).map((turn) => ({
            speaker: String(turn?.speaker || 'Speaker').slice(0, 128),
            text: cleanTextForNaturalSpeech(String(turn?.text || '')),
            gapAfter: Number(turn?.gapAfter),
          })),
          sampleRate,
          voiceFor,
          matchSpeakers: matchSpeakers === true,
          peak: MIX_PEAK_MODES.includes(peak) ? peak : 'float',
        },
        {
          voiceLines: (voice, lines, { onLine }) =>
            voiceLinesWith({
              apiKey: req.get('x-elevenlabs-key') || undefined,
              cartesiaKey: req.get('x-cartesia-key') || undefined,
              language,
              signal: controller.signal,
            })(lines, { voice, onLine }),
          decode: (buffer, voice) => decodeAudio(buffer, voice.outputFormat),
        },
        { signal: controller.signal, onProgress: (progress) => job && updateDubJob(jobId, progress) }
      );
      const encode = encodeWav(sampleRate);
      const float = result.report.peak === 'float';
      const mix = await encode(result.mix, { float });
      const stems = [];
      for (const stem of result.stems) {
        const encoded = await encode(stem.samples, { float });
        stems.push({ speaker: stem.speaker, audioId: keepResult(encoded.buffer, encoded.contentType), contentType: encoded.contentType });
      }
      if (job) finishDubJob(jobId, 'done');
      res.json({ audioId: keepResult(mix.buffer, mix.contentType), contentType: mix.contentType, stems, report: result.report });
    } catch (err) {
      if (job) finishDubJob(jobId, controller.signal.aborted ? 'cancelled' : 'failed');
      throw err;
    }
  })
);

/**
 * POST /api/sync/preview — which lines are likely to fit before anything is
 * voiced. Body: `{ segments, precision, charsPerSecond, sourceDuration, join, speakerRates, placedShare }`.
 * Pure arithmetic on the cues: no voice and no text model is called.
 */
syncRouter.post('/sync/preview', (req, res) => {
  const { segments, precision, charsPerSecond, sourceDuration, join, speakerRates, placedShare } = req.body || {};
  if (!Array.isArray(segments)) throw new ApiError('There are no cues to preview.', { status: 400, code: 'no_segments' });
  res.json(previewSync({ segments, precision, charsPerSecond, sourceDuration, join, speakerRates, placedShare }));
});

/**
 * POST /api/sync/fit — join settings measured from this video: the speaker's
 * pauses and how much longer the dub runs. Body: `{ segments, join,
 * charsPerSecond, rateMeasured }`. Pure arithmetic on the cues; nothing is
 * applied, the app shows the changes for the user to apply.
 */
syncRouter.post('/sync/fit', (req, res) => {
  const { segments, join, charsPerSecond, rateMeasured, rateSample, speakerRates } = req.body || {};
  if (!Array.isArray(segments)) throw new ApiError('There are no cues to measure.', { status: 400, code: 'no_segments' });
  res.json(fitJoinSettings({ segments, join, charsPerSecond, rateMeasured: rateMeasured === true, rateSample: rateSample === true, speakerRates }));
});

/** A sample read longer than this is not a sample. */
const MAX_SAMPLE_CHARS = 600;

/**
 * POST /api/sync/voice-rate — how long a voice takes to say a sample passage,
 * so the app knows the voice's speaking rate before anything is translated or
 * synced. Body: `{ text, voiceId, modelId, voiceSettings, language, steady,
 * tuneStability }`, the voice as Sync would voice it. Returns `{ characters,
 * speech, length }`: `speech` the seconds from the first sound to the last,
 * measured as Sync measures a line (prepareClip). The read is one short line,
 * voiced once; the app keeps the result.
 */
syncRouter.post(
  '/sync/voice-rate',
  asyncHandler(async (req, res) => {
    const { text: rawText, voiceId, modelId, voiceSettings, language, steady, tuneStability } = req.body || {};
    const text = textOf(rawText, MAX_SAMPLE_CHARS);
    if (!text) throw new ApiError('There is no sample to read.', { status: 400, code: 'no_text' });
    if (typeof voiceId !== 'string' || !voiceId.trim()) throw new ApiError('Pick a voice first.', { status: 400, code: 'no_voice' });

    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableFinished) controller.abort();
    });
    // 16-bit PCM is decoded without ffmpeg, and every plan can ask for it at 24 kHz.
    const voice = makeVoice({ voiceId, modelId, voiceSettings }, { requested: 'pcm_24000', steady: steady === true, tuneStability: tuneStability !== false });
    const voiceLines = voiceLinesWith({
      apiKey: req.get('x-elevenlabs-key') || undefined,
      cartesiaKey: req.get('x-cartesia-key') || undefined,
      language,
      signal: controller.signal,
    });
    const [buffer] = await voiceLines([{ text: withSentenceEnd(text) }], { voice, readCount: 1 });
    const { sampleRate } = parseOutputFormat(voice.outputFormat);
    const clip = prepareClip(await decodeAudio(buffer, voice.outputFormat), sampleRate);
    if (!clip || !(clip.speech > 0)) throw new ApiError('The voice came back silent, so its rate could not be measured.', { status: 502, code: 'silent_sample' });
    res.json({ characters: text.length, speech: clip.speech, length: clip.samples.length / sampleRate });
  })
);

/** Most earlier wordings a rewording request may list, to be told apart from. */
const MAX_AVOID_LINES = 30;
/** Lines of context either side, and the longest one kept. */
const MAX_CONTEXT_LINES = 2;
const MAX_CONTEXT_CHARS = 500;

/** The request's lines around the one being reworded, and its speaker, held to what a prompt needs. */
const lineContextOf = (context) => {
  const lines = (list) =>
    Array.isArray(list) ? list.filter((line) => typeof line === 'string' && line.trim()).map((line) => line.slice(0, MAX_CONTEXT_CHARS)) : [];
  return {
    before: lines(context?.before).slice(-MAX_CONTEXT_LINES),
    after: lines(context?.after).slice(0, MAX_CONTEXT_LINES),
    speaker: typeof context?.speaker === 'string' ? context.speaker.slice(0, 80) : '',
  };
};

/** Most earlier choices a request may carry as style examples, and the longest line kept. */
const MAX_EXAMPLES = 5;
const MAX_EXAMPLE_CHARS = 300;

/** The user's earlier wordings the request carries, held to short plain pairs. */
const examplesOf = (examples) =>
  Array.isArray(examples)
    ? examples
        .filter((e) => typeof e?.from === 'string' && typeof e?.to === 'string' && e.from.trim() && e.to.trim())
        .filter((e) => e.from.length <= MAX_EXAMPLE_CHARS && e.to.length <= MAX_EXAMPLE_CHARS)
        .map((e) => ({ from: e.from.trim(), to: e.to.trim() }))
        .slice(-MAX_EXAMPLES)
    : [];

/** Most glossary terms a request may name, and the longest one kept. */
const MAX_KEEP_TERMS = 200;
const MAX_KEEP_CHARS = 120;

/** The glossary terms a wording must keep, as the request names them, held to plain short strings. */
const keepTermsOf = (keep) =>
  Array.isArray(keep)
    ? keep
        .filter((term) => typeof term === 'string' && term.trim() && term.length <= MAX_KEEP_CHARS)
        .map((term) => term.trim())
        .slice(0, MAX_KEEP_TERMS)
    : [];

/**
 * One rewording request: `count` 1 asks for the single best wording
 * (suggestLine), more asks for that many wordings of different kinds at once
 * (suggestLines). Replies `{ options, line, reason, flagged }`: `options` the
 * wordings, those that passed the meaning check first and any that did not
 * with their `issues`; `line`, `reason` and `flagged` as suggestLine gives them,
 * for one wording.
 */
const rewordRoute = (direction) =>
  asyncHandler(async (req, res) => {
    const { text: asked, sourceText, language, targetChars, avoid, count, context, keep, examples, pauseBudget, quick } = req.body || {};
    // A retake's wordings may carry pauses within the seconds its slot has to spare; its words are judged without them.
    const budget = Number.isFinite(Number(pauseBudget)) && pauseBudget !== null ? Math.max(0, Math.min(10, Number(pauseBudget))) : null;
    const text = budget !== null && typeof asked === 'string' ? stripPauses(asked) : asked;
    const longer = direction === 'longer';
    if (typeof text !== 'string' || !text.trim()) {
      throw new ApiError(longer ? 'There is no line to make fuller.' : direction === 'same' ? 'There is no line to reword.' : 'There is no line to shorten.', {
        status: 400,
        code: 'no_text',
      });
    }
    const target =
      direction === 'same'
        ? // About the line's own length, and never past what its slot holds.
          rewordLimit(text, targetChars)
        : longer
          ? // At most three times the line: past that it is a new line, not a fuller one.
            Math.max(text.length + 1, Math.min(text.length * 3, Math.floor(Number(targetChars) || text.length * 1.5)))
          : Math.max(1, Math.min(text.length, Math.floor(Number(targetChars) || text.length * 0.8)));
    const earlier = Array.isArray(avoid) ? avoid.filter((line) => typeof line === 'string' && line.length <= 2000).slice(-MAX_AVOID_LINES) : [];
    const request = {
      text,
      sourceText: typeof sourceText === 'string' ? sourceText : '',
      language,
      targetChars: target,
      avoid: earlier,
      direction,
      context: lineContextOf(context),
      keep: keepTermsOf(keep),
      examples: examplesOf(examples),
    };
    const options = { apiKey: req.get('x-gemini-key') || undefined };
    // Review's one wording, at once: its meaning is checked by /sync/check-wording, behind it.
    if (quick === true && budget === null) {
      const { line, issues, over } = await quickLine(request, options);
      const offered = line ? { line, ...(issues && { issues }), ...(over > 0 && { over }) } : null;
      res.json({ options: offered ? [offered] : [], line: offered && !issues ? line : null, reason: line ? (issues ? 'meaning' : null) : 'unusable', flagged: issues ? offered : null });
      return;
    }
    const wanted = Math.max(1, Math.min(MAX_OPTIONS, Math.floor(Number(count)) || 1));
    if (wanted > 1 || budget !== null) {
      const result = await suggestLines({ ...request, count: wanted, ...(budget !== null && { pauseBudget: budget }) }, options);
      const first = result.options[0];
      res.json({
        options: result.options,
        line: first && !first.issues ? first.line : null,
        reason: result.options.length === 0 ? 'unusable' : first.issues ? 'meaning' : null,
        flagged: first?.issues ? first : null,
      });
      return;
    }
    const { line, reason, flagged, backTranslation, over } = await suggestLine(request, options);
    // `over`: the syllables a shorter wording still runs past its target, when no try fit.
    const offered = line ? { line, ...(backTranslation && { backTranslation }), ...(over > 0 && { over }) } : null;
    res.json({ options: offered ? [offered] : flagged ? [flagged] : [], line, reason, flagged });
  });

/**
 * POST /api/sync/shorten — shorter wordings for one line, from the text
 * model. Body: `{ text, sourceText, language, targetChars, avoid, count,
 * context }`: `avoid` earlier suggestions to differ from, `count` how many
 * wordings (1 to 2), `context` `{ before, after, speaker }`, the lines around
 * it for the model to read it in. Replies as rewordRoute says. Every wording
 * without `issues` has passed the meaning check (syncRewrite.js). The script
 * is never changed here.
 */
syncRouter.post('/sync/shorten', rewordRoute('shorter'));

/**
 * POST /api/sync/lengthen — fuller wordings for one line that ends well
 * before the original speaker does. Body and reply as for /sync/shorten;
 * `targetChars` is the length to aim for, more than the line has now. The
 * script is never changed here.
 */
syncRouter.post('/sync/lengthen', rewordRoute('longer'));

/**
 * POST /api/sync/check-wording — the meaning check of one wording that came
 * back quick (body `quick` on /sync/shorten, /sync/lengthen, /sync/reword).
 * Body: `{ text, sourceText, candidate, language, direction, keep }`. Replies
 * `{ ok, issues, backTranslation }`. Nothing is changed here.
 */
syncRouter.post(
  '/sync/check-wording',
  asyncHandler(async (req, res) => {
    const { text, sourceText, candidate, language, direction, keep } = req.body || {};
    if (typeof text !== 'string' || !text.trim() || typeof candidate !== 'string' || !candidate.trim()) {
      throw new ApiError('There is no wording to check.', { status: 400, code: 'no_text' });
    }
    const result = await checkWording(
      {
        text,
        sourceText: typeof sourceText === 'string' ? sourceText : '',
        candidate: candidate.trim(),
        language,
        direction: direction === 'longer' || direction === 'same' ? direction : 'shorter',
        keep: keepTermsOf(keep),
      },
      { apiKey: req.get('x-gemini-key') || undefined }
    );
    res.json({ ok: result.ok, issues: result.issues, backTranslation: result.backTranslation ?? null });
  })
);

/**
 * POST /api/sync/grammar-check — the user's grammar check of dub lines, from
 * Review's Check grammar button. Body: `{ lines: [{ id, text, sourceText, speaker? }],
 * language }`. Replies `{ fixes: [{ id, fixed, kind, why }], dropped, unread }`
 * (grammarCheck.js). The script is never changed here.
 */
syncRouter.post(
  '/sync/grammar-check',
  asyncHandler(async (req, res) => {
    const { lines, language } = req.body || {};
    if (!Array.isArray(lines) || lines.length === 0) throw new ApiError('There are no lines to check.', { status: 400, code: 'no_text' });
    const result = await checkGrammar(
      { lines, language: typeof language === 'string' ? language.slice(0, 60) : '' },
      { apiKey: req.get('x-gemini-key') || undefined }
    );
    res.json(result);
  })
);

/**
 * POST /api/sync/reword — other wordings of a line that already fits, for a
 * user who wants it said another way. Body and reply as for /sync/shorten;
 * `targetChars` is the most its slot holds, and every wording stays about the
 * line's own length. The script is never changed here.
 */
syncRouter.post('/sync/reword', rewordRoute('same'));

/**
 * POST /api/audio/mp3 — a finished dub (WAV) back as MP3, for saving it that
 * way. The dub itself stays WAV.
 */
syncRouter.post(
  '/audio/mp3',
  express.raw({ type: () => true, limit: '2gb' }),
  asyncHandler(async (req, res) => {
    const controller = new AbortController();
    res.on('close', () => { if (!res.writableFinished) controller.abort(); });
    const mp3 = await wavToMp3(Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0), { signal: controller.signal });
    res.type('audio/mpeg').send(mp3);
  })
);

/**
 * PUT /api/sync/dubs/:dubId — the Final dub (mono WAV, as the dub gave it),
 * for a sync to cut its lines from.
 */
syncRouter.put(
  '/sync/dubs/:dubId',
  express.raw({ type: () => true, limit: '2gb' }),
  (req, res) => {
    const { dubId } = req.params;
    if (!BANK_ID.test(dubId)) throw new ApiError('That is not a dub id.', { status: 400, code: 'bad_dub_id' });
    const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    let wav;
    try {
      wav = parseWav(buffer);
    } catch (err) {
      throw new ApiError(`The dub could not be read: ${err.message}`, { status: 400, code: 'bad_dub' });
    }
    keepDub(dubId, buffer, wav);
    res.json({ dubId, samples: wav.samples.length });
  }
);

/**
 * PUT /api/sync/edit/banks/:bankId — the bank of a sync again, as the app saved
 * it (the WAV /sync gave it), for when this server no longer has it.
 */
syncRouter.put(
  '/sync/edit/banks/:bankId',
  express.raw({ type: () => true, limit: '2gb' }),
  (req, res) => {
    const { bankId } = req.params;
    if (!BANK_ID.test(bankId)) throw new ApiError('That is not a bank id.', { status: 400, code: 'bad_bank_id' });
    let bank;
    try {
      bank = parseWav(Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0));
    } catch (err) {
      throw new ApiError(`The saved lines could not be read: ${err.message}`, { status: 400, code: 'bad_bank' });
    }
    keepBank(bankId, bank);
    res.json({ bankId, samples: bank.samples.length });
  }
);

/**
 * POST /api/sync/edit/render — a synced dub rendered again with the user's
 * edits (see syncEdit.js). Body: `{ bankId, sampleRate, lines, speakerGains,
 * parts, sourceDuration, edgeFade, multiSpeaker, peak, original? }`: `lines`
 * as the bank gave them (only `bankStart`, `length`, `maxStartShift`, `gain`
 * and `speaker` are read) and `parts` as checkParts takes them. `original`,
 * `{ bankId, lines }`, holds the clips of the original put on the dub: a bank
 * of their own, sent as a sync's is, its lines numbered after the bank's (a
 * 404 with code `edit_original_missing` when this server doesn't have it).
 * Replies as /sync
 * does, `{ audioId, contentType, stems, report }`, `report` holding the mix
 * report with several speakers. A bank this server no longer has is a 404
 * with code `edit_bank_missing`: send it again and retry.
 */
/**
 * Results of the newest edit render. The app aborts a render, fetches and all,
 * when the next edit comes, so an older render's mix and stems are never
 * fetched; left to keepResult's grace they piled up a whole dub per second of
 * editing until the engine ran out of memory.
 */
let editResultIds = [];
const replaceEditResults = (ids) => {
  for (const id of editResultIds) {
    const result = results.get(id);
    if (!result) continue;
    clearTimeout(result.timer);
    results.delete(id);
  }
  editResultIds = ids;
};

let renderQueue = Promise.resolve();
/** One edit render at a time: the app fires one per change, and overlapping ones each hold a whole dub in memory. */
const oneRenderAtATime = (task) => {
  const run = renderQueue.then(task, task);
  renderQueue = run.catch(() => {});
  return run;
};

syncRouter.post(
  '/sync/edit/render',
  asyncHandler((req, res) => {
    // A render the app replaced while it waited is skipped: the app aborted it and nobody reads the reply.
    // One replaced halfway stops there: the newest edit waited behind the whole of it (2026-12-27).
    let gone = false;
    const replaced = new AbortController();
    res.on('close', () => { gone = true; replaced.abort(); });
    return oneRenderAtATime(async () => {
    // The word that it was replaced may be waiting behind the render that has just ended.
    await new Promise((resolve) => setImmediate(resolve));
    if (gone) return;
    const { bankId, sampleRate, lines, speakerGains, parts, sourceDuration, edgeFade, multiSpeaker, peak, original, keep } = req.body || {};
    const entry = typeof bankId === 'string' ? bankFor(bankId) : null;
    if (!entry) throw new ApiError('The saved lines of this sync are not on the server.', { status: 404, code: 'edit_bank_missing' });
    if (Number(sampleRate) !== entry.sampleRate) {
      throw new ApiError('The saved lines are at a different sample rate from this sync.', { status: 400, code: 'bank_sample_rate' });
    }
    // Clips of the original on the dub come as a bank of their own, sent like a sync's (PUT /sync/edit/banks/:bankId).
    const originalEntry = original ? (typeof original.bankId === 'string' && BANK_ID.test(original.bankId) ? bankFor(original.bankId) : null) : null;
    if (original && !originalEntry) throw new ApiError('The clips of the original are not on the server.', { status: 404, code: 'edit_original_missing' });
    if (originalEntry && originalEntry.sampleRate !== entry.sampleRate) {
      throw new ApiError('The clips of the original are at a different sample rate from this sync.', { status: 400, code: 'bank_sample_rate' });
    }
    const originalLines = originalEntry
      ? (Array.isArray(original.lines) ? original.lines.slice(0, 20000) : []).map((line, n) => {
          const bankStart = Number(line?.bankStart);
          const length = Number(line?.length);
          if (!Number.isInteger(bankStart) || !Number.isInteger(length) || bankStart < 0 || length < 0 || bankStart + length > originalEntry.samples.length) {
            throw new ApiError(`Clip ${n + 1} of the original is not in its saved samples.`, { status: 400, code: 'bad_bank_line' });
          }
          // A clip of a file from outside renders as its track, so it gets a stem of its own.
          const speaker = typeof line.speaker === 'string' && line.speaker.trim() ? line.speaker.slice(0, 128) : ORIGINAL_SPEAKER;
          return { bankStart, length, gain: 1, speaker };
        })
      : [];
    if (!Array.isArray(lines) || lines.length > 20000) throw new ApiError('The lines of the sync are missing.', { status: 400, code: 'no_lines' });

    const bankLines = lines.map((line, n) => {
      const bankStart = Number(line?.bankStart);
      const length = Number(line?.length);
      if (!Number.isInteger(bankStart) || !Number.isInteger(length) || bankStart < 0 || length < 0 || bankStart + length > entry.samples.length) {
        throw new ApiError(`Line ${n + 1} is not in the saved lines.`, { status: 400, code: 'bad_bank_line' });
      }
      return {
        bankStart,
        length,
        ...(Number.isInteger(line.maxStartShift) && line.maxStartShift >= 0 && { maxStartShift: line.maxStartShift }),
        gain: Number.isFinite(line.gain) && line.gain > 0 ? line.gain : 1,
        speaker: typeof line.speaker === 'string' ? line.speaker.slice(0, 128) : 'Speaker',
      };
    });
    const bank = {
      sampleRate: entry.sampleRate,
      samples: entry.samples,
      lines: bankLines,
      speakerGains: Object.fromEntries(
        Object.entries(speakerGains && typeof speakerGains === 'object' ? speakerGains : {}).filter(([, gain]) => Number.isFinite(gain) && gain > 0)
      ),
    };
    // The clips of the original are lines after the bank's, cut from their own samples.
    const renderBank = originalLines.length ? { ...bank, lines: [...bankLines, ...originalLines] } : bank;
    const arrays = [...lineArrays(bank), ...originalLines.map((line) => originalEntry.samples.subarray(line.bankStart, line.bankStart + line.length))];

    let checked;
    try {
      checked = checkParts(parts, renderBank);
    } catch (err) {
      throw new ApiError(`These edits can't be rendered: ${err.message}.`, { status: 400, code: 'bad_edit' });
    }
    const several = multiSpeaker === true;
    // A stretched part is the same until its samples or its speed change: kept by where they are in their bank.
    const stretchOf = ({ line, from, to, rate }) => {
      const { bankStart, length } = renderBank.lines[line];
      return { owner: line < bankLines.length ? bankId : original.bankId, key: `${bankStart}:${length}:${from}:${to}:${rate}` };
    };
    const needed = new Map();
    for (const part of checked) {
      const { owner, key } = stretchOf(part);
      if (!needed.has(owner)) needed.set(owner, new Set());
      needed.get(owner).add(key);
    }
    stretches.begin(needed);
    const stretch = async (samples, rate, { line, from, to }) => {
      const { owner, key } = stretchOf({ line, from, to, rate });
      const hit = stretches.get(owner, key);
      if (hit) return hit;
      const out = await timeStretch(samples, entry.sampleRate, rate, { signal: replaced.signal });
      stretches.set(owner, key, out);
      return out;
    };
    const result = await renderEdits(
      {
        bank: renderBank,
        arrays,
        ownLines: bankLines.length,
        parts: checked,
        sourceDuration: Number(sourceDuration) || 0,
        edgeFade: Math.max(0, Number(edgeFade) || 0),
        multiSpeaker: several,
        peak: MIX_PEAK_MODES.includes(peak) ? peak : 'float',
      },
      { stretch, together: STRETCH_TOGETHER, stopped: () => gone }
    ).catch((err) => {
      if (gone) return null;
      throw err;
    });
    // Replaced while it rendered: nobody will fetch it, so don't encode or keep it.
    if (gone || !result) return;
    const { float } = result;
    const encode = encodeWav(entry.sampleRate);
    const mix = await encode(result.track, { float });
    const encodedStems = [];
    for (const stem of result.stems || []) encodedStems.push({ speaker: stem.speaker, ...(await encode(stem.samples, { float })) });
    if (gone) return;
    const audioId = keepResult(mix.buffer, mix.contentType);
    const stems = encodedStems.map((stem) => ({ speaker: stem.speaker, audioId: keepResult(stem.buffer, stem.contentType), contentType: stem.contentType }));
    // `keep`: Dub many's own render, which its next one or the window's must not take away before it is fetched.
    if (keep !== true) replaceEditResults([audioId, ...stems.map((stem) => stem.audioId)]);
    res.json({ audioId, contentType: mix.contentType, stems, report: result.report ? { mix: result.report } : {} });
    });
  })
);

/** GET /api/sync/audio/:audioId — a finished dub, once. */
syncRouter.get('/sync/audio/:audioId', (req, res) => {
  const result = results.get(req.params.audioId);
  if (!result) throw new ApiError('That synced dub is no longer here. Sync again.', { status: 404, code: 'sync_audio_not_found' });
  res.on('finish', () => {
    clearTimeout(result.timer);
    results.delete(req.params.audioId);
  });
  res.type(result.contentType).send(result.buffer);
});

/** GET /api/sync/jobs/:jobId — how far a sync has got. */
syncRouter.get('/sync/jobs/:jobId', (req, res) => {
  const progress = getDubProgress(req.params.jobId);
  if (!progress) throw new ApiError('No sync with that id is running.', { status: 404, code: 'sync_not_found' });
  res.json(progress);
});

/**
 * GET /api/sync/jobs/:jobId/result — what POST /api/sync answered (or would
 * have), for an app whose connection to it dropped halfway. 202 while the
 * sync still runs; the sync's own answer, success or error, once it is over.
 */
syncRouter.get('/sync/jobs/:jobId/result', (req, res) => {
  const outcome = dubJobOutcome(req.params.jobId);
  if (!outcome) throw new ApiError('No sync with that id is running.', { status: 404, code: 'sync_not_found' });
  if (outcome.running) return res.status(202).json({ running: true });
  logger.info(`Sync ${req.params.jobId}: the app fetched its result after its connection had closed.`);
  res.status(outcome.status).json(outcome.body);
});

/** POST /api/sync/jobs/:jobId/cancel — stops a sync. */
syncRouter.post('/sync/jobs/:jobId/cancel', (req, res) => {
  res.json({ cancelled: cancelDubJob(req.params.jobId) });
});
