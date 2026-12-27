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

export const hueOf = (index: number) => LINE_HUES[((index % LINE_HUES.length) + LINE_HUES.length) % LINE_HUES.length];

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

/**
 * `hex` darkened to `k` of its brightness and drained toward grey by `drain`
 * (0 to 1): the quiet clip colours of DaVinci's timeline, where a speaker's
 * hue still tells clips apart without shouting over the picture.
 */
export const mutedOf = (hex: string, k: number, drain = 0.45) => {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255];
  const grey = 0.3 * r + 0.59 * g + 0.11 * b;
  const mix = (v: number) => Math.round((v + (grey - v) * drain) * k);
  return `rgb(${mix(r)}, ${mix(g)}, ${mix(b)})`;
};

/** `hex` laid over `base` at `k` of its strength, as one solid colour: a clip's quiet body on the dark lanes. */
export const blendOf = (hex: string, base: string, k: number) => {
  const [a, b] = [parseInt(hex.slice(1), 16), parseInt(base.slice(1), 16)];
  const at = (shift: number) => Math.round(((a >> shift) & 255) * k + ((b >> shift) & 255) * (1 - k));
  return `rgb(${at(16)}, ${at(8)}, ${at(0)})`;
};

/** `hex` mixed toward white by `mix` (0 to 1). */
export const tintOf = (hex: string, mix: number, alpha = 1) => {
  const n = parseInt(hex.slice(1), 16);
  const up = (v: number) => Math.round(v + (255 - v) * mix);
  return `rgba(${up(n >> 16)}, ${up((n >> 8) & 255)}, ${up(n & 255)}, ${alpha})`;
};
