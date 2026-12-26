/*
 * "Fit to the voice's speed", the switch on the Translate card: on unless
 * turned off. On, a translation is written to the length its voice has time
 * for, and Auto-fix may play a line that is still too long up to
 * QUICK_RATE as fast (autoFixLimitsOf). Off, neither.
 */
const STORAGE_KEY = 'dhvani_fit_translation_to_voice';

/** The choice this run, for when storage is off. */
let chosen: boolean | null = null;

export const fitsToVoice = (): boolean => {
  if (chosen !== null) return chosen;
  try {
    return localStorage.getItem(STORAGE_KEY) !== 'off';
  } catch {
    return true;
  }
};

export const setFitsToVoice = (on: boolean) => {
  chosen = on;
  try {
    localStorage.setItem(STORAGE_KEY, on ? 'on' : 'off');
  } catch {
    /* Storage off: the choice lasts until the app closes. */
  }
};
