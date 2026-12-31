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
const timeFilter = (n) => {
  const { near, all } = noiseSums(n).time;
  return `atadenoise=${[0, 1, 2].map((p) => `${p}a=${num(near)}:${p}b=${num(all)}`).join(':')}:s=${n.frames}:a=s`;
};
/** In the picture alone, for one stretch; `enable` is a timeline condition. */
const roundFilters = (n, enable) => {
  const { light, colour } = noiseSums(n);
  const on = enable ? `:${enable}` : '';
  return [
    ...(light ? [`guided=radius=${NOISE_REACH}:eps=${num(light)}:planes=1${on}`] : []),
    ...(colour ? [`guided=radius=${NOISE_REACH}:eps=${num(colour)}:planes=6${on}`] : []),
  ];
};
/** The filters for all of a video with one setting, as the preview's own sums are checked against. */
export const noiseFilters = (n, enable) => [...(n.time ? [timeFilter(n)] : []), ...roundFilters(n, enable)];

/** Stretches of an export request made safe, inside [start, end). */
export const noiseSettings = (raw, start, end) => {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 200).flatMap((r) => {
    const n = cleanNoise(r);
    const [s, e] = [Number(r?.start), Number(r?.end)];
    return n && Number.isFinite(s) && Number.isFinite(e) && e > start && s < end && e > s ? [{ ...n, start: Math.max(s, start), end: Math.min(e, end) }] : [];
  });
};
/** Settings over time kept apart from each other in one MP4; past it they are brought to steps of a fifth. */
const MOST_TIMES = 4;
/** One condition or another, halved again and again: ffmpeg reads a sum of over a hundred in a row as too deep. */
const anyOf = (list) => (list.length < 3 ? list.join('+') : `(${anyOf(list.slice(0, list.length >> 1))})+(${anyOf(list.slice(list.length >> 1))})`);
/**
 * All of them on V1's picture, as one chain; '' with none. In 10 bits while it
 * works (an average has more shades than what it was made of), and back in 8
 * after it, which what follows counts in, unless `deep`.
 *
 * atadenoise has no timeline condition of its own here: turned off half way, it
 * throws away the frames it holds, and the video comes out that much shorter.
 * It runs over a copy of everything instead, once for each setting, and the
 * copy is seen only in its stretches.
 */
export const noiseChain = (list, start, deep = false) => {
  if (list.length === 0) return '';
  const inside = (n) => `between(t,${Math.max(0, n.start - start).toFixed(3)},${(n.end - start).toFixed(3)})`;
  const out = ['format=yuv420p10le|yuv422p10le|yuv444p10le'];
  const sorted = (by) => {
    const times = new Map();
    for (const n of list) if (n.time) times.set(timeFilter(by(n)), [...(times.get(timeFilter(by(n))) ?? []), inside(n)]);
    return times;
  };
  // Each setting holds a few frames of the whole video. With one for every shot, those nearly alike go together.
  let times = sorted((n) => n);
  if (times.size > MOST_TIMES) times = sorted((n) => ({ ...n, time: Math.max(0.2, Math.round(n.time * 5) / 5), frames: 9 }));
  let k = 0;
  for (const [filter, when] of times) {
    k += 1;
    // With all of its opacity on the second picture, `normal` shows that one; switched off, the first.
    out.push(`split=2[nz${k}a][nz${k}b];[nz${k}b]${filter}[nz${k}c];[nz${k}a][nz${k}c]blend=all_mode=normal:all_opacity=0:enable='${anyOf(when)}'`);
  }
  for (const n of list) out.push(...roundFilters(n, `enable='${inside(n)}'`));
  if (!deep) out.push('format=yuv420p|yuv422p|yuv444p');
  return out.join(',');
};
