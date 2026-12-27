import { cleanParts, type EditFormat, type FormatParts } from './formats.ts';
import { FONT_LANGUAGES } from './languageFonts.ts';

/*
 * The formats that come with Dhvani (2026-12-26, docs/ready-formats-mock.html):
 * six whole looks, the same on every computer, for all twelve dub languages.
 * Each names no font, so every language gets its best one, and most of those
 * come with the app (bundledFonts.ts). They are in the code, never among the
 * user's own (server/lib/formats.js): one is used as it is, or copied and the
 * copy changed.
 */

/** Light letters straight on the picture. The fine look is said too, so capitals or a glow the captions had before do not stay. */
const ON_PICTURE = { background: 'none', box: false, outline: 0, shadow: 'soft', color: '#ffffff', weight: 'bold', highlight: false, autoWord: 'off', place: 'bottom', offsetX: 0, animIn: 'fade', animOut: 'none', animSeconds: 0.2, motion: '', shade: { textCase: 'as' } } as const;
const EDGE = { outline: 4, outlineColor: '#000000' } as const;
/** Up to two even lines, inside the picture's edges. */
const TITLE_LINES = { lines: '2', maxWidth: 0.88 } as const;
const PLAIN_TITLE = { effect: 'plain', bold: true, title: 'none', animIn: 'fade', animOut: 'fade', loop: 'none', animSeconds: 0.4, outSeconds: 0.4 } as const;
const BEST_FONTS = { title: {}, captions: {} };
/** The book face of each language for the captions too. */
const BOOK_FONTS = { title: {}, captions: Object.fromEntries(Object.entries(FONT_LANGUAGES).map(([l, f]) => [l, f.title[0]])) };
const CORNER_LOGO = { name: 'Logo', data: '', seconds: 2, all: true, transform: { zoom: 0.2, x: 0.36, y: -0.36 } };

const ready = (id: string, name: string, parts: object): EditFormat => ({ id: `ready-${id}`, name, from: 'ready', source: '', at: 0, uses: '', parts: cleanParts(parts) as FormatParts, rules: '' });

export const READY_FORMATS: EditFormat[] = [
  ready('mind', 'Miracle of Mind', {
    captions: { ...ON_PICTURE, size: 3, margin: 19.5 },
    cues: { words: 4, lines: 1 },
    title: {
      look: { ...PLAIN_TITLE, size: 4.6, color: '#111111', shade: { ...TITLE_LINES, weight: 500, shadow: { on: false, blur: 0, distance: 0, angle: 90, color: '#000000', opacity: 0 }, box: { on: true, color: '#ffffff', opacity: 1, round: 0, padX: 0.45, padY: 0.2, cover: 'line', ink: true, border: 0, borderColor: '#ffffff' } } },
      x: 0.5,
      y: 0.66,
      seconds: 3,
    },
    fonts: BEST_FONTS,
    fit: { shapes: { square: { size: 3.8, margin: 12, titleSize: 5.4, titleY: 0.73 }, wide: { size: 4.4, margin: 8, titleSize: 6.4, titleY: 0.74 } } },
    logo: CORNER_LOGO,
    fade: { height: 0.55, strength: 0.95 },
    look: { look: 'mono', strength: 1 },
  }),
  ready('reel', 'Sadhguru Reel', {
    captions: { ...ON_PICTURE, ...EDGE, color: '#ffd43b', size: 4.3, margin: 20 },
    cues: { words: 4, lines: 1 },
    title: { look: { ...PLAIN_TITLE, size: 7, color: '#ffffff', shade: { ...TITLE_LINES, weight: 700, shadow: { on: true, blur: 0.25, distance: 0.05, angle: 90, color: '#000000', opacity: 0.7 } } }, x: 0.5, y: 0.17, seconds: 3 },
    fonts: BEST_FONTS,
    fit: { shapes: { square: { size: 4.8, margin: 11, titleSize: 8 }, wide: { size: 5.4, margin: 8, titleSize: 10, titleY: 0.19 } } },
    logo: { name: 'Logo', data: '', seconds: 2, all: false, transform: { zoom: 0.4, x: 0, y: 0 }, fadeIn: 0.4 },
    look: { look: 'warm', strength: 0.7 },
  }),
  ready('quote', 'Quote', {
    captions: { ...ON_PICTURE, size: 5.6, margin: 23, animSeconds: 0.4, shade: { textCase: 'as', weight: 500, deco: [{ kind: 'line', side: 'above', color: '#f3c969', size: 0.06, gap: 0.45, amount: 0.3, in: 'none' }] } },
    cues: { words: 4, lines: 2 },
    fonts: BOOK_FONTS,
    fit: { shapes: { square: { size: 6, margin: 13 }, wide: { size: 6.6, margin: 11 } } },
    fade: { height: 0.7, strength: 0.9 },
    look: { look: 'warm', strength: 0.7 },
  }),
  ready('key', 'Key word', {
    captions: { ...ON_PICTURE, ...EDGE, autoWord: 'longest', highlightColor: '#ff9d4d', highlightPop: true, size: 4.4, margin: 21 },
    cues: { words: 4, lines: 1 },
    fonts: BEST_FONTS,
    fit: { shapes: { square: { size: 4.9, margin: 11 }, wide: { size: 5.6, margin: 8 } } },
  }),
  ready('clean', 'Clean', {
    captions: { ...ON_PICTURE, size: 3.7, margin: 19.5 },
    cues: { words: 4, lines: 1 },
    fonts: BEST_FONTS,
    fit: { shapes: { square: { size: 4.2, margin: 10 }, wide: { size: 4.8, margin: 7 } } },
  }),
  ready('talk', 'Long talk', {
    captions: { ...ON_PICTURE, ...EDGE, size: 5, margin: 7 },
    cues: { words: 7, lines: 2 },
    fonts: BEST_FONTS,
    fit: { shapes: { tall: { size: 3.6, margin: 19, words: 4 }, square: { size: 4.2, margin: 9, words: 6 } } },
    logo: CORNER_LOGO,
  }),
];
/** Which of them are made for a wide video; the others are shown on a reel. */
export const isWideReady = (id: string) => id === 'ready-talk';
export const isReady = (id: string) => READY_FORMATS.some((f) => f.id === id);

/** What each is for, in a line: two of them read alike when only their parts are listed. */
const ABOUT: Record<string, string> = {
  'ready-mind': 'Black and white picture, the title in a white box, a logo in the corner',
  'ready-reel': 'A big title at the top, yellow captions, a warm picture',
  'ready-quote': 'Large calm letters under a gold line, for one thought',
  'ready-key': 'Bold captions with the word that matters in orange',
  'ready-clean': 'Only clear white captions, nothing else',
  'ready-talk': 'For long wide videos: small captions in two lines, a logo in the corner',
};
export const aboutReady = (id: string) => ABOUT[id] ?? '';
