import { scriptOf } from './languages.js';

/**
 * Letters of another script inside a dub line. A model now and then slips a
 * letter of a neighbouring script into a word (a Bengali line came back with
 * "বहिর্মুখী", its "হি" in Devanagari, 2026-12-26). It looks almost right on the screen,
 * but a voice may stumble on it and a subtitle font may not have it.
 *
 *  - A word mostly in the line's own script is mended here (`ownLetters`): the
 *    Indian scripts sit in Unicode in the same order, 128 places apart, so the
 *    same letter of the right script is known without asking anyone.
 *  - A word mostly in the other script is another word, not a slip. It is only
 *    found (`strayWords`), for the model to write again.
 *
 * English letters are left alone: names and brands are often kept in them.
 */

/** `scriptOf`'s first word → the script's name in Unicode, and where its block starts when it is one of the parallel ones. */
const SCRIPTS = {
  Devanagari: { name: 'Devanagari', start: 0x0900 },
  Bengali: { name: 'Bengali', start: 0x0980 },
  Assamese: { name: 'Bengali', start: 0x0980 },
  Gurmukhi: { name: 'Gurmukhi', start: 0x0a00 },
  Gujarati: { name: 'Gujarati', start: 0x0a80 },
  Odia: { name: 'Oriya', start: 0x0b00 },
  Tamil: { name: 'Tamil', start: 0x0b80 },
  Telugu: { name: 'Telugu', start: 0x0c00 },
  Kannada: { name: 'Kannada', start: 0x0c80 },
  Malayalam: { name: 'Malayalam', start: 0x0d00 },
};
const FIRST_BLOCK = 0x0900;
const LAST_BLOCK = 0x0d7f;
const BLOCK = 0x80;

/** Places in a block (from its start) where these scripts do not line up, or where the letter alone does not say which one is meant (null: ask the model). */
const DIFFERS = {
  Bengali: { 0x35: 'ব', 0x2f: null },
  Assamese: { 0x30: 'ৰ', 0x35: 'ৱ', 0x2f: null },
  Tamil: { 0x28: null },
};

const WORD = /[\p{L}\p{M}\u200C\u200D]+/gu;
/** Letters that belong to no one script, and the ones a line may keep: English, and Greek for a symbol like π. */
const ANYWHERE = /[\p{Script=Latin}\p{Script=Greek}\p{Script=Common}\p{Script=Inherited}]/u;

const known = new Map();
const scriptFor = (language) => {
  const key = scriptOf(language).split(/[\s(]/)[0];
  const script = SCRIPTS[key];
  if (!script) return null;
  if (!known.has(key)) known.set(key, { ...script, own: new RegExp(`\\p{Script=${script.name}}`, 'u'), differs: DIFFERS[key] || {} });
  return known.get(key);
};

const countLetters = (word, script) => {
  let own = 0;
  let stray = 0;
  for (const letter of word) {
    if (script.own.test(letter)) own += 1;
    else if (!ANYWHERE.test(letter)) stray += 1;
  }
  return { own, stray };
};

/** The same letter in `script`, or '' when there is none or it is not sure. */
const sameLetter = (letter, script) => {
  const code = letter.codePointAt(0);
  if (code < FIRST_BLOCK || code > LAST_BLOCK) return '';
  const place = code % BLOCK;
  if (place in script.differs) return script.differs[place] || '';
  const mapped = String.fromCodePoint(script.start + place);
  return script.own.test(mapped) ? mapped : '';
};

/** `text` with stray letters of another Indian script put right, in words mostly written in `language`'s own. */
export const ownLetters = (text, language) => {
  const script = typeof text === 'string' ? scriptFor(language) : null;
  if (!script) return text;
  return text.replace(WORD, (word) => {
    const { own, stray } = countLetters(word, script);
    if (!stray || own <= stray) return word;
    let mended = '';
    for (const letter of word) {
      const right = script.own.test(letter) || ANYWHERE.test(letter) ? letter : sameLetter(letter, script);
      if (!right) return word;
      mended += right;
    }
    return mended;
  });
};

/**
 * The words of `line` with letters of another script, each once. None for a
 * line with nothing in the language's own script (that is not a slip), and
 * never a word the source line has itself.
 */
export const strayWords = (line, language, source = '') => {
  const script = scriptFor(language);
  const text = String(line ?? '');
  if (!script || !script.own.test(text)) return [];
  const given = new Set(String(source ?? '').match(WORD) || []);
  return [...new Set(text.match(WORD) || [])].filter((word) => !given.has(word) && countLetters(word, script).stray > 0);
};

/** The share of `text`'s letters that are of `language`'s own script, 0 to 1; 1 for a language with none of its own here. */
export const ownScriptShare = (text, language) => {
  const script = scriptFor(language);
  const letters = script ? String(text ?? '').match(/\p{L}/gu) || [] : [];
  return letters.length ? letters.filter((letter) => script.own.test(letter)).length / letters.length : 1;
};

/** `generate` with every answer's slipped letters put right, so the checks after it read the line as it will be. */
export const writesOwnLetters = (generate, language) =>
  scriptFor(language)
    ? async (request) => {
        const out = await generate(request);
        return typeof out?.response?.text === 'string' ? { ...out, response: { ...out.response, text: ownLetters(out.response.text, language) } } : out;
      }
    : generate;
