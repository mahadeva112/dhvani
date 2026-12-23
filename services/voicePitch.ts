import type { SpeakerGender } from '../types';

/**
 * Man or woman by how high a voice is, measured here from the sound alone. It
 * stands in for the text model when that cannot be reached (no key, budget
 * spent, offline), so a speaker still gets a voice before the dub. A voice
 * between the two ranges is left unsaid.
 */

/** Frames of 40 ms, one every 20 ms. */
const FRAME_SECONDS = 0.04;
const HOP_SECONDS = 0.02;
const LOWEST_HZ = 70;
const HIGHEST_HZ = 400;
/** How alike a frame must be to itself one period later to count as voiced. */
const VOICED = 0.6;
/** Voiced frames needed to say anything: about half a second. */
const MIN_FRAMES = 25;
/** Below this a man's voice, above the next a woman's (or a child's). */
const MAN_BELOW_HZ = 155;
const WOMAN_ABOVE_HZ = 175;

/** The middle pitch of the voiced parts of `samples`, Hz, or null when too little is voiced. */
export const middlePitch = (samples: Float32Array, rate: number): number | null => {
  const size = Math.round(FRAME_SECONDS * rate);
  const hop = Math.round(HOP_SECONDS * rate);
  const shortest = Math.floor(rate / HIGHEST_HZ);
  const longest = Math.ceil(rate / LOWEST_HZ);
  let peak = 0;
  for (const s of samples) peak = Math.max(peak, Math.abs(s));
  if (peak === 0) return null;
  const quiet = (peak * 0.05) ** 2 * size;
  const found: number[] = [];
  for (let at = 0; at + size + longest < samples.length; at += hop) {
    let energy = 0;
    for (let i = 0; i < size; i += 1) energy += samples[at + i] ** 2;
    if (energy < quiet) continue;
    const alike: number[] = [];
    let best = 0;
    for (let lag = shortest; lag <= longest; lag += 1) {
      let cross = 0;
      let later = 0;
      for (let i = 0; i < size; i += 1) {
        cross += samples[at + i] * samples[at + i + lag];
        later += samples[at + i + lag] ** 2;
      }
      const score = later > 0 ? cross / Math.sqrt(energy * later) : 0;
      alike.push(score);
      best = Math.max(best, score);
    }
    if (best < VOICED) continue;
    // Two periods match as well as one does: the shortest near the best, at its own top, is the pitch.
    const first = alike.findIndex((s, i) => s >= best * 0.9 && s >= (alike[i - 1] ?? -1) && s >= (alike[i + 1] ?? -1));
    if (first > 0) found.push(rate / (shortest + first));
  }
  if (found.length < MIN_FRAMES) return null;
  return found.sort((a, b) => a - b)[Math.floor(found.length / 2)];
};

/** Whose voice that pitch is, or null when it could be either. */
export const genderOfPitch = (hz: number | null): SpeakerGender | null =>
  hz === null ? null : hz < MAN_BELOW_HZ ? 'man' : hz > WOMAN_ABOVE_HZ ? 'woman' : null;
