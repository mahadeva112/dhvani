/**
 * Fonts the page is still loading (bundledFonts.ts sets them). Till one is in,
 * the page does not know it, and says it can draw it: with another.
 */
let coming: ReadonlySet<string> = new Set();
export const setFontsComing = (families: Iterable<string>) => {
  coming = new Set(families);
};
export const isFontComing = (family: string) => coming.has(family);
