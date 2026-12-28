/*
 * Text cut into whole letters, as they stand on screen: what letter by letter
 * motion moves, and what is counted when letters are timed. Every place that
 * draws or counts letters uses this one, so none breaks a letter in two and
 * no two count differently.
 */

/*
 * Intl.Segmenter leaves some joined letters in two: a vowel with a ya-phala
 * (অ্যা), and conjuncts in Gurmukhi and Kannada. Drawn apart, the virama shows
 * as a mark of its own, so a piece that ends in one takes the next with it.
 * Not in Tamil, where the pulli is meant to be seen and its letters stand
 * side by side, but for its two ligatures.
 */
const JOINS_ON = /[\u094D\u09CD\u0A4D\u0ACD\u0B4D\u0C4D\u0CCD\u0D4D\u200D]$/;
const tamilJoins = (last: string, next: string) => (last === 'க்' && next.startsWith('ஷ')) || ((last === 'ஸ்' || last === 'ஶ்') && next.startsWith('ரீ'));

const segmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;

/** Whole letters, so motion never splits a conjunct or a vowel sign from its letter. */
export const graphemes = (text: string): string[] => {
  const parts = segmenter ? Array.from(segmenter.segment(text), (s) => s.segment) : Array.from(text);
  const out: string[] = [];
  for (const g of parts) {
    const last = out[out.length - 1];
    if (last !== undefined && g.trim() && (JOINS_ON.test(last) || tamilJoins(last, g))) out[out.length - 1] = last + g;
    else out.push(g);
  }
  return out;
};
