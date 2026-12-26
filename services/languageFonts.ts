/*
 * The fonts a format uses in each dub language. One look holds in every
 * language only when each is set in a face of its own that goes with it:
 * Vesper Libre has no Gujarati, Rasa no Bengali. A title is set in a book
 * face (serif), captions in a plain one. The first of a list this computer
 * can draw is used; what the user picks for a language always comes first.
 */

export type FontUse = 'title' | 'captions';
/** What was picked by hand, by language. A language not in it gets the best this computer has. */
export type LanguageFonts = Record<FontUse, Record<string, string>>;

interface FontLanguage {
  /** Its script as fontScript.ts names it; null for Latin. */
  script: string | null;
  /** Its own name, and a few plain words, to show a font by. */
  own: string;
  words: string;
  title: string[];
  captions: string[];
}
const DEVANAGARI = { title: ['Vesper Libre', 'Eczar', 'Noto Serif Devanagari', 'Tiro Devanagari Hindi'], captions: ['Mukta', 'Hind', 'Noto Sans Devanagari'] };
const BENGALI = { title: ['Noto Serif Bengali', 'Tiro Bangla', 'Shonar Bangla'], captions: ['Hind Siliguri', 'Noto Sans Bengali', 'Anek Bangla'] };

export const FONT_LANGUAGES: Record<string, FontLanguage> = {
  Assamese: { script: 'Bengali', own: 'অসমীয়া', words: 'নদী আকাশ পৃথিৱী সূৰ্য', ...BENGALI },
  Bengali: { script: 'Bengali', own: 'বাংলা', words: 'নদী আকাশ পৃথিবী সূর্য', ...BENGALI },
  English: { script: null, own: 'English', words: 'The river never asks the way', title: ['Vesper Libre', 'Eczar', 'Georgia'], captions: ['Open Sans', 'Hind', 'Segoe UI'] },
  Gujarati: { script: 'Gujarati', own: 'ગુજરાતી', words: 'નદી આકાશ પૃથ્વી સૂર્ય', title: ['Rasa', 'Noto Serif Gujarati'], captions: ['Mukta Vaani', 'Hind Vadodara', 'Noto Sans Gujarati'] },
  Hindi: { script: 'Devanagari', own: 'हिन्दी', words: 'नदी आकाश धरती सूरज', ...DEVANAGARI },
  Kannada: { script: 'Kannada', own: 'ಕನ್ನಡ', words: 'ನದಿ ಆಕಾಶ ಭೂಮಿ ಸೂರ್ಯ', title: ['Noto Serif Kannada', 'Tiro Kannada', 'Anek Kannada'], captions: ['Anek Kannada', 'Noto Sans Kannada'] },
  Malayalam: { script: 'Malayalam', own: 'മലയാളം', words: 'നദി ആകാശം ഭൂമി സൂര്യൻ', title: ['Noto Serif Malayalam', 'Anek Malayalam'], captions: ['Anek Malayalam', 'Manjari', 'Noto Sans Malayalam'] },
  Marathi: { script: 'Devanagari', own: 'मराठी', words: 'नदी आकाश पृथ्वी सूर्य', ...DEVANAGARI },
  Nepali: { script: 'Devanagari', own: 'नेपाली', words: 'नदी आकाश पृथ्वी सूर्य', ...DEVANAGARI },
  Odia: { script: 'Odia', own: 'ଓଡ଼ିଆ', words: 'ନଦୀ ଆକାଶ ପୃଥିବୀ ସୂର୍ଯ୍ୟ', title: ['Noto Serif Oriya', 'Anek Odia'], captions: ['Anek Odia', 'Noto Sans Oriya'] },
  Punjabi: { script: 'Gurmukhi', own: 'ਪੰਜਾਬੀ', words: 'ਨਦੀ ਅਸਮਾਨ ਧਰਤੀ ਸੂਰਜ', title: ['Noto Serif Gurmukhi', 'Tiro Gurmukhi'], captions: ['Mukta Mahee', 'Noto Sans Gurmukhi'] },
  Tamil: { script: 'Tamil', own: 'தமிழ்', words: 'நதி வானம் பூமி சூரியன்', title: ['Noto Serif Tamil', 'Tiro Tamil', 'Mukta Malar'], captions: ['Mukta Malar', 'Noto Sans Tamil'] },
  Telugu: { script: 'Telugu', own: 'తెలుగు', words: 'నది ఆకాశం భూమి సూర్యుడు', title: ['Noto Serif Telugu', 'Tiro Telugu', 'Ramabhadra'], captions: ['Hind Guntur', 'Anek Telugu', 'Noto Sans Telugu'] },
};
/**
 * How big a language is set beside Hindi at the same size, and how much goes
 * on a line: Tamil and Malayalam words are long, Telugu, Kannada and Odia
 * letters reach further up and down.
 */
export interface LanguageFit {
  title: number;
  captions: number;
  /** Line height against the letter height. */
  line: number;
  /** Its share of the words a line. */
  words: number;
  /** Room added between words in its title face, in em. */
  gap?: number;
}
const DEVANAGARI_FIT: LanguageFit = { title: 1, captions: 1, line: 1.3, words: 1 };
const BENGALI_FIT: LanguageFit = { title: 0.92, captions: 1, line: 1.35, words: 1 };
export const LANGUAGE_FIT: Record<string, LanguageFit> = {
  Assamese: BENGALI_FIT,
  Bengali: BENGALI_FIT,
  Gujarati: { title: 1.12, captions: 1, line: 1.25, words: 1 },
  Hindi: DEVANAGARI_FIT,
  Kannada: { title: 0.86, captions: 1, line: 1.5, words: 0.75, gap: 0.12 },
  Malayalam: { title: 0.76, captions: 0.9, line: 1.45, words: 0.5 },
  Marathi: DEVANAGARI_FIT,
  Nepali: DEVANAGARI_FIT,
  Odia: { title: 0.92, captions: 1, line: 1.45, words: 1, gap: -0.1 },
  Punjabi: { title: 0.92, captions: 1, line: 1.35, words: 1 },
  Tamil: { title: 0.8, captions: 0.88, line: 1.4, words: 0.75 },
  Telugu: { title: 0.86, captions: 1, line: 1.5, words: 0.75 },
};

/** The system's own Indian face: it draws them all, on every Windows computer. */
const LAST = 'Nirmala UI';

/** A language as the list names it, however it was written; null when it is not there. */
export const fontLanguage = (name: unknown): string | null => {
  const want = typeof name === 'string' ? name.trim().toLowerCase() : '';
  return Object.keys(FONT_LANGUAGES).find((l) => l.toLowerCase() === want) ?? null;
};
/** The language words are set as: the project's, unless they are in another one's letters (a Hindi title on a Bengali dub). */
export const languageOfWords = (script: string | null, language: string | null): string | null => {
  if (!script || (language && FONT_LANGUAGES[language].script === script)) return language;
  // Hindi and Bengali stand for the scripts they share.
  return ['Hindi', 'Bengali', ...Object.keys(FONT_LANGUAGES)].find((l) => FONT_LANGUAGES[l].script === script) ?? language;
};

/** The font for a language: the one picked, else the best that `draws` it here. `missing` is a picked one this computer cannot use. */
export const fontFor = (fonts: LanguageFonts, use: FontUse, language: string, draws: (font: string, language: string) => boolean): { font: string; missing?: string } => {
  const picked = fonts[use][language];
  if (picked && draws(picked, language)) return { font: picked };
  const font = FONT_LANGUAGES[language][use].find((f) => draws(f, language)) ?? LAST;
  return picked ? { font, missing: picked } : { font };
};

/** Made safe: only languages of the list, only names. Undefined when the format has none. */
export const cleanLanguageFonts = (raw: unknown): LanguageFonts | undefined => {
  if (!raw || typeof raw !== 'object') return undefined;
  const of = (use: FontUse) => {
    const out: Record<string, string> = {};
    for (const [name, font] of Object.entries((raw as Record<string, unknown>)[use] ?? {})) {
      const language = fontLanguage(name);
      if (language && typeof font === 'string' && font.trim()) out[language] = font.trim().replace(/["\\;{}]/g, '').slice(0, 80);
    }
    return out;
  };
  return { title: of('title'), captions: of('captions') };
};
/** What was said about fonts, over what there is: {"Hindi": "Vesper Libre"}, {"Hindi": {"title": …, "captions": …}}, or null for the best again. */
export const saidFonts = (raw: unknown, on: LanguageFonts | undefined): LanguageFonts => {
  const next: LanguageFonts = { title: { ...on?.title }, captions: { ...on?.captions } };
  if (!raw || typeof raw !== 'object') return next;
  for (const [name, said] of Object.entries(raw)) {
    const language = fontLanguage(name);
    if (!language) continue;
    for (const use of ['title', 'captions'] as const) {
      const font = said && typeof said === 'object' ? (said as Record<string, unknown>)[use] : said;
      if (font === null) delete next[use][language];
      else if (typeof font === 'string') next[use][language] = font;
    }
  }
  return next;
};
/** The picked ones in a line. */
export const languageFontsText = (fonts: LanguageFonts): string => {
  const named = Object.keys(FONT_LANGUAGES).flatMap((l) => {
    const [t, c] = [fonts.title[l], fonts.captions[l]];
    return t || c ? [`${l} ${t === c || !c ? t : !t ? c : `${t} and ${c}`}`] : [];
  });
  return named.length ? `${named.join(', ')}; the best for the rest` : 'The best for each language';
};
