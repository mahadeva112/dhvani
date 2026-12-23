/**
 * App spacing: how much room the gaps take across the whole app. Words stay
 * the same size; padding, gaps and button heights grow or shrink together,
 * because Tailwind measures them all from one CSS value (--spacing). Compact
 * is the start: more lines, bigger panels, less empty room.
 */

export type AppSpacing = 'roomy' | 'normal' | 'compact';

export const APP_SPACINGS: { id: AppSpacing; label: string; hint: string }[] = [
  { id: 'roomy', label: 'Roomy', hint: 'Gaps a fifth bigger' },
  { id: 'normal', label: 'Normal', hint: 'The gaps as they were' },
  { id: 'compact', label: 'Compact', hint: 'Gaps a fifth smaller: more on one screen' },
];

export const APP_SPACING_DEFAULT: AppSpacing = 'compact';
const KEY = 'dhvani_app_spacing';
const CHANGED_EVENT = 'dhvani:app-spacing';

/** Tailwind's own step is 0.25rem; the others are that a fifth up or down. */
const REM: Record<AppSpacing, number> = { roomy: 0.3, normal: 0.25, compact: 0.2 };

export const spacingRem = (spacing: AppSpacing): number => REM[spacing];

/** A kept value read back; anything unknown is the start value. */
export const parseAppSpacing = (kept: string | null | undefined): AppSpacing =>
  kept === 'roomy' || kept === 'normal' || kept === 'compact' ? kept : APP_SPACING_DEFAULT;

export const loadAppSpacing = (): AppSpacing => {
  try {
    return parseAppSpacing(localStorage.getItem(KEY));
  } catch {
    return APP_SPACING_DEFAULT;
  }
};

/** Puts the spacing on the page; the app's start calls it before the first paint. */
export const applyAppSpacing = (spacing: AppSpacing = loadAppSpacing()) => {
  if (typeof document === 'undefined') return;
  document.documentElement.style.setProperty('--spacing', `${spacingRem(spacing)}rem`);
  // Icons keep to whole pixels at every spacing (index.css, components/icons/iconSize.ts).
  document.documentElement.dataset.spacing = spacing;
};

export const setAppSpacing = (spacing: AppSpacing) => {
  try {
    localStorage.setItem(KEY, spacing);
  } catch {
    // Kept until the app closes.
  }
  applyAppSpacing(spacing);
  window.dispatchEvent(new CustomEvent(CHANGED_EVENT, { detail: spacing }));
};

/** Listens for a new spacing, wherever it was picked. */
export const onAppSpacing = (callback: (spacing: AppSpacing) => void) => {
  const listen = (e: Event) => callback((e as CustomEvent<AppSpacing>).detail);
  window.addEventListener(CHANGED_EVENT, listen);
  return () => window.removeEventListener(CHANGED_EVENT, listen);
};

export const appSpacingLabel = (spacing: AppSpacing) => APP_SPACINGS.find((s) => s.id === spacing)?.label ?? spacing;
