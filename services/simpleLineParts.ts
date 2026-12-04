import { MIN_PART_SECONDS, partEnd, partsOf, type SyncBank, type SyncEditPart, type SyncEdits } from './syncEditModel.ts';

/**
 * Simple Mode's split and join, as ElevenLabs Dubbing Studio does them on a
 * dub clip: S cuts the picked line in two under the red line, each clip then
 * moves on its own; join puts two clips back together, the right one coming
 * back to follow on from the left as voiced. Clips are made of the line's
 * edit parts, the same ones Edit timing cuts and moves, so Pro shows them
 * and the project's Undo takes them back. Chunks Chunk sync placed stay one
 * clip: only a cut made here (a part id with SPLIT_MARK) starts a new one.
 * Copies (Alt + drag in Pro) are never touched.
 */

/** One clip of a line on the timeline: where it plays (seconds), its parts, and whether it can join the clip after it. */
export interface LineClip {
  /** Its first part's id. */
  id: string;
  partIds: string[];
  start: number;
  end: number;
  joinNext: boolean;
}

/** In a part id: the part starts a clip of its own (cut by splitLine). */
export const SPLIT_MARK = '#s';

const EPS = 0.001;

const ownSorted = (parts: SyncEditPart[]) => parts.filter((part) => !part.copy).sort((a, b) => a.start - b.start);

/**
 * Two parts join when the right one carries on from the left in the take
 * (its words come after, none played twice), at the same speed, both
 * playing the line's own take and both in or both out of the dub.
 */
export const canJoin = (left: SyncEditPart, right: SyncEditPart) =>
  !left.copy &&
  !right.copy &&
  !left.audio &&
  !right.audio &&
  left.muted === right.muted &&
  Math.abs(left.rate - right.rate) < EPS &&
  right.from >= left.to - EPS;

const groups = (own: SyncEditPart[]) => {
  const out: SyncEditPart[][] = [];
  for (const part of own) {
    if (out.length === 0 || part.id.includes(SPLIT_MARK)) out.push([part]);
    else out[out.length - 1].push(part);
  }
  return out;
};

const ownGroups = (edits: SyncEdits | null | undefined, key: string, bank: SyncBank) => {
  const line = bank.lines.find((l) => l.key === key);
  if (!line) return null;
  const parts = partsOf(edits, line, bank.sampleRate);
  return { parts, clips: groups(ownSorted(parts)) };
};

/** Line `key`'s own clips in time order. Empty when the line is not in the bank. */
export const lineClips = (edits: SyncEdits | null | undefined, key: string, bank: SyncBank): LineClip[] => {
  const clips = ownGroups(edits, key, bank)?.clips ?? [];
  return clips.map((clip, i) => ({
    id: clip[0].id,
    partIds: clip.map((part) => part.id),
    start: Math.min(...clip.map((part) => part.start)),
    end: Math.max(...clip.map(partEnd)),
    joinNext: i + 1 < clips.length && canJoin(clip[clip.length - 1], clips[i + 1][0]),
  }));
};

let counter = 0;
const newPartId = (key: string) => `${key}${SPLIT_MARK}${Date.now().toString(36)}${(counter++).toString(36)}`;

const withParts = (edits: SyncEdits | null | undefined, key: string, parts: SyncEditPart[]): SyncEdits => ({
  ...edits,
  [key]: { ...edits?.[key], parts, locked: edits?.[key]?.locked ?? false },
});

/**
 * `edits` with line `key` cut in two at timeline second `t`: the part under
 * it becomes two, nothing moves or is heard differently, and what follows
 * the cut is a clip of its own. Null when no part of the line is under `t`
 * with room for a cut (each side at least MIN_PART_SECONDS), or the line is
 * not in the bank.
 */
export const splitLine = (edits: SyncEdits | null | undefined, key: string, t: number, bank: SyncBank): SyncEdits | null => {
  const line = bank.lines.find((l) => l.key === key);
  if (!line) return null;
  const parts = partsOf(edits, line, bank.sampleRate);
  const i = parts.findIndex((part) => !part.copy && t >= part.start + MIN_PART_SECONDS && t <= partEnd(part) - MIN_PART_SECONDS);
  if (i < 0) return null;
  const part = parts[i];
  const at = part.from + (t - part.start) * part.rate;
  const left: SyncEditPart = { ...part, to: at, fadeOut: 0 };
  const right: SyncEditPart = { ...part, id: newPartId(key), start: t, from: at, fadeIn: 0 };
  return withParts(edits, key, [...parts.slice(0, i), left, right, ...parts.slice(i + 1)]);
};

/**
 * `edits` with clip `clipId` of line `key` joined to the clip after it: the
 * right clip comes back to follow on from the left as voiced (the words
 * between them, a pause, back in), and the two parts at the seam become one.
 * Null when there is no clip after it or the two cannot join (canJoin).
 */
export const joinAt = (edits: SyncEdits | null | undefined, key: string, clipId: string, bank: SyncBank): SyncEdits | null => {
  const found = ownGroups(edits, key, bank);
  if (!found) return null;
  const at = found.clips.findIndex((clip) => clip[0].id === clipId);
  const leftClip = found.clips[at];
  const rightClip = found.clips[at + 1];
  if (!leftClip || !rightClip) return null;
  const left = leftClip[leftClip.length - 1];
  const right = rightClip[0];
  if (!canJoin(left, right)) return null;
  const shift = left.start + (right.from - left.from) / left.rate - right.start;
  const joined: SyncEditPart = { ...left, to: right.to, fadeOut: right.fadeOut };
  const moving = new Set(rightClip.map((part) => part.id));
  const parts = found.parts
    .filter((part) => part.id !== right.id)
    .map((part) => (part.id === left.id ? joined : moving.has(part.id) ? { ...part, start: part.start + shift } : part));
  return withParts(edits, key, parts);
};

/** The seam of line `key` nearest timeline second `t` that can be joined: its left clip's id, or null. */
export const nearestJoin = (edits: SyncEdits | null | undefined, key: string, t: number, bank: SyncBank): string | null => {
  const clips = lineClips(edits, key, bank);
  let best: string | null = null;
  let bestDistance = Infinity;
  clips.forEach((clip, i) => {
    if (!clip.joinNext) return;
    const distance = Math.abs((clip.end + clips[i + 1].start) / 2 - t);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = clip.id;
    }
  });
  return best;
};

/**
 * `edits` with clip `clipId` of line `key` moved `delta` seconds, alone:
 * never before 0:00 nor over the clips of its line either side. Null when
 * the clip is not there or would not move.
 */
export const moveClip = (edits: SyncEdits | null | undefined, key: string, clipId: string, delta: number, bank: SyncBank): SyncEdits | null => {
  const line = bank.lines.find((l) => l.key === key);
  if (!line) return null;
  const clips = lineClips(edits, key, bank);
  const i = clips.findIndex((clip) => clip.id === clipId);
  if (i < 0) return null;
  const clip = clips[i];
  const lo = (i > 0 ? clips[i - 1].end : 0) - clip.start;
  const hi = i + 1 < clips.length ? clips[i + 1].start - clip.end : Infinity;
  const shift = Math.min(Math.max(delta, Math.min(0, lo)), Math.max(0, hi));
  if (Math.abs(shift) < EPS) return null;
  const moving = new Set(clip.partIds);
  return withParts(
    edits,
    key,
    partsOf(edits, line, bank.sampleRate).map((part) => (moving.has(part.id) ? { ...part, start: part.start + shift } : part))
  );
};
