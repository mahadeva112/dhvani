/**
 * ElevenLabs' Audio effects (2026-12-07): put on the voice as it is read, at no
 * extra cost. The app keeps them as `{ distance, filter, space, noise }`; here
 * they become the `audio_effects` of a request.
 *
 * Measured on 2027-01-01 (v4, v3 and multilingual v2): distance and filter keep
 * the read exactly as long as it was and mono. Space rings on about 3 seconds
 * after the last word and is stereo, and noise runs under the pauses too. A
 * dub's lines are cut, moved and joined, which would cut those in pieces, so a
 * dub takes only the first two.
 */

/**
 * How far the voice stands from the microphone, as ElevenLabs' own page names
 * it. The API takes a number from 0 (close, unchanged) to 1 (far) and does not
 * say what the names are; these are the ones published for it elsewhere.
 */
export const EFFECT_DISTANCES = { near: 0.25, medium: 0.6, far: 1 };

/** The ids ElevenLabs gives its effects: `small_room`, `old_radio`. */
const idOf = (value) => (typeof value === 'string' && /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(value) ? value : undefined);

/**
 * The `audio_effects` of a request for what the app sent, or undefined with
 * none on. With `dub`, only the effects that leave a line whole.
 */
export const audioEffectsBody = (effects, { dub = false } = {}) => {
  if (!effects || typeof effects !== 'object') return undefined;
  const distance = Object.hasOwn(EFFECT_DISTANCES, effects.distance) ? EFFECT_DISTANCES[effects.distance] : undefined;
  const filter = idOf(effects.filter);
  const space = dub ? undefined : idOf(effects.space);
  const noise = dub ? undefined : idOf(effects.noise);
  const body = {
    ...(distance !== undefined && { distance }),
    ...(filter && { filter_preset_id: filter }),
    ...(space && { environment_id: space }),
    ...(noise && { background_noise_id: noise }),
  };
  return Object.keys(body).length ? body : undefined;
};

/** Whether an effect sounds past the words (a room's ring, a noise under the pauses), so the read must be kept as it was made. */
export const soundsPastTheWords = (body) => Boolean(body?.environment_id || body?.background_noise_id);

/**
 * The format to ask for: a room is stereo, and ElevenLabs refuses it in raw
 * PCM, so a WAV of the same rate is asked for instead (as lossless).
 */
export const formatWithEffects = (outputFormat, body) => (body?.environment_id ? String(outputFormat).replace(/^pcm_/, 'wav_') : outputFormat);
