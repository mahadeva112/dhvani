import { toIsoCode } from './languages.js';

/**
 * How a Hindi script is written, whichever translation mode wrote it (user,
 * 2026-12-26). Two rules, for Hindi only:
 *
 *  1. "वो" for he, she, that and they, never "वह" or "वे". The words built on
 *     them (वही, वहीं, वहाँ) and their other forms (उस, उन) are words of their
 *     own and stay.
 *  2. No nukta on borrowed sounds: जरूरत, सिर्फ, खास, not ज़रूरत, सिर्फ़, ख़ास.
 *     ड़ and ढ़ are Hindi's own letters and stay: without the dot लड़का and
 *     पढ़ना are misspelled, and a voice may misread them.
 *
 * The prompts ask for both (writingRule) and code makes sure of them after
 * (inHouseWriting), as a model asked alone still slips. Every other language is
 * handed back as it came: Marathi and Nepali share the script but not these
 * words, and Bengali, Punjabi and Odia need their dots.
 */
const isHindi = (language) => toIsoCode(language) === 'hin';

/** क़ ख़ ग़ ज़ फ़ य़ as one character each, and the plain letter of each. */
const DOTTED = { '\u0958': 'क', '\u0959': 'ख', '\u095A': 'ग', '\u095B': 'ज', '\u095E': 'फ', '\u095F': 'य' };

/** Hindi text without the nukta, but on ड़ and ढ़. */
export const withoutNukta = (text) =>
  String(text ?? '')
    .replace(/[\u0958-\u095B\u095E\u095F]/g, (letter) => DOTTED[letter])
    .replace(/(?<![डढ])\u093C/g, '');

/** A letter or sign that would make "वह" part of a longer word; the danda and the digits do not. */
const IN_WORD = '[\\u0900-\\u0963\\u0971-\\u097F\\u200C\\u200D]';
/** "वह" and "वे" as whole words. A "वे" after a hyphen is the English "way" (वन-वे). */
const THAT = new RegExp(`(?<!${IN_WORD})वह(?!${IN_WORD})|(?<!${IN_WORD}|-)वे(?!${IN_WORD})`, 'g');
/** The English "way" written as a word of its own: "मिल्की वे" is the Milky Way, not "they". */
const WAY = /(?:मिल्की|हाई|वन|टू|रन|सब|फ्री|एक्सप्रेस|मोटर|गेट|रेल)[ \t]+$/;

/** `text` as the two rules have it in Hindi; as it came in any other language. */
export const inHouseWriting = (text, language) => {
  if (typeof text !== 'string' || !isHindi(language)) return text;
  return withoutNukta(text).replace(THAT, (word, at, whole) => (word === 'वे' && WAY.test(whole.slice(0, at)) ? word : 'वो'));
};

/** Whether these lines already keep both rules, so a later fix should too. */
export const keepsHouseWriting = (lines, language) =>
  isHindi(language) && lines.every((line) => typeof line !== 'string' || inHouseWriting(line, language) === line);

/**
 * `generate` with every answer in the house writing, so the checks after it
 * compare lines and key terms spelled one way. The same function for any other
 * language.
 */
export const writesInHouse = (generate, language) =>
  isHindi(language)
    ? async (request) => {
        const out = await generate(request);
        return typeof out?.response?.text === 'string' ? { ...out, response: { ...out.response, text: inHouseWriting(out.response.text, language) } } : out;
      }
    : generate;

/** The two rules for a prompt, or '' for any language but Hindi. */
export const writingRule = (language) =>
  isHindi(language)
    ? 'Two rules of writing hold in every line, whatever the style, an example or a word list shows: (1) always "वो", never "वह" or "वे"; (2) no nukta in borrowed words (जरूरत, सिर्फ, खास, जिंदगी), but ड़ and ढ़ keep theirs (लड़का, पढ़ना).'
    : '';

/**
 * `generate` for a tool that rewrites lines already in the script (Shorten,
 * Check meaning): in the house writing only when `lines` keep it already, so a
 * script the user pasted with its nuktas is answered in its own spelling.
 */
export const staysInHouse = (generate, lines, language) => (keepsHouseWriting(lines, language) ? writesInHouse(generate, language) : generate);
