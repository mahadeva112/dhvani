/*
 * Which fonts can draw a caption's own letters. A Hindi or Bengali caption in
 * a font without those letters is drawn in the system's Indian font instead,
 * so picking Arial or Georgia changed nothing on the picture. The font lists
 * use this to put the fonts that do draw them first and to say why the rest
 * look the same.
 */

/** Indian (and a few other) scripts by their Unicode block: the name shown, and the range. */
const SCRIPTS: { name: string; from: number; to: number }[] = [
  { name: 'Devanagari', from: 0x0900, to: 0x097f },
  { name: 'Bengali', from: 0x0980, to: 0x09ff },
  { name: 'Gurmukhi', from: 0x0a00, to: 0x0a7f },
  { name: 'Gujarati', from: 0x0a80, to: 0x0aff },
  { name: 'Odia', from: 0x0b00, to: 0x0b7f },
  { name: 'Tamil', from: 0x0b80, to: 0x0bff },
  { name: 'Telugu', from: 0x0c00, to: 0x0c7f },
  { name: 'Kannada', from: 0x0c80, to: 0x0cff },
  { name: 'Malayalam', from: 0x0d00, to: 0x0d7f },
  { name: 'Sinhala', from: 0x0d80, to: 0x0dff },
  { name: 'Arabic', from: 0x0600, to: 0x06ff },
  { name: 'Thai', from: 0x0e00, to: 0x0e7f },
  { name: 'Cyrillic', from: 0x0400, to: 0x04ff },
  { name: 'Greek', from: 0x0370, to: 0x03ff },
];

export interface TextScript {
  /** The script's English name, e.g. Devanagari. */
  name: string;
  /** Up to 24 of the text's own letters in that script, no spaces: what a font is tried with. */
  sample: string;
}

/** The script most of a text's non-Latin letters are in; null for Latin (or empty) text, which every font draws. */
export const textScript = (text: string | undefined | null): TextScript | null => {
  if (!text) return null;
  const found = new Map<string, { count: number; sample: string[] }>();
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    const script = SCRIPTS.find((s) => cp >= s.from && cp <= s.to);
    if (!script) continue;
    const seen = found.get(script.name) ?? { count: 0, sample: [] };
    seen.count++;
    if (seen.sample.length < 24) seen.sample.push(ch);
    found.set(script.name, seen);
  }
  let best: { name: string; count: number; sample: string[] } | null = null;
  for (const [name, seen] of found) if (!best || seen.count > best.count) best = { name, ...seen };
  return best ? { name: best.name, sample: best.sample.join('') } : null;
};

/**
 * The system fonts that draw a script, by their own names, on Windows and
 * Mac. Offered in the caption font list when this computer has them.
 */
export const SCRIPT_FONTS: Record<string, string[]> = {
  Devanagari: ['Vesper Libre', 'Eczar', 'Khand', 'Teko', 'Nirmala UI', 'Mangal', 'Aparajita', 'Kokila', 'Utsaah', 'Sanskrit Text', 'Kohinoor Devanagari', 'ITF Devanagari', 'Devanagari Sangam MN', 'Devanagari MT', 'Shree Devanagari 714', 'Noto Sans Devanagari', 'Noto Serif Devanagari', 'Poppins', 'Hind', 'Mukta', 'Baloo 2', 'Tiro Devanagari Hindi'],
  Bengali: [
    'Nirmala UI', 'Vrinda', 'Shonar Bangla', 'Kohinoor Bangla', 'Bangla Sangam MN', 'Bangla MN',
    'Noto Sans Bengali', 'Noto Sans Bengali Black', 'Noto Sans Bengali ExtraBold', 'Noto Sans Bengali Condensed Black', 'Noto Sans Bengali ExtraCondensed Black',
    'Noto Serif Bengali', 'Noto Serif Bengali Black', 'Noto Serif Bengali ExtraBold',
    'Hind Siliguri', 'Baloo Da 2', 'Tiro Bangla', 'Anek Bangla', 'Galada', 'Atma', 'Mina',
    'Li Alinur Projapoti Unicode', 'Li Mustafa Sa. Unicode', 'Li Niladri Moitree Unicode', 'Li Niladri Nodia Unicode', 'Li Badhon Dinlipi', 'FN Kothakoli Unicode', 'SolaimanLipi', 'Kalpurush',
  ],
  Gurmukhi: ['Nirmala UI', 'Raavi', 'Gurmukhi Sangam MN', 'Gurmukhi MN', 'Noto Sans Gurmukhi', 'Noto Serif Gurmukhi', 'Tiro Gurmukhi', 'Mukta Mahee'],
  Gujarati: ['Nirmala UI', 'Shruti', 'Kohinoor Gujarati', 'Gujarati Sangam MN', 'Gujarati MT', 'Noto Sans Gujarati', 'Hind Vadodara', 'Rasa', 'Noto Serif Gujarati', 'Mukta Vaani'],
  Odia: ['Nirmala UI', 'Kalinga', 'Oriya Sangam MN', 'Noto Sans Oriya', 'Noto Serif Oriya', 'Anek Odia'],
  Tamil: ['Nirmala UI', 'Latha', 'Vijaya', 'Tamil Sangam MN', 'Tamil MN', 'InaiMathi', 'Noto Sans Tamil', 'Noto Serif Tamil', 'Tiro Tamil', 'Mukta Malar', 'Catamaran'],
  Telugu: ['Nirmala UI', 'Gautami', 'Vani', 'Kohinoor Telugu', 'Telugu Sangam MN', 'Noto Sans Telugu', 'Noto Serif Telugu', 'Tiro Telugu', 'Ramabhadra', 'Anek Telugu', 'Hind Guntur'],
  Kannada: ['Nirmala UI', 'Tunga', 'Kannada Sangam MN', 'Kannada MN', 'Noto Sans Kannada', 'Noto Serif Kannada', 'Tiro Kannada', 'Anek Kannada'],
  Malayalam: ['Nirmala UI', 'Kartika', 'Malayalam Sangam MN', 'Malayalam MN', 'Noto Sans Malayalam', 'Noto Serif Malayalam', 'Anek Malayalam', 'Manjari'],
  Sinhala: ['Nirmala UI', 'Iskoola Pota', 'Sinhala Sangam MN', 'Noto Sans Sinhala'],
  Arabic: ['Segoe UI', 'Arial', 'Tahoma', 'Traditional Arabic', 'Simplified Arabic', 'Urdu Typesetting', 'Geeza Pro', 'Noto Nastaliq Urdu', 'Noto Sans Arabic'],
};

/** The faces a browser draws Indian letters with when the font has none: they draw them, though the test below can't tell. */
const FALLBACK_FACES = /^(nirmala ui|nirmala text|kohinoor .+)$/i;

/** A name no computer has, so measuring with it gives the browser's own fallback. */
const NONE = '"Dhvani No Such Font 7f3"';

let canvas: CanvasRenderingContext2D | null | undefined;
const ctx = () => {
  if (canvas === undefined) canvas = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
  return canvas;
};
const widthIn = (c: CanvasRenderingContext2D, family: string, text: string) => {
  c.font = `700 40px ${family}`;
  return c.measureText(text).width;
};
const quote = (font: string) => `"${font.replace(/"/g, '')}"`;

const installedCache = new Map<string, boolean>();
/** Whether this computer has the font: Latin drawn in it differs from the same in two other fonts. */
export const fontInstalled = (font: string): boolean => {
  const known = installedCache.get(font);
  if (known !== undefined) return known;
  const c = ctx();
  if (!c) return true;
  const has = fontOnComputer(font);
  installedCache.set(font, has);
  return has;
};
/** The same, measured now and not remembered: for before the app's own fonts are added. */
export const fontOnComputer = (font: string): boolean => {
  const c = ctx();
  if (!c) return true;
  const latin = 'mmmmmmmmmmlliWWwwQq@#0123456789';
  return ['monospace', 'serif'].some((generic) => Math.abs(widthIn(c, `${quote(font)}, ${generic}`, latin) - widthIn(c, generic, latin)) > 0.05);
};

const drawsCache = new Map<string, boolean>();
/**
 * Whether `font` draws the script's own letters, not the system's fallback:
 * drawn in it, the letters take another width than drawn in no font at all.
 */
export const fontDrawsScript = (font: string, script: TextScript): boolean => {
  // By script, not by caption: a font draws a script's letters or it doesn't.
  const key = `${script.name}|${font}`;
  const known = drawsCache.get(key);
  if (known !== undefined) return known;
  const c = ctx();
  if (!c) return true;
  let draws = false;
  if (fontInstalled(font)) {
    const own = widthIn(c, `${quote(font)}, ${NONE}`, script.sample);
    const fallback = widthIn(c, NONE, script.sample);
    draws = Math.abs(own - fallback) > 0.05 || FALLBACK_FACES.test(font);
  }
  drawsCache.set(key, draws);
  return draws;
};
