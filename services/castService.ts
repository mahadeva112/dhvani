import { apiGetAudio, apiJson } from './apiClient';
import { DubMixReport, DubStem, MixPeakMode, SpeakerOwnSettings, SpeakerVoice } from '../types';
import { DEFAULT_VOICE_SETTINGS, ElevenLabsVoiceSettings } from './elevenLabsService';
import { isCartesiaVoice, cartesiaDelivery, DEFAULT_CARTESIA_PREFS, type CartesiaVoicePrefs } from './cartesiaService';
import { ConversationTurn } from './speakers';
import type { AudioEffects } from './audioEffects';

/**
 * Dubbing with one voice per speaker. The cast maps a speaker's name to a
 * voice; each voice is sent with the model and delivery of its own engine,
 * so a cast may mix ElevenLabs and Cartesia voices that share a sample rate.
 */

/** How the main voice settings carry over to each voice in a cast. */
export interface CastVoicing {
  modelId: string;
  voiceSettings: ElevenLabsVoiceSettings | null;
  cartesia?: CartesiaVoicePrefs;
  /** The dub's audio effects, on every ElevenLabs voice. */
  audioEffects?: AudioEffects | null;
}

/** What the server needs for one voice: its engine's model and delivery. */
const voicePayload = (voiceId: string, { modelId, voiceSettings, cartesia, audioEffects }: CastVoicing) =>
  isCartesiaVoice(voiceId)
    ? { voiceId, modelId: cartesia?.modelId || undefined, voiceSettings: cartesia ? cartesiaDelivery(cartesia) : undefined }
    : { voiceId, modelId, voiceSettings: voiceSettings || undefined, ...(audioEffects && { audioEffects }) };

/**
 * The main voicing with one speaker's own settings over it. With no saved
 * settings of the main voice, ElevenLabs' defaults are what they go over.
 */
export const voicingWith = (voicing: CastVoicing, own: SpeakerOwnSettings | null | undefined): CastVoicing => {
  if (!own) return voicing;
  return {
    ...voicing,
    voiceSettings: { ...(voicing.voiceSettings || DEFAULT_VOICE_SETTINGS), ...own },
    ...(own.speed !== undefined && { cartesia: { ...(voicing.cartesia || DEFAULT_CARTESIA_PREFS), speed: own.speed } }),
  };
};

/** The cast as the server reads it. A speaker with no voice of their own is left out: the main voice speaks for them. */
export const castPayload = (cast: Record<string, SpeakerVoice> | undefined, voicing: CastVoicing) =>
  Object.fromEntries(
    Object.entries(cast || {})
      .filter(([, voice]) => Boolean(voice?.voiceId))
      .map(([speaker, voice]) => [speaker, voicePayload(voice.voiceId, voicingWith(voicing, voice.own))])
  );

/** The main voice, as the server reads it. */
export const mainVoicePayload = (voiceId: string, voicing: CastVoicing) => voicePayload(voiceId, voicing);

interface MixedResponse<R> {
  audioId: string;
  contentType: string;
  stems: { speaker: string; audioId: string; contentType: string }[];
  report: R;
}

/** Fetches a finished mix and its stems, each on its own (lossless WAV is too big to ride inside JSON). */
export const fetchMixed = async <R>(data: MixedResponse<R>, signal?: AbortSignal): Promise<{ blob: Blob; stems: DubStem[]; report: R }> => {
  const blob = await apiGetAudio(`/sync/audio/${encodeURIComponent(data.audioId)}`, { signal });
  const stems: DubStem[] = [];
  for (const stem of data.stems || []) {
    stems.push({ speaker: stem.speaker, blob: await apiGetAudio(`/sync/audio/${encodeURIComponent(stem.audioId)}`, { signal }) });
  }
  return { blob, stems, report: data.report };
};

export interface ConversationDubRequest {
  turns: ConversationTurn[];
  cast: Record<string, SpeakerVoice> | undefined;
  voiceId: string;
  voicing: CastVoicing;
  outputFormat: string;
  language?: string;
  seed?: number;
  /** One gain per speaker so every voice sits at one level. Off: each is kept as voiced. */
  matchSpeakers?: boolean;
  peak: MixPeakMode;
}

/**
 * A dub with one voice per speaker, read turn by turn. Progress is polled
 * with getDubProgress(jobId), as for a one-voice dub, and cancelDub stops it.
 */
export const dubConversation = async (
  request: ConversationDubRequest,
  { apiKey, jobId, signal }: { apiKey?: string; jobId?: string; signal?: AbortSignal } = {}
): Promise<{ blob: Blob; stems: DubStem[]; report: DubMixReport }> => {
  const main = mainVoicePayload(request.voiceId, request.voicing);
  const data = await apiJson<MixedResponse<DubMixReport>>('/dub/conversation', {
    body: {
      turns: request.turns,
      cast: castPayload(request.cast, request.voicing),
      ...main,
      outputFormat: request.outputFormat,
      language: request.language,
      seed: request.seed,
      matchSpeakers: request.matchSpeakers === true,
      peak: request.peak,
      jobId,
    },
    keys: { elevenLabsKey: apiKey },
    signal,
  });
  return fetchMixed(data, signal);
};
