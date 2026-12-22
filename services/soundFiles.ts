import { apiBlob } from './apiClient';
import { floatWav } from './backgroundStems';
import { SOUND_EFFECTS, SOUND_RATE, soundEffectSamples } from './soundEffects';

/* The ready sounds as files, and sounds made from words. */

const made = new Map<string, File>();
export const soundEffectFile = (id: string): File => {
  const held = made.get(id);
  if (held) return held;
  const name = SOUND_EFFECTS.find((r) => r.id === id)?.name ?? id;
  const file = new File([floatWav(soundEffectSamples(id), SOUND_RATE)], `${name}.wav`, { type: 'audio/wav' });
  made.set(id, file);
  return file;
};

/** ElevenLabs' price when the length is given (its docs, 2026-12-22). */
export const CREDITS_PER_SECOND = 40;
export const SOUND_SECONDS = { min: 0.5, max: 30 };

/** A sound made from words. Paid in ElevenLabs credits; asked for once, never again by itself. */
export const makeSound = async (text: string, seconds: number, signal?: AbortSignal): Promise<File> => {
  const blob = await apiBlob('/elevenlabs/sound-effect', { text, seconds }, { signal, retry: false });
  const name = text.replace(/[\\/:*?"<>|\n\r]+/g, ' ').trim().slice(0, 60) || 'Sound';
  return new File([blob], `${name}.${/wav/i.test(blob.type) ? 'wav' : 'mp3'}`, { type: blob.type || 'audio/mpeg' });
};
