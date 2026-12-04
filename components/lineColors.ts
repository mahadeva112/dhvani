import { isLightTheme } from './themeMode';

/**
 * A colour per line, so one line can be followed from Review's script
 * through the sync preview to the sync report: line N is the same colour in
 * every lane, list and link. Lines are numbered as Sync groups them (a sync
 * unit's index), and a cue takes the colour of the line it belongs to.
 *
 * Four colours, cool and warm in turn (sky, rose, lavender, sand), so lines
 * side by side always differ and a colour comes back only four lines on. They
 * leave out green, amber and red, which say how a line fits or landed.
 */
export const LINE_HUES = ['#7dd3fc', '#f9a8d4', '#c4b5fd', '#e9d5a8'];

/** The same four, deep enough to read as words on Light's white page. */
export const LINE_HUES_LIGHT = ['#0284c7', '#db2777', '#7c3aed', '#b45309'];

/** The four line colours for the theme on screen. */
export const lineHues = () => (isLightTheme() ? LINE_HUES_LIGHT : LINE_HUES);

export const hueOf = (index: number) => {
  const hues = lineHues();
  return hues[((index % hues.length) + hues.length) % hues.length];
};

export const withAlpha = (hex: string, alpha: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
};

/** Each cue's line number, from lines that list their cues; a cue in no line is missing from the map. */
export const lineIndexByCue = (lines: { index: number; cueIds: (string | number)[] }[] | null | undefined) => {
  const map = new Map<string, number>();
  for (const line of lines ?? []) for (const id of line.cueIds) map.set(String(id), line.index);
  return map;
};

/** `hex` darkened to `k` of its brightness, for a solid clip body under a pale waveform. */
export const shadeOf = (hex: string, k: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${Math.round((n >> 16) * k)}, ${Math.round(((n >> 8) & 255) * k)}, ${Math.round((n & 255) * k)})`;
};

/** `hex` mixed toward white by `mix` (0 to 1). */
export const tintOf = (hex: string, mix: number, alpha = 1) => {
  const n = parseInt(hex.slice(1), 16);
  const up = (v: number) => Math.round(v + (255 - v) * mix);
  return `rgba(${up(n >> 16)}, ${up((n >> 8) & 255)}, ${up(n & 255)}, ${alpha})`;
};
