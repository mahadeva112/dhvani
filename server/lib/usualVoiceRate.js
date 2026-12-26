/**
 * How fast a dub voice usually speaks each language, in syllables a second
 * (counted as syllables.js counts them): what a translation is sized for
 * while the voice that will say it is not picked, or not measured yet. A
 * translation sized for nothing came back with lines far too long to dub.
 *
 * The middle of the voices measured with the sample passage (samplePassages.js)
 * up to 2026-12-26: Hindi 51, Malayalam 16, Bengali 14, Kannada 4, Gujarati 2,
 * Marathi 1. The other Indian languages take the middle of those. A voice's
 * own pace always comes before this one.
 */
const USUAL = Object.freeze({
  English: 4.5,
  Hindi: 5.9,
  Bengali: 5.8,
  Malayalam: 5.8,
  Kannada: 6.3,
  Gujarati: 5.6,
  Marathi: 5.8,
});

/** For a language no voice was measured in. */
const USUAL_ELSEWHERE = 5.8;

export const usualVoiceRate = (language) => USUAL[language] ?? USUAL_ELSEWHERE;
