/*
 * What an AI app needs to lay a reel without looking at every frame (MCP
 * tools dhvani_app_shots and dhvani_app_reactions): where a picture is two
 * pictures, one over the other, and where a caption then goes; and where the
 * original has laughter or applause between its words. Sums only; the frames
 * and the sound are read in services/reelLook.ts.
 */

import type { Span } from './roomListen.ts';
import { ORIGINAL_CLIP_PREFIX, partEnd, type SyncEditPart, type SyncEdits } from './syncEditModel.ts';
import type { FaceBox } from './textPlace.ts';

/** A drawn frame: four bytes a pixel, as a canvas gives it. */
export interface Pixels {
  data: Uint8ClampedArray | Uint8Array;
  width: number;
  height: number;
}

/** How different two pixels are to count as two pictures meeting (the strongest colour, of 255). */
const STEP = 9;
/** How much of the width must change there, in every frame of the shot. */
const ACROSS = 0.72;

/** For each row, how much of the width changes sharply between the row above it and the one below. */
const changesAcross = ({ data, width, height }: Pixels): Float32Array => {
  const out = new Float32Array(height);
  for (let y = 1; y < height - 1; y++) {
    let n = 0;
    for (let x = 0; x < width; x++) {
      const a = ((y - 1) * width + x) * 4;
      const b = ((y + 1) * width + x) * 4;
      if (Math.max(Math.abs(data[a] - data[b]), Math.abs(data[a + 1] - data[b + 1]), Math.abs(data[a + 2] - data[b + 2])) > STEP) n++;
    }
    out[y] = n / width;
  }
  return out;
};

/**
 * Where two pictures meet, one over the other, as a share of the height: a
 * line right across that stands at the same height in every frame of the
 * shot, with a face above it and one below. Null for one picture.
 */
export const seamOf = (frames: Pixels[], faces: FaceBox[][]): number | null => {
  if (!frames.length) return null;
  const rows = frames.map(changesAcross);
  const { height } = frames[0];
  const all = faces.flat();
  let best: { y: number; n: number } | null = null;
  for (let y = Math.round(height * 0.25); y <= height * 0.75; y++) {
    const n = Math.min(...rows.map((r) => r[y] ?? 0));
    if (n >= ACROSS && (!best || n > best.n)) best = { y, n };
  }
  if (!best) return null;
  const at = best.y / height;
  const middle = (f: FaceBox) => f.y + f.h / 2;
  return all.some((f) => middle(f) < at && f.y + f.h < at + 0.04) && all.some((f) => middle(f) > at && f.y > at - 0.04) ? Math.round(at * 1000) / 1000 : null;
};

/** A caption look that sits on the upper picture, just over the seam; null where the picture has no room for it. */
export const overSeam = (seam: number, size = 3.4): { place: 'top'; margin: number } | null => {
  // One line of letters, the line's own space, and a little air over the seam.
  const margin = Math.round(seam * 100 - size * 1.5 - 4.6);
  return margin >= 5 ? { place: 'top', margin: Math.min(40, margin) } : null;
};

/** A beard, a hand or a fold of cloth is taken for a face at up to about 0.72; a real one scores more (measured on a reel of two people). */
const SURE = 0.74;
/** One smaller than the largest face by a quarter is a hand more often than a person, so it has to be clearer. */
const SMALL = 0.75;
const SURE_SMALL = 0.85;

/** The faces of a frame that are faces: the clear ones, and the surest in any case. */
export const sureFaces = (faces: FaceBox[]): FaceBox[] => {
  const best = faces.reduce<FaceBox | null>((a, f) => (!a || f.score > a.score ? f : a), null);
  const clear = faces.filter((f) => f.score >= SURE);
  const largest = Math.max(0, ...clear.map((f) => f.h));
  const kept = clear.filter((f) => f.h >= largest * SMALL || f.score >= SURE_SMALL);
  return kept.length || !best ? kept : [best];
};

/** How many people a shot shows: the most faces in one of its frames. */
export const peopleIn = (faces: FaceBox[][]): number => Math.max(0, ...faces.map((list) => sureFaces(list).length));

/* ---------- laughter and applause ---------- */

/** One level every so many seconds. */
export const HOP = 0.02;
/** A word rings on, and its time is never quite right: this much either side of it is not listened to. */
const AWAY = 0.1;
const LEAST = 0.5;
const JOIN = 0.35;

export interface Reaction {
  start: number;
  end: number;
  /** Its loudness against the speech, in dB. */
  db: number;
}

const middleOf = (list: number[]) => (list.length ? [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] : null);

/**
 * The stretches where nobody speaks and the original is far from quiet:
 * laughter, applause, a cheer. `levels` are dB, one each HOP. `steady`: most
 * of what lies between the words is as loud, so there is music or a noisy
 * place under it and nothing can be told apart.
 */
export const reactionsIn = (levels: Float32Array, spoken: Span[]): { found: Reaction[]; steady: boolean } => {
  const talk = new Uint8Array(levels.length);
  for (const { start, end } of spoken) talk.fill(1, Math.max(0, Math.floor((start - AWAY) / HOP)), Math.min(levels.length, Math.ceil((end + AWAY) / HOP)));
  const said: number[] = [];
  const between: number[] = [];
  levels.forEach((v, i) => (talk[i] ? said : between).push(v));
  const speech = middleOf(said);
  if (speech === null || !between.length) return { found: [], steady: false };
  const floor = [...levels].sort((a, b) => a - b)[Math.floor(levels.length * 0.05)];
  const limit = Math.max(floor + 9, speech - 24);
  // A tenth of a second together, so one click is no laughter and one dip does not end it.
  const loud = (i: number) => {
    let sum = 0;
    let n = 0;
    for (let k = Math.max(0, i - 2); k <= Math.min(levels.length - 1, i + 2); k++) if (!talk[k]) { sum += levels[k]; n++; }
    return n > 0 && sum / n > limit;
  };
  const runs: [number, number][] = [];
  for (let i = 0; i < levels.length; i++) {
    if (talk[i] || !loud(i)) continue;
    const last = runs[runs.length - 1];
    const gap = last ? i - last[1] : Infinity;
    if (last && gap * HOP <= JOIN && !talk.subarray(last[1], i).includes(1)) last[1] = i + 1;
    else runs.push([i, i + 1]);
  }
  const found = runs
    .filter(([a, b]) => (b - a) * HOP >= LEAST)
    .map(([a, b]) => {
      let sum = 0;
      for (let i = a; i < b; i++) sum += levels[i];
      return { start: Math.round(a * HOP * 100) / 100, end: Math.round(b * HOP * 100) / 100, db: Math.round((sum / (b - a) - speech) * 10) / 10 };
    });
  const lasts = found.reduce((sum, f) => sum + f.end - f.start, 0);
  return { found, steady: between.length * HOP > 3 && lasts > between.length * HOP * 0.85 };
};

/** Clips of the original laid here carry this in their key, so that they can be found and taken off again. */
const MARK = `${ORIGINAL_CLIP_PREFIX}react-`;
export const isReactionClip = (key: string) => key.startsWith(MARK);

/** The reactions laid on the timeline, in order. */
export const reactionClips = (edits: SyncEdits) =>
  Object.entries(edits)
    .filter(([key]) => isReactionClip(key))
    .flatMap(([, edit]) => edit.parts.map((p) => ({ start: Math.round(p.start * 100) / 100, end: Math.round(partEnd(p) * 100) / 100, gainDb: p.gainDb })))
    .sort((a, b) => a.start - b.start);

/** `edits` without the reactions laid before, and with these: each a clip of the original where it was, fading in and out. */
export const withReactions = (edits: SyncEdits, list: { at: number; from: number; to: number }[], gainDb = 0, id = Date.now().toString(36)): SyncEdits => {
  const kept = Object.fromEntries(Object.entries(edits).filter(([key]) => !isReactionClip(key)));
  list.forEach(({ at, from, to }, n) => {
    const key = `${MARK}${id}${n}`;
    const length = to - from;
    const part: SyncEditPart = { id: `${key}#1`, start: at, from, to, rate: 1, gainDb, fadeIn: Math.min(0.15, length / 4), fadeOut: Math.min(0.3, length / 3), muted: false };
    kept[key] = { parts: [part], locked: true };
  });
  return kept;
};
