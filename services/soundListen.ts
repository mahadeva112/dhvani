import { listenForCleanUp } from '../server/lib/soundMix.js';
import type { TrackSound } from './videoEdit';
import { isStreamedAudio, type WaveAudio } from './waveform';

/*
 * "Listen and set" (Audio, Clean up): hears stretches spread over a track and
 * says which clean-up settings suit it. It only measures; the settings it
 * gives are the user's to change.
 */

const STRETCHES = 12;
const STRETCH_SECONDS = 4;

export const listenToTrack = async (audio: WaveAudio): Promise<Partial<TrackSound> | null> => {
  const source = isStreamedAudio(audio) ? audio.samples : null;
  if (isStreamedAudio(audio) && !source) return null;
  const rate = source ? source.sampleRate : audio.sampleRate;
  const total = Math.floor(audio.duration * rate);
  const size = Math.round(STRETCH_SECONDS * rate);
  const count = Math.max(1, Math.min(STRETCHES, Math.floor(total / size)));
  const parts: Float32Array[][] = [];
  for (let i = 0; i < count; i++) {
    const from = count === 1 ? 0 : Math.round(((total - size) * i) / (count - 1));
    const to = Math.min(total, from + size);
    parts.push(source ? await source.read(from, to) : Array.from({ length: (audio as AudioBuffer).numberOfChannels }, (_, ch) => (audio as AudioBuffer).getChannelData(ch).slice(from, to)));
  }
  return listenForCleanUp(parts, rate) as Partial<TrackSound> | null;
};
