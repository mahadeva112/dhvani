import { Router } from 'express';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { upload, cleanupUploads } from '../middleware/upload.js';
import { config } from '../env.js';
import { ApiError } from '../errors.js';
import {
  getUser,
  getVoices,
  findVoices,
  countLibrary,
  addLibraryVoice,
  getModels,
  getAudioEffects,
  synthesizeScript,
  getVoiceSettings,
  speechToSpeech,
  cloneVoice,
  separateStems,
  makeSoundEffect,
} from '../providers/elevenlabs/speech.js';
import { libraryFilters, parseVoiceQuery } from '../lib/voiceSearch.js';
import { startDubbing, dubbingStatus, dubbingTranscript, deleteDubbing } from '../providers/elevenlabs/dubbing.js';
import { assertSupportedMedia, cleanupFiles, decodeAudio, decodeFile, encodeAudio, extractMusicTrack, ffmpegAvailable, isVideoFile, parseOutputFormat, probeDuration, timeStretch } from '../lib/media.js';
import { changeInParts, PART_SECONDS, STS_PCM_RATES } from '../lib/voiceChange.js';
import { pcmToWav } from '../lib/wav.js';
import { borrowOriginal } from '../lib/originals.js';
import { audioEffectsBody } from '../lib/audioEffects.js';
import { startDubJob, updateDubJob, finishDubJob, getDubProgress, cancelDubJob } from '../lib/dubJobs.js';

export const elevenLabsRouter = Router();

/** Response header saying what was changed about a voice's saved stability (see readSettings). */
export const STABILITY_HEADER = 'X-Dhvani-Stability-Adjustment';

const apiKey = (req) => req.get('x-elevenlabs-key') || undefined;

/** Pipes a provider audio response through to the browser without buffering it. */
const streamAudio = async (providerResponse, res, fallbackType = 'audio/mpeg') => {
  res.setHeader('Content-Type', providerResponse.headers.get('content-type') || fallbackType);
  const length = providerResponse.headers.get('content-length');
  if (length) res.setHeader('Content-Length', length);

  const buffer = Buffer.from(await providerResponse.arrayBuffer());
  res.end(buffer);
};

/**
 * GET /api/elevenlabs/user
 *
 * Doubles as key validation for the settings screen. Reports whether the
 * backend holds a key without ever returning the key itself.
 */
elevenLabsRouter.get(
  '/elevenlabs/user',
  asyncHandler(async (req, res) => {
    try {
      const data = await getUser({ apiKey: apiKey(req) });
      res.json({
        isValid: true,
        serverManaged: Boolean(config.elevenlabs.apiKey),
        user: {
          subscription: data.subscription || {
            tier: 'standard',
            character_count: 0,
            character_limit: 10000,
            status: 'active',
          },
          is_new_user: data.is_new_user,
          first_name: data.first_name,
        },
      });
    } catch (err) {
      if (err instanceof ApiError && err.status < 500) {
        res.status(200).json({
          isValid: false,
          serverManaged: Boolean(config.elevenlabs.apiKey),
          error: err.message,
        });
        return;
      }
      throw err;
    }
  })
);

elevenLabsRouter.get(
  '/elevenlabs/voices',
  asyncHandler(async (req, res) => {
    res.json({ voices: await getVoices({ apiKey: apiKey(req) }) });
  })
);

const LIBRARY_VALUES = {
  language: /^[a-z]{2,3}$/,
  gender: /^(male|female|neutral)$/,
  age: /^(young|middle_aged|old)$/,
  use_cases: /^[a-z_]{3,40}$/,
  sort: /^(created_date|cloned_by_count|trending|usage_character_count_1y)$/,
};
/** The picker's filters from a request, only those the library knows. */
const pickedFilters = (query) =>
  Object.fromEntries(Object.entries(LIBRARY_VALUES).flatMap(([key, ok]) => (ok.test(String(query[key] || '')) ? [[key, String(query[key])]] : [])));

/**
 * GET /api/elevenlabs/voice-search?q=&page=&language=&gender=&age=&use_cases=&sort=
 * — the account and ElevenLabs' public library, by what is typed, or with
 * browse=1 the library's voices with nothing typed. A filter picked wins over
 * the same thing typed.
 */
elevenLabsRouter.get(
  '/elevenlabs/voice-search',
  asyncHandler(async (req, res) => {
    const query = parseVoiceQuery(String(req.query.q || '').slice(0, 200));
    if (!query.id && !query.tokens.length && !req.query.browse) {
      res.json({ account: [], library: [], libraryTotal: 0, libraryMore: false, libraryError: null });
      return;
    }
    const filters = query.id ? libraryFilters(query) : { ...libraryFilters(query), ...pickedFilters(req.query) };
    res.json(
      await findVoices({ text: filters.search, filters, page: Math.max(0, Math.min(1000, Number(req.query.page) || 0)), apiKey: apiKey(req) })
    );
  })
);

/** GET /api/elevenlabs/library-counts?facet=language&values=hi,bn&gender=female — how many library voices each value has. */
elevenLabsRouter.get(
  '/elevenlabs/library-counts',
  asyncHandler(async (req, res) => {
    const facet = String(req.query.facet || '');
    const ok = facet !== 'sort' && Object.hasOwn(LIBRARY_VALUES, facet) ? LIBRARY_VALUES[facet] : null;
    const values = ok ? [...new Set(String(req.query.values || '').split(','))].filter((v) => ok.test(v)).slice(0, 60) : [];
    res.json({ counts: values.length ? await countLibrary({ facet, values, filters: pickedFilters(req.query), apiKey: apiKey(req) }) : {} });
  })
);

/** POST /api/elevenlabs/voices/library { ownerId, voiceId, name } — adds a library voice to the account. */
elevenLabsRouter.post(
  '/elevenlabs/voices/library',
  asyncHandler(async (req, res) => {
    const { ownerId, voiceId, name } = req.body || {};
    res.json(await addLibraryVoice({ ownerId, voiceId, name, apiKey: apiKey(req) }));
  })
);

elevenLabsRouter.get(
  '/elevenlabs/models',
  asyncHandler(async (req, res) => {
    res.json({ models: await getModels({ apiKey: apiKey(req) }) });
  })
);

/** GET /api/elevenlabs/audio-effects — the filters, spaces and noises a read can have (ElevenLabs' own list). */
elevenLabsRouter.get(
  '/elevenlabs/audio-effects',
  asyncHandler(async (req, res) => {
    res.json(await getAudioEffects({ apiKey: apiKey(req) }));
  })
);

/** GET /api/elevenlabs/voices/:voiceId/settings — the settings a voice was saved with on ElevenLabs. */
elevenLabsRouter.get(
  '/elevenlabs/voices/:voiceId/settings',
  asyncHandler(async (req, res) => {
    res.json({ settings: await getVoiceSettings({ voiceId: req.params.voiceId, apiKey: apiKey(req) }) });
  })
);

/**
 * POST /api/elevenlabs/tts — text to speech.
 *
 * An optional `jobId` makes the dub trackable: its progress can be polled and
 * it can be cancelled while it runs. Closing the request cancels it as well,
 * so no further passages are paid for once nobody is waiting for them.
 */
elevenLabsRouter.post(
  '/elevenlabs/tts',
  asyncHandler(async (req, res) => {
    const { voiceId, text, modelId, outputFormat, voiceSettings, expressive, audioTags, performanceTags, steady, language, seed, matchLoudness, tuneStability, audioEffects, jobId } =
      req.body || {};
    const job = startDubJob(jobId);
    const controller = job?.controller || new AbortController();
    res.on('close', () => {
      if (!res.writableFinished) controller.abort();
    });

    try {
      // No voiceSettings means "use the voice's own settings", as the ElevenLabs website does.
      const { contentType, buffer, stabilityAdjustment } = await synthesizeScript(
        {
          voiceId,
          text,
          modelId,
          outputFormat,
          voiceSettings: voiceSettings || undefined,
          expressive: expressive === true,
          audioTags: audioTags === true,
          performanceTags: performanceTags === true,
          language,
          seed: Number.isInteger(seed) ? seed : undefined,
          matchLoudness: matchLoudness === true,
          steady: steady === true,
          tuneStability: tuneStability !== false,
          audioEffects: audioEffectsBody(audioEffects),
        },
        {
          apiKey: apiKey(req),
          textModelKey: req.get('x-gemini-key') || undefined,
          signal: controller.signal,
          onProgress: (progress) => job && updateDubJob(jobId, progress),
        }
      );
      if (job) finishDubJob(jobId, 'done');
      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Length', buffer.length);
      // What was changed about the voice's saved stability, so the app can say so.
      if (stabilityAdjustment) res.setHeader(STABILITY_HEADER, JSON.stringify(stabilityAdjustment));
      res.end(buffer);
    } catch (err) {
      if (job) finishDubJob(jobId, controller.signal.aborted ? 'cancelled' : 'failed');
      throw err;
    }
  })
);

/** GET /api/elevenlabs/tts/jobs/:jobId — how far a tracked dub has got. */
elevenLabsRouter.get('/elevenlabs/tts/jobs/:jobId', (req, res) => {
  const progress = getDubProgress(req.params.jobId);
  if (!progress) {
    throw new ApiError('No dub with that id is running.', { status: 404, code: 'dub_not_found' });
  }
  res.json(progress);
});

/** POST /api/elevenlabs/tts/jobs/:jobId/cancel — stops a tracked dub. */
elevenLabsRouter.post('/elevenlabs/tts/jobs/:jobId/cancel', (req, res) => {
  res.json({ cancelled: cancelDubJob(req.params.jobId) });
});

/** ElevenLabs takes files under 50 MB in the voice changer. */
const STS_FILE_BYTES = 48 * 1024 * 1024;

/**
 * POST /api/elevenlabs/speech-to-speech — a whole file in another voice. A
 * video, or a file over ElevenLabs' 5 minutes or 50 MB, is changed in parts
 * cut where it is quiet and comes back as one WAV of the same length.
 */
elevenLabsRouter.post(
  '/elevenlabs/speech-to-speech',
  cleanupUploads,
  upload.single('audio'),
  asyncHandler(async (req, res) => {
    const { voiceId, modelId, voiceSettings, removeBackgroundNoise, outputFormat, seed, controls } = req.body || {};
    const parsed = (text) => {
      try {
        return text ? JSON.parse(text) : undefined;
      } catch {
        return undefined;
      }
    };
    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableFinished) controller.abort();
    });
    const change = (file, format) =>
      speechToSpeech(
        {
          voiceId,
          file,
          modelId: modelId || undefined,
          voiceSettings: parsed(voiceSettings),
          removeBackgroundNoise: removeBackgroundNoise === undefined ? undefined : removeBackgroundNoise === 'true',
          outputFormat: format,
          seed: seed === undefined || seed === '' ? undefined : Number(seed),
          controls: parsed(controls),
        },
        { apiKey: apiKey(req), signal: controller.signal }
      );

    if (!req.file) throw new ApiError('No source audio was uploaded for voice conversion.', { status: 400, code: 'no_file' });
    const video = isVideoFile(req.file.originalname, req.file.mimetype);
    const inParts = video || req.file.size > STS_FILE_BYTES || ((await probeDuration(req.file.path)) ?? 0) > PART_SECONDS;
    if (inParts) {
      if (!(await ffmpegAvailable())) throw new ApiError('Changing a video or a file over 5 minutes needs ffmpeg. Install ffmpeg and try again.', { status: 501, code: 'ffmpeg_missing' });
      // WAV is raw PCM with a header: each part is asked for as PCM, or as the MP3 the plan allows.
      const asked = String(outputFormat || '').replace(/^wav_/, 'pcm_');
      const format = parseOutputFormat(asked) ? asked : 'mp3_44100_128';
      const { sampleRate } = parseOutputFormat(format);
      if (!STS_PCM_RATES.includes(sampleRate)) throw new ApiError(`A voice cannot be changed at ${sampleRate} Hz.`, { status: 400, code: 'sts_sample_rate' });
      const wav = async (part) => pcmToWav(await encodeAudio(part, `pcm_${sampleRate}`), { sampleRate });
      const samples = await decodeFile(req.file.path, sampleRate);
      if (samples.length === 0) throw new ApiError('This file has no sound to change.', { status: 400, code: 'no_sound' });
      const changed = await changeInParts(
        samples,
        sampleRate,
        async (part) => {
          const answer = await change({ buffer: await wav(part), mimetype: 'audio/wav', originalname: 'part.wav' }, format);
          return decodeAudio(Buffer.from(await answer.arrayBuffer()), format);
        },
        (part, rate) => timeStretch(part, sampleRate, rate)
      );
      res.setHeader('Content-Type', 'audio/wav');
      res.end(await wav(changed));
      return;
    }

    const providerResponse = await change(req.file, outputFormat);

    await streamAudio(providerResponse, res);
  })
);

/**
 * POST /api/elevenlabs/stem-separation — Keep background: the
 * project's sound split by ElevenLabs into stems, replied as their zip, the
 * format in X-Dhvani-Stem-Format. A video's sound is taken out first (FLAC,
 * full band). Paid in ElevenLabs credits: the app sends it only when the
 * user turns Keep background on, and it is never retried by itself.
 */
elevenLabsRouter.post(
  '/elevenlabs/stem-separation',
  cleanupUploads,
  upload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) throw new ApiError('No file was sent.', { status: 400, code: 'no_file' });
    assertSupportedMedia(req.file);
    const controller = new AbortController();
    req.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });
    const video = isVideoFile(req.file.originalname, req.file.mimetype);
    const track = video ? await extractMusicTrack(req.file.path, { signal: controller.signal }) : null;
    try {
      const { zip, format } = await separateStems(
        {
          filePath: track || req.file.path,
          fileName: track ? 'sound.flac' : req.file.originalname,
          mimeType: track ? 'audio/flac' : req.file.mimetype,
          outputFormat: req.body?.outputFormat,
        },
        { apiKey: apiKey(req), signal: controller.signal }
      );
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('X-Dhvani-Stem-Format', format);
      res.setHeader('Access-Control-Expose-Headers', 'X-Dhvani-Stem-Format');
      res.end(zip);
    } finally {
      if (track) await cleanupFiles(track);
    }
  })
);

/** POST /api/elevenlabs/sound-effect { text, seconds } — a sound from a description. Paid; closing the request stops it. */
elevenLabsRouter.post(
  '/elevenlabs/sound-effect',
  asyncHandler(async (req, res) => {
    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });
    await streamAudio(await makeSoundEffect(req.body || {}, { apiKey: apiKey(req), signal: controller.signal }), res);
  })
);

/** POST /api/elevenlabs/voices/add — instant voice clone from samples. */
elevenLabsRouter.post(
  '/elevenlabs/voices/add',
  cleanupUploads,
  upload.array('files', 25),
  asyncHandler(async (req, res) => {
    const { name, description, labels } = req.body || {};
    res.json(
      await cloneVoice(
        { name, files: req.files, description, labels },
        { apiKey: apiKey(req) }
      )
    );
  })
);

/**
 * POST /api/elevenlabs/dub-translate — starts an ElevenLabs Dubbing job whose
 * only use is its translated transcript (ElevenLabs' translation). Paid by the
 * user's ElevenLabs credits; sent once, never again by itself.
 */
elevenLabsRouter.post(
  '/elevenlabs/dub-translate',
  cleanupUploads,
  upload.single('file'),
  asyncHandler(async (req, res) => {
    // `originalId` (no file): a video whose sound this server already keeps as the project's original,
    // so a big video is not uploaded again. Named as the video, its sound is taken out as from the video.
    let file = req.file;
    if (!file && req.body?.originalId) {
      const lent = await borrowOriginal(String(req.body.originalId));
      res.on('close', () => void cleanupFiles(lent.path));
      file = {
        path: lent.path,
        size: lent.size,
        originalname: String(req.body.fileName || 'original.mp4'),
        mimetype: String(req.body.fileType || 'video/mp4'),
      };
    }
    if (!file) throw new ApiError('No file was sent.', { status: 400, code: 'no_file' });
    assertSupportedMedia(file);
    const { sourceLanguage, targetLanguage } = req.body || {};
    res.json(await startDubbing(file, { sourceLanguage, targetLanguage, apiKey: apiKey(req) }));
  })
);

/**
 * GET /api/elevenlabs/dub-translate/:id?lang=hi — where the dub stands; once
 * dubbed, also its translation as SRT text.
 */
elevenLabsRouter.get(
  '/elevenlabs/dub-translate/:id',
  asyncHandler(async (req, res) => {
    const state = await dubbingStatus(req.params.id, { apiKey: apiKey(req) });
    if (state.status !== 'dubbed') {
      res.json(state);
      return;
    }
    const lang = String(req.query.lang || state.targetLanguages[0] || '');
    if (!lang) throw new ApiError('Which language to read was not given.', { status: 400, code: 'bad_language' });
    res.json({ ...state, srt: await dubbingTranscript(req.params.id, lang, { apiKey: apiKey(req) }) });
  })
);

/** DELETE /api/elevenlabs/dub-translate/:id — removes a cancelled dub from the user's ElevenLabs list. */
elevenLabsRouter.delete(
  '/elevenlabs/dub-translate/:id',
  asyncHandler(async (req, res) => {
    res.json({ deleted: await deleteDubbing(req.params.id, { apiKey: apiKey(req) }) });
  })
);
