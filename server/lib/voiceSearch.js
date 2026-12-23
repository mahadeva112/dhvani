/**
 * Finding a voice by what someone types. Used by the voice picker and by the
 * dhvani_voices tool, so it has no imports.
 *
 * Every word must match (AND). A word is a language ("hindi", "বাংলা"), a
 * gender ("woman", "মহিলা"), an age ("old") or plain text, looked for in the
 * name first, then the labels, then the description. Names also match by
 * sound (sadguru = Sadhguru) and across scripts (সদগুরু = Sadhguru).
 */

/** Indian languages: ISO 639 code, then every way the name is written. */
const INDIAN_LANGUAGES = {
  hi: ['hindi', 'हिन्दी', 'हिंदी', 'হিন্দি', 'হিন্দী'],
  bn: ['bengali', 'bangla', 'বাংলা', 'বাঙালি', 'बंगाली', 'बांग्ला'],
  ta: ['tamil', 'தமிழ்', 'তামিল', 'तमिल'],
  te: ['telugu', 'తెలుగు', 'তেলুগু', 'तेलुगु', 'तेलुगू'],
  mr: ['marathi', 'मराठी', 'মারাঠি'],
  gu: ['gujarati', 'ગુજરાતી', 'গুজরাটি', 'गुजराती'],
  kn: ['kannada', 'ಕನ್ನಡ', 'কন্নড়', 'कन्नड़', 'कन्नड'],
  ml: ['malayalam', 'മലയാളം', 'মালায়ালাম', 'मलयालम'],
  pa: ['punjabi', 'panjabi', 'ਪੰਜਾਬੀ', 'পাঞ্জাবি', 'पंजाबी'],
  or: ['odia', 'oriya', 'ଓଡ଼ିଆ', 'ওড়িয়া', 'उड़िया', 'ओड़िया'],
  as: ['assamese', 'axomiya', 'অসমীয়া', 'असमिया'],
  ne: ['nepali', 'नेपाली', 'নেপালি'],
  sa: ['sanskrit', 'संस्कृतम्', 'संस्कृत', 'সংস্কৃত'],
  ur: ['urdu', 'اردو', 'উর্দু', 'उर्दू'],
  en: ['english', 'ইংরেজি', 'अंग्रेज़ी', 'अंग्रेजी'],
};
const OTHER_LANGUAGES =
  'es fr de it pt ru ja ko zh ar tr pl nl sv id vi th cs da fi el he hu no ro uk bg hr sk ms ta fil sw fa si my ka hy az kk lt lv et sl sr bs mk is ga cy ca gl af'.split(' ');

const GENDER_WORDS = {
  male: ['male', 'man', 'men', 'boy', 'gent', 'gentleman', 'purush', 'chele', 'পুরুষ', 'ছেলে', 'पुरुष', 'आदमी', 'लड़का'],
  female: ['female', 'woman', 'women', 'girl', 'lady', 'ladies', 'mohila', 'mahila', 'meye', 'মহিলা', 'মেয়ে', 'নারী', 'महिला', 'औरत', 'लड़की', 'स्त्री'],
};
const AGE_WORDS = {
  young: ['young', 'youthful', 'তরুণ', 'তরুণী', 'युवा', 'जवान'],
  middle_aged: ['middle-aged', 'middleaged', 'মাঝবয়সী', 'মধ্যবয়সী', 'अधेड़'],
  old: ['old', 'elderly', 'senior', 'aged', 'বয়স্ক', 'বুড়ো', 'বৃদ্ধ', 'बूढ़ा', 'बुज़ुर्ग', 'बुजुर्ग', 'वृद्ध'],
};

/** Lower case, accents off Latin letters (José = jose), Indian vowel signs kept. */
export const foldText = (text) =>
  String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f\u200b-\u200d\ufeff]/g, '')
    .normalize('NFC')
    .toLowerCase();

const wordsOf = (text) => foldText(text).split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);

const wordMap = (groups) => {
  const map = new Map();
  for (const [value, words] of Object.entries(groups)) for (const word of words) map.set(foldText(word), value);
  return map;
};
const GENDERS = wordMap(GENDER_WORDS);
const AGES = wordMap(AGE_WORDS);
const LANGUAGES = wordMap(INDIAN_LANGUAGES);
/** Every way each language is written, its English name first. */
const LANGUAGE_NAMES = new Map(Object.entries(INDIAN_LANGUAGES).map(([code, names]) => [code, names.map(foldText)]));
{
  const english = new Intl.DisplayNames(['en'], { type: 'language' });
  for (const code of OTHER_LANGUAGES) {
    if (LANGUAGE_NAMES.has(code)) continue;
    const name = foldText(english.of(code));
    LANGUAGE_NAMES.set(code, [name]);
    LANGUAGES.set(name, code);
    const own = foldText(new Intl.DisplayNames([code], { type: 'language' }).of(code));
    if (own && !LANGUAGES.has(own)) LANGUAGES.set(own, code);
  }
}

/** The languages the search knows, Indian ones first, by code. */
export const VOICE_LANGUAGES = [...LANGUAGE_NAMES.keys()];
/** A language's English name from its code: hi → Hindi; '' for one not known here. */
export const languageName = (code) => {
  const name = LANGUAGE_NAMES.get(code)?.[0] ?? '';
  return name && name[0].toUpperCase() + name.slice(1);
};

const baseCode = (code) => String(code || '').toLowerCase().split(/[-_]/)[0];

/*
 * Indian scripts from Devanagari to Malayalam keep the same letter at the same
 * place in their Unicode block, so one table reads all nine.
 */
const INDIC = /[\u0900-\u0d7f]/;
const CONSONANTS = {
  0x15: 'k', 0x16: 'kh', 0x17: 'g', 0x18: 'gh', 0x19: 'ng', 0x1a: 'ch', 0x1b: 'ch', 0x1c: 'j', 0x1d: 'jh', 0x1e: 'n',
  0x1f: 't', 0x20: 'th', 0x21: 'd', 0x22: 'dh', 0x23: 'n', 0x24: 't', 0x25: 'th', 0x26: 'd', 0x27: 'dh', 0x28: 'n',
  0x29: 'n', 0x2a: 'p', 0x2b: 'ph', 0x2c: 'b', 0x2d: 'bh', 0x2e: 'm', 0x2f: 'y', 0x30: 'r', 0x31: 'r', 0x32: 'l',
  0x33: 'l', 0x34: 'l', 0x35: 'v', 0x36: 'sh', 0x37: 'sh', 0x38: 's', 0x39: 'h',
};
const VOWELS = {
  0x05: 'a', 0x06: 'a', 0x07: 'i', 0x08: 'i', 0x09: 'u', 0x0a: 'u', 0x0b: 'ri', 0x0e: 'e', 0x0f: 'e', 0x10: 'ai',
  0x12: 'o', 0x13: 'o', 0x14: 'au',
};
const SIGNS = {
  0x3e: 'a', 0x3f: 'i', 0x40: 'i', 0x41: 'u', 0x42: 'u', 0x43: 'ri', 0x45: 'e', 0x46: 'e', 0x47: 'e', 0x48: 'ai',
  0x49: 'o', 0x4a: 'o', 0x4b: 'o', 0x4c: 'au',
};
/** With a dot under it: ड़ and ড় are r, য় is y. */
const DOTTED = { 0x21: 'r', 0x22: 'rh', 0x2f: 'y' };

/** An Indian-script word in Latin letters, the unwritten a put in: সদগুরু → sadaguru. */
export const romanize = (word) => {
  let out = '';
  let open = false; // a consonant still waiting for its vowel
  const at = [...word.normalize('NFC')].map((c) => (INDIC.test(c) ? c.charCodeAt(0) & 0x7f : c));
  for (let i = 0; i < at.length; i += 1) {
    const c = at[i];
    if (typeof c === 'string') {
      out += c;
      open = false;
    } else if (CONSONANTS[c]) {
      const dotted = at[i + 1] === 0x3c;
      out += (open ? 'a' : '') + ((dotted && DOTTED[c]) || CONSONANTS[c]);
      if (dotted) i += 1;
      open = true;
    } else if (SIGNS[c]) {
      out += SIGNS[c];
      open = false;
    } else if (c === 0x4d) {
      open = false;
    } else {
      out += (open ? 'a' : '') + (VOWELS[c] || (c === 0x02 ? 'n' : c === 0x4e ? 't' : ''));
      open = false;
    }
  }
  return out;
};

/** How a name sounds, so its usual spellings agree: Sadhguru, Sadguru; Deepak, Dipak; Vivek, Wivek. */
const soundOf = (word) => {
  const key = word
    .replace(/ph/g, 'f')
    .replace(/([bcdgjkpst])h/g, '$1')
    .replace(/ee|ii/g, 'i')
    .replace(/oo|uu/g, 'u')
    .replace(/w/g, 'v')
    .replace(/z/g, 'j')
    .replace(/(.)\1+/g, '$1');
  return key.length > 3 ? key.replace(/a$/, '') : key;
};
/** The same without the a's, which Indian scripts leave unwritten, and v as b, as Bengali writes it. */
const bonesOf = (word) => soundOf(word).replace(/v/g, 'b').replace(/(?!^)a/g, '');

/** Edits between two words, a swap of neighbours counting as one; stops at `max`. */
const editDistance = (a, b, max) => {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= b.length; j += 1) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
    }
    if (Math.min(...row) > max) return max + 1;
    before = prev;
    prev = row;
  }
  return prev[b.length];
};

const VOICE_ID = /^[A-Za-z0-9]{20}$/;
/** The voice ID in a pasted ID or ElevenLabs link; null when there is none. */
export const voiceIdIn = (text) => {
  const trimmed = String(text || '').trim();
  // An ID mixes capitals, small letters and digits; a long word does not.
  if (VOICE_ID.test(trimmed) && /\d/.test(trimmed) && /[A-Za-z]/.test(trimmed)) return trimmed;
  if (!/elevenlabs\.io/i.test(trimmed)) return null;
  return trimmed.match(/(?:voice_?id=|voices?\/|lab\/)([A-Za-z0-9]{20})(?![A-Za-z0-9])/i)?.[1] ?? null;
};

/**
 * What was typed, word by word.
 * @returns {{ id: string | null, tokens: { kind: 'word' | 'gender' | 'age' | 'language', text: string, value: string, sound: string, bones: string, indic: boolean }[] }}
 */
export const parseVoiceQuery = (query) => {
  const id = voiceIdIn(query);
  if (id) return { id, tokens: [] };
  const tokens = wordsOf(String(query || '').replace(/middle[\s-]aged?/gi, 'middleaged')).map((text) => {
    const [kind, value] = GENDERS.has(text)
      ? ['gender', GENDERS.get(text)]
      : AGES.has(text)
        ? ['age', AGES.get(text)]
        : LANGUAGES.has(text)
          ? ['language', LANGUAGES.get(text)]
          : ['word', text];
    const indic = INDIC.test(text);
    const roman = indic ? romanize(text) : text;
    return { kind, text, value, indic, sound: soundOf(roman), bones: bonesOf(roman) };
  });
  return { id: null, tokens };
};

/** Everything the search reads of a voice, worked out once. */
export const indexVoice = (voice) => {
  const labels = voice.labels || {};
  const words = wordsOf(voice.name);
  const language = baseCode(labels.language || voice.language);
  const gender = String(labels.gender || voice.gender || '').toLowerCase();
  return {
    id: String(voice.voice_id || voice.id || ''),
    name: words.join(' '),
    words,
    sounds: words.map((w) => (INDIC.test(w) ? { indic: true, sound: '', bones: bonesOf(romanize(w)) } : { indic: false, sound: soundOf(w), bones: '' })),
    labels: ` ${[voice.category, ...Object.values(labels).map((x) => String(x || '')), LANGUAGE_NAMES.get(language)?.[0]].flatMap(wordsOf).join(' ')}`,
    description: ` ${wordsOf(voice.description).join(' ')}`,
    language,
    speaks: new Set((voice.verified_languages || []).map((l) => baseCode(l.language))),
    gender: /female/.test(gender) ? 'female' : /male/.test(gender) ? 'male' : '',
    age: foldText(labels.age).replace(/[\s-]+/g, '_'),
  };
};

/** Whether a voice (indexVoice) speaks a language: its own, one verified in it, or named for it ("Bangla dub 2"). */
export const speaksLanguage = (v, code) =>
  v.language === code || v.speaks.has(code) || (LANGUAGE_NAMES.get(code) ?? []).some((name) => v.words.includes(name));

/** A plain word against a voice: the name over the labels over the description; 0 when nowhere. */
const scoreText = (v, t) => {
  if (v.name === t.text) return 140;
  if (v.words[0]?.startsWith(t.text)) return v.words[0] === t.text ? 110 : 100;
  if (v.words.includes(t.text)) return 75;
  if (v.words.some((w) => w.startsWith(t.text))) return 60;
  if (t.text.length > 2 && v.name.includes(t.text)) return 40;
  if (
    v.sounds.some((s) =>
      t.indic || s.indic
        ? t.bones.length > 2 && (s.bones || bonesOf(s.sound)).startsWith(t.bones)
        : t.sound.length > 2 && s.sound.startsWith(t.sound),
    )
  )
    return 50;
  if (v.labels.includes(` ${t.text}`)) return 15;
  if (v.description.includes(` ${t.text}`)) return 6;
  return 0;
};

const scoreToken = (v, t, hasWords) => {
  if (t.kind === 'gender') {
    if (v.gender === t.value) return 20;
    // Half of an account's clones say no gender: "sadhguru male" must still find them, last.
    return !v.gender && hasWords ? 1 : 0;
  }
  if (t.kind === 'age') return v.age === t.value ? 20 : v.words.includes(t.text) ? 15 : v.description.includes(` ${t.text} `) ? 6 : 0;
  if (t.kind === 'language') {
    const spoken = v.language === t.value ? 60 : v.speaks.has(t.value) ? 8 : 0;
    // By any of its names: "bengali" finds the voice called "Bangla Sadhguru".
    return Math.max(spoken, ...LANGUAGE_NAMES.get(t.value).map((text) => scoreText(v, { ...t, text })));
  }
  return scoreText(v, t);
};

/** How well a voice answers the query; null when a word of it matches nowhere. */
export const scoreVoice = (v, query) => {
  if (query.id) return v.id === query.id ? 1000 : null;
  const hasWords = query.tokens.some((t) => t.kind === 'word');
  let total = 0;
  for (const t of query.tokens) {
    const score = scoreToken(v, t, hasWords) || (t.text.length > 5 && v.id.toLowerCase().startsWith(t.text) ? 120 : 0);
    if (!score) return null;
    total += score;
  }
  return total;
};

/** The same with a slip of the keyboard forgiven in names: ananay = Ananya. */
export const scoreVoiceLoosely = (v, query) => {
  if (query.id) return null;
  const hasWords = query.tokens.some((t) => t.kind === 'word');
  let total = 0;
  for (const t of query.tokens) {
    let score = scoreToken(v, t, hasWords);
    if (!score && t.kind === 'word' && t.text.length > 3) {
      const max = t.text.length > 7 ? 2 : 1;
      // By sound as well: sadgru is two letters from Sadhguru and one from how it is said.
      if (
        v.words.some((w) => w.length > 2 && editDistance(t.text, w, max) <= max) ||
        v.sounds.some((s) => s.sound.length > 3 && editDistance(t.sound, s.sound, 1) <= 1)
      )
        score = 5;
    }
    if (!score) return null;
    total += score;
  }
  return total;
};

/** Fewer exact matches than this and near spellings are shown after them. */
const FEW = 5;

/**
 * The voices that answer the query, best first.
 * @template T
 * @param {T[]} voices
 * @param {string | ReturnType<typeof parseVoiceQuery>} query
 * @param {{ indexOf?: (voice: T) => ReturnType<typeof indexVoice>, bonus?: (voice: T) => number, near?: boolean | 'only' }} [options]
 * @returns {T[]}
 *
 * `near: false` leaves out near spellings; `near: 'only'` gives nothing else.
 */
export const searchVoices = (voices, query, { indexOf = indexVoice, bonus = () => 0, near = true } = {}) => {
  const parsed = typeof query === 'string' ? parseVoiceQuery(query) : query;
  if (!parsed.id && !parsed.tokens.length) return voices;
  const best = (score, skip) =>
    voices
      .flatMap((voice) => {
        if (skip?.has(voice)) return [];
        const points = score(indexOf(voice), parsed);
        return points === null ? [] : [{ voice, points: points + bonus(voice) }];
      })
      .sort((a, b) => b.points - a.points)
      .map((x) => x.voice);
  const exact = best(scoreVoice);
  if (near === 'only') return best(scoreVoiceLoosely, new Set(exact));
  return near && exact.length < FEW ? [...exact, ...best(scoreVoiceLoosely, new Set(exact))] : exact;
};

/**
 * The query as ElevenLabs' own library takes it: language, gender and age as
 * filters, the rest as words in Latin letters.
 */
export const libraryFilters = (query) => {
  if (query.id) return { search: query.id };
  const of = (kind) => query.tokens.find((t) => t.kind === kind)?.value;
  const search = query.tokens
    .filter((t) => t.kind === 'word')
    .map((t) => (t.indic ? romanize(t.text) : t.text))
    .join(' ');
  return {
    ...(search ? { search } : {}),
    ...(of('language') ? { language: of('language') } : {}),
    ...(of('gender') ? { gender: of('gender') } : {}),
    ...(of('age') ? { age: of('age') } : {}),
  };
};
