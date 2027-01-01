import fs from 'node:fs';
import { randomInt } from 'node:crypto';
import { config } from '../../env.js';
import { ApiError } from '../../errors.js';
import { logger } from '../../logger.js';
import { splitPassages, contextAround, MAX_TTS_CHUNK_CHARS, PASSAGE_PAUSE_SECONDS } from '../../lib/ttsText.js';
import { joinPassages } from '../../lib/audioJoin.js';
import { AUDIO_TAGS, addDeliveryCuesToPassages } from '../../lib/deliveryCues.js';
import { performanceTag } from '../../lib/sourceCues.js';
import { PAUSE_MARK, spokenPause } from '../../lib/linePauses.js';
import { isTagName } from '../../lib/lineTags.js';
import { endingVoice } from '../../lib/endingVoices.js';
import { decodeAudio, decodeInterleaved, encodeAudio, parseOutputFormat, readWholeToSend } from '../../lib/media.js';
import { formatWithEffects, soundsPastTheWords } from '../../lib/audioEffects.js';
import { pcmToWav } from '../../lib/wav.js';
import { cancelledError } from '../../lib/http.js';
import { elevenLabsJson, elevenLabsBinary, elevenLabsMultipart, PROVIDER_LABEL } from './client.js';

/** ElevenLabs accepts 0.7-1.2 for `speed`; anything outside is rejected. */
export const MIN_VOICE_SPEED = 0.7;
export const MAX_VOICE_SPEED = 1.2;

/**
 * Fallback only. A dub normally uses the voice's own settings as saved on
 * ElevenLabs (see getVoiceSettings), which is what the ElevenLabs website does.
 * Speed stays at the model's 1.0: slowing the model down makes it drawl.
 */
export const DEFAULT_VOICE_SETTINGS = {
  stability: 0.5,
  similarity_boost: 0.75,
  style: 0.0,
  use_speaker_boost: true,
  speed: 1.0,
};

/**
 * Strips SSML tags, speaker labels and bracketed stage directions so the voice
 * model receives plain spoken text. With `keepAudioTags`, the audio tags in
 * AUDIO_TAGS ([curious], [sighs], ...) stay: Eleven v3 and v4 perform them.
 * With `keepPerformanceTags`, so do the source-matched performance tags
 * ([explaining, calm, slow], [sentence-build pause]; see sourceCues.js).
 * With `keepOwnTags`, so does any English tag the user typed in a retake
 * (`[speaking softly]`; see lineTags.js).
 * Pause marks (`[pause 0.4s]`, linePauses.js) become what `pauses` names:
 * 'break' or 'cartesia' for an SSML break, 'ellipsis', or a space when unset.
 */
// Holds a pause's place through the cleanup, which would strip a break tag.
const PAUSE_HOLD = /\u0001([\d.]+)\u0001/g;
export const cleanTextForNaturalSpeech = (rawText, { keepAudioTags = false, keepPerformanceTags = false, keepOwnTags = false, pauses = null } = {}) => {
  if (!rawText) return '';
  return String(rawText)
    .replace(PAUSE_MARK, (_mark, seconds) => `\u0001${seconds}\u0001`)
    .replace(/<[^>]+>/g, ' ')
    .replace(/^\[[^\]]+\]:\s*/gm, '')
    .replace(/^\([^)]+\):\s*/gm, '')
    .replace(/\[(\/?)([^\]\n]{1,120})\]/g, (tag, slash, name) => {
      const performance = keepPerformanceTags && !slash ? performanceTag(name) : null;
      if (performance) return performance;
      // Other brackets (not a tag-like word) are left as they were.
      if (!/^[a-zA-Z0-9_\-\s]+$/.test(name)) return tag;
      // Closing tags such as [/fast] go too; otherwise the slash and word are read aloud.
      if (slash) return '';
      return (keepAudioTags && AUDIO_TAGS.includes(name.trim().toLowerCase())) || (keepOwnTags && isTagName(name)) ? tag : '';
    })
    // Collapse runs of spaces/tabs but keep line breaks: ElevenLabs uses them
    // as breathing points, and flattening a multi-cue script onto one line is
    // what makes the read sound rushed.
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(PAUSE_HOLD, (_hold, seconds) => spokenPause(seconds, pauses))
    .replace(/[^\S\n]+/g, ' ')
    .trim();
};

const clampSpeed = (value) =>
  Math.min(MAX_VOICE_SPEED, Math.max(MIN_VOICE_SPEED, value));

/**
 * `withSpeed` is false for speech-to-speech, where the source recording sets
 * the pacing and ElevenLabs rejects a `speed` in the voice settings.
 */
const normalizeSettings = (settings = {}, { withSpeed = true } = {}) => {
  const normalized = {
    stability:
      typeof settings.stability === 'number' ? settings.stability : DEFAULT_VOICE_SETTINGS.stability,
    similarity_boost:
      typeof settings.similarity_boost === 'number'
        ? settings.similarity_boost
        : DEFAULT_VOICE_SETTINGS.similarity_boost,
    style: typeof settings.style === 'number' ? settings.style : DEFAULT_VOICE_SETTINGS.style,
    use_speaker_boost: settings.use_speaker_boost !== false,
  };

  if (withSpeed) {
    normalized.speed = clampSpeed(
      typeof settings.speed === 'number' && Number.isFinite(settings.speed)
        ? settings.speed
        : DEFAULT_VOICE_SETTINGS.speed
    );
  }

  return normalized;
};

/** The audio effects ElevenLabs offers: `{ filter_presets, environments, background_noises }`, each `{ ..._id, name, description }`. */
export const getAudioEffects = ({ apiKey } = {}) => elevenLabsJson('/audio-effects/catalog', { apiKey, timeoutMs: 20000 });

/** The settings a voice was saved with on ElevenLabs. */
export const getVoiceSettings = ({ voiceId, apiKey } = {}) =>
  elevenLabsJson(`/voices/${encodeURIComponent(String(voiceId || '').trim())}/settings`, {
    apiKey,
    timeoutMs: 20000,
  });

/** The legacy v1 models predate the `speed` control and reject it. */
const supportsSpeed = (modelId) => !/_v1$/.test(modelId);

const isV3 = (modelId) => /^eleven_v3/.test(modelId);

/** Eleven v4 and v4 Turbo: they perform audio tags like v3 and stitch like v2. */
const isV4 = (modelId) => /^eleven_v4/.test(modelId);

/** Models that perform audio tags ([sighs], [whispers]) and so take delivery cues. */
export const performsTags = (modelId) => isV3(modelId) || isV4(modelId);

/** eleven_v3 does not take previous_text / next_text. */
const supportsContext = (modelId) => !isV3(modelId);

/** Statuses that mean "this model won't take the neighbouring text or request ids". */
const CONTEXT_REFUSED = new Set([400, 422]);

/**
 * Eleven v3 reads stability as a mode: Creative below 0.5, Natural at 0.5 and
 * Robust above, which ElevenLabs describes as "similar to v2" and less
 * responsive to direction — the flat, read-aloud sound. Saved voice settings
 * are usually tuned for v2 and sit above 0.5, so a dub on the voice's own
 * settings is held at Natural. A stability the user set explicitly is kept.
 */
const V3_NATURAL_STABILITY = 0.5;

/**
 * Lowest stability a multi-passage read on a stitched model (v2, v2.5, v4) is
 * voiced at when it uses the voice's saved settings. Every passage is its own
 * generation, and a low stability lets each one land on a noticeably
 * different tone of the same voice. A stability the user set explicitly is kept.
 */
const STEADY_SCRIPT_STABILITY = 0.6;

/**
 * Request stitching: each passage is conditioned on the audio of the ones
 * before it (by request id), so voice and intonation continue across the join.
 * It is ElevenLabs' own answer to splitting a long read into requests, and is
 * not available for eleven_v3 or the legacy v1 models.
 */
const supportsStitching = (modelId) => supportsContext(modelId) && supportsSpeed(modelId);

/** ElevenLabs accepts at most this many previous_request_ids. */
const MAX_STITCHED_REQUESTS = 3;

/**
 * Longest passage per request. Every join is a chance for the voice's tone to
 * shift, so passages are as long as is safe. eleven_v3 can neither stitch nor
 * take the neighbouring text, so its passages are the longest (its hard limit
 * is 5000). Stitched models join more cleanly but still drift a little at
 * each join, so they get passages long enough to keep joins few while staying
 * well short of the drift of one very long generation.
 */
const passageLimit = (modelId) => {
  if (isV3(modelId)) return 3000;
  return supportsStitching(modelId) ? 2500 : MAX_TTS_CHUNK_CHARS;
};

/**
 * Voice expression "Neutral": a calm, even read in the speaker's own voice.
 * Stability is raised to Robust on v3 (steady on v2/v4), similarity is raised
 * so the voice stays close to the original, and style exaggeration is off.
 * These are floors, applied over saved and explicit settings alike: they only
 * ever make a read steadier, and speed is left as it was.
 */
export const NEUTRAL_VOICE = { stability: 0.75, similarity_boost: 0.85, style: 0 };

const neutralSettings = (settings) => ({
  ...settings,
  stability: Math.max(settings.stability ?? DEFAULT_VOICE_SETTINGS.stability, NEUTRAL_VOICE.stability),
  similarity_boost: Math.max(settings.similarity_boost ?? DEFAULT_VOICE_SETTINGS.similarity_boost, NEUTRAL_VOICE.similarity_boost),
  style: NEUTRAL_VOICE.style,
});

/**
 * The settings a read of `count` passages or lines is voiced with. With
 * `steady` (Neutral) the read is held calm and even (see NEUTRAL_VOICE). With
 * the voice's saved settings (no `voiceSettings` from the caller) and `tune` on,
 * v3 is held at Natural, and a multi-passage read on a stitched model is kept
 * at least at STEADY_SCRIPT_STABILITY so the passages share one tone. With
 * `tune` off, or settings the caller chose, they are used exactly as they are.
 *
 * Returns `{ settings, stabilityAdjustment }`, the adjustment being
 * `{ from, to, reason, count }` (`reason` 'v3_natural' or 'steady_script')
 * so the change can be shown to the user, or null when nothing was changed.
 */
export const readSettings = (saved, modelId, { explicit, count, steady = false, tune = true }) => {
  if (steady) return { settings: neutralSettings(saved), stabilityAdjustment: null };
  const unchanged = { settings: saved, stabilityAdjustment: null };
  if (explicit || !tune) return unchanged;
  const stability = saved.stability ?? DEFAULT_VOICE_SETTINGS.stability;
  const adjust = (to, reason) => ({
    settings: { ...saved, stability: to },
    stabilityAdjustment: { from: stability, to, reason, count },
  });
  if (isV3(modelId)) {
    return stability > V3_NATURAL_STABILITY ? adjust(V3_NATURAL_STABILITY, 'v3_natural') : unchanged;
  }
  if (count > 1 && supportsStitching(modelId) && stability < STEADY_SCRIPT_STABILITY) {
    return adjust(STEADY_SCRIPT_STABILITY, 'steady_script');
  }
  return unchanged;
};

const logAdjustment = (adjustment) => {
  if (!adjustment) return;
  logger.info(
    `Stability ${adjustment.from} -> ${adjustment.to} for ${adjustment.count} passage(s) (${adjustment.reason}); ` +
      'turn off "Auto-tune stability" in Voice Settings to use the saved value as it is.'
  );
};

/** Formats a multi-passage script can be generated in: Dhvani can decode and re-encode them. */
const isJoinable = (outputFormat) => Boolean(parseOutputFormat(outputFormat));

const requireVoiceId = (voiceId) => {
  const cleanVoiceId = String(voiceId || '').trim();
  if (!cleanVoiceId) {
    throw new ApiError('No ElevenLabs voice was selected.', { status: 400, code: 'missing_voice_id' });
  }
  return cleanVoiceId;
};

/**
 * Settings the caller chose, or else the voice's own saved settings. A voice's
 * saved settings are what it sounds like on the ElevenLabs website; replacing
 * them with one fixed set is what made voices sound flat and robotic.
 */
const resolveSettings = async (voiceId, voiceSettings, apiKey) => {
  if (voiceSettings) return voiceSettings;
  try {
    return await getVoiceSettings({ voiceId, apiKey });
  } catch (err) {
    console.warn(`[elevenlabs] Could not load settings for voice ${voiceId}; using defaults.`, err?.message);
    return DEFAULT_VOICE_SETTINGS;
  }
};

/**
 * Rethrows a refused read. When ElevenLabs does not know the voice and it is
 * one it took away (lib/endingVoices.js), the message says so and names the
 * voice it suggests; the status stays, since callers go by it.
 */
const sayEndedVoice = (voiceId) => (err) => {
  const ending = endingVoice(String(voiceId || '').trim());
  if (!ending || ![400, 404, 422].includes(err?.status) || !/voice/i.test(`${err.message} ${err.details ?? ''}`)) throw err;
  throw new ApiError(`${ending.name} is no longer on ElevenLabs. Pick another voice in Cast${ending.instead ? `; ElevenLabs suggests ${ending.instead.name}` : ''}.`, {
    status: err.status,
    code: 'voice_ended',
    provider: 'elevenlabs',
    details: err.details ?? err.message,
  });
};

/** The endpoint and body of one text-to-speech request. */
const speechRequest = async (
  { voiceId, text, modelId, outputFormat = 'mp3_44100_128', voiceSettings, audioEffects, previousText, nextText, previousRequestIds, seed, performanceTags = false, ownTags = false },
  { apiKey, endpoint = '' }
) => {
  const cleanVoiceId = requireVoiceId(voiceId);

  const resolvedModel = modelId || config.elevenlabs.ttsModel;
  const cleanText = cleanTextForNaturalSpeech(text, {
    keepAudioTags: performsTags(resolvedModel),
    keepPerformanceTags: performanceTags && performsTags(resolvedModel),
    keepOwnTags: ownTags && performsTags(resolvedModel),
    // v3 and v4 read SSML aloud; an ellipsis is their pause.
    pauses: performsTags(resolvedModel) ? 'ellipsis' : 'break',
  });
  if (!cleanText) {
    throw new ApiError('There is no dialogue text to synthesize.', { status: 400, code: 'empty_text' });
  }

  const settings = await resolveSettings(cleanVoiceId, voiceSettings, apiKey);
  return {
    path: `/text-to-speech/${encodeURIComponent(cleanVoiceId)}${endpoint}?output_format=${encodeURIComponent(outputFormat)}`,
    body: {
      text: cleanText,
      model_id: resolvedModel,
      voice_settings: normalizeSettings(settings, { withSpeed: supportsSpeed(resolvedModel) }),
      ...(audioEffects ? { audio_effects: audioEffects } : {}),
      ...(supportsContext(resolvedModel) && previousText ? { previous_text: previousText } : {}),
      ...(supportsContext(resolvedModel) && nextText ? { next_text: nextText } : {}),
      ...(supportsStitching(resolvedModel) && previousRequestIds?.length
        ? { previous_request_ids: previousRequestIds.slice(-MAX_STITCHED_REQUESTS) }
        : {}),
      ...(Number.isInteger(seed) ? { seed } : {}),
    },
  };
};

/** One text-to-speech request. Returns the raw Response so the route can stream it through. */
export const synthesizeSpeech = async (request, { apiKey, signal, stream = false } = {}) => {
  // The streaming endpoint takes the same body and sends audio as it is generated.
  const { path, body } = await speechRequest(request, { apiKey, endpoint: stream ? '/stream' : '' });
  return elevenLabsBinary(path, body, { apiKey, signal }).catch(sayEndedVoice(request.voiceId));
};

/**
 * One text-to-speech request that also says when each character is spoken
 * (the with-timestamps endpoint). The same request, the same characters
 * charged: the timing comes with the audio. `alignment` is
 * `{ characters, character_start_times_seconds, character_end_times_seconds }`
 * for the text as sent, or null when the model gave none.
 */
export const synthesizeSpeechTimed = async (request, { apiKey, signal } = {}) => {
  const { path, body } = await speechRequest(request, { apiKey, endpoint: '/with-timestamps' });
  const response = await elevenLabsBinary(path, body, { apiKey, signal, accept: 'application/json' }).catch(sayEndedVoice(request.voiceId));
  const data = await response.json();
  const alignment = data?.alignment;
  const timed =
    alignment &&
    Array.isArray(alignment.characters) &&
    Array.isArray(alignment.character_start_times_seconds) &&
    Array.isArray(alignment.character_end_times_seconds) &&
    alignment.characters.length === alignment.character_start_times_seconds.length &&
    alignment.characters.length === alignment.character_end_times_seconds.length;
  return {
    buffer: Buffer.from(String(data?.audio_base64 || ''), 'base64'),
    requestId: response.headers.get('request-id') || null,
    alignment: timed ? alignment : null,
  };
};

/** Seconds of audio in `bytes` of the given output format, or null when it can't be told. */
export const secondsOfAudio = (bytes, outputFormat) => {
  const format = parseOutputFormat(outputFormat);
  if (!format) return null;
  if (format.codec === 'mp3') return format.bitrate ? (bytes * 8) / (format.bitrate * 1000) : null;
  if (format.codec === 'pcm') return bytes / (format.sampleRate * 2);
  return bytes / format.sampleRate; // ulaw and alaw: one byte per sample
};

/** Statuses that mean "this model or account can't stream", as opposed to a real failure. */
const STREAM_UNSUPPORTED = new Set([400, 404, 405, 422]);

/**
 * Voices one passage, streaming it so `onBytes` can report progress as audio
 * arrives. Falls back to the plain request when streaming is refused.
 */
const synthesizePassage = async (request, { apiKey, signal, onBytes, streamState }) => {
  if (streamState.enabled) {
    try {
      const response = await synthesizeSpeech(request, { apiKey, signal, stream: true });
      const chunks = [];
      let received = 0;
      for await (const chunk of response.body) {
        if (signal?.aborted) throw cancelledError(PROVIDER_LABEL);
        chunks.push(Buffer.from(chunk));
        received += chunk.length;
        onBytes(received);
      }
      return { response, buffer: Buffer.concat(chunks) };
    } catch (err) {
      if (signal?.aborted) throw cancelledError(PROVIDER_LABEL);
      if (!(err instanceof ApiError) || !STREAM_UNSUPPORTED.has(err.status)) throw err;
      logger.warn(`ElevenLabs refused to stream (${err.status} ${err.code}); voicing the rest without live progress.`);
      streamState.enabled = false;
      onBytes(0); // report the switch now, not once the whole passage is back
    }
  }
  const response = await synthesizeSpeech(request, { apiKey, signal });
  const buffer = Buffer.from(await response.arrayBuffer());
  onBytes(buffer.length);
  return { response, buffer };
};

/** Passages generated at once when they don't stitch; ElevenLabs' lowest paid tiers allow 2-3 concurrent requests. */
const SCRIPT_CONCURRENCY = 2;

/**
 * Joins the passages' audio into one file with a lead-in and run-out (see
 * audioJoin.js), written once as lossless WAV at the voice's own rate:
 * encoding it to MP3 again would be a second lossy generation of every word.
 * Without ffmpeg the files are appended as they are, which plays but leaves
 * the joins and the ending abrupt. Returns `{ buffer, contentType }`;
 * `contentType` is null when the files were appended as generated.
 */
const joinAudio = async (parts, passages, outputFormat, { matchLoudness = false } = {}) => {
  try {
    const decoded = await Promise.all(parts.map((part) => decodeAudio(part, outputFormat)));
    const { sampleRate } = parseOutputFormat(outputFormat);
    const joined = joinPassages(decoded, {
      sampleRate,
      pauses: passages.slice(0, -1).map((passage) => PASSAGE_PAUSE_SECONDS[passage.breakAfter] ?? 0),
      matchLoudness,
    });
    return { buffer: pcmToWav(await encodeAudio(joined, `pcm_${sampleRate}`), { sampleRate }), contentType: 'audio/wav' };
  } catch (err) {
    logger.warn(`Could not join dub passages smoothly (${err.message}); appending them as generated.`);
    return { buffer: Buffer.concat(parts), contentType: null };
  }
};

/**
 * The passages one after the other exactly as they were made, for a read whose
 * effects sound past its words: trimming or spacing them would cut a room's
 * ring or leave holes in a noise. Stereo where the room is.
 */
const joinAsMade = async (parts, outputFormat, { stereo }) => {
  const { codec, sampleRate } = parseOutputFormat(outputFormat);
  const channels = stereo ? 2 : 1;
  const decoded = await Promise.all(parts.map((part) => (codec === 'pcm' && !stereo ? decodeAudio(part, outputFormat) : decodeInterleaved(part, { sampleRate, channels }))));
  const joined = new Float32Array(decoded.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of decoded) {
    joined.set(part, at);
    at += part.length;
  }
  return { buffer: pcmToWav(await encodeAudio(joined, `pcm_${sampleRate}`), { sampleRate, channels }), contentType: 'audio/wav' };
};

/**
 * Text-to-speech for a whole dub script.
 *
 * A long script is generated passage by passage and joined into one lossless
 * WAV, each passage at the level it was voiced at unless `matchLoudness`
 * evens them out. Every passage shares one seed so the voice is sampled the same way
 * throughout; on models that support it, each is also stitched to the audio
 * before it and told the text either side.
 *
 * With `expressive`, a v3 or v4 dub gets delivery cues first (see deliveryCues.js)
 * so it is performed rather than read. With `audioTags`, audio tags the
 * author wrote themselves are kept rather than stripped. With
 * `performanceTags`, the script already carries tags matched to the source
 * audio (see sourceCues.js); they are kept and no further cues are added.
 * With `steady` (voice expression Neutral) the read is held calm and even
 * (see NEUTRAL_VOICE). A `seed` makes a take
 * reproducible; without one each dub is sampled afresh. `audioEffects` is the
 * request's `audio_effects` (see lib/audioEffects.js).
 * Returns `{ contentType, buffer }`.
 */
export const synthesizeScript = async (
  {
    voiceId,
    text,
    modelId,
    outputFormat = 'mp3_44100_128',
    voiceSettings,
    expressive = false,
    audioTags = false,
    performanceTags = false,
    language,
    seed,
    matchLoudness = false,
    steady = false,
    tuneStability = true,
    audioEffects,
  },
  { apiKey, textModelKey, signal, onProgress = () => {} } = {}
) => {
  const cleanVoiceId = requireVoiceId(voiceId);
  const resolvedModel = modelId || config.elevenlabs.ttsModel;
  const tagged = performanceTags && performsTags(resolvedModel);
  const cleanText = cleanTextForNaturalSpeech(text, {
    keepAudioTags: audioTags && performsTags(resolvedModel),
    keepPerformanceTags: tagged,
  });
  if (!cleanText) {
    throw new ApiError('There is no dialogue text to synthesize.', { status: 400, code: 'empty_text' });
  }

  const passages = isJoinable(outputFormat)
    ? splitPassages(cleanText, passageLimit(resolvedModel))
    : [{ text: cleanText, breakAfter: null }];
  let chunks = passages.map((passage) => passage.text);
  // Progress is counted against the script as written, before any delivery cues are added.
  const passageChars = passages.map((passage) => passage.text.length);
  const totalChars = passageChars.reduce((sum, n) => sum + n, 0);
  onProgress({ phase: 'preparing', passageCount: chunks.length, passagesDone: 0, totalChars, charsDone: 0, secondsGenerated: 0 });

  if (expressive && !tagged && performsTags(resolvedModel)) {
    // Cued as one script, not passage by passage, so every passage gets the same direction.
    chunks = await addDeliveryCuesToPassages(chunks, { language, apiKey: textModelKey });
  }
  if (signal?.aborted) throw cancelledError(PROVIDER_LABEL);

  // Load the voice's settings once instead of once per passage.
  const { settings, stabilityAdjustment } = readSettings(await resolveSettings(cleanVoiceId, voiceSettings, apiKey), resolvedModel, {
    explicit: Boolean(voiceSettings),
    count: chunks.length,
    steady,
    tune: tuneStability,
  });
  logAdjustment(stabilityAdjustment);
  const takeSeed = Number.isInteger(seed) && seed >= 0 && seed < 2 ** 32 ? seed : randomInt(0, 2 ** 32 - 1);

  const parts = new Array(chunks.length);
  let contentType = 'audio/mpeg';
  const requestIds = [];
  const bytesPerPassage = new Array(chunks.length).fill(0);
  const finished = new Array(chunks.length).fill(false);
  // A room is asked for as WAV, which is not streamed.
  const askedFormat = formatWithEffects(outputFormat, audioEffects);
  const streamState = { enabled: askedFormat === outputFormat };
  // Turned off if ElevenLabs refuses the neighbouring text, so the dub still completes.
  const contextState = { enabled: supportsContext(resolvedModel) };

  const report = () =>
    onProgress({
      phase: 'voicing',
      passageCount: chunks.length,
      passagesDone: finished.filter(Boolean).length,
      totalChars,
      charsDone: passageChars.reduce((sum, n, i) => sum + (finished[i] ? n : 0), 0),
      secondsGenerated: bytesPerPassage.reduce((sum, bytes) => sum + (secondsOfAudio(bytes, outputFormat) || 0), 0),
      streaming: streamState.enabled,
    });
  report();

  const generate = async (index) => {
    const request = {
      voiceId: cleanVoiceId,
      text: chunks[index],
      modelId: resolvedModel,
      outputFormat: askedFormat,
      voiceSettings: settings,
      audioEffects,
      seed: takeSeed,
    };
    const withContext = () =>
      contextState.enabled
        ? { ...request, previousRequestIds: requestIds.slice(0, index).filter(Boolean), ...contextAround(chunks, index) }
        : request;
    const options = {
      apiKey,
      signal,
      streamState,
      onBytes: (bytes) => {
        bytesPerPassage[index] = bytes;
        report();
      },
    };
    const couldStream = streamState.enabled;
    let result;
    try {
      result = await synthesizePassage(withContext(), options);
    } catch (err) {
      if (signal?.aborted || !contextState.enabled || !(err instanceof ApiError) || !CONTEXT_REFUSED.has(err.status)) {
        throw err;
      }
      logger.warn(`ElevenLabs refused the neighbouring text for ${resolvedModel} (${err.status} ${err.code}); voicing the rest without it.`);
      contextState.enabled = false;
      // The refusal may have been blamed on streaming; give it another try without the context.
      streamState.enabled = couldStream;
      result = await synthesizePassage(request, options);
    }
    const { response, buffer } = result;
    if (index === 0) contentType = response.headers.get('content-type') || contentType;
    // A stitched request may only reference a generation that has fully arrived.
    parts[index] = buffer;
    requestIds[index] = response.headers.get('request-id') || null;
    finished[index] = true;
    report();
  };

  if (supportsStitching(resolvedModel)) {
    // Stitching needs each passage finished before the next one starts.
    for (let index = 0; index < chunks.length; index++) await generate(index);
  } else {
    let next = 0;
    const worker = async () => {
      while (next < chunks.length) await generate(next++);
    };
    await Promise.all(Array.from({ length: Math.min(SCRIPT_CONCURRENCY, chunks.length) }, worker));
  }

  if (signal?.aborted) throw cancelledError(PROVIDER_LABEL);
  onProgress({ phase: 'joining', passageCount: chunks.length, passagesDone: chunks.length, totalChars, charsDone: totalChars });
  // Even a one-passage dub goes through the join for its lead-in and run-out.
  if (!isJoinable(outputFormat)) return { contentType, buffer: parts[0], stabilityAdjustment };
  if (soundsPastTheWords(audioEffects)) {
    const made = parts.length > 1 ? await joinAsMade(parts, outputFormat, { stereo: Boolean(audioEffects.environment_id) }) : { buffer: parts[0], contentType };
    return { ...made, stabilityAdjustment };
  }
  const joined = await joinAudio(parts, passages, outputFormat, { matchLoudness });
  return { contentType: joined.contentType || contentType, buffer: joined.buffer, stabilityAdjustment };
};

/**
 * Text-to-speech for a list of separate lines, one clip each, for a synced
 * dub (see server/lib/syncDub.js). Each line is its own request so its clip
 * can be placed on its own source phrase, but the lines are still voiced as
 * one read: every request shares a seed and the voice's settings, is told the
 * lines either side, and on models that support it is stitched to the audio
 * of the lines before it.
 *
 * `lines[i]` is `{ text, previousText?, nextText?, seed?, pace? }`; a line's own
 * `seed` asks for a different take of that line alone, and its `pace`
 * multiplies the voice's speed for it. With `performanceTags`, the
 * source-matched tags in the lines are kept (see sourceCues.js); with `steady`
 * the lines are held calm and even (see NEUTRAL_VOICE). `readCount` is how
 * many lines the whole read has (default: `lines.length`), so a retake of a
 * few lines gets the settings the rest were voiced with. `onLine(done, index, buffer)` reports
 * each finished line, and `onStabilityAdjustment` what readSettings changed
 * (once, before any line is voiced). With `timestamps`, each line comes with
 * when its characters are said (`alignment`, see synthesizeSpeechTimed).
 * `audioEffects` is the requests' `audio_effects` (see lib/audioEffects.js).
 * Returns `[{ buffer, requestId, alignment }]` in the same order.
 */
export const synthesizeLines = async (
  {
    voiceId,
    lines,
    modelId,
    outputFormat = 'mp3_44100_128',
    voiceSettings,
    seed,
    performanceTags = false,
    ownTags = false,
    steady = false,
    tuneStability = true,
    readCount,
    speedScale = 1,
    timestamps = false,
    audioEffects,
  },
  { apiKey, signal, onLine = () => {}, onStabilityAdjustment = () => {} } = {}
) => {
  const cleanVoiceId = requireVoiceId(voiceId);
  const resolvedModel = modelId || config.elevenlabs.ttsModel;

  const { settings, stabilityAdjustment } = readSettings(await resolveSettings(cleanVoiceId, voiceSettings, apiKey), resolvedModel, {
    explicit: Boolean(voiceSettings),
    count: Math.max(lines.length, Number.isInteger(readCount) ? readCount : 0),
    steady,
    tune: tuneStability,
  });
  logAdjustment(stabilityAdjustment);
  onStabilityAdjustment(stabilityAdjustment);
  // Fit by voice speed: the voice's own speed, saved or set, read that much faster (normalizeSettings keeps it inside 0.7-1.2).
  const voiced = Number.isFinite(speedScale) && speedScale !== 1 ? { ...settings, speed: (settings.speed ?? DEFAULT_VOICE_SETTINGS.speed) * speedScale } : settings;
  const takeSeed = Number.isInteger(seed) && seed >= 0 && seed < 2 ** 32 ? seed : randomInt(0, 2 ** 32 - 1);

  const results = new Array(lines.length);
  const contextState = { enabled: supportsContext(resolvedModel) };
  // When each word is said, asked with the audio (no extra request); a model or account that refuses it is asked without.
  const timedState = { enabled: timestamps === true };
  let done = 0;

  const generate = async (index) => {
    if (signal?.aborted) throw cancelledError(PROVIDER_LABEL);
    const line = lines[index];
    const request = {
      voiceId: cleanVoiceId,
      text: line.text,
      modelId: resolvedModel,
      outputFormat,
      voiceSettings: voiced,
      audioEffects,
      seed: Number.isInteger(line.seed) && line.seed >= 0 && line.seed < 2 ** 32 ? line.seed : takeSeed,
      performanceTags,
      ownTags,
    };
    const withContext = () =>
      contextState.enabled
        ? {
            ...request,
            previousText: line.previousText,
            nextText: line.nextText,
            previousRequestIds: results
              .slice(0, index)
              .map((result) => result?.requestId)
              .filter(Boolean),
          }
        : request;

    const send = async (body) => {
      if (timedState.enabled) {
        try {
          return await synthesizeSpeechTimed(body, { apiKey, signal });
        } catch (err) {
          if (signal?.aborted) throw cancelledError(PROVIDER_LABEL);
          if (!(err instanceof ApiError) || !STREAM_UNSUPPORTED.has(err.status)) throw err;
          logger.warn(`ElevenLabs refused word timing for ${resolvedModel} (${err.status} ${err.code}); voicing without it.`);
          timedState.enabled = false;
        }
      }
      const response = await synthesizeSpeech(body, { apiKey, signal });
      return { buffer: Buffer.from(await response.arrayBuffer()), requestId: response.headers.get('request-id') || null, alignment: null };
    };
    let result;
    try {
      result = await send(withContext());
    } catch (err) {
      if (signal?.aborted) throw cancelledError(PROVIDER_LABEL);
      if (!contextState.enabled || !(err instanceof ApiError) || !CONTEXT_REFUSED.has(err.status)) throw err;
      logger.warn(`ElevenLabs refused the neighbouring text for ${resolvedModel} (${err.status} ${err.code}); voicing the rest without it.`);
      contextState.enabled = false;
      result = await send(request);
    }
    results[index] = result;
    onLine(++done, index, results[index].buffer);
  };

  if (supportsStitching(resolvedModel)) {
    // Stitching needs each line finished before the next one starts.
    for (let index = 0; index < lines.length; index++) await generate(index);
  } else {
    let next = 0;
    const worker = async () => {
      while (next < lines.length) await generate(next++);
    };
    await Promise.all(Array.from({ length: Math.min(SCRIPT_CONCURRENCY, lines.length) }, worker));
  }

  if (signal?.aborted) throw cancelledError(PROVIDER_LABEL);
  return results;
};

/** Output formats the voice changer offers; ElevenLabs gates some of them by plan. */
export const STS_OUTPUT_FORMATS = [
  'mp3_22050_32',
  'mp3_44100_64',
  'mp3_44100_96',
  'mp3_44100_128',
  'mp3_44100_192',
  'opus_48000_128',
  'pcm_16000',
  'pcm_22050',
  'pcm_24000',
  'pcm_44100',
  'pcm_48000',
  'wav_16000',
  'wav_22050',
  'wav_24000',
  'wav_44100',
  'wav_48000',
];

/** Voice Changer v2 (2026-12-14): closer to the voice and to the reading, 48 kHz, at v1's price. */
export const STS_MODEL = 'eleven_voice_changer_v2';
/** The accents v2 can put on besides the voice's own. */
export const STS_ACCENTS = ['american', 'british', 'australian', 'canadian', 'indian', 'nigerian', 'scottish', 'south_african'];

/**
 * v2's own controls as form fields: how much of the voice's (or `accent`'s)
 * accent and melody the reading takes on. v1 refuses them, and 0 is its
 * default, so only what is set for v2 is sent. Cadence is never sent: it
 * changes how long the reading is, and a dub's lines must keep their length.
 */
export const stsControls = (modelId, { accentStrength, accent, melodyStrength } = {}) => {
  if (!/^eleven_voice_changer_v2/.test(modelId || '')) return {};
  const share = (value) => (Number(value) > 0 ? Math.min(1, Number(value)) : 0);
  return {
    ...(share(accentStrength) > 0 && { accent_strength: share(accentStrength) }),
    ...(share(accentStrength) > 0 && STS_ACCENTS.includes(accent) && { target_accent: accent }),
    ...(share(melodyStrength) > 0 && { melody_strength: share(melodyStrength) }),
  };
};

/**
 * Speech-to-speech voice conversion. `file` is an upload (`path`) or a clip
 * already in memory (`buffer`); `signal` cancels it.
 */
export const speechToSpeech = async (
  { voiceId, file, modelId = STS_MODEL, voiceSettings, removeBackgroundNoise, outputFormat, seed, controls },
  { apiKey, signal } = {}
) => {
  const cleanVoiceId = requireVoiceId(voiceId);
  if (!file) {
    throw new ApiError('No source audio was uploaded for voice conversion.', {
      status: 400,
      code: 'no_file',
    });
  }

  const form = new FormData();
  form.append(
    'audio',
    new Blob([file.buffer ?? (await fs.promises.readFile(file.path))], { type: file.mimetype || 'audio/wav' }),
    file.originalname || 'audio.wav'
  );
  form.append('model_id', modelId);
  if (voiceSettings) {
    form.append('voice_settings', JSON.stringify(normalizeSettings(voiceSettings, { withSpeed: false })));
  }
  if (removeBackgroundNoise !== undefined) {
    form.append('remove_background_noise', String(removeBackgroundNoise));
  }
  if (Number.isInteger(seed) && seed >= 0 && seed < 2 ** 32) form.append('seed', String(seed));
  for (const [name, value] of Object.entries(stsControls(modelId, controls))) form.append(name, String(value));

  const format = STS_OUTPUT_FORMATS.includes(outputFormat) ? outputFormat : 'mp3_44100_128';
  return elevenLabsMultipart(
    `/voice-changer/${encodeURIComponent(cleanVoiceId)}?output_format=${encodeURIComponent(format)}`,
    form,
    { apiKey, signal }
  ).catch(sayEndedVoice(cleanVoiceId));
};

/** Formats stem separation is asked for, best first: WAV 44.1 kHz needs the Pro plan, MP3 192 kbps Creator and up. */
export const STEM_OUTPUT_FORMATS = ['pcm_44100', 'mp3_44100_192', 'mp3_44100_128'];

/**
 * ElevenLabs Stem Separation: the sound at `filePath` split into its stems
 * (a zip of audio files, one per stem). Paid in ElevenLabs credits, so it is
 * sent once and never retried by itself; a plan that refuses the format is
 * asked again in the next, which costs nothing (refused before any work).
 * Returns the zip and the format it came in.
 */
export const separateStems = async ({ filePath, fileName, mimeType, outputFormat = STEM_OUTPUT_FORMATS[0] }, { apiKey, signal } = {}) => {
  const bytes = await readWholeToSend(filePath);
  let at = Math.max(0, STEM_OUTPUT_FORMATS.indexOf(outputFormat));
  for (;;) {
    const format = STEM_OUTPUT_FORMATS[at];
    const form = new FormData();
    form.append('file', new Blob([bytes], { type: mimeType || 'audio/flac' }), fileName || 'audio.flac');
    try {
      const response = await elevenLabsMultipart(`/music/stem-separation?output_format=${encodeURIComponent(format)}`, form, {
        apiKey,
        signal,
        retries: 0,
        timeoutMs: 30 * 60 * 1000,
      });
      return { zip: Buffer.from(await response.arrayBuffer()), format };
    } catch (err) {
      if (err?.code !== 'output_format_not_allowed' || at + 1 >= STEM_OUTPUT_FORMATS.length) throw err;
      at += 1;
    }
  }
};

/** What a made sound is asked for in, best first: WAV 48 kHz, then what every plan has. */
export const SOUND_FORMATS = ['wav_48000', 'mp3_44100_192', 'mp3_44100_128'];

/**
 * A sound effect from a description (ElevenLabs sound generation), `seconds`
 * long. Paid in ElevenLabs credits: asked for once, never again by itself; a
 * plan that refuses the format is asked in the next, which costs nothing.
 */
export const makeSoundEffect = async ({ text, seconds }, { apiKey, signal } = {}) => {
  const words = String(text || '').trim().slice(0, 450);
  if (!words) throw new ApiError('Describe the sound first.', { status: 400, code: 'no_text' });
  const length = Number(seconds);
  if (!(length >= 0.5 && length <= 30)) throw new ApiError('A sound is 0.5 to 30 seconds long.', { status: 400, code: 'bad_length' });
  for (const [n, format] of SOUND_FORMATS.entries()) {
    try {
      return await elevenLabsBinary(
        `/sound-generation?output_format=${format}`,
        { text: words, duration_seconds: length, model_id: 'eleven_text_to_sound_v3' },
        { apiKey, signal, retries: 0, accept: format.startsWith('wav') ? 'audio/wav' : 'audio/mpeg' }
      );
    } catch (err) {
      if (err?.code !== 'output_format_not_allowed' || n + 1 >= SOUND_FORMATS.length) throw err;
    }
  }
};

/** Creates a cloned voice from one or more audio samples. */
export const cloneVoice = async ({ name, files, description, labels }, { apiKey } = {}) => {
  const cleanName = String(name || '').trim();
  if (!cleanName) {
    throw new ApiError('A name is required for the cloned voice.', { status: 400, code: 'missing_name' });
  }
  if (!files || files.length === 0) {
    throw new ApiError('Upload at least one audio sample to clone a voice.', {
      status: 400,
      code: 'no_samples',
    });
  }

  const form = new FormData();
  form.append('name', cleanName);
  for (const [index, file] of files.entries()) {
    form.append(
      'files',
      new Blob([await fs.promises.readFile(file.path)], { type: file.mimetype || 'audio/wav' }),
      file.originalname || `sample_${index}.wav`
    );
  }
  if (description) form.append('description', description);
  if (labels) form.append('labels', typeof labels === 'string' ? labels : JSON.stringify(labels));

  const response = await elevenLabsMultipart('/voices/add', form, { apiKey });
  const data = await response.json();

  if (!data.voice_id) {
    throw new ApiError('ElevenLabs did not return a voice ID for the cloned voice.', {
      status: 502,
      code: 'clone_failed',
      provider: 'elevenlabs',
    });
  }

  // A list begun before the clone does not have it; the next one asked for is read anew.
  listsInFlight.clear();
  return { voice_id: data.voice_id, name: cleanName };
};

/**
 * Account lookup, also used as the key check on the settings screen.
 *
 * `baseUrl` lets that check run against a candidate endpoint the user is still
 * typing, rather than the one currently configured.
 */
export const getUser = ({ apiKey, baseUrl, candidate } = {}) =>
  elevenLabsJson('/user', { apiKey, baseUrl, candidate, timeoutMs: 20000 });

const VOICE_PAGE_SIZE = 100;
const VOICE_MAX_PAGES = 100;

/**
 * One run through /v2/voices, 100 at a time, into `seen` (by voice ID).
 * `filters` picks a part of the account. `done` ends it early; `onTotal` hears how many there are.
 */
const readVoicePages = async ({ apiKey, filters = {}, seen, done = () => false, onTotal }) => {
  let token = '';
  for (let page = 0; page < VOICE_MAX_PAGES && !(page && done()); page += 1) {
    const query = new URLSearchParams({ page_size: String(VOICE_PAGE_SIZE), include_total_count: String(!page), ...filters });
    if (token) query.set('next_page_token', token);
    let data;
    try {
      // "Too many requests" passes in seconds; giving up on it would leave voices out.
      data = await elevenLabsJson(`/voices?${query}`, { apiKey, timeoutMs: 30000, version: 'v2', retries: page ? 4 : 2 });
    } catch (err) {
      // A later page failing keeps the thousands already loaded; dropping to
      // /v1/voices would leave only the 21 premade voices.
      if (!page && !seen.size) throw err;
      logger.warn(`ElevenLabs voice list stopped at ${seen.size} voices: ${err?.message || err}`);
      return;
    }
    if (!page) onTotal?.(data.total_count);
    for (const voice of Array.isArray(data.voices) ? data.voices : []) {
      if (voice?.voice_id && !seen.has(voice.voice_id)) seen.set(voice.voice_id, voice);
    }
    token = data.has_more ? data.next_page_token || '' : '';
    if (!token) return;
  }
};

/** A kind of voice read from its newest and its oldest end at once, until the two meet. */
const readVoiceCategory = async ({ apiKey, category }) => {
  const seen = new Map();
  let total = Infinity;
  const done = () => seen.size >= total;
  const onTotal = (count) => {
    if (Number.isFinite(count)) total = count;
  };
  await Promise.all(
    ['asc', 'desc'].map((sort_direction) =>
      readVoicePages({ apiKey, seen, done, onTotal, filters: { category, sort: 'created_at_unix', sort_direction } })
    )
  );
  return seen;
};

/**
 * Every voice via the paginated /v2/voices search; the old /v1/voices list misses many.
 *
 * Page after page, 5,500 voices took 50 seconds. Three runs share them
 * instead: the professional ones (most of an account) from both ends, and the
 * other kinds. More at once and ElevenLabs answers "too many requests", which
 * a dub running meanwhile would meet too. The account's own total says whether
 * any were missed (a kind not named here); then the plain list is read as well.
 */
const getVoicesV2 = async ({ apiKey }) => {
  const seen = new Map();
  let total = 0;
  const countAll = async () => {
    const data = await elevenLabsJson('/voices?page_size=1&include_total_count=true', { apiKey, timeoutMs: 30000, version: 'v2' });
    total = Number(data.total_count) || 0;
  };
  const parts = await Promise.allSettled([
    readVoiceCategory({ apiKey, category: 'professional' }).then((found) => found.forEach((voice, id) => seen.set(id, voice))),
    (async () => {
      await countAll();
      for (const category of ['premade', 'generated', 'cloned']) await readVoicePages({ apiKey, seen, filters: { category } });
    })(),
  ]);
  const failed = parts.find((part) => part.status === 'rejected');
  if (failed && !seen.size) throw failed.reason;
  if (failed || seen.size < total) {
    await readVoicePages({ apiKey, seen }).catch((err) => logger.warn(`ElevenLabs voice list: ${err?.message || err}`));
  }
  return [...seen.values()];
};

/**
 * A voice as the picker needs it. ElevenLabs sends its samples, its training
 * and its sharing with each: 42 MB for 5,500 voices.
 */
const toPickerVoice = (voice) => {
  const languages = new Map();
  for (const l of voice.verified_languages || []) {
    const key = `${l.language}/${l.locale || ''}`;
    if (l.language && !languages.has(key)) languages.set(key, { language: l.language, accent: l.accent, locale: l.locale });
  }
  return {
    voice_id: voice.voice_id,
    name: voice.name,
    category: voice.category,
    labels: voice.labels,
    description: voice.description || undefined,
    preview_url: voice.preview_url,
    high_quality_base_model_ids: voice.high_quality_base_model_ids,
    verified_languages: [...languages.values()],
    used_by: voice.sharing?.cloned_by_count || undefined,
    created_at_unix: voice.created_at_unix || undefined,
    // Added from the public library, where it is listed too.
    in_library: voice.sharing?.status === 'copied' || undefined,
  };
};

const readVoices = async ({ apiKey }) => {
  let voices;
  try {
    voices = await getVoicesV2({ apiKey });
  } catch (err) {
    // Keys or proxies without /v2 access still get the old list rather than an empty picker.
    if (err?.status === 401 || err?.code === 'MISSING_KEY') throw err;
    const data = await elevenLabsJson('/voices', { apiKey, timeoutMs: 30000 });
    voices = Array.isArray(data.voices) ? data.voices : [];
  }
  return voices
    .map(toPickerVoice)
    .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base' }));
};

/** The list being read now, by key: two windows, or an AI app beside them, wait for one reading. */
const listsInFlight = new Map();

export const getVoices = ({ apiKey } = {}) => {
  const key = apiKey || '';
  const running = listsInFlight.get(key);
  if (running) return running;
  const reading = readVoices({ apiKey }).finally(() => {
    if (listsInFlight.get(key) === reading) listsInFlight.delete(key);
  });
  listsInFlight.set(key, reading);
  return reading;
};

/** A voice of ElevenLabs' public library, shaped like one on the account. */
const toLibraryVoice = (voice) => ({
  ...toPickerVoice({
    ...voice,
    labels: {
      accent: voice.accent || undefined,
      gender: voice.gender || undefined,
      age: voice.age || undefined,
      use_case: voice.use_case || undefined,
      description: voice.descriptive || undefined,
      language: voice.language || undefined,
    },
  }),
  public_owner_id: voice.public_owner_id,
  used_by: voice.cloned_by_count || 0,
  created_at_unix: voice.date_unix || undefined,
  blocked: voice.add_blocked_reason || undefined,
  // On the account already, though the app's list may not have loaded it yet.
  on_account: voice.is_added_by_user || undefined,
});

/** The public library's own names for what the picker filters and sorts by. */
const libraryQuery = (filters) =>
  Object.fromEntries(['search', 'language', 'gender', 'age', 'use_cases', 'sort'].filter((key) => filters[key]).map((key) => [key, filters[key]]));

/** Library counts change slowly; one asked for lately is not asked for again. */
const COUNTS_KEPT_MS = 6 * 60 * 60 * 1000;
const libraryCounts = new Map();

/**
 * How many library voices each value of one filter has, the others as they
 * are: { hi: 10268, bn: 100 }. Three asked for at a time, as the voice list
 * is. One that fails is left out.
 */
export const countLibrary = async ({ facet, values, filters = {}, apiKey } = {}) => {
  const counts = {};
  const queue = [...values];
  const work = async () => {
    for (let value = queue.shift(); value !== undefined; value = queue.shift()) {
      const query = new URLSearchParams({ page_size: '1', ...libraryQuery({ ...filters, sort: undefined, [facet]: value }) }).toString();
      let known = libraryCounts.get(query);
      if (!known || Date.now() - known.at > COUNTS_KEPT_MS) {
        try {
          const data = await elevenLabsJson(`/shared-voices?${query}`, { apiKey, timeoutMs: 15000 });
          if (!Number.isFinite(data.total_count)) continue;
          known = { at: Date.now(), count: data.total_count };
          libraryCounts.set(query, known);
        } catch (err) {
          logger.warn(`ElevenLabs library count: ${err?.message || err}`);
          continue;
        }
      }
      counts[value] = known.count;
    }
  };
  await Promise.all([work(), work(), work()]);
  return counts;
};

/**
 * What was typed, asked of ElevenLabs itself: the account's voices (one made a
 * minute ago is not in the list the app holds) and the public library, which
 * the account list does not have. Either may fail without the other.
 */
export const findVoices = async ({ text = '', filters = {}, page = 0, apiKey } = {}) => {
  const query = new URLSearchParams({ page_size: '100', page: String(page), ...libraryQuery(filters) });
  const [account, library] = await Promise.allSettled([
    text && !page
      ? elevenLabsJson(`/voices?${new URLSearchParams({ page_size: '100', search: text })}`, { apiKey, timeoutMs: 20000, version: 'v2' })
      : { voices: [] },
    elevenLabsJson(`/shared-voices?${query}`, { apiKey, timeoutMs: 20000 }),
  ]);
  if (account.status === 'rejected' && library.status === 'rejected') throw library.reason;
  const found = library.status === 'fulfilled' ? library.value : null;
  return {
    account: account.status === 'fulfilled' ? (account.value.voices || []).map(toPickerVoice) : [],
    library: (found?.voices || []).filter((voice) => voice?.voice_id && voice.public_owner_id).map(toLibraryVoice),
    libraryTotal: found?.total_count ?? null,
    libraryMore: Boolean(found?.has_more),
    libraryError: library.status === 'rejected' ? library.reason?.message || 'The ElevenLabs library did not answer.' : null,
  };
};

/** Adds a voice of the public library to the account, which is what lets it speak. */
export const addLibraryVoice = async ({ ownerId, voiceId, name, apiKey } = {}) => {
  const ids = [ownerId, voiceId].map((id) => String(id || '').trim());
  if (!ids.every((id) => /^[A-Za-z0-9_-]{8,128}$/.test(id))) {
    throw new ApiError('This voice cannot be added: its ID is missing.', { status: 400, code: 'bad_voice', provider: 'elevenlabs' });
  }
  const data = await elevenLabsJson(`/voices/add/${ids[0]}/${ids[1]}`, {
    method: 'POST',
    body: { new_name: String(name || '').trim().slice(0, 100) || 'Library voice' },
    apiKey,
    timeoutMs: 30000,
  });
  listsInFlight.clear();
  return { voice_id: data.voice_id || ids[1] };
};

export const getModels = async ({ apiKey } = {}) => {
  const data = await elevenLabsJson('/models', { apiKey, timeoutMs: 30000 });
  const models = Array.isArray(data) ? data : data.models || [];
  return models.filter((model) => model.can_do_text_to_speech !== false);
};
