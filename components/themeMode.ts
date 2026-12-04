import { useEffect, useSyncExternalStore } from 'react';

/**
 * Dark (Graphite) or Light (ElevenLabs-like white). The colours themselves are
 * CSS: light-theme.css swaps Tailwind's colour variables under html.light. This
 * keeps the choice (in localStorage, read before paint by public/theme-boot.js)
 * and tells the few canvases that pick colours in code to draw again.
 */
export type ThemeMode = 'dark' | 'light';

const KEY = 'dhvani-theme';
const listeners = new Set<() => void>();

const read = (): ThemeMode => (typeof document !== 'undefined' && document.documentElement.classList.contains('light') ? 'light' : 'dark');

/** The theme picked in Appearance, which is saved. */
let chosen: ThemeMode = read();
/**
 * Pages that are always dark whatever is picked (Video edit, as Resolve and
 * every video editor are): while one is open the app shows Dark, and the
 * pick comes back when it closes. A count, so two holds never undo each other.
 */
let darkHolds = 0;
const shown = (): ThemeMode => (darkHolds > 0 ? 'dark' : chosen);

const apply = () => {
  const mode = shown();
  // html keeps .dark in both: the few dark: classes left from the old two-theme days name the
  // colours the app uses, and light-theme.css turns those colours over itself.
  document.documentElement.classList.toggle('light', mode === 'light');
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', mode === 'light' ? '#ffffff' : '#111214');
  listeners.forEach((fn) => fn());
};

/** The theme on screen now (Dark while a dark page is open). */
export const themeMode = (): ThemeMode => shown();
export const isLightTheme = () => shown() === 'light';
/** The theme picked in Appearance, whatever is on screen. */
export const chosenThemeMode = (): ThemeMode => chosen;

export const setThemeMode = (mode: ThemeMode) => {
  if (mode === chosen) return;
  chosen = mode;
  try {
    localStorage.setItem(KEY, mode);
  } catch {
    /* kept for this run only */
  }
  apply();
};

/** Shows Dark until the returned function is called, whatever theme is picked. */
export const holdDarkTheme = () => {
  darkHolds += 1;
  if (darkHolds === 1) apply();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    darkHolds -= 1;
    if (darkHolds === 0) apply();
  };
};

/** Keeps the app Dark while the calling component is on screen (and `on`). */
export const useDarkTheme = (on = true) => {
  useEffect(() => (on ? holdDarkTheme() : undefined), [on]);
};

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

/** The theme picked in Appearance; a component using it draws again when it changes. */
export const useChosenThemeMode = () => useSyncExternalStore(subscribe, chosenThemeMode, () => 'dark' as ThemeMode);

/** The theme now; a component using it draws again when the theme changes. */
export const useThemeMode = () => useSyncExternalStore(subscribe, themeMode, () => 'dark' as ThemeMode);
