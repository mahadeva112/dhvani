/**
 * Cut effects: a transition on a cut inside the main video (V1), where two
 * shots of one file meet. Clips on V2 and up cross-fade into each other; V1
 * is one picture, so its cuts get an effect centred on the cut instead: the
 * picture whips (smeared sideways), rushes in a zoom blur, flashes warm light,
 * flashes white or dips to black, strongest at the cut and gone by `seconds`
 * either side. The same numbers drive the preview (CSS) and the MP4 (ffmpeg,
 * server/lib/videoExport.js cutFxFilters).
 */

import { cleanJoin, JOIN_SECONDS, type Join } from './joins.ts';

/** `made` is one drawn from both pictures (services/joins.ts), carried whole in `join`. */
export type CutFxKind = 'smooth' | 'whip' | 'zoomBlur' | 'lightLeak' | 'flash' | 'dip' | 'glitch' | 'made';

export interface CutFx {
  id: string;
  /** The cut, on the timeline's clock (seconds). */
  at: number;
  kind: CutFxKind;
  /** How long it takes, all told (half before the cut, half after). */
  seconds: number;
  join?: Join;
}
/** What a cut effect is called. */
export const cutFxName = (fx: Pick<CutFx, 'kind' | 'join'>): string => fx.join?.made.name ?? CUT_FX.find((k) => k.kind === fx.kind)?.label ?? 'Cut';

export const CUT_FX: { kind: CutFxKind; label: string; hint: string }[] = [
  { kind: 'smooth', label: 'Smooth Cut', hint: 'Hides a jump in one shot: the frames between its two sides are made, so the picture glides over' },
  { kind: 'whip', label: 'Whip pan', hint: 'The picture smears sideways through the cut, like a fast camera pan' },
  { kind: 'zoomBlur', label: 'Zoom blur', hint: 'The picture rushes in, big and soft at the cut, then settles sharp' },
  { kind: 'lightLeak', label: 'Light leak', hint: 'A warm burst of light over the cut, like film flashing' },
  { kind: 'flash', label: 'Flash', hint: 'A white flash at the cut' },
  { kind: 'dip', label: 'Dip to black', hint: 'The picture dips to black at the cut and comes back' },
  { kind: 'glitch', label: 'Glitch', hint: 'The colours split sideways with grain and a flicker through the cut' },
];

const KINDS = new Set<CutFxKind>([...CUT_FX.map((k) => k.kind), 'made']);
export const CUT_FX_SECONDS = 0.5;
/** A Smooth Cut is short: 7 frames at 25 a second. */
export const SMOOTH_SECONDS = 0.28;
const secondsOf = (kind: unknown) => (kind === 'smooth' ? SMOOTH_SECONDS : kind === 'made' ? JOIN_SECONDS : CUT_FX_SECONDS);
/** The id of V1's glitch SVG filter in the preview (FramePanel draws it). */
export const GLITCH_V1 = 'v1-glitch';
export const isCutFxKind = (v: unknown): v is CutFxKind => typeof v === 'string' && KINDS.has(v as CutFxKind);

const newId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `fx-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

/** Saved cut effects made safe: known kinds, 0.1–3 s long, in time order, one per cut. */
export const normalizeCutFx = (raw: unknown): CutFx[] => {
  if (!Array.isArray(raw)) return [];
  const out: CutFx[] = [];
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue;
    const x = r as Partial<CutFx>;
    const at = Number(x.at);
    if (!isCutFxKind(x.kind) || !Number.isFinite(at) || at < 0) continue;
    const join = x.kind === 'made' ? cleanJoin(x.join) : undefined;
    if (x.kind === 'made' && !join) continue;
    const seconds = Math.min(3, Math.max(0.1, Number.isFinite(Number(x.seconds)) ? Number(x.seconds) : secondsOf(x.kind)));
    out.push({ id: typeof x.id === 'string' && x.id ? x.id : newId(), at: Math.round(at * 1000) / 1000, kind: x.kind, seconds: Math.round(seconds * 1000) / 1000, ...(join && { join }) });
  }
  out.sort((a, b) => a.at - b.at);
  return out.filter((fx, n) => n === 0 || Math.abs(fx.at - out[n - 1].at) > 0.02);
};

/** A cut effect put on (or changed at) the cut `at`; `null` kind takes it off. */
export const setCutFx = (list: CutFx[], at: number, kind: CutFxKind | null, seconds = secondsOf(kind)): CutFx[] => {
  const rest = list.filter((fx) => Math.abs(fx.at - at) > 0.02);
  if (!kind) return rest;
  const was = list.find((fx) => Math.abs(fx.at - at) <= 0.02);
  return normalizeCutFx([...rest, { id: was?.id ?? newId(), at, kind, seconds: was && !seconds ? was.seconds : seconds }]);
};

/** A transition of both pictures put on the cut `at`, or changed there: its settings, or how long it is. */
export const setCutJoin = (list: CutFx[], at: number, join: Join, seconds?: number): CutFx[] => {
  const was = list.find((fx) => Math.abs(fx.at - at) <= 0.02);
  return normalizeCutFx([...list.filter((fx) => fx !== was), { id: was?.id ?? newId(), at, kind: 'made', join, seconds: seconds ?? (was?.kind === 'made' ? was.seconds : JOIN_SECONDS) }]);
};

/** How strong a cut effect is at `t`: 1 on the cut, falling to 0 at half its length either side. */
export const cutFxPeak = (fx: Pick<CutFx, 'at' | 'seconds'>, t: number) => Math.max(0, 1 - Math.abs(t - fx.at) / Math.max(0.05, fx.seconds / 2));

/** The cut effect playing at `t`, with its strength, or null. */
export const cutFxAt = (list: CutFx[], t: number): { fx: CutFx; peak: number } | null => {
  for (const fx of list) {
    const peak = cutFxPeak(fx, t);
    if (peak > 0) return { fx, peak };
  }
  return null;
};

/**
 * The picture's look at strength `p` (0–1): blur as a share of the frame's
 * width (sideways only for a whip), zoom, warm light, white and black (0–1).
 */
export const cutFxLook = (kind: CutFxKind, p: number) => {
  const q = Math.min(1, Math.max(0, p));
  switch (kind) {
    // Their frames are drawn over the picture (components/SmoothCuts.tsx, VideoEffects.tsx); the picture itself stays as it is.
    case 'smooth':
    case 'made':
      return { blur: 0, sideways: false, zoom: 1, light: 0, white: 0, black: 0 };
    case 'whip':
      return { blur: 0.045 * q, sideways: true, zoom: 1 + 0.04 * q, light: 0, white: 0, black: 0 };
    case 'zoomBlur':
      return { blur: 0.02 * q, sideways: false, zoom: 1 + 0.3 * q * q, light: 0, white: 0, black: 0 };
    case 'lightLeak':
      return { blur: 0, sideways: false, zoom: 1, light: q, white: 0, black: 0 };
    case 'flash':
      return { blur: 0, sideways: false, zoom: 1, light: 0, white: q * q, black: 0 };
    case 'dip':
      return { blur: 0, sideways: false, zoom: 1, light: 0, white: 0, black: q };
    case 'glitch':
      return { blur: 0, sideways: false, zoom: 1, light: 0, white: 0.08 * q, black: 0, glitch: q };
  }
};

/** A glitch cut's colour split at strength `p`, as a share of the frame's width (red one way, blue the other); 0 off its middle two thirds. */
export const glitchCutShift = (p: number) => (p >= 1 / 3 ? 0.014 * p : 0);

/** The preview's CSS for the picture at `t` (on the box holding V1): a filter and a transform, empty away from every cut effect. */
export const cutFxCss = (list: CutFx[], t: number, frameWidth = 1000): { filter: string; transform: string; split?: number } => {
  const on = cutFxAt(list, t);
  if (!on) return { filter: '', transform: '' };
  const m = cutFxLook(on.fx.kind, on.peak);
  // A glitch: the colour split (SVG filter `glitchUrl`, its shift in pixels set by the caller) and a touch of flicker.
  if (on.fx.kind === 'glitch') {
    const split = glitchCutShift(on.peak) * frameWidth;
    return { filter: split > 0.3 ? `url(#${GLITCH_V1}) brightness(${(1 + m.white).toFixed(3)})` : '', transform: '', split };
  }
  const blurPx = m.blur * frameWidth;
  const filter = [
    // CSS blurs all round; a whip's smear is mostly sideways, so a lighter all-round blur stands in for it.
    blurPx > 0.3 ? `blur(${(m.sideways ? blurPx * 0.4 : blurPx).toFixed(2)}px)` : '',
    m.light > 0.01 ? `sepia(${(m.light * 0.6).toFixed(3)}) saturate(${(1 + m.light * 1.2).toFixed(3)}) brightness(${(1 + m.light * 0.8).toFixed(3)})` : '',
    m.white > 0.01 ? `brightness(${(1 + m.white * 4).toFixed(3)})` : '',
    m.black > 0.01 ? `brightness(${Math.max(0, 1 - m.black).toFixed(3)})` : '',
  ]
    .filter(Boolean)
    .join(' ');
  return { filter, transform: m.zoom !== 1 ? `scale(${m.zoom.toFixed(4)})` : '' };
};
