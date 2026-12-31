/*
 * Noise reduction of a look (2026-12-31): the grain a camera makes in poor
 * light, taken off V1's own picture before any colour is changed. In two ways,
 * as Resolve's: over time, a pixel is averaged with itself in the frames
 * before and after while it stays about the same (ffmpeg's atadenoise); and in
 * the picture, with those round it but not over an edge (ffmpeg's guided),
 * brightness and colour each by its own amount.
 *
 * The sums are here once: the preview runs the same ones on the graphics card
 * (services/noiseGl.ts).
 */

const fin = (v) => typeof v === 'number' && Number.isFinite(v);
const part = (v) => (fin(v) ? Math.round(Math.min(1, Math.max(0, v)) * 100) / 100 : 0);

/** How many frames are put together, the one shown in the middle. */
export const NOISE_FRAMES = [5, 9];

/** Settings made safe; undefined when they do nothing. */
export const cleanNoise = (raw) => {
  if (!raw || typeof raw !== 'object') return undefined;
  const out = { time: part(raw.time), space: part(raw.space), colour: part(raw.colour), frames: raw.frames === 5 ? 5 : 9 };
  return out.time || out.space || out.colour ? out : undefined;
};

/** How far apart (shares of the full scale) a pixel may be from itself in another frame, one frame at a time and all together, and how many frames each side. */
const overTime = (n) => (n.time ? { near: 0.02 + 0.13 * n.time, all: 0.04 + 0.26 * n.time, side: (n.frames - 1) / 2 } : null);
/** What counts as noise and not as an edge, as a spread squared. */
const spread = (v) => (v ? (0.1 * v) ** 2 : 0);
/** How far round a pixel is looked: 2 is five by five. */
export const NOISE_REACH = 2;
export const noiseSums = (n) => ({ time: overTime(n), light: spread(n.space), colour: spread(n.colour) });

const num = (v) => String(Number(v.toFixed(6)));
/** The filters for one stretch; `enable` is a timeline condition. In 10 bits: an average has more shades than what it was made of. */
export const noiseFilters = (n, enable) => {
  const { time, light, colour } = noiseSums(n);
  const on = enable ? `:${enable}` : '';
  const out = [];
  if (time) out.push(`atadenoise=${[0, 1, 2].map((p) => `${p}a=${num(time.near)}:${p}b=${num(time.all)}`).join(':')}:s=${n.frames}:a=s${on}`);
  if (light) out.push(`guided=radius=${NOISE_REACH}:eps=${num(light)}:planes=1${on}`);
  if (colour) out.push(`guided=radius=${NOISE_REACH}:eps=${num(colour)}:planes=6${on}`);
  return out;
};

/** Stretches of an export request made safe, inside [start, end). */
export const noiseSettings = (raw, start, end) => {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 200).flatMap((r) => {
    const n = cleanNoise(r);
    const [s, e] = [Number(r?.start), Number(r?.end)];
    return n && Number.isFinite(s) && Number.isFinite(e) && e > start && s < end && e > s ? [{ ...n, start: Math.max(s, start), end: Math.min(e, end) }] : [];
  });
};
/** All of them on V1's picture, as one chain; '' with none. Back in 8 bits after it, which what follows counts in, unless `deep`. */
export const noiseChain = (list, start, deep = false) =>
  list.length === 0
    ? ''
    : `format=yuv420p10le|yuv422p10le|yuv444p10le,${list.flatMap((n) => noiseFilters(n, `enable='between(t,${Math.max(0, n.start - start).toFixed(3)},${(n.end - start).toFixed(3)})'`)).join(',')}${deep ? '' : ',format=yuv420p|yuv422p|yuv444p'}`;
