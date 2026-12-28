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

/** The accents Voice Changer v2 can put on besides the voice's own (STS_ACCENTS in server/providers/elevenlabs/speech.js). */
export const VOICE_ACCENTS = ['indian', 'british', 'american', 'australian', 'canadian', 'scottish', 'nigerian', 'south_african'];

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

/** The sound settings an AI app gave, each checked, on top of the app's own; says what is wrong with which. */
export const soundFrom = (given: Record<string, unknown>): SoundSettings => {
  const { effect: _effect, ...takes } = DEFAULT_SOUND;
  const wrong: string[] = [];
  const out: Record<string, unknown> = { ...DEFAULT_SOUND };
  for (const [name, value] of Object.entries(given)) {
    if (!Object.hasOwn(takes, name)) wrong.push(`there is no "${name}" (there are: ${Object.keys(takes).join(', ')})`);
    else if (name === 'seed') {
      const seed = value === '' ? '' : Number(value);
      if (seed !== '' && !(Number.isInteger(seed) && seed >= 0 && seed < 2 ** 32)) wrong.push('seed is a whole number from 0 to 4294967295');
      else out.seed = String(seed);
    } else if (name === 'model') {
      if (!VOICE_CHANGER_MODELS.some((x) => x.id === value)) wrong.push(`model is ${VOICE_CHANGER_MODELS.map((x) => x.id).join(' or ')}`);
      else out.model = value;
    } else if (name === 'accent') {
      if (value !== '' && value !== 'voice' && !(VOICE_ACCENTS as unknown[]).includes(value)) wrong.push(`accent is "" (the speaker's own), voice (the new voice's) or ${VOICE_ACCENTS.join(', ')}`);
      else out.accent = value;
    } else if (typeof DEFAULT_SOUND[name as keyof SoundSettings] === 'number') {
      if (typeof value !== 'number' || !(value >= 0 && value <= 1)) wrong.push(`${name} is a number from 0 to 1`);
      else out[name] = value;
    } else if (typeof value !== 'boolean') wrong.push(`${name} is true or false`);
    else out[name] = value;
  }
  if (wrong.length) throw new Error(`These settings cannot be used: ${wrong.join('; ')}.`);
  return out as unknown as SoundSettings;
};
