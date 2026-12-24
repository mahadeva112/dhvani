/*
 * V1 rearranged (Mock A, 2026-12-24), as DaVinci Resolve does it: pieces of
 * the video moved, put between others, or taken off with the gap left or
 * closed. `videoRuns` says what V1 plays: stretches of the video's file, each
 * where it is on the timeline. Unset, V1 is the whole file from 0, as it
 * always was. Between runs nothing plays: black, and no original sound.
 *
 * Every other time in the project is the timeline's, so a change of the runs
 * comes with a TimeMap: where each stretch of the old timeline went. What
 * goes along (services/v1Arrange.ts) is moved by it once, when it happens.
 */

/** A stretch of the video's file, `from` to `to` (seconds of the file), playing from `at` on the timeline. */
export interface V1Run {
  at: number;
  from: number;
  to: number;
}
export type V1Runs = V1Run[];

/** Where a stretch of the old timeline went: `by` seconds later, or gone (null). The regions cover all of it, in order. */
export interface Region {
  start: number;
  end: number;
  by: number | null;
}
export type TimeMap = Region[];

const ms = (v: number) => Math.round(v * 1000) / 1000;
/** Shorter than this is no piece at all. */
export const MIN_RUN = 0.04;
const EPS = 1e-3;

export const runEnd = (run: V1Run) => run.at + run.to - run.from;

/** Saved runs made safe: in time order, none over another, inside the file, those that follow on joined. */
export const cleanRuns = (raw: unknown, length: number): V1Runs => {
  if (!Array.isArray(raw)) return [];
  const list = raw
    .map((r) => ({ at: Number(r?.at), from: Number(r?.from), to: Number(r?.to) }))
    .filter((r) => [r.at, r.from, r.to].every(Number.isFinite))
    .map((r) => ({ at: ms(Math.max(0, r.at)), from: ms(Math.max(0, r.from)), to: ms(length > 0 ? Math.min(length, r.to) : r.to) }))
    .filter((r) => r.to - r.from >= MIN_RUN)
    .sort((a, b) => a.at - b.at);
  const out: V1Runs = [];
  for (const run of list) {
    const last = out[out.length - 1];
    if (last && run.at < runEnd(last) - EPS) {
      const late = ms(runEnd(last) - run.at);
      if (run.to - run.from - late < MIN_RUN) continue;
      run.at = ms(run.at + late);
      run.from = ms(run.from + late);
    }
    if (last && Math.abs(runEnd(last) - run.at) <= EPS && Math.abs(last.to - run.from) <= EPS) last.to = run.to;
    else out.push(run);
  }
  return out;
};

/** What V1 plays, for a video `length` seconds long: its runs, or all of it from 0. */
export const runsOf = (runs: V1Runs | null | undefined, length: number): V1Runs => (runs ? cleanRuns(runs, length) : length > 0 ? [{ at: 0, from: 0, to: length }] : []);

/** The runs to save: null while V1 is the whole file from 0. */
export const savedRuns = (runs: V1Runs, length: number): V1Runs | null =>
  runs.length === 1 && runs[0].at <= EPS && runs[0].from <= EPS && runs[0].to >= length - 2 * EPS ? null : runs;

/** Where V1's last run ends on the timeline. */
export const runsEnd = (runs: V1Runs) => runs.reduce((end, run) => Math.max(end, runEnd(run)), 0);

export const runAt = (runs: V1Runs, t: number): V1Run | null => {
  // Binary search: read every frame while playing, with hundreds of runs on a long talk.
  let lo = 0;
  let hi = runs.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const run = runs[mid];
    if (t < run.at - 1e-6) hi = mid - 1;
    else if (t >= runEnd(run) - 1e-6) lo = mid + 1;
    else return run;
  }
  return null;
};
/** The moment of the video's file V1 plays at `t`; null in a gap. Without runs it is `t`. */
export const sourceAt = (runs: V1Runs | null | undefined, t: number): number | null => {
  if (!runs) return t;
  const run = runAt(runs, t);
  return run ? run.from + Math.max(0, t - run.at) : null;
};
/** Where the moment `s` of the video's file plays on the timeline; null when that moment was taken off. */
export const timelineAt = (runs: V1Runs | null | undefined, s: number): number | null => {
  if (!runs) return s;
  const run = runs.find((r) => s >= r.from - 1e-6 && s < r.to - 1e-6) ?? runs.find((r) => Math.abs(s - r.to) < 1e-6);
  return run ? run.at + Math.max(0, s - run.from) : null;
};
/** The next run to start after `t`: what the picture gets ready. */
export const nextRun = (runs: V1Runs, t: number): V1Run | null => runs.find((r) => r.at > t + 1e-6) ?? null;

/** The empty stretches of V1 before its end: they are black in the MP4. */
export const runGaps = (runs: V1Runs): { start: number; end: number }[] => {
  const out: { start: number; end: number }[] = [];
  let at = 0;
  for (const run of runs) {
    if (run.at - at >= MIN_RUN) out.push({ start: ms(at), end: ms(run.at) });
    at = Math.max(at, runEnd(run));
  }
  return out;
};

/* ---------- Maps ---------- */

const region = (start: number, end: number, by: number | null): Region => ({ start: ms(start), end: end === Infinity ? Infinity : ms(end), by: by === null ? null : ms(by) });
/** Regions with nothing in them left out, and side by side ones that went the same way joined. */
const tidyMap = (map: TimeMap): TimeMap => {
  const out: TimeMap = [];
  for (const r of map) {
    if (!(r.end - r.start > 1e-6)) continue;
    const last = out[out.length - 1];
    if (last && last.by === r.by) last.end = r.end;
    else out.push({ ...r });
  }
  return out;
};

/** The region `t` is in; a time on an edge belongs to what starts there. */
export const regionAt = (map: TimeMap, t: number): Region => map.find((r) => t < r.end - 1e-6) ?? map[map.length - 1];
/** Where `t` went; null when it was taken off. */
export const movedTime = (map: TimeMap, t: number): number | null => {
  const { by } = regionAt(map, t);
  return by === null ? null : ms(t + by);
};
/** The region most of `start`–`end` is in. */
export const mostlyIn = (map: TimeMap, start: number, end: number): Region => {
  let best = regionAt(map, start);
  let most = -1;
  for (const r of map) {
    const over = Math.min(end, r.end) - Math.max(start, r.start);
    if (over > most + 1e-9) {
      most = over;
      best = r;
    }
  }
  return best;
};
/** `start`–`end` cut wherever its parts went different ways: each part, before and after. Parts taken off are left out. */
export const cutByMap = (map: TimeMap, start: number, end: number): { start: number; end: number; by: number }[] =>
  map.flatMap((r) => {
    const from = Math.max(start, r.start);
    const to = Math.min(end, r.end);
    return r.by !== null && to - from > 1e-6 ? [{ start: from, end: to, by: r.by }] : [];
  });

/** A stretch taken off, the rest where it was. */
export const liftMap = (a: number, b: number): TimeMap => tidyMap([region(0, a, 0), region(a, b, null), region(b, Infinity, 0)]);
/** A stretch taken off, and everything after it moved up. */
export const rippleMap = (a: number, b: number): TimeMap => tidyMap([region(0, a, 0), region(a, b, null), region(b, Infinity, a - b)]);
/** A stretch moved to `to`, where there is room; everything else stays. */
export const shiftMap = (a: number, b: number, to: number): TimeMap => tidyMap([region(0, a, 0), region(a, b, to - a), region(b, Infinity, 0)]);
/**
 * A stretch put in at `at` (a cut, or V1's end): what lies between makes the
 * room and closes up behind it, so nothing before or after the two is moved.
 */
export const insertMap = (a: number, b: number, at: number): TimeMap => {
  const len = b - a;
  return at <= a
    ? tidyMap([region(0, at, 0), region(at, a, len), region(a, b, at - a), region(b, Infinity, 0)])
    : tidyMap([region(0, a, 0), region(a, b, at - b), region(b, Math.max(at, b), -len), region(Math.max(at, b), Infinity, 0)]);
};

/** The runs after a map: each cut where its parts went different ways. */
export const mapRuns = (runs: V1Runs, map: TimeMap): V1Runs =>
  cleanRuns(
    runs.flatMap((run) => cutByMap(map, run.at, runEnd(run)).map((p) => ({ at: p.start + p.by, from: run.from + p.start - run.at, to: run.from + p.end - run.at }))),
    0
  );

/* ---------- Where a dragged piece lands ---------- */

export interface Drop {
  /** What a drop here does; null when it would change nothing. */
  map: TimeMap | null;
  /** Where the piece's start is after it. */
  start: number;
  /** It goes in between two pieces, at this cut (drawn as a line), rather than into an empty stretch. */
  cut: number | null;
}

/**
 * Where the piece `a`–`b`, dragged so it starts at `x`, goes: into an empty
 * stretch of V1 as it is, or between two of `pieces` when it lies over them.
 */
export const dropPiece = (pieces: { start: number; end: number }[], a: number, b: number, x: number): Drop => {
  const len = b - a;
  const start = ms(Math.max(0, x));
  const others = pieces.filter((p) => Math.abs(p.start - a) > EPS || Math.abs(p.end - b) > EPS).sort((p, q) => p.start - q.start);
  const over = others.some((p) => start < p.end - EPS && start + len > p.start + EPS);
  if (!over) return { map: Math.abs(start - a) < EPS ? null : shiftMap(a, b, start), start, cut: null };
  const mid = start + len / 2;
  const next = others.find((p) => mid < (p.start + p.end) / 2);
  const at = next ? next.start : others[others.length - 1].end;
  // Beside itself already: where it is.
  if (at >= a - EPS && at <= b + EPS) return { map: null, start: a, cut: null };
  return { map: insertMap(a, b, at), start: at <= a ? at : ms(at - len), cut: at };
};

/* ---------- Pieces ---------- */

/** A piece of V1 as the timeline shows it: between two cuts, inside one run. */
export interface V1Piece {
  start: number;
  end: number;
  /** Where in the video's file it starts. */
  from: number;
  /** Left out of the MP4, where it stays on the timeline (Cut out). */
  removed: boolean;
}

/** V1's pieces in order: its runs, cut where the Blade cut them. In and Out cut nothing here. */
export const piecesOf = (runs: V1Runs, trim: { splits?: number[]; removed?: { start: number; end: number }[] } | null | undefined): V1Piece[] =>
  runs.flatMap((run) => {
    const end = runEnd(run);
    const edges = [run.at, ...(trim?.splits ?? []).filter((t) => t > run.at + MIN_RUN / 2 && t < end - MIN_RUN / 2), end];
    return edges.slice(0, -1).map((start, n) => {
      const mid = (start + edges[n + 1]) / 2;
      return { start: ms(start), end: ms(edges[n + 1]), from: ms(run.from + start - run.at), removed: (trim?.removed ?? []).some((r) => mid > r.start && mid < r.end) };
    });
  });
/** The cuts between pieces: the Blade's, and where a piece meets one from another place in the video. */
export const cutsOf = (runs: V1Runs, splits: number[] | undefined): number[] =>
  [...new Set([...(splits ?? []).filter((t) => runs.some((r) => t > r.at + EPS && t < runEnd(r) - EPS)), ...runs.slice(1).filter((r, n) => Math.abs(runEnd(runs[n]) - r.at) <= EPS).map((r) => r.at)])].sort((a, b) => a - b);
