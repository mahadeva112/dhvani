// A line's cuts and edges dragged on the timeline (Audio edit, and the sound
// tracks of Video edit). A cut moves with both its sides, over the line's other
// cuts, and at either end of the line it is gone: one part again. An edge goes
// both ways: out, its hidden sound comes back and covers the line's next part;
// in, it goes on past its own part into the next one. Every result is worked out
// from the parts as the drag found them, so dragging back gives everything back.
import { MIN_PART_SECONDS, partEnd, partLength, type SyncEditPart } from './syncEditModel.ts';

const EPS = 1e-6;
/** Two parts closer than this (s), on the timeline and in the line, meet at a cut. */
export const SEAM_SECONDS = 0.001;

/** At a cut, this many px either side are the cut's, never more than a third of a narrow part. */
const CUT_EDGE_PX = 14;
/** How far from the cut (px, either side) its middle goes. */
const CUT_MIDDLE_PX = 5;
/**
 * What a drag does that starts `from` px from a cut, on a part `width` px wide. Its middle moves the cut; its left
 * side trims the end of the part before it, and its right side the start of the one after, as DaVinci Resolve's
 * (user, 2027-01-01: right after a split nothing could be trimmed until a part was moved away). null: too far from it.
 */
export const cutGrip = (from: number, width: number): 'cut' | 'trim' | null =>
  from > Math.min(CUT_EDGE_PX, width / 3) ? null : from <= Math.max(2, Math.min(CUT_MIDDLE_PX, width / 8)) ? 'cut' : 'trim';

/** Parts that play the same samples, as audible as each other: a copy is never taken for the line it came from. */
const alike = (a: SyncEditPart, b: SyncEditPart) => Boolean(a.muted) === Boolean(b.muted) && Boolean(a.copy) === Boolean(b.copy) && a.audio?.bankStart === b.audio?.bankStart;

/** `b` goes on where `a` ends, on the timeline and in the line, at the same speed: a split left them so. */
export const meetAtCut = (a: SyncEditPart, b: SyncEditPart) =>
  a.id !== b.id && a.rate === b.rate && alike(a, b) && Math.abs(partEnd(a) - b.start) < SEAM_SECONDS && Math.abs(a.to - b.from) < SEAM_SECONDS;

/** The parts either side of `part` that a cut joins to it, and theirs, in order. */
export const cutRun = (parts: SyncEditPart[], part: SyncEditPart): SyncEditPart[] => {
  const run = [part];
  for (let next = parts.find((p) => meetAtCut(p, run[0])); next && !run.includes(next); next = parts.find((p) => meetAtCut(p, run[0]))) run.unshift(next);
  for (let next = parts.find((p) => meetAtCut(run[run.length - 1], p)); next && !run.includes(next); next = parts.find((p) => meetAtCut(run[run.length - 1], p))) run.push(next);
  return run;
};

/** Fades no longer than half the part, as a trim leaves them. */
const fadesHeld = (part: SyncEditPart): SyncEditPart => {
  const half = partLength(part) / 2;
  return part.fadeIn <= half && part.fadeOut <= half ? part : { ...part, fadeIn: Math.min(part.fadeIn, half), fadeOut: Math.min(part.fadeOut, half) };
};

export interface CutMove {
  parts: SyncEditPart[];
  /** Where the cut is now, on the timeline. */
  at: number;
  /** It was moved to an end of the line: no cut is left there. */
  gone: boolean;
  /** The parts on either side of it now. */
  left: string | null;
  right: string | null;
}

/**
 * The cut between `leftId` and the part after it, moved to `t`. Both sides
 * follow, so nothing is lost or heard twice. Another cut it passes over is
 * taken in; at the first part's start or the last one's end the cut is gone.
 */
export const moveCut = (parts: SyncEditPart[], leftId: string, t: number): CutMove | null => {
  const own = parts.find((p) => p.id === leftId);
  if (!own) return null;
  const run = cutRun(parts, own);
  const k = run.indexOf(own);
  if (k === run.length - 1) return null;
  const first = run[0];
  const last = run[run.length - 1];
  const lo = first.start;
  const hi = partEnd(last);
  let at = Math.min(hi, Math.max(lo, t));
  // Never a sliver too short to play: near an end, or another cut, it goes all the way.
  const stop = [lo, hi, ...run.slice(1).filter((p) => p !== run[k + 1]).map((p) => p.start)].find((s) => Math.abs(s - at) < MIN_PART_SECONDS);
  if (stop !== undefined) at = stop;
  const inLine = first.from + (at - lo) * first.rate;

  let left = run.slice(0, k + 1).filter((p) => p.start < at - EPS);
  let right = run.slice(k + 1).filter((p) => partEnd(p) > at + EPS);
  if (left.length === 0) {
    // Everything before the cut is taken in: the line keeps its first part's name and fade.
    right = [{ ...run[k + 1], id: first.id, start: lo, from: first.from, fadeIn: first.fadeIn }, ...run.slice(k + 2)];
  } else if (right.length === 0) {
    left = [...run.slice(0, k), { ...own, to: last.to, fadeOut: last.fadeOut }];
  } else {
    left = left.map((p, i) => (i === left.length - 1 ? { ...p, to: inLine } : p));
    right = right.map((p, i) => (i === 0 ? { ...p, start: at, from: inLine } : p));
  }
  const now = [...left, ...right].map(fadesHeld);
  const where = Math.min(...run.map((p) => parts.indexOf(p)));
  const rest = parts.filter((p) => !run.includes(p));
  return {
    parts: [...rest.slice(0, where), ...now, ...rest.slice(where)],
    at,
    gone: left.length === 0 || right.length === 0,
    left: left.length > 0 ? left[left.length - 1].id : null,
    right: right.length > 0 ? right[0].id : null,
  };
};

export type Side = 'start' | 'end';

/** The line's other parts this one's edges may go over: before it and after it, on the timeline and in the line alike. */
export const partsBeside = (parts: SyncEditPart[], part: SyncEditPart) => {
  const same = parts.filter((p) => p.id !== part.id && alike(p, part));
  return {
    before: same.filter((p) => partEnd(p) <= part.start + SEAM_SECONDS && p.to <= part.from + SEAM_SECONDS).sort((a, b) => a.start - b.start),
    after: same.filter((p) => p.start >= partEnd(part) - SEAM_SECONDS && p.from >= part.to - SEAM_SECONDS).sort((a, b) => a.start - b.start),
  };
};

export interface EdgePull {
  parts: SyncEditPart[];
  /** Where the edge is now, on the timeline. */
  at: number;
  /** The part whose edge that is: the one dragged, or the one it went on into; null where it stands in a gap. */
  id: string | null;
}

/**
 * The start or end of the part `id` dragged to `t`. `lo` and `hi` are where
 * other lines are, which it never covers; `seconds` is how much sound the line
 * has. `alone`: only this part changes, and the line's own parts are to be in
 * `lo` and `hi` too.
 */
export const pullEdge = (parts: SyncEditPart[], id: string, side: Side, t: number, room: { lo: number; hi: number; seconds: number }, alone = false): EdgePull | null => {
  const part = parts.find((p) => p.id === id);
  if (!part) return null;
  const { before, after } = alone ? { before: [], after: [] } : partsBeside(parts, part);
  const end = partEnd(part);
  const swap = (by: Map<string, SyncEditPart | null>, at: number, edge: string | null): EdgePull => ({
    parts: parts.flatMap((p) => (by.has(p.id) ? (by.get(p.id) ? [fadesHeld(by.get(p.id)!)] : []) : [p])),
    at,
    id: edge,
  });
  const by = new Map<string, SyncEditPart | null>();

  if (side === 'end') {
    if (t < part.start + MIN_PART_SECONDS && before.length + after.length > 0) {
      // In, past its own start: this part is trimmed away, then the ones before it.
      const at = before.length > 0 ? Math.max(before[0].start + MIN_PART_SECONDS, t) : part.start;
      by.set(id, null);
      let edge: string | null = null;
      for (const p of before) {
        if (p !== before[0] && p.start > at - MIN_PART_SECONDS) by.set(p.id, null);
        else if (partEnd(p) > at + EPS) by.set((edge = p.id), { ...p, to: p.from + (at - p.start) * p.rate });
      }
      return swap(by, at, edge);
    }
    const at = Math.min(Math.max(part.start + MIN_PART_SECONDS, Math.min(room.hi, t)), part.start + (room.seconds - part.from) / part.rate);
    const to = part.from + (at - part.start) * part.rate;
    by.set(id, { ...part, to });
    if (at > end) {
      for (const p of after) {
        if (p.start > at - EPS) continue;
        // What this part has reached: on the timeline, and in the line, so no word is heard twice.
        const from = Math.max(p.from + (at - p.start) * p.rate, to);
        by.set(p.id, p.to - from < MIN_PART_SECONDS * p.rate ? null : { ...p, from, start: p.start + (from - p.from) / p.rate });
      }
    }
    return swap(by, at, id);
  }

  if (t > end - MIN_PART_SECONDS && before.length + after.length > 0) {
    const last = after[after.length - 1];
    const at = last ? Math.min(partEnd(last) - MIN_PART_SECONDS, t) : end;
    by.set(id, null);
    let edge: string | null = null;
    for (const p of after) {
      if (p !== last && partEnd(p) < at + MIN_PART_SECONDS) by.set(p.id, null);
      else if (p.start < at - EPS) by.set((edge = p.id), { ...p, start: at, from: p.from + (at - p.start) * p.rate });
    }
    return swap(by, at, edge);
  }
  const at = Math.max(Math.min(end - MIN_PART_SECONDS, Math.max(room.lo, t)), part.start - part.from / part.rate);
  const from = Math.max(0, part.from + (at - part.start) * part.rate);
  by.set(id, { ...part, start: at, from });
  if (at < part.start) {
    for (const p of before) {
      if (partEnd(p) < at + EPS) continue;
      const to = Math.min(p.from + (at - p.start) * p.rate, from);
      by.set(p.id, to - p.from < MIN_PART_SECONDS * p.rate ? null : { ...p, to });
    }
  }
  return swap(by, at, id);
};
