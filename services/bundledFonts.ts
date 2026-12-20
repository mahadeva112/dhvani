/*
 * Fonts that come with Dhvani (public/fonts, SIL Open Font License, see
 * OFL-Khand-Teko.txt there): narrow headline faces that draw Hindi
 * (Devanagari) as well as Latin, for the big word of a reel when this
 * computer has none. Loaded once at start, so the preview, the MP4 and the
 * DaVinci text clips (all drawn in the page) have them.
 */

export const BUNDLED_FONTS: { family: string; file: string; weight: string }[] = [
  { family: 'Khand', file: 'fonts/Khand-Bold.ttf', weight: '700' },
  { family: 'Khand', file: 'fonts/Khand-SemiBold.ttf', weight: '600' },
  { family: 'Teko', file: 'fonts/Teko-Variable.ttf', weight: '300 700' },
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
  loading = Promise.all(
    BUNDLED_FONTS.map(async (f) => {
      try {
        const face = new FontFace(f.family, `url(${base}${f.file})`, { weight: f.weight });
        document.fonts.add(await face.load());
      } catch {
        /* A font that does not load leaves its words in the next face of its kind. */
      }
    })
  ).then(() => undefined);
  return loading;
};
