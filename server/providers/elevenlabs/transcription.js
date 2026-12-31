import fs from 'node:fs';
import path from 'node:path';
import { config } from '../../env.js';
import { ApiError } from '../../errors.js';
import { logger } from '../../logger.js';
import { elevenLabsMultipart, PROVIDER_LABEL } from './client.js';
import { cancelledError } from '../../lib/http.js';
import { toIsoCode, toDisplayName } from '../../lib/languages.js';
import { buildCuesFromWords } from '../../lib/srt.js';
import {
  extractAudioTrack,
  uploadMimeOf,
  isVideoFile,
  cleanupFiles,
  probeDuration,
  loudnessEnvelope,
  readWholeToSend,
} from '../../lib/media.js';
import { ENVELOPE_HOP, snapWordOnsets, trimWordEnds } from '../../lib/onsetSnap.js';
import { foldStraySpeakers } from '../../lib/straySpeakers.js';

const MIME_BY_EXTENSION = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.opus': 'audio/opus',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.webm': 'video/webm',
};

const guessMime = (filename, fallback) =>
  MIME_BY_EXTENSION[path.extname(filename).toLowerCase()] || fallback || 'application/octet-stream';

/**
 * Transcribes a media file with ElevenLabs Scribe and returns word-level
 * timestamps plus cues derived from them.
 *
 * ElevenLabs is the single source of truth for both the transcript and every
 * timestamp in the pipeline.
 */
/** Scribe tells apart at most this many speakers. */
export const MAX_SPEAKERS = 32;

/**
 * How readily Scribe splits voices into speakers when it counts them itself:
 * lower finds more speakers. Scribe picks about 0.22 when none is sent.
 */
export const CLOSER_DIARIZATION_THRESHOLD = 0.12;
export const isDiarizationThreshold = (value) => {
  const n = Number(value);
  return value !== undefined && value !== null && value !== '' && Number.isFinite(n) && n >= 0.1 && n <= 0.4;
};

export const transcribeFile = async (
  file,
  {
    sourceLanguage = '',
    modelId,
    diarize = false,
    numSpeakers,
    diarizationThreshold,
    tagAudioEvents = false,
    cueOptions = {},
    apiKey,
    onStatus,
    signal,
  } = {}
) => {
  let uploadPath = file.path;
  let extractedPath = null;

  try {
    if (isVideoFile(file.originalname, file.mimetype)) {
      extractedPath = await extractAudioTrack(file.path, { onStatus, signal });
      if (extractedPath) uploadPath = extractedPath;
    }

    const uploadName = extractedPath
      ? `${path.parse(file.originalname).name}${path.extname(extractedPath)}`
      : file.originalname;

    const stats = await fs.promises.stat(uploadPath);
    if (stats.size === 0) {
      throw new ApiError('The uploaded file is empty.', { status: 400, code: 'empty_file' });
    }

    // Cancelled before anything was sent: ElevenLabs never sees the file.
    if (signal?.aborted) throw cancelledError(PROVIDER_LABEL);
    onStatus?.('Uploading audio to ElevenLabs for transcription...');

    const form = new FormData();
    form.append(
      'file',
      new Blob([await readWholeToSend(uploadPath)], {
        type: extractedPath ? uploadMimeOf(extractedPath) : guessMime(file.originalname, file.mimetype),
      }),
      uploadName
    );
    form.append('model_id', modelId || config.elevenlabs.sttModel);
    form.append('timestamps_granularity', 'word');
    form.append('diarize', String(Boolean(diarize)));
    // A known speaker count helps Scribe tell apart voices that sound alike.
    const speakers = Number(numSpeakers);
    if (diarize && Number.isInteger(speakers) && speakers >= 1 && speakers <= MAX_SPEAKERS) {
      form.append('num_speakers', String(speakers));
    } else if (diarize && isDiarizationThreshold(diarizationThreshold)) {
      // Lower than Scribe's own (about 0.22): voices that sound alike are more likely told apart.
      form.append('diarization_threshold', String(Number(diarizationThreshold)));
    }
    form.append('tag_audio_events', String(Boolean(tagAudioEvents)));

    // Omitting language_code lets Scribe auto-detect, which is what "Auto Detect" means.
    const isoCode = toIsoCode(sourceLanguage);
    if (isoCode) form.append('language_code', isoCode);

    const response = await elevenLabsMultipart('/speech-to-text', form, { apiKey, signal });
    const data = await response.json();

    // A speaker heard for only a moment is one voice given two ids: fold it back,
    // unless a speaker count was given. Listening closer splits alike voices more
    // readily, and this folding keeps it from splitting one voice for a moment.
    const listenCloser = isDiarizationThreshold(diarizationThreshold) && !numSpeakers;
    const heardWords = Array.isArray(data.words) ? data.words : [];
    const stray = diarize && !numSpeakers ? foldStraySpeakers(heardWords) : { words: heardWords, folded: [] };
    const scribeWords = stray.words;
    if (scribeWords.length === 0 && !String(data.text || '').trim()) {
      throw new ApiError(
        'ElevenLabs returned an empty transcription. The file may contain no intelligible speech' +
          (isoCode ? ', or the selected source language may not match the audio.' : '.'),
        { status: 422, code: 'empty_transcription', provider: 'elevenlabs' }
      );
    }

    if (scribeWords.length === 0) {
      throw new ApiError(
        'ElevenLabs returned text but no word timestamps, so accurate subtitle timing is not possible. ' +
          'Try the scribe_v2 model, or re-upload the file as audio.',
        { status: 422, code: 'no_timestamps', provider: 'elevenlabs' }
      );
    }

    onStatus?.('Building subtitle cues from ElevenLabs timestamps...');

    // Scribe marks a word where it gets loud, a few frames after the speaker
    // starts it. Read the waveform Scribe heard and move each word that starts
    // out of silence back onto its real onset (see onsetSnap.js), and each end
    // that runs on into a pause back to where the word stops being heard.
    const envelope = await loudnessEnvelope(uploadPath, { hopSeconds: ENVELOPE_HOP, signal });
    if (signal?.aborted) throw cancelledError(PROVIDER_LABEL);
    if (!envelope) logger.warn('Onset sync unavailable (no ffmpeg); using a fixed lead on word starts.');
    const words = trimWordEnds(snapWordOnsets(scribeWords, envelope), envelope);

    const detectedIso = data.language_code || isoCode;
    const cues = buildCuesFromWords(words, { ...cueOptions, language: toDisplayName(detectedIso, sourceLanguage || '') });
    const duration = (await probeDuration(uploadPath)) ?? cues.at(-1)?.endTime ?? 0;

    const speakerCount = new Set(cues.map((cue) => cue.speaker)).size;
    logger.success(
      `Transcribed "${file.originalname}" — ${words.length} words, ${cues.length} cues, ` +
        `language ${detectedIso || 'unknown'}` +
        (diarize
          ? `, ${speakerCount} speaker${speakerCount === 1 ? '' : 's'} found` +
            (listenCloser ? ` (listening closer, ${diarizationThreshold})` : '') +
            (stray.folded.length ? ` (${stray.folded.length} heard only briefly, folded in)` : '')
          : '')
    );

    return {
      text: String(data.text || cues.map((cue) => cue.text).join(' ')).trim(),
      languageCode: detectedIso || '',
      languageName: toDisplayName(detectedIso, sourceLanguage || 'Unknown'),
      languageProbability:
        typeof data.language_probability === 'number' ? data.language_probability : null,
      words,
      cues,
      duration,
      audioExtracted: Boolean(extractedPath),
    };
  } finally {
    await cleanupFiles(extractedPath);
  }
};
