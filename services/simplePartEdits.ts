import { MIN_PART_SECONDS, partEnd, partLength, type SyncEditPart } from './syncEditModel.ts';
import { SPLIT_MARK } from './simpleLineParts.ts';

/**
 * Simple Mode's timeline edits on a dub line's parts, the way Edit timing
 * (Pro) and DaVinci Resolve do them: trim an edge, slip the audio inside,
 * roll a cut, fade either end, copy. Each takes parts and gives new ones;
 * nothing is voiced again and words are never changed. `seconds` is how long
 * the part's audio is (its line's take, or a copy's own samples), so no edit
 * reaches past it.
 */

const EPS = 1e-6;

/** Two parts meet at a cut: the left one ends where the right one starts. */
export const touching = (left: SyncEditPart, right: SyncEditPart) => Math.abs(partEnd(left) - right.start) < 0.002;

/**
 * A line's parts as Simple's timeline shows them: its own parts grouped into
 * clips (a cut made with S starts a new clip; chunks Chunk sync placed stay
 * one clip), then each copy as a clip of its own. Each clip in time order.
 */
export const partClips = (parts: SyncEditPart[]): SyncEditPart[][] => {
  const own = parts.filter((part) => !part.copy).sort((a, b) => a.start - b.start);
  const out: SyncEditPart[][] = [];
  for (const part of own) {
    if (out.length === 0 || part.id.includes(SPLIT_MARK)) out.push([part]);
    else out[out.length - 1].push(part);
  }
  for (const part of parts) if (part.copy) out.push([part]);
  return out.sort((a, b) => a[0].start - b[0].start);
};

/** `part` with its start moved to timeline second `t` (its end stays): the words before it are not heard. Held to its audio and MIN_PART_SECONDS. */
export const trimStartTo = (part: SyncEditPart, t: number): SyncEditPart => {
  const from = Math.min(part.to - MIN_PART_SECONDS * part.rate, Math.max(0, part.from + (t - part.start) * part.rate));
  return { ...part, from, start: part.start + (from - part.from) / part.rate, fadeIn: Math.min(part.fadeIn, (part.to - from) / part.rate) };
};

/** `part` with its end moved to timeline second `t` (its start stays). */
export const trimEndTo = (part: SyncEditPart, t: number, seconds: number): SyncEditPart => {
  const to = Math.max(part.from + MIN_PART_SECONDS * part.rate, Math.min(seconds, part.from + (t - part.start) * part.rate));
  return { ...part, to, fadeOut: Math.min(part.fadeOut, (to - part.from) / part.rate) };
};

/**
 * `part` slipped by `delta` timeline seconds: it stays where it is and as
 * long, the audio inside moves (right: earlier words come in). Held so it
 * never plays past either end of its audio.
 */
export const slipBy = (part: SyncEditPart, delta: number, seconds: number): SyncEditPart => {
  const shift = Math.min(part.from, Math.max(part.to - seconds, delta * part.rate));
  return { ...part, from: part.from - shift, to: part.to - shift };
};

/** How far (timeline seconds) `parts` can slip together: each stays inside its audio. */
export const slipRoom = (parts: { part: SyncEditPart; seconds: number }[]) => ({
  min: Math.max(...parts.map(({ part, seconds }) => (part.to - seconds) / part.rate)),
  max: Math.min(...parts.map(({ part }) => part.from / part.rate)),
});

/**
 * A cut between `left` and `right` (touching) rolled to timeline second `t`:
 * the left part ends and the right one starts there, both following, as far
 * as either's audio allows. Null when they do not touch.
 */
export const rollTo = (
  left: SyncEditPart,
  right: SyncEditPart,
  t: number,
  leftSeconds: number
): { left: SyncEditPart; right: SyncEditPart } | null => {
  if (!touching(left, right)) return null;
  const lo = Math.max(left.start + MIN_PART_SECONDS, right.start - right.from / right.rate);
  const hi = Math.min(left.start + (leftSeconds - left.from) / left.rate, partEnd(right) - MIN_PART_SECONDS);
  if (hi < lo) return null;
  const at = Math.min(hi, Math.max(lo, t));
  return { left: trimEndTo(left, at, leftSeconds), right: trimStartTo(right, at) };
};

/** `part` with a fade at one end, `seconds` long: never longer than what the fade at the other end leaves. */
export const withFade = (part: SyncEditPart, end: 'in' | 'out', seconds: number): SyncEditPart => {
  const room = Math.max(0, partLength(part) - (end === 'in' ? part.fadeOut : part.fadeIn));
  const fade = Math.round(Math.min(room, Math.max(0, seconds)) * 1000) / 1000;
  return end === 'in' ? { ...part, fadeIn: fade } : { ...part, fadeOut: fade };
};

let counter = 0;
/** A new id for a copy of a part of line `key`. */
export const copyId = (key: string) => `${key}#c${Date.now().toString(36)}${(counter++).toString(36)}`;

/** Copies of `parts` (Alt + drag), `delta` seconds later, each with its own id; they play, but the line is measured where its own parts are. */
export const copiesOf = (key: string, parts: SyncEditPart[], delta: number): SyncEditPart[] =>
  parts.map((part) => ({ ...part, id: copyId(key), start: Math.max(0, part.start + delta), copy: true }));

/** `parts` with every part in `ids` moved `delta` seconds (never before 0:00 as a group). */
export const shiftParts = (parts: SyncEditPart[], ids: Set<string>, delta: number): SyncEditPart[] => {
  const first = Math.min(...parts.filter((part) => ids.has(part.id)).map((part) => part.start));
  const d = Math.max(delta, -first);
  return parts.map((part) => (ids.has(part.id) ? { ...part, start: part.start + d } : part));
};

/** Two sets of parts differ in anything heard or placed. */
export const partsChanged = (a: SyncEditPart[], b: SyncEditPart[]) =>
  a.length !== b.length ||
  a.some((part, i) => {
    const other = b[i];
    return (
      !other ||
      part.id !== other.id ||
      Math.abs(part.start - other.start) > EPS ||
      Math.abs(part.from - other.from) > EPS ||
      Math.abs(part.to - other.to) > EPS ||
      Math.abs(part.rate - other.rate) > EPS ||
      Math.abs(part.gainDb - other.gainDb) > EPS ||
      Math.abs(part.fadeIn - other.fadeIn) > EPS ||
      Math.abs(part.fadeOut - other.fadeOut) > EPS ||
      part.muted !== other.muted
    );
  });
