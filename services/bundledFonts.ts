/*
 * Fonts that come with Dhvani (public/fonts, SIL Open Font License, see
 * the OFL-*.txt there): narrow headline faces, a bold serif, a plain sans and
 * a book face that draw Hindi (Devanagari) as well as Latin, and for each of
 * the twelve dub languages a serif for titles and a plain one for captions
 * (languageFonts.ts), so a ready-made format looks the same on every
 * computer. Loaded once at start, so the preview, the MP4 and the DaVinci
 * text clips (all drawn in the page) have them.
 */

import { setFontsComing } from './comp/fontsComing.ts';
import { fontOnComputer } from './fontScript.ts';

/** `spare`: used only where the computer has no such font of its own, which may have more weights. */
export const BUNDLED_FONTS: { family: string; file: string; weight: string; spare?: boolean }[] = [
  { family: 'Khand', file: 'fonts/Khand-Bold.ttf', weight: '700' },
  { family: 'Khand', file: 'fonts/Khand-SemiBold.ttf', weight: '600' },
  { family: 'Teko', file: 'fonts/Teko-Variable.ttf', weight: '300 700' },
  { family: 'Eczar', file: 'fonts/Eczar-Bold.ttf', weight: '700', spare: true },
  { family: 'Hind', file: 'fonts/Hind-SemiBold.ttf', weight: '600', spare: true },
  { family: 'Hind', file: 'fonts/Hind-Bold.ttf', weight: '700', spare: true },
  { family: 'Tiro Devanagari Hindi', file: 'fonts/TiroDevanagariHindi-Regular.ttf', weight: '400', spare: true },
  { family: 'Vesper Libre', file: 'fonts/VesperLibre-Regular.ttf', weight: '400', spare: true },
  { family: 'Vesper Libre', file: 'fonts/VesperLibre-Bold.ttf', weight: '700', spare: true },
  { family: 'Montserrat', file: 'fonts/Montserrat-Variable.ttf', weight: '100 900', spare: true },
  { family: 'Mukta', file: 'fonts/Mukta-Bold.ttf', weight: '700', spare: true },
  { family: 'Noto Serif Bengali', file: 'fonts/NotoSerifBengali-Medium.ttf', weight: '500', spare: true },
  { family: 'Noto Serif Bengali', file: 'fonts/NotoSerifBengali-Bold.ttf', weight: '700', spare: true },
  { family: 'Hind Siliguri', file: 'fonts/HindSiliguri-Bold.ttf', weight: '700', spare: true },
  { family: 'Rasa', file: 'fonts/Rasa-Variable.ttf', weight: '300 700', spare: true },
  { family: 'Mukta Vaani', file: 'fonts/MuktaVaani-Bold.ttf', weight: '700', spare: true },
  { family: 'Noto Serif Gurmukhi', file: 'fonts/NotoSerifGurmukhi-Variable.ttf', weight: '100 900', spare: true },
  { family: 'Mukta Mahee', file: 'fonts/MuktaMahee-Bold.ttf', weight: '700', spare: true },
  { family: 'Noto Serif Tamil', file: 'fonts/NotoSerifTamil-Medium.ttf', weight: '500', spare: true },
  { family: 'Noto Serif Tamil', file: 'fonts/NotoSerifTamil-Bold.ttf', weight: '700', spare: true },
  { family: 'Mukta Malar', file: 'fonts/MuktaMalar-Bold.ttf', weight: '700', spare: true },
  { family: 'Noto Serif Telugu', file: 'fonts/NotoSerifTelugu-Medium.ttf', weight: '500', spare: true },
  { family: 'Noto Serif Telugu', file: 'fonts/NotoSerifTelugu-Bold.ttf', weight: '700', spare: true },
  { family: 'Hind Guntur', file: 'fonts/HindGuntur-Bold.ttf', weight: '700', spare: true },
  { family: 'Noto Serif Kannada', file: 'fonts/NotoSerifKannada-Medium.ttf', weight: '500', spare: true },
  { family: 'Noto Serif Kannada', file: 'fonts/NotoSerifKannada-Bold.ttf', weight: '700', spare: true },
  { family: 'Anek Kannada', file: 'fonts/AnekKannada-Bold.ttf', weight: '700', spare: true },
  { family: 'Noto Serif Malayalam', file: 'fonts/NotoSerifMalayalam-Variable.ttf', weight: '100 900', spare: true },
  { family: 'Anek Malayalam', file: 'fonts/AnekMalayalam-Bold.ttf', weight: '700', spare: true },
  { family: 'Noto Serif Oriya', file: 'fonts/NotoSerifOriya-Variable.ttf', weight: '100 900', spare: true },
  { family: 'Anek Odia', file: 'fonts/AnekOdia-Bold.ttf', weight: '700', spare: true },
];

const families = new Set(BUNDLED_FONTS.map((f) => f.family));
/** Whether a font comes with Dhvani (it is there on every computer). */
export const isBundledFont = (family: string) => families.has(family);

let loading: Promise<void> | null = null;
/** Loads the bundled fonts into the page (once); resolves when they can draw. */
export const loadBundledFonts = (): Promise<void> => {
  if (loading) return loading;
  if (typeof document === 'undefined' || typeof FontFace === 'undefined') return (loading = Promise.resolve());
  // The app is served from its own root (the backend, the desktop app's engine).
  const base = '/';
  // Asked before any is added: afterwards every one of them is there.
  const wanted = BUNDLED_FONTS.filter((f) => !f.spare || !fontOnComputer(f.family));
  setFontsComing(wanted.map((f) => f.family));
  loading = Promise.all(
    wanted.map(async (f) => {
      try {
        const face = new FontFace(f.family, `url(${base}${f.file})`, { weight: f.weight });
        document.fonts.add(await face.load());
      } catch {
        /* A font that does not load leaves its words in the next face of its kind. */
      }
    })
  ).then(() => setFontsComing([]));
  return loading;
};
