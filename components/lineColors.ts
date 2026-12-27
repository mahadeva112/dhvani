/**
 * A colour per line, so one line can be followed from Review's script
 * through the sync preview to the sync report: line N is the same colour in
 * every lane, list and link. Lines are numbered as Sync groups them (a sync
 * unit's index), and a cue takes the colour of the line it belongs to.
 *
 * Four colours, cool and warm in turn (blue, rose, teal, apricot), so lines
 * side by side always differ and a colour comes back only four lines on. They
 * are equally light to the eye (OKLCH lightness 0.80; Mock A, 2026-12-27), so no
 * line stands out by itself, and they leave out the green, amber and red that
 * say how a line fits or landed.
 */
export const LINE_HUES = ['#86c5fa', '#f0a3c4', '#65d2d2', '#ecaf79'];

/** A clip of the original laid on the dub: violet, which no line has. */
export const ORIGINAL_HUE = '#c4b5fd';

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

/** `hex` as OKLCH: lightness as the eye sees it (0 to 1), strength of colour, and hue in radians. */
const oklchOf = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255].map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const c = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { light: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, chroma: Math.hypot(a, c), hue: Math.atan2(c, a) };
};

const hexOfOklch = (light: number, chroma: number, hue: number) => {
  const a = chroma * Math.cos(hue);
  const c = chroma * Math.sin(hue);
  const l = (light + 0.3963377774 * a + 0.2158037573 * c) ** 3;
  const m = (light - 0.1055613458 * a - 0.0638541728 * c) ** 3;
  const s = (light - 0.0894841775 * a - 1.291485548 * c) ** 3;
  return `#${[4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s]
    .map((v) => Math.round(255 * Math.min(1, Math.max(0, v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055))).toString(16).padStart(2, '0'))
    .join('')}`;
};

export type ClipColours = { body: string; lit: string; band: string; wave: string };
const clipColours = new Map<string, ClipColours>();

/**
 * A sound clip in Audio edit and Video edit (Mock A, 2026-12-27): a deep body
 * and name band in `hex`, and the wave in the colour itself, so a loud clip
 * reads as its line and not as white. Every colour is brought to the same
 * depth; one darker than the lines' own (the grey of music) stays quieter.
 */
export const clipColoursOf = (hex: string): ClipColours => {
  const known = clipColours.get(hex);
  if (known) return known;
  const { light, chroma, hue } = oklchOf(hex);
  const wave = Math.min(0.8, light);
  const at = (share: number, most: number) => hexOfOklch(wave * share, Math.min(chroma * 0.58, most), hue);
  const made = { body: at(0.42, 0.058), lit: at(0.56, 0.07), band: at(0.34, 0.05), wave: hexOfOklch(wave, Math.min(chroma, 0.12), hue) };
  clipColours.set(hex, made);
  return made;
};

/** A track's quiet colours from afar, where its lines are too narrow for a colour each (services/farView.ts). */
export type TrackTone = { body: string; wave: string };
const toneOf = (chroma: number, hue: number, wave: number, depth: number, deep: number): TrackTone => {
  const h = (hue * Math.PI) / 180;
  return { body: hexOfOklch(depth, deep, h), wave: hexOfOklch(wave, chroma, h) };
};
export const TRACK_TONES: { original: TrackTone; dub: TrackTone } = {
  original: toneOf(0.055, 222, 0.72, 0.285, 0.024),
  dub: toneOf(0.115, 283, 0.77, 0.32, 0.068),
};

/** `a` turned into `b` by `k` (0 to 1), both hex. */
export const mixHex = (a: string, b: string, k: number) => {
  if (k <= 0) return a;
  if (k >= 1) return b;
  const [x, y] = [parseInt(a.slice(1), 16), parseInt(b.slice(1), 16)];
  const at = (shift: number) => Math.round(((x >> shift) & 255) * (1 - k) + ((y >> shift) & 255) * k);
  return `#${((at(16) << 16) | (at(8) << 8) | at(0)).toString(16).padStart(6, '0')}`;
};

/** Every sound clip in DaVinci's green, when that is picked for Clip colours: a mid-tone body under a near-white wave. */
export const DAVINCI_AUDIO = '#4fc07f';

/** A clip's colours as Clip colours has them: DaVinci's green, or deep under a wave in `hex`. */
export const timelineClipOf = (hex: string): ClipColours =>
  hex === DAVINCI_AUDIO ? { body: shadeOf(hex, 0.6), lit: shadeOf(hex, 0.6), band: shadeOf(hex, 0.45), wave: 'rgba(240, 253, 244, 0.9)' } : clipColoursOf(hex);

/** `hex` mixed toward white by `mix` (0 to 1). */
export const tintOf = (hex: string, mix: number, alpha = 1) => {
  const n = parseInt(hex.slice(1), 16);
  const up = (v: number) => Math.round(v + (255 - v) * mix);
  return `rgba(${up(n >> 16)}, ${up((n >> 8) & 255)}, ${up(n & 255)}, ${alpha})`;
};
