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
  /** Its own sound trimmed apart from the picture (J and L cuts): it starts this much after the picture does (before, when negative). */
  si?: number;
  /** And ends this much after the picture's end (before, when negative). */
  so?: number;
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

/** A run's or piece's own sound edges, kept only where they are not the picture's, inside the file, and with some sound left. */
const ownSound = (si: number, so: number, from: number, to: number, length = 0): { si?: number; so?: number } => {
  const a = ms(Math.max(-from, si || 0));
  const b = ms(length > 0 ? Math.min(length - to, so || 0) : so || 0);
  if (to + b - (from + a) < MIN_RUN) return {};
  return { ...(Math.abs(a) > EPS && { si: a }), ...(Math.abs(b) > EPS && { so: b }) };
};

/** Saved runs made safe: in time order, none over another, inside the file, those that follow on joined. */
export const cleanRuns = (raw: unknown, length: number): V1Runs => {
  if (!Array.isArray(raw)) return [];
  const list = raw
    .map((r) => ({ at: Number(r?.at), from: Number(r?.from), to: Number(r?.to), si: Number(r?.si ?? 0), so: Number(r?.so ?? 0) }))
    .filter((r) => [r.at, r.from, r.to].every(Number.isFinite))
    .map((r): V1Run => {
      const from = ms(Math.max(0, r.from));
      const to = ms(length > 0 ? Math.min(length, r.to) : r.to);
      return { at: ms(Math.max(0, r.at)), from, to, ...ownSound(r.si, r.so, from, to, length) };
    })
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
      delete run.si;
    }
    // A cut where the sound is cut elsewhere than the picture stays one, though the picture runs on through it.
    if (last && !last.so && !run.si && Math.abs(runEnd(last) - run.at) <= EPS && Math.abs(last.to - run.from) <= EPS) {
      last.to = run.to;
      if (run.so) last.so = run.so;
    }
    else out.push(run);
  }
  return out;
};

/** What V1 plays, for a video `length` seconds long: its runs, or all of it from 0. */
export const runsOf = (runs: V1Runs | null | undefined, length: number): V1Runs => (runs ? cleanRuns(runs, length) : length > 0 ? [{ at: 0, from: 0, to: length }] : []);

/** The runs to save: null while V1 is the whole file from 0. */
export const savedRuns = (runs: V1Runs, length: number): V1Runs | null =>
  runs.length === 1 && runs[0].at <= EPS && runs[0].from <= EPS && runs[0].to >= length - 2 * EPS && !runs[0].si && !runs[0].so ? null : runs;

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
/** Where the stretch `from` to `to` of the video's file plays on the timeline now: each part of it, and how far into the stretch it starts. Empty when all of it was taken off. */
export const placesOf = (runs: V1Runs | null | undefined, from: number, to: number): { start: number; from: number; length: number }[] =>
  (runs ?? [{ at: 0, from: 0, to: Infinity }]).flatMap((run) => {
    const [a, b] = [Math.max(from, run.from), Math.min(to, run.to)];
    return b - a >= MIN_RUN ? [{ start: ms(run.at + a - run.from), from: ms(a - from), length: ms(b - a) }] : [];
  });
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

/* ---------- V1's own sound, cut apart from its picture ---------- */

/** What of the sound a run or piece plays, on the timeline. */
export interface SoundSpan {
  start: number;
  end: number;
}
/**
 * Where each stretch's own sound plays: with its picture, but for the ends
 * trimmed on their own. One track, so none plays over another: a sound that
 * was let run over its neighbour gives way when another piece comes there.
 */
export const soundSpans = (list: { start: number; end: number; from: number; si?: number; so?: number }[]): SoundSpan[] => {
  const out = list.map((p) => ({ start: ms(Math.max(0, p.start + (p.si ?? 0))), end: ms(p.end + (p.so ?? 0)) }));
  for (let i = 0; i + 1 < list.length; i++) {
    const a = out[i];
    const b = out[i + 1];
    if (a.end <= b.start + EPS) continue;
    const at = (list[i].so ?? 0) > 0 ? ((list[i + 1].si ?? 0) < 0 ? list[i + 1].start : b.start) : a.end;
    a.end = Math.max(a.start, at);
    b.start = Math.min(b.end, at);
  }
  return out;
};
/** What the original's sound plays: V1's runs, with the ends trimmed on their own. The very same list while none is. */
export const soundRuns = <T extends V1Runs | null | undefined>(runs: T): T => {
  if (!runs?.some((r) => r.si || r.so)) return runs;
  const spans = soundSpans(runs.map((r) => ({ start: r.at, end: runEnd(r), from: r.from, si: r.si, so: r.so })));
  return cleanRuns(
    runs.map((r, n) => ({ at: spans[n].start, from: r.from + spans[n].start - r.at, to: r.to + spans[n].end - runEnd(r) })),
    0
  ) as T;
};

/** What `start`–`end` of the timeline still plays of `runs`, runs that follow on joined; all of it without runs. */
export const playedOf = (runs: V1Runs | null | undefined, start: number, end: number): { start: number; end: number }[] => {
  if (!runs) return end > start ? [{ start, end }] : [];
  const out: { start: number; end: number }[] = [];
  for (const run of runs) {
    const a = Math.max(start, run.at);
    const b = Math.min(end, runEnd(run));
    if (b - a <= EPS) continue;
    const last = out[out.length - 1];
    if (last && a - last.end <= EPS) last.end = b;
    else out.push({ start: a, end: b });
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

/** Everything from `at` on moved `by` later. */
export const openMap = (at: number, by: number): TimeMap => tidyMap([region(0, at, 0), region(at, Infinity, by)]);
/** Two stretches, one after the other, in each other's place; what is empty between them stays between them, and nothing else moves. */
export const swapMap = (a: { start: number; end: number }, b: { start: number; end: number }): TimeMap =>
  tidyMap([region(0, a.start, 0), region(a.start, a.end, b.end - a.end), region(a.end, b.start, b.end - b.start - (a.end - a.start)), region(b.start, b.end, a.start - b.start), region(b.end, Infinity, 0)]);

/** The runs after a map: each cut where its parts went different ways. Its own sound's ends go with the part at that end. */
export const mapRuns = (runs: V1Runs, map: TimeMap): V1Runs =>
  cleanRuns(
    runs.flatMap((run) =>
      cutByMap(map, run.at, runEnd(run)).map((p) => ({
        at: p.start + p.by,
        from: run.from + p.start - run.at,
        to: run.from + p.end - run.at,
        ...(run.si && Math.abs(p.start - run.at) < EPS && { si: run.si }),
        ...(run.so && Math.abs(p.end - runEnd(run)) < EPS && { so: run.so }),
      }))
    ),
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
  /** Its own sound's ends, where they are not the picture's (V1Run). */
  si?: number;
  so?: number;
}

/** V1's pieces in order: its runs, cut where the Blade cut them. In and Out cut nothing here. */
export const piecesOf = (runs: V1Runs, trim: { splits?: number[]; removed?: { start: number; end: number }[] } | null | undefined): V1Piece[] =>
  runs.flatMap((run) => {
    const end = runEnd(run);
    const edges = [run.at, ...(trim?.splits ?? []).filter((t) => t > run.at + MIN_RUN / 2 && t < end - MIN_RUN / 2), end];
    return edges.slice(0, -1).map((start, n) => {
      const mid = (start + edges[n + 1]) / 2;
      return {
        start: ms(start),
        end: ms(edges[n + 1]),
        from: ms(run.from + start - run.at),
        removed: (trim?.removed ?? []).some((r) => mid > r.start && mid < r.end),
        ...(run.si && n === 0 && { si: run.si }),
        ...(run.so && n === edges.length - 2 && { so: run.so }),
      };
    });
  });
/** The cuts between pieces: the Blade's, and where a piece meets one from another place in the video. */
export const cutsOf = (runs: V1Runs, splits: number[] | undefined): number[] =>
  [...new Set([...(splits ?? []).filter((t) => runs.some((r) => t > r.at + EPS && t < runEnd(r) - EPS)), ...runs.slice(1).filter((r, n) => Math.abs(runEnd(runs[n]) - r.at) <= EPS).map((r) => r.at)])].sort((a, b) => a - b);

/* ---------- Trimming a piece's edge, and rolling a cut (Mock A, 2026-12-24) ---------- */

/** What is dragged: a piece's start or end, or the cut after a piece (`roll`). `at` is where that piece starts. */
export interface EdgeEdit {
  kind: 'start' | 'end' | 'roll';
  at: number;
  /** What comes after the piece moves along, so no gap is left and there is always room (Shift). */
  ripple?: boolean;
}
/** The least a piece is trimmed to, seconds. */
export const MIN_PIECE = 0.2;

export interface EdgeResult {
  runs: V1Runs;
  /** Where each stretch of the old timeline went. What the edge brings back from the file is not in it. */
  map: TimeMap;
  /** The Blade's cuts after it. */
  splits: number[];
  /** The piece whose edge it was, after it. */
  piece: { start: number; end: number };
  /** How far it went: what was asked for, inside its limits. */
  by: number;
  /** The edge that went out: what it was before (after `map`), and the seconds of video it brought back. */
  grew: Grown | null;
}
/** An `end` that was at `at` now ends `by` later, or a `start` that much earlier. */
export interface Grown {
  side: 'start' | 'end';
  at: number;
  by: number;
}

const pieceLen = (p: V1Piece) => p.end - p.start;
const edgeParts = (pieces: V1Piece[], edit: EdgeEdit) => {
  const n = pieces.findIndex((p) => Math.abs(p.start - edit.at) < EPS);
  return n < 0 ? null : { n, piece: pieces[n], prev: pieces[n - 1], next: pieces[n + 1] };
};

/** How far an edge can go, seconds before and after where it is: the file's own ends, the pieces beside it, and MIN_PIECE. */
export const edgeLimits = (pieces: V1Piece[], source: number, edit: EdgeEdit): [number, number] => {
  const found = edgeParts(pieces, edit);
  if (!found) return [0, 0];
  const { piece, prev, next } = found;
  const spare = Math.max(0, pieceLen(piece) - MIN_PIECE);
  const after = Math.max(0, source - piece.from - pieceLen(piece));
  if (edit.kind === 'start') return [-(edit.ripple ? piece.from : Math.min(piece.from, piece.start - (prev?.end ?? 0))), spare];
  if (edit.kind === 'end') return [-spare, edit.ripple || !next ? after : Math.min(after, next.start - piece.end)];
  if (!next || next.start - piece.end > EPS) return [0, 0];
  return [-Math.min(spare, next.from), Math.min(after, Math.max(0, pieceLen(next) - MIN_PIECE))];
};

const runsOfPieces = (pieces: V1Piece[], source: number): V1Runs => cleanRuns(pieces.map((p) => ({ at: p.start, from: p.from, to: p.from + p.end - p.start, si: p.si, so: p.so })), source);

/** An end of a piece's own sound, or (`roll`) the cut where its sound meets the next piece's. The picture stays. */
export interface SoundEdit {
  kind: 'start' | 'end' | 'roll';
  /** Which of V1's pieces. */
  piece: number;
}
/** How far that end can go, seconds before and after where it is: the file's own ends, the sounds beside it, and MIN_PIECE. */
export const soundLimits = (pieces: V1Piece[], source: number, { kind, piece: n }: SoundEdit): [number, number] => {
  const spans = soundSpans(pieces);
  const mine = spans[n];
  if (!mine) return [0, 0];
  /** The moment of the file a piece's sound is at, at `t` of the timeline. */
  const fileAt = (i: number, t: number) => pieces[i].from + t - pieces[i].start;
  const spare = Math.max(0, mine.end - mine.start - MIN_PIECE);
  const before = Math.max(0, fileAt(n, mine.start));
  const after = Math.max(0, source - fileAt(n, mine.end));
  if (kind === 'start') return [-Math.min(before, mine.start - (spans[n - 1]?.end ?? 0)), spare];
  const next = spans[n + 1];
  if (kind === 'end') return [-spare, next ? Math.min(after, Math.max(0, next.start - mine.end)) : after];
  if (!next || next.start - mine.end > EPS) return [0, 0];
  return [-Math.min(spare, Math.max(0, fileAt(n + 1, next.start))), Math.min(after, Math.max(0, next.end - next.start - MIN_PIECE))];
};
/** V1 with that end of its sound taken `d` seconds along; null when it changes nothing. The picture, the dub and everything else stay. */
export const editSound = (pieces: V1Piece[], source: number, edit: SoundEdit, d: number): { runs: V1Runs; by: number } | null => {
  const [lo, hi] = soundLimits(pieces, source, edit);
  const by = ms(Math.min(hi, Math.max(lo, d)));
  if (Math.abs(by) < EPS) return null;
  const spans = soundSpans(pieces);
  if (edit.kind === 'start') spans[edit.piece].start += by;
  else spans[edit.piece].end += by;
  if (edit.kind === 'roll') spans[edit.piece + 1].start += by;
  const list = pieces.map((p, n) => ({ ...p, si: ms(spans[n].start - p.start), so: ms(spans[n].end - p.end) }));
  return { runs: runsOfPieces(list, source), by };
};
/** V1 with the sounds of piece `n` and the next meeting at the picture's cut again. */
export const meetSound = (pieces: V1Piece[], source: number, n: number): V1Runs =>
  runsOfPieces(pieces.map((p, i) => ({ ...p, ...(i === n && { so: 0 }), ...(i === n + 1 && { si: 0 }) })), source);
/** V1 with a piece's sound back on its picture; the sounds it meets there make room or come back too. */
export const resetSound = (pieces: V1Piece[], source: number, n: number): V1Runs => {
  const [mine, before, after] = [pieces[n], pieces[n - 1], pieces[n + 1]];
  const touches = (a?: V1Piece, b?: V1Piece) => Boolean(a && b) && Math.abs(b!.start - a!.end) < EPS;
  return runsOfPieces(
    pieces.map((p, i) => ({ ...p, ...(i === n && { si: 0, so: 0 }), ...(i === n - 1 && touches(before, mine) && { so: 0 }), ...(i === n + 1 && touches(mine, after) && { si: 0 }) })),
    source
  );
};

/** V1 with an edge taken `d` seconds along; null when it changes nothing. Trimmed video is not lost: the edge brings it back. */
export const editEdge = (pieces: V1Piece[], source: number, edit: EdgeEdit, d: number): EdgeResult | null => {
  const found = edgeParts(pieces, edit);
  const [lo, hi] = edgeLimits(pieces, source, edit);
  const by = ms(Math.min(hi, Math.max(lo, d)));
  if (!found || Math.abs(by) < EPS) return null;
  const { n, piece, next } = found;
  const list = pieces.map((p) => ({ ...p }));
  const mine = list[n];
  let map: TimeMap = [region(0, Infinity, 0)];
  let grew: Grown | null = null;
  /** What comes after the piece, for a ripple. */
  const later = (s: number) => list.slice(n + 1).forEach((p) => Object.assign(p, { start: p.start + s, end: p.end + s }));
  if (edit.kind === 'start') {
    mine.from += by;
    if (edit.ripple) {
      mine.end -= by;
      later(-by);
      map = by > 0 ? rippleMap(piece.start, piece.start + by) : openMap(piece.start, -by);
      if (by < 0) grew = { side: 'start', at: ms(piece.start - by), by: -by };
    } else {
      mine.start += by;
      if (by > 0) map = liftMap(piece.start, piece.start + by);
      else grew = { side: 'start', at: piece.start, by: -by };
    }
  } else if (edit.kind === 'end') {
    mine.end += by;
    if (edit.ripple) {
      later(by);
      map = by < 0 ? rippleMap(piece.end + by, piece.end) : openMap(piece.end, by);
    } else if (by < 0) map = liftMap(piece.end + by, piece.end);
    if (by > 0) grew = { side: 'end', at: piece.end, by };
  } else {
    mine.end += by;
    Object.assign(list[n + 1], { start: next!.start + by, from: next!.from + by });
    // The Blade's cut in one stretch of the file: V1 plays the same on both sides, only the cut moves.
    if (Math.abs(piece.from + pieceLen(piece) - next!.from) > EPS) {
      map = by > 0 ? liftMap(piece.end, piece.end + by) : liftMap(piece.end + by, piece.end);
      grew = by > 0 ? { side: 'end', at: piece.end, by } : { side: 'start', at: piece.end, by: -by };
    }
  }
  const runs = runsOfPieces(list, source);
  const splits = list.slice(1).map((p) => ms(p.start)).filter((t) => runs.some((r) => t > r.at + EPS && t < runEnd(r) - EPS));
  return { runs, map, splits, piece: { start: ms(mine.start), end: ms(mine.end) }, by, grew };
};
