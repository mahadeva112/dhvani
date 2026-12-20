import fs from 'node:fs';
import path from 'node:path';
import { config } from '../../env.js';
import { ApiError } from '../../errors.js';
import { logger } from '../../logger.js';
import { elevenLabsKey, PROVIDER_LABEL } from './client.js';
import { cancelledError, requestWithRetry } from '../../lib/http.js';
import { toIsoCode } from '../../lib/languages.js';
import { extractAudioTrack, uploadMimeOf, isVideoFile, cleanupFiles, readWholeToSend } from '../../lib/media.js';

/**
 * ElevenLabs' own translation, borrowed from their Dubbing product.
 *
 * Dhvani sends the source audio to ElevenLabs Dubbing, waits for the dub to
 * finish and reads back only its translated transcript (an SRT); the dubbed
 * audio itself is never used. The dub stays in the user's ElevenLabs Dubbing
 * list, where they can open it; it is deleted only when the user cancels.
 */

const base = () => config.elevenlabs.baseUrl;

const GUESS_MIME = { '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.flac': 'audio/flac', '.ogg': 'audio/ogg', '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm' };
const guessMime = (name, given) => given || GUESS_MIME[path.extname(name || '').toLowerCase()] || 'application/octet-stream';

/** The first readable reason in an ElevenLabs error, for a retry decision. */
const errorText = (error) => String(error?.message || '') + ' ' + JSON.stringify(error?.details ?? error?.detail ?? '');

/**
 * Starts a dub of `file` from `sourceLanguage` into `targetLanguage` and
 * returns its id. Sent once: a failed start is never sent again by itself,
 * because a start that reached ElevenLabs may already be paid for.
 */
export const startDubbing = async (file, { sourceLanguage = '', targetLanguage, apiKey, onStatus, signal } = {}) => {
  const target = toIsoCode(targetLanguage);
  if (!target) throw new ApiError(`ElevenLabs does not know the language "${targetLanguage}".`, { status: 400, code: 'bad_language' });

  let uploadPath = file.path;
  let extractedPath = null;
  try {
    // Only the sound is needed for a translation; a video's picture would only make the upload slower.
    if (isVideoFile(file.originalname, file.mimetype)) {
      extractedPath = await extractAudioTrack(file.path, { onStatus, signal });
      if (extractedPath) uploadPath = extractedPath;
    }
    const uploadName = extractedPath ? `${path.parse(file.originalname).name}${path.extname(extractedPath)}` : file.originalname;
    const stats = await fs.promises.stat(uploadPath);
    if (stats.size === 0) throw new ApiError('The uploaded file is empty.', { status: 400, code: 'empty_file' });
    if (signal?.aborted) throw cancelledError(PROVIDER_LABEL);

    const bytes = await readWholeToSend(uploadPath);
    const type = extractedPath ? uploadMimeOf(extractedPath) : guessMime(file.originalname, file.mimetype);
    const send = async (watermark) => {
      const form = new FormData();
      form.append('file', new Blob([bytes], { type }), uploadName);
      form.append('name', `Dhvani translation · ${path.parse(file.originalname).name}`.slice(0, 120));
      const source = toIsoCode(sourceLanguage);
      form.append('source_lang', source || 'auto');
      form.append('target_lang', target);
      form.append('num_speakers', '0');
      form.append('mode', 'automatic');
      if (watermark) form.append('watermark', 'true');
      const response = await requestWithRetry(
        `${base()}/dubbing`,
        { method: 'POST', headers: { 'xi-api-key': elevenLabsKey(apiKey) }, body: form },
        // Never resent on its own: a start that reached ElevenLabs may already be billed.
        { provider: PROVIDER_LABEL, timeoutMs: 600000, retries: 0, signal }
      );
      return response.json();
    };

    onStatus?.('Sending the sound to ElevenLabs Dubbing...');
    let data;
    try {
      // A watermarked dub costs less; ElevenLabs only watermarks video, so audio may be refused with it.
      data = await send(true);
    } catch (error) {
      const status = error?.upstreamStatus ?? error?.status;
      if (status !== 422 && status !== 400) throw error;
      if (!/watermark/i.test(errorText(error))) throw error;
      logger.info('ElevenLabs Dubbing refused a watermark for this file; starting it without one.');
      data = await send(false);
    }
    if (!data?.dubbing_id) throw new ApiError('ElevenLabs did not start the dub.', { status: 502, code: 'dubbing_not_started', provider: 'elevenlabs' });
    logger.info(`ElevenLabs Dubbing started ${data.dubbing_id} (${target}) for "${file.originalname}".`);
    return { dubbingId: data.dubbing_id, expectedSeconds: Number(data.expected_duration_sec) || null, targetCode: target };
  } finally {
    await cleanupFiles(extractedPath);
  }
};

/** Where a dub stands: 'dubbing' while it runs, 'dubbed' when done, 'failed' with ElevenLabs' reason. */
export const dubbingStatus = async (dubbingId, { apiKey } = {}) => {
  const response = await requestWithRetry(
    `${base()}/dubbing/${encodeURIComponent(dubbingId)}`,
    { headers: { 'xi-api-key': elevenLabsKey(apiKey) } },
    { provider: PROVIDER_LABEL, timeoutMs: 30000, retries: 2 }
  );
  const data = await response.json();
  const raw = String(data?.status || '').toLowerCase();
  const failed = raw === 'failed' || Boolean(data?.error);
  return {
    status: failed ? 'failed' : raw === 'dubbed' ? 'dubbed' : 'dubbing',
    rawStatus: raw,
    error: failed ? String(data?.error || 'ElevenLabs could not dub this file.') : null,
    seconds: Number(data?.media_metadata?.duration) || null,
    targetLanguages: Array.isArray(data?.target_languages) ? data.target_languages : [],
  };
};

/** The translated transcript of a finished dub, as SRT text. */
export const dubbingTranscript = async (dubbingId, languageCode, { apiKey } = {}) => {
  const response = await requestWithRetry(
    `${base()}/dubbing/${encodeURIComponent(dubbingId)}/transcript/${encodeURIComponent(languageCode)}?format_type=srt`,
    { headers: { 'xi-api-key': elevenLabsKey(apiKey) } },
    { provider: PROVIDER_LABEL, timeoutMs: 60000, retries: 2 }
  );
  const type = response.headers.get('content-type') || '';
  // The SRT may come as plain text or wrapped in a JSON string.
  const body = type.includes('application/json') ? await response.json() : await response.text();
  const srt = typeof body === 'string' ? body : String(body?.srt ?? body?.transcript ?? body?.content ?? '');
  if (!srt.trim()) throw new ApiError('ElevenLabs returned an empty translation.', { status: 502, code: 'empty_translation', provider: 'elevenlabs' });
  return srt;
};

/** Removes a dub from the user's ElevenLabs Dubbing list (when they cancel it). */
export const deleteDubbing = async (dubbingId, { apiKey } = {}) => {
  await requestWithRetry(
    `${base()}/dubbing/${encodeURIComponent(dubbingId)}`,
    { method: 'DELETE', headers: { 'xi-api-key': elevenLabsKey(apiKey) } },
    { provider: PROVIDER_LABEL, timeoutMs: 30000, retries: 1 }
  );
  return true;
};
