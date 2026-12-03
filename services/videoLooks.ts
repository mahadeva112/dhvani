/*
 * Looks: a colour grade over a stretch of the video, on its own Look lane in
 * Video edit. Each look is one 3 × 3 colour matrix, then a straight line per
 * channel (slope, and an intercept in 0..1 of full scale). The preview draws
 * it with an SVG filter (feColorMatrix, then feComponentTransfer, in sRGB) and
 * the MP4 with ffmpeg's colorchannelmixer, then lutrgb: the same sums, so what
 * is seen is what is exported. Strength mixes the look with no change.
 */

export type LookId = 'warm' | 'cool' | 'mono' | 'sepia' | 'vivid' | 'faded' | 'tealOrange' | 'golden' | 'night';

export interface LookDef {
  id: LookId;
  label: string;
  /** Row-major: R' = m[0]·R + m[1]·G + m[2]·B, and so on for G' and B'. */
  matrix: number[];
  slope: [number, number, number];
  intercept: [number, number, number];
}

/** A look on the Look lane: from `start` to `end` (seconds on the dub's clock), at `strength` (0..1). */
export interface VideoLook {
  id: string;
  start: number;
  end: number;
  look: LookId;
  strength: number;
}

/** A look's sums at its strength: what the preview and the MP4 both apply. */
export interface LookMath {
  matrix: number[];
  slope: number[];
  intercept: number[];
}

const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1];

/** CSS's saturate(s) as a matrix. */
const saturate = (s: number) => [
  0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s,
  0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s,
  0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s,
];

export const LOOKS: LookDef[] = [
  { id: 'warm', label: 'Warm', matrix: [1.06, 0.02, 0, 0, 1, 0, 0, -0.02, 0.9], slope: [1, 1, 1], intercept: [0.02, 0.01, -0.01] },
  { id: 'cool', label: 'Cool', matrix: [0.92, 0, 0.02, 0, 1, 0.02, 0.02, 0.04, 1.08], slope: [1, 1, 1], intercept: [-0.01, 0, 0.02] },
  { id: 'tealOrange', label: 'Teal & orange', matrix: [1.1, 0.05, -0.1, -0.05, 1, 0.05, -0.1, 0.1, 1.05], slope: [1.05, 1.05, 1.05], intercept: [-0.02, -0.02, 0] },
  { id: 'golden', label: 'Golden', matrix: [1.1, 0.1, -0.05, 0.05, 1.02, 0, -0.05, 0, 0.8], slope: [1, 1, 1], intercept: [0.02, 0.01, 0] },
  { id: 'vivid', label: 'Vivid', matrix: saturate(1.4), slope: [1.08, 1.08, 1.08], intercept: [-0.04, -0.04, -0.04] },
  { id: 'faded', label: 'Faded', matrix: saturate(0.75), slope: [0.85, 0.85, 0.85], intercept: [0.08, 0.08, 0.08] },
  { id: 'mono', label: 'Mono', matrix: [0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722], slope: [1.05, 1.05, 1.05], intercept: [-0.02, -0.02, -0.02] },
  { id: 'sepia', label: 'Sepia', matrix: [0.393, 0.769, 0.189, 0.349, 0.686, 0.168, 0.272, 0.534, 0.131], slope: [1, 1, 1], intercept: [0, 0, 0] },
  { id: 'night', label: 'Night', matrix: [0.8, 0, 0.05, 0, 0.85, 0.05, 0.05, 0.1, 1.1], slope: [0.9, 0.9, 0.9], intercept: [-0.03, -0.02, 0.02] },
];

const IDS = new Set<string>(LOOKS.map((l) => l.id));
export const lookDef = (id: LookId): LookDef => LOOKS.find((l) => l.id === id) ?? LOOKS[0];

/** How long a new look lasts, seconds. */
export const NEW_LOOK_SECONDS = 5;
/** The shortest a look can be, seconds. */
export const MIN_LOOK_SECONDS = 0.2;

const round = (v: number) => Math.round(v * 10000) / 10000 || 0;

/** The look at its strength: its sums mixed with no change. */
export const lookMath = ({ look, strength }: Pick<VideoLook, 'look' | 'strength'>): LookMath => {
  const def = lookDef(look);
  const s = Math.min(1, Math.max(0, strength));
  return {
    matrix: def.matrix.map((v, n) => round(IDENTITY[n] + s * (v - IDENTITY[n]))),
    slope: def.slope.map((v) => round(1 + s * (v - 1))),
    intercept: def.intercept.map((v) => round(s * v)),
  };
};

/** The look showing at `t`: the last one on the lane that covers it. */
export const lookAt = (looks: VideoLook[], t: number): VideoLook | null => {
  for (let n = looks.length - 1; n >= 0; n--) if (t >= looks[n].start && t < looks[n].end) return looks[n];
  return null;
};

/** A saved list made safe: known looks, real times, strength in range, in time order. */
export const normalizeLooks = (raw: unknown): VideoLook[] => {
  if (!Array.isArray(raw)) return [];
  const out: VideoLook[] = [];
  for (const item of raw) {
    const l = item as Partial<VideoLook> | null;
    if (!l || typeof l.id !== 'string' || !IDS.has(String(l.look))) continue;
    const start = Number(l.start);
    const end = Number(l.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end - start < MIN_LOOK_SECONDS) continue;
    const strength = Number.isFinite(Number(l.strength)) ? Math.min(1, Math.max(0, Number(l.strength))) : 1;
    out.push({ id: l.id, start, end, look: l.look as LookId, strength });
  }
  return out.sort((a, b) => a.start - b.start);
};

let made = 0;
/** A new look at the playhead, NEW_LOOK_SECONDS long, kept inside the video. */
export const newLook = (look: LookId, at: number, total: number): VideoLook => {
  const end = Math.min(total > 0 ? total : at + NEW_LOOK_SECONDS, at + NEW_LOOK_SECONDS);
  const start = Math.max(0, Math.min(at, end - MIN_LOOK_SECONDS));
  made += 1;
  return { id: `look_${Date.now().toString(36)}_${made}`, start, end, look, strength: 1 };
};

/** feColorMatrix's 4 × 5 values for the sums (alpha left alone). */
export const svgMatrixValues = ({ matrix: m }: LookMath) =>
  [m[0], m[1], m[2], 0, 0, m[3], m[4], m[5], 0, 0, m[6], m[7], m[8], 0, 0, 0, 0, 0, 1, 0].join(' ');

/** The looks the MP4 needs, inside the kept stretch [from, to): times as on the dub's clock, with their sums. */
export const looksForExport = (looks: VideoLook[], from: number, to: number) =>
  looks
    .filter((l) => l.end > from && l.start < to && l.strength > 0)
    .map((l) => ({ start: Math.max(l.start, from), end: Math.min(l.end, to), ...lookMath(l) }));
