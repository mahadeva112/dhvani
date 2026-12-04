import { useSyncExternalStore } from 'react';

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

let current: ThemeMode = read();

export const themeMode = (): ThemeMode => current;
export const isLightTheme = () => current === 'light';

export const setThemeMode = (mode: ThemeMode) => {
  if (mode === current) return;
  current = mode;
  const html = document.documentElement;
  // html keeps .dark in both: the few dark: classes left from the old two-theme days name the
  // colours the app uses, and light-theme.css turns those colours over itself.
  html.classList.toggle('light', mode === 'light');
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', mode === 'light' ? '#ffffff' : '#111214');
  try {
    localStorage.setItem(KEY, mode);
  } catch {
    /* kept for this run only */
  }
  listeners.forEach((fn) => fn());
};

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

/** The theme now; a component using it draws again when the theme changes. */
export const useThemeMode = () => useSyncExternalStore(subscribe, themeMode, () => 'dark' as ThemeMode);
