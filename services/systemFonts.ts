/*
 * The fonts installed on this computer, by family name, for the font lists.
 * Read once through the browser's Local Font Access (queryLocalFonts); the app
 * draws captions and texts itself (preview and MP4), so any of them works.
 * Where the browser has no such access, the lists keep their own fonts.
 */

type LocalFont = { family: string };
type FontWindow = { queryLocalFonts?: () => Promise<LocalFont[]> };

let families: string[] | null = null;
let pending: Promise<string[]> | null = null;
const listeners = new Set<(list: string[]) => void>();

/** Whether this browser can list the computer's fonts at all. */
export const canListSystemFonts = () => typeof window !== 'undefined' && typeof (window as unknown as FontWindow).queryLocalFonts === 'function';

/** Each family once, A to Z, without the hidden ones (names starting with "." or "@", e.g. vertical CJK faces). */
export const fontFamilies = (fonts: LocalFont[]): string[] =>
  [...new Set(fonts.map((f) => (typeof f?.family === 'string' ? f.family.trim() : '')).filter((f) => f && !/^[.@]/.test(f)))].sort((a, b) =>
    a.localeCompare(b, undefined, { sensitivity: 'base' })
  );

/** The families read so far; null before they are. */
export const systemFontsNow = () => families;

/**
 * Reads the computer's fonts (once). The first call should come from a click
 * or key press: a browser that asks for permission only asks then.
 */
export const loadSystemFonts = (): Promise<string[]> => {
  if (families) return Promise.resolve(families);
  if (pending) return pending;
  if (!canListSystemFonts()) return Promise.resolve([]);
  pending = (window as unknown as FontWindow)
    .queryLocalFonts!()
    .then((fonts) => {
      families = fontFamilies(fonts);
      listeners.forEach((fn) => fn(families!));
      return families;
    })
    .catch((err) => {
      console.warn('Could not list the computer’s fonts:', err);
      return [];
    })
    .finally(() => {
      pending = null;
    });
  return pending;
};

/** Reads them now when permission was already given, without waiting for a click. */
export const loadSystemFontsIfAllowed = async () => {
  if (families || !canListSystemFonts()) return;
  try {
    const state = await navigator.permissions?.query({ name: 'local-fonts' as PermissionName });
    if (state?.state === 'granted') await loadSystemFonts();
  } catch {
    // Unknown permission name here: wait for a click.
  }
};

/** Called with the list once it is read. */
export const onSystemFonts = (fn: (list: string[]) => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
