/*
 * Fonts by kind, for every script. A reference reel's look is named by kind
 * (a plain bold sans, a narrow headline face, a serif, a slanted serif, a
 * hand-written face, a round display face), and each kind has the faces that
 * draw Hindi, Bangla and the rest in that spirit. The first one this computer
 * has is used; a narrow face that is missing is made from the sans, drawn
 * narrower (a word's `wide`).
 */

import { SCRIPT_FONTS, fontInstalled, textScript } from './fontScript.ts';
import { isBundledFont } from './bundledFonts.ts';

export type FontKind = 'sans' | 'condensed' | 'serif' | 'serifItalic' | 'hand' | 'display';
export const FONT_KINDS: { id: FontKind; label: string; hint: string }[] = [
  { id: 'sans', label: 'Bold sans', hint: 'A plain, strong face: most reel words.' },
  { id: 'condensed', label: 'Narrow headline', hint: 'Tall and narrow: the big word of a line.' },
  { id: 'serif', label: 'Serif', hint: 'A book face with feet.' },
  { id: 'serifItalic', label: 'Slanted serif', hint: 'An elegant italic: the word said softly or with feeling.' },
  { id: 'hand', label: 'Hand-written', hint: 'A pen or marker hand.' },
  { id: 'display', label: 'Round display', hint: 'A soft, round, friendly face.' },
];

/** For each kind and script, faces in order of choice; `italic` when the slant comes from the font's italic, `wide` when it must be drawn narrower. */
const FACES: Record<FontKind, Record<string, string[]>> = {
  sans: {
    Latin: ['Montserrat', 'Poppins', 'Inter', 'Segoe UI', 'Arial'],
    Devanagari: ['Poppins', 'Hind', 'Mukta', 'Noto Sans Devanagari', 'Nirmala UI'],
    Bengali: ['Hind Siliguri', 'Noto Sans Bengali', 'Anek Bangla', 'Nirmala UI'],
  },
  condensed: {
    Latin: ['Bebas Neue', 'Oswald', 'Anton', 'Impact', 'Arial Narrow', 'Segoe UI'],
    Devanagari: ['Khand', 'Teko', 'Rajdhani', 'Anek Devanagari Condensed', 'Hind', 'Nirmala UI'],
    Bengali: ['Anek Bangla Condensed', 'Noto Sans Bengali Condensed Black', 'Noto Sans Bengali ExtraCondensed Black', 'Hind Siliguri', 'Nirmala UI'],
  },
  serif: {
    Latin: ['Playfair Display', 'Georgia', 'Times New Roman'],
    Devanagari: ['Eczar', 'Noto Serif Devanagari', 'Martel', 'Tiro Devanagari Hindi', 'Kokila', 'Aparajita'],
    Bengali: ['Noto Serif Bengali', 'Tiro Bangla', 'Noto Serif Bengali Black'],
  },
  serifItalic: {
    Latin: ['Playfair Display', 'Georgia', 'Times New Roman'],
    Devanagari: ['Tiro Devanagari Hindi', 'Kokila', 'Aparajita', 'Utsaah', 'Noto Serif Devanagari'],
    Bengali: ['Tiro Bangla', 'Noto Serif Bengali'],
  },
  hand: {
    Latin: ['Caveat', 'Segoe Print', 'Segoe Script', 'Comic Sans MS'],
    Devanagari: ['Kalam', 'Yatra One', 'Amita', 'Sarpanch', 'Nirmala UI'],
    Bengali: ['Galada', 'Atma', 'Li Alinur Projapoti Unicode', 'Nirmala UI'],
  },
  display: {
    Latin: ['Baloo 2', 'Fredoka', 'Nunito', 'Segoe UI'],
    Devanagari: ['Baloo 2', 'Gotu', 'Yatra One', 'Poppins', 'Nirmala UI'],
    Bengali: ['Baloo Da 2', 'Atma', 'Mina', 'Nirmala UI'],
  },
};

/** How a kind of face is drawn for `text`'s script on this computer: its font, and whether to slant it or draw it narrower. */
export interface KindFace {
  font: string;
  italic?: boolean;
  weight?: number;
  /** Drawn narrower than the face (a narrow face this computer does not have). */
  wide?: number;
}

/** Every face of every kind that draws `text`'s script, for telling which one a reference is set in. */
export const facesFor = (text: string): { kind: FontKind; font: string; italic?: boolean }[] => {
  const script = textScript(text)?.name ?? 'Latin';
  const seen = new Set<string>();
  const out: { kind: FontKind; font: string; italic?: boolean }[] = [];
  for (const { id } of FONT_KINDS)
    for (const font of FACES[id][script] ?? SCRIPT_FONTS[script] ?? []) {
      const key = `${font}|${id === 'serifItalic'}`;
      if (seen.has(key) || !has(font)) continue;
      seen.add(key);
      out.push({ kind: id, font, ...(id === 'serifItalic' ? { italic: true } : {}) });
    }
  // The faces most videos are titled in, beside the kinds' own.
  if (script === 'Latin') for (const [font, kind] of [['Arial Black', 'sans'], ['Verdana', 'sans'], ['Trebuchet MS', 'sans'], ['Roboto', 'sans']] as const) if (!seen.has(`${font}|false`) && has(font)) out.push({ kind, font });
  return out;
};

/** On this computer, or one that comes with Dhvani. */
const has = (font: string) => isBundledFont(font) || fontInstalled(font);

/**
 * The face of `kind` for `text` (its script, by its letters; Latin when it has
 * none of the Indian ones). `installed` says whether this computer has a font
 * (by default, measured in the page). The script's own fallback list follows
 * the kind's, so a face that draws the letters is always found.
 */
export const faceFor = (kind: FontKind, text: string, installed: (font: string) => boolean = has): KindFace => {
  const script = textScript(text)?.name ?? 'Latin';
  const list = FACES[kind][script] ?? [...(SCRIPT_FONTS[script] ?? []), 'Nirmala UI'];
  const font = list.find(installed) ?? list[list.length - 1];
  const weight = kind === 'serifItalic' || kind === 'serif' ? 600 : kind === 'hand' ? 500 : 800;
  const narrowFace = kind === 'condensed' && ['Bebas Neue', 'Oswald', 'Anton', 'Impact', 'Arial Narrow', 'Khand', 'Teko', 'Rajdhani', 'Anek Devanagari Condensed', 'Anek Bangla Condensed'].includes(font) ? true : kind !== 'condensed';
  const condensedName = /condensed/i.test(font);
  return {
    font,
    weight,
    ...(kind === 'serifItalic' ? { italic: true } : {}),
    ...(kind === 'condensed' && !narrowFace && !condensedName ? { wide: 0.8 } : {}),
  };
};
