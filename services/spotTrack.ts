/*
 * Following any thing in the picture (a hand, a ball, a car, a sign): the
 * patch of picture under a point is found again frame after frame, a little
 * way round where it was, by how alike the patch looks (its brightness
 * pattern, its own average taken off so a light change doesn't lose it).
 * The patch is renewed a little each frame, so a thing that slowly turns or
 * grows is still found; a frame where nothing is alike enough keeps the last
 * place (it was hidden for a moment). All on this computer.
 */

/** A frame as brightness 0–1, `w` × `h`, row by row. */
export interface Gray {
  w: number;
  h: number;
  px: Float32Array;
}

/** RGBA pixels as brightness. */
export const grayOf = (rgba: Uint8ClampedArray, w: number, h: number): Gray => {
  const px = new Float32Array(w * h);
  for (let i = 0, j = 0; i < px.length; i++, j += 4) px[i] = (0.299 * rgba[j] + 0.587 * rgba[j + 1] + 0.114 * rgba[j + 2]) / 255;
  return { w, h, px };
};

/** The patch (2·half+1 square) round x, y, its own average taken off; null when it runs off the frame. */
export const patchAt = (g: Gray, x: number, y: number, half: number): Float32Array | null => {
  const cx = Math.round(x);
  const cy = Math.round(y);
  if (cx - half < 0 || cy - half < 0 || cx + half >= g.w || cy + half >= g.h) return null;
  const size = 2 * half + 1;
  const out = new Float32Array(size * size);
  let sum = 0;
  for (let dy = -half, k = 0; dy <= half; dy++) for (let dx = -half; dx <= half; dx++, k++) sum += out[k] = g.px[(cy + dy) * g.w + cx + dx];
  const mean = sum / out.length;
  for (let k = 0; k < out.length; k++) out[k] -= mean;
  return out;
};

/** How unlike two patches are: their mean squared difference over the template's own spread (0 the same; about 2 unrelated). */
const unlike = (a: Float32Array, b: Float32Array, spread: number) => {
  let d = 0;
  for (let k = 0; k < a.length; k++) {
    const e = a[k] - b[k];
    d += e * e;
  }
  return d / a.length / Math.max(1e-4, spread);
};

const spreadOf = (p: Float32Array) => {
  let s = 0;
  for (let k = 0; k < p.length; k++) s += p[k] * p[k];
  return s / p.length;
};

/**
 * Where the template is in `g`, looking up to `search` pixels round `from`;
 * the place and how unlike it is there.
 */
export const findPatch = (g: Gray, template: Float32Array, half: number, from: { x: number; y: number }, search: number): { x: number; y: number; unlike: number } => {
  const spread = spreadOf(template);
  let best = { x: from.x, y: from.y, unlike: Infinity };
  const look = (x: number, y: number) => {
    const p = patchAt(g, x, y, half);
    if (!p) return;
    const u = unlike(template, p, spread);
    if (u < best.unlike) best = { x, y, unlike: u };
  };
  // Every place round it (a step of 2 can miss a fine pattern by one pixel and lock onto the wrong one).
  const x0 = Math.round(from.x);
  const y0 = Math.round(from.y);
  for (let dy = -search; dy <= search; dy++) for (let dx = -search; dx <= search; dx++) look(x0 + dx, y0 + dy);
  return best;
};

export interface SpotSample {
  t: number;
  /** Where the thing is, 0–1 across and down; null when it was lost in that frame. */
  x: number | null;
  y: number | null;
}

/**
 * Follows the thing at (x, y) (shares of the frame) through `frames` (each a
 * time and its brightness): its place in each, or null where it was lost.
 * `half` and `search` are in the frames' own pixels.
 */
export const trackSpot = (frames: { t: number; gray: Gray }[], at: { x: number; y: number }, half = 10, search = 22, lostAt = 0.9): SpotSample[] => {
  if (!frames.length) return [];
  const first = frames[0].gray;
  let place = { x: at.x * first.w, y: at.y * first.h };
  let template = patchAt(first, place.x, place.y, half);
  const out: SpotSample[] = [];
  for (const { t, gray } of frames) {
    if (!template) {
      out.push({ t, x: null, y: null });
      continue;
    }
    const found = findPatch(gray, template, half, place, search);
    if (found.unlike > lostAt) {
      out.push({ t, x: null, y: null });
      continue;
    }
    place = { x: found.x, y: found.y };
    out.push({ t, x: place.x / gray.w, y: place.y / gray.h });
    // Renewed a little: a thing that turns or grows slowly is still itself.
    const now = patchAt(gray, place.x, place.y, half);
    if (now) for (let k = 0; k < template.length; k++) template[k] = template[k] * 0.85 + now[k] * 0.15;
  }
  return out;
};

/**
 * Keyframes that keep something placed at `base` where it sits from the
 * thing: each found place's move from the first, added to `base`; lost
 * frames skipped; times from `start`. Null when it was never found.
 */
export const spotKeys = (samples: SpotSample[], start: number, base: { x: number; y: number }): { x: { t: number; v: number; e?: 'inOut' }[]; y: { t: number; v: number; e?: 'inOut' }[] } | null => {
  const found = samples.filter((s): s is { t: number; x: number; y: number } => s.x !== null && s.y !== null);
  if (found.length < 2) return null;
  const x0 = found[0].x;
  const y0 = found[0].y;
  const r = (v: number) => Math.round(v * 1e4) / 1e4;
  return {
    x: found.map((s) => ({ t: r(s.t - start), v: r(base.x + s.x - x0) })),
    y: found.map((s) => ({ t: r(s.t - start), v: r(base.y + s.y - y0) })),
  };
};
