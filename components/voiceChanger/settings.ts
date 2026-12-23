import { useCallback, useState } from 'react';
import { DEFAULT_VOICE_SETTINGS } from '../../services/elevenLabsService';
import { hasControls, VOICE_CHANGER_MODELS, type VoiceChangeSettings } from '../../services/voiceChangeService';
import type { VoiceEffect } from '../../services/voiceEffects';

/** What the voice changer's Sound part is set to; kept on this computer. */
export interface SoundSettings {
  model: string;
  similarity: number;
  stability: number;
  /** Voice Changer v2: 0 follows the speaker's melody, 1 the new voice's own. */
  melody: number;
  /** '' the speaker's own accent, 'voice' the new voice's, or one ElevenLabs puts on. */
  accent: string;
  accentStrength: number;
  removeNoise: boolean;
  style: number;
  boost: boolean;
  /** '' for another take each time. */
  seed: string;
  effect: VoiceEffect;
}

export const DEFAULT_SOUND: SoundSettings = {
  model: VOICE_CHANGER_MODELS[0].id,
  similarity: DEFAULT_VOICE_SETTINGS.similarity_boost,
  stability: DEFAULT_VOICE_SETTINGS.stability,
  melody: 0,
  accent: '',
  accentStrength: 0.6,
  removeNoise: false,
  style: DEFAULT_VOICE_SETTINGS.style ?? 0,
  boost: true,
  seed: '',
  effect: 'studio',
};

const KEY = 'dhvani_voice_changer';

const readSound = (): SoundSettings => {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
    const out = { ...DEFAULT_SOUND };
    for (const key of Object.keys(out) as (keyof SoundSettings)[]) if (typeof saved[key] === typeof out[key]) (out as any)[key] = saved[key];
    return VOICE_CHANGER_MODELS.some((m) => m.id === out.model) ? out : { ...out, model: DEFAULT_SOUND.model };
  } catch {
    return DEFAULT_SOUND;
  }
};

export const useSoundSettings = () => {
  const [sound, setSound] = useState(readSound);
  const change = useCallback((next: Partial<SoundSettings>) => {
    setSound((now) => {
      const out = { ...now, ...next };
      try {
        localStorage.setItem(KEY, JSON.stringify(out));
      } catch {
        /* Storage off: kept while the app is open. */
      }
      return out;
    });
  }, []);
  return [sound, change] as const;
};

/** The settings as the voice changer takes them. */
export const changeSettings = (sound: SoundSettings): VoiceChangeSettings => {
  const seed = Number(sound.seed);
  return {
    modelId: sound.model,
    voiceSettings: { stability: sound.stability, similarity_boost: sound.similarity, style: sound.style, use_speaker_boost: sound.boost },
    removeBackgroundNoise: sound.removeNoise,
    ...(sound.seed.trim() !== '' && Number.isInteger(seed) && { seed }),
    ...(hasControls(sound.model) && {
      controls: {
        melodyStrength: sound.melody,
        accentStrength: sound.accent ? sound.accentStrength : 0,
        ...(sound.accent && sound.accent !== 'voice' && { accent: sound.accent }),
      },
    }),
  };
};
