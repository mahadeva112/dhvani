import type { AppSpacing } from '../../services/appSpacing';

/*
 * How big an icon is, in whole pixels.
 *
 * Tailwind measures `w-3.5` from the app's Spacing, so on Compact it came to
 * 11.2 px: an icon on part of a pixel can never be sharp. Icons take the
 * nearest even whole size instead. index.css gives the same sizes to the box
 * (iconSize.test.ts keeps the two alike); the drawing is then fitted to it.
 */
export const ICON_STEPS = ['2', '2.5', '3', '3.5', '4', '4.5', '5', '6', '7'] as const;
export type IconStep = (typeof ICON_STEPS)[number];

export const ICON_PX: Record<AppSpacing, Record<IconStep, number>> = {
  compact: { '2': 8, '2.5': 8, '3': 10, '3.5': 12, '4': 14, '4.5': 14, '5': 16, '6': 20, '7': 22 },
  normal: { '2': 8, '2.5': 10, '3': 12, '3.5': 14, '4': 16, '4.5': 18, '5': 20, '6': 24, '7': 28 },
  roomy: { '2': 10, '2.5': 12, '3': 14, '3.5': 16, '4': 18, '4.5': 22, '5': 24, '6': 28, '7': 34 },
};

/** The size an icon's own classes ask for: `w-4`, `size-4` or `w-[18px]`. Null when they name none. */
export const sizeFromClass = (className: string | undefined, spacing: AppSpacing): number | null => {
  const m = /(?:^|\s)(?:w|size)-(?:\[(\d+(?:\.\d+)?)px\]|(\d+(?:\.\d+)?))(?=\s|$)/.exec(className ?? '');
  if (!m) return null;
  if (m[1]) return Number(m[1]);
  const known = ICON_PX[spacing][m[2] as IconStep];
  return known ?? Number(m[2]) * { compact: 3.2, normal: 4, roomy: 4.8 }[spacing];
};

/**
 * Bars that give their buttons' icons a size of their own, over `w-3.5` and `w-4` (index.css).
 * Read with `matches`, which needs no layout, so a list of icons costs nothing to mount.
 */
export const BAR_SIZES: { inside: string; px: number }[] = [
  { inside: '.et-panel .et-bar button:not([role^="menuitem"], .et-menu *)', px: 18 },
  { inside: '.ve-pro > header', px: 18 },
  { inside: '.ve-pro .ve-bar button:not([role^="menuitem"])', px: 18 },
  { inside: '.ve-pro .vphead > button', px: 16 },
  { inside: '.ve-pro .vphead > * > button', px: 16 },
];
export const barSizeOf = (el: Element): number | null => BAR_SIZES.find((b) => el.matches(`${b.inside} *`))?.px ?? null;
/** Only these two sizes are changed by a bar. */
export const mayBeInBar = (className: string | undefined) => /(?:^|\s)w-(?:3\.5|4)(?=\s|$)/.test(className ?? '');

/**
 * A line's width in pixels: one pixel on the smallest icons, a pixel and a half from 16 px up.
 * A slanted mark (a tick, an arrowhead) is a little wider when small, or it would look fainter than the rest.
 */
export const lineWidth = (px: number, slanted = false): number =>
  px < 13 ? (slanted ? 1.5 : 1) : px < 15.5 ? (slanted ? 1.5 : 1.25) : px <= 21 ? 1.5 : Math.round((px / 24) * 1.75 * 4) / 4;
