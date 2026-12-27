import { autoMark, isAutoEdit, measureDub, measureEdits, partEnd, partsOf, remeasureDub, spokenParts, spokenSpan, syncedParts, type DubMeasure, type SyncBank, type SyncBankLine, type SyncEditPart, type SyncEdits } from './syncEditModel.ts';
import { putTake, sayWords, SYNC_TAKE_ID, syncTakeWords, takesOf, type SyncTake, type SyncTakes } from './syncTakes.ts';
import type { SyncReport, SyncUnitReport } from './syncService';
import { stripPauses } from '../server/lib/linePauses.js';
import { stripTags } from '../server/lib/lineTags.js';
import { kindOf } from '../server/lib/chunkSync.js';
import { jamPlans, type JamLine, type JamPlan } from './lineJams.ts';
import { QUICK_RATE } from './linePlaces.ts';

/**
 * Auto-fix (the Auto-Director, Phase 1): after Sync, the lines that don't fit
 * are fixed the way an editor fixes them by hand, with what costs nothing:
 *
 * 1. a take the line already has, when it fits better;
 * 2. the silence Sync added inside the line (between its chunks, to meet the
 *    original's pauses) closed up, never below the pause the script wants
 *    there: a word, a comma or a sentence end (the join's wordGap, commaGap,
 *    stopGap);
 * 3. the line moved a little into the silence beside it;
 * 4. the line stretched a little, pitch kept (Edit timing's own stretch).
 *
 * 5. lines run together, one late because the one before it ran long, placed
 *    again as one run (lineJams.ts), so one line's delay doesn't carry on down
 *    the dub. Going back to its own time, a line may move further than
 *    `maxMove`, when that leaves its start and its end closer to the original
 *    than the worse of them was.
 *
 * It goes over the dub more than once (MAX_PASSES): a line that moved makes
 * room for the one beside it, which the next pass can use.
 *
 * The words never change. A take is only ever played when its words are the
 * line's own (pause marks and tags aside, which change how it is read, not
 * what it says); nothing is reworded, nothing is voiced. A line that still
 * doesn't fit is left for the user, with why.
 *
 * Every fix is measured as Edit timing measures a hand edit (measureEdits) and
 * kept only when the line and the lines either side come out better and none
 * of them worse. Lines the user placed or locked by hand, and lines changed
 * since Sync, are theirs: Auto-fix leaves them alone. All of it is worked out
 * here, from the project as it is; the app puts it in as one step, so one
 * Undo takes all of it back.
 */

export interface AutoFixLimits {
  /** Seconds a line may move away from where Sync put it, either way. Back to the original's own time it may go further (see mayMove). */
  maxMove: number;
  /** Share a line may be sped up or slowed down by (0.08: 0.92-1.08×). 0: no stretch. */
  maxStretch: number;
  /** Share a line may be sped up by, where that is more than maxStretch ("Fit to the voice's speed"). Never slowed down by it. */
  maxFaster?: number;
}

/** The most a line may be sped up by. */
export const fasterOf = (limits: AutoFixLimits) => Math.max(limits.maxStretch, limits.maxFaster ?? 0);

export const MOVE_CHOICES = [0.1, 0.15, 0.25, 0.35, 0.5] as const;
export const STRETCH_CHOICES = [0, 0.02, 0.03, 0.05, 0.08] as const;
export const DEFAULT_AUTO_FIX_LIMITS: AutoFixLimits = { maxMove: 0.25, maxStretch: 0.08 };

/**
 * The limits as saved, or the defaults: only the choices offered are taken.
 * `fitToVoice` ("Fit to the voice's speed" is on): a line may be sped up to
 * QUICK_RATE, unless the user picked a smaller stretch themselves.
 */
export const autoFixLimitsOf = (saved: { autoFixMove?: unknown; autoFixStretch?: unknown } | null | undefined, fitToVoice = false): AutoFixLimits => {
  const picked = STRETCH_CHOICES.find((v) => v === saved?.autoFixStretch);
  const own = picked !== undefined && picked !== DEFAULT_AUTO_FIX_LIMITS.maxStretch;
  return {
    maxMove: MOVE_CHOICES.find((v) => v === saved?.autoFixMove) ?? DEFAULT_AUTO_FIX_LIMITS.maxMove,
    maxStretch: picked ?? DEFAULT_AUTO_FIX_LIMITS.maxStretch,
    ...(fitToVoice && !own && { maxFaster: Math.round((QUICK_RATE - 1) * 100) / 100 }),
  };
};

/* ---------- The words lock ---------- */

/** The words a text says, as compared for the lock: tags, pause marks and punctuation aside, case folded. */
export const lockedWords = (text: string) =>
  stripTags(stripPauses(String(text || '')))
    .normalize('NFC')
    .split(/\s+/)
    .map((token) => token.replace(/[^\p{L}\p{N}\p{M}]+/gu, '').toLowerCase())
    .filter(Boolean);

/** True when `take` says exactly the words of `line`: the only takes Auto-fix may play. */
export const sameWords = (take: string, line: string) => {
  const a = lockedWords(take);
  const b = lockedWords(line);
  return a.length > 0 && a.length === b.length && a.every((word, i) => word === b[i]);
};

/** The words a take says: what the voice read when that differs from the line's text. */
const takeWords = (take: SyncTake) => take.spoken ?? take.text;

/* ---------- How far off a line is ---------- */

/** A silent line can't be fixed by timing; it outweighs any timing error. */
const SILENT_BADNESS = 10;
const CUT_OFF_BADNESS = 5;
/** A fix must win back at least this much (seconds of error) to be kept. */
export const MIN_GAIN = 0.03;
/** Below this a line is as good as it gets. */
const EPS = 0.005;
/** A fix aims this far inside the limits, so the line is in sync with room to spare, not by a hair. */
const MARGIN = 0.02;
/** What a change itself counts against a fix: the smallest one that works is picked. Per second moved, and per 1× of stretch. */
const MOVE_COST = 0.1;
const STRETCH_COST = 2;
/** Per second of pause closed up: the least a listener notices, so tried before a move or a stretch. */
const CLOSE_COST = 0.05;
/** Lines with less silence than this to spare between them are one run: moving one moves the next. */
const JAM_SLACK = 0.3;
/** Times over the dub, at most; it stops sooner once a pass changes nothing. */
export const MAX_PASSES = 3;

/**
 * Seconds of error in a line as it plays now: how far its first word is from
 * the original's past the tolerance, how far it runs into the next line, how
 * tight its join to the next line is, and how much of the speaker's words it
 * leaves unsaid. 0 is a line in sync.
 */
export const lineBadness = (unit: SyncUnitReport, report: Pick<SyncReport, 'tolerance' | 'join'>, margin = 0) => badnessOf(unit, report, margin)(unit.offset, unit.overrun, unit.joinAfter);

/** lineBadness of `unit` placed otherwise: the same line, for any offset, overrun and join. */
const badnessOf = (unit: SyncUnitReport, report: Pick<SyncReport, 'tolerance' | 'join'>, margin: number) => {
  const { silent } = unit;
  const cutOff = unit.cutOff ? CUT_OFF_BADNESS : 0;
  const tolerance = report.tolerance - margin;
  const flagJoin = (report.join?.flagJoin ?? 0.15) + margin;
  const short = unit.short ? unit.shortBy * 0.5 : 0;
  return (offset: number | null | undefined, overrun: number | null | undefined, joinAfter: number | null | undefined) => {
    if (silent) return SILENT_BADNESS;
    const off = Math.max(0, Math.abs(offset ?? 0) - tolerance);
    const over = Math.max(0, (overrun ?? 0) - tolerance);
    const tight = joinAfter !== null && joinAfter !== undefined && joinAfter < flagJoin ? flagJoin - joinAfter : 0;
    return cutOff + off + over * 1.5 + tight * 0.5 + short;
  };
};

/** The line's state in a few words, as Review's chips say it. */
export const fitLabel = (unit: SyncUnitReport, report: Pick<SyncReport, 'tolerance' | 'join'>) => {
  if (unit.silent) return 'silent';
  if (unit.cutOff) return 'cut off';
  const over = (unit.overrun ?? 0) - report.tolerance;
  if (over > EPS) return `+${(unit.overrun ?? 0).toFixed(1)} s over`;
  const offset = unit.offset ?? 0;
  if (Math.abs(offset) - report.tolerance > EPS) return offset > 0 ? `late ${offset.toFixed(2)} s` : `early ${(-offset).toFixed(2)} s`;
  if (unit.joinAfter !== null && unit.joinAfter !== undefined && unit.joinAfter < (report.join?.flagJoin ?? 0.15)) return 'tight join';
  if (unit.short) return `${unit.shortBy.toFixed(1)} s short`;
  return 'fits';
};

/* ---------- What it did ---------- */

export type AutoFixKind = 'take' | 'pauses' | 'move' | 'stretch' | 'timing';

export interface AutoFixChange {
  key: string;
  cueIds: (string | number)[];
  text: string;
  kind: AutoFixKind;
  takeId?: string;
  /** Which take, as the takes panel numbers them (1 is Sync's own). */
  takeNumber?: number;
  takeDirection?: string;
  /** Seconds moved (negative: earlier). */
  move?: number;
  /** Speed it plays at (1.04: four per cent faster). */
  rate?: number;
  /** Seconds of the silence Sync added between its chunks taken out. */
  closed?: number;
  before: string;
  after: string;
}

export type AutoFixLeftReason = 'too_long' | 'too_short' | 'off_sync' | 'tight_join' | 'needs_retake' | 'by_hand' | 'changed';

export interface AutoFixLeft {
  key: string;
  cueIds: (string | number)[];
  text: string;
  reason: AutoFixLeftReason;
  /** The line now, as Review's chips say it. */
  label: string;
  /** Why Auto-fix couldn't do it, in a sentence. */
  why: string;
  /** A wording Sync suggested: shown, never used by itself. */
  suggestion?: string | null;
}

export interface AutoFixTry {
  key: string;
  text: string;
  result: 'kept' | 'undone' | 'left' | 'tried';
}

/** How a line sits, in one word, for the strip on the card: fits, runs over, starts off, ends early, or says nothing. */
export type FitTone = 'ok' | 'over' | 'off' | 'short' | 'silent';

export const fitTone = (unit: SyncUnitReport, report: Pick<SyncReport, 'tolerance' | 'join'>): FitTone => {
  if (unit.silent || unit.cutOff) return 'silent';
  if ((unit.overrun ?? 0) - report.tolerance > EPS) return 'over';
  if (Math.abs(unit.offset ?? 0) - report.tolerance > EPS) return 'off';
  if (unit.joinAfter !== null && unit.joinAfter !== undefined && unit.joinAfter < (report.join?.flagJoin ?? 0.15)) return 'over';
  if (unit.short) return 'short';
  return 'ok';
};

/** Every line where the original says it, and how it sat before Auto-fix and after. */
export interface AutoFixStripLine {
  key: string;
  cueIds: (string | number)[];
  start: number;
  end: number;
  before: FitTone;
  after: FitTone;
}

export const stripOf = (before: SyncReport, after: SyncReport): AutoFixStripLine[] =>
  before.units.map((unit) => {
    const now = after.units.find((u) => u.key === unit.key) ?? unit;
    return { key: unit.key, cueIds: unit.cueIds, start: unit.srcStart, end: unit.srcEnd, before: fitTone(unit, before), after: fitTone(now, after) };
  });

export interface AutoFixOutcome {
  at: number;
  /** The whole dub, line by line, before and after: the card's strip. */
  strip?: AutoFixStripLine[];
  lines: number;
  inSyncBefore: number;
  inSyncAfter: number;
  /** Lines that didn't fit before. */
  badBefore: number;
  changes: AutoFixChange[];
  left: AutoFixLeft[];
  log: AutoFixTry[];
}

export interface AutoFixState {
  syncBank: SyncBank;
  syncBaseReport: SyncReport;
  syncEdits: SyncEdits | null | undefined;
  syncTakes: SyncTakes | null | undefined;
  /** Lines changed since Sync (BatchJob.syncPendingLines). */
  syncPendingLines?: string[] | null;
  /** Lines whose edits Auto-fix made itself, on an earlier run: not the user's, so they may be fixed again. */
  ownEdits?: string[];
  /** Where those lines were before Auto-fix moved them: its limits are counted from there. */
  origin?: Record<string, SyncEditPart[]>;
  /** Takes Auto-fix may not play (a retake that doesn't sound like the line's own), by id. */
  rejectedTakes?: string[];
  /** Lines read again by Auto-fix (Phase 2), and how many times: said when one still doesn't fit. */
  retaken?: Record<string, number>;
  /** Lines not read again because the next read would have gone over the credit ceiling. */
  held?: string[];
}

export interface AutoFixResult {
  outcome: AutoFixOutcome;
  /** The project fields to put in, as one step; null when nothing changed. */
  updates: { syncBank: SyncBank; syncBaseReport: SyncReport; syncEdits: SyncEdits | null; syncReport: SyncReport; syncTakes: SyncTakes | null } | null;
}

/* ---------- Moving and stretching a line ---------- */

/**
 * The line's parts moved by `move` seconds and played at `rate` (on top of
 * their own speed), stretched about its first word so the first word stays
 * where it is but for the move.
 */
export const shiftParts = (parts: SyncEditPart[], anchor: number, move: number, rate: number): SyncEditPart[] =>
  parts.map((part) => ({
    ...part,
    start: anchor + (part.start - anchor) / rate + move,
    rate: part.rate * rate,
  }));

/* ---------- Closing up the pauses inside a line ---------- */

export type JoinKind = 'word' | 'comma' | 'stop';

/**
 * How the script reads at each join between the line's parts, in the order
 * they play: 'word', 'comma' or 'stop', from the words of Sync's own take
 * (the report's readWords) matched to the line's words in order. A join that
 * can't be told is a 'stop', the longest pause kept.
 */
export const partJoinKinds = (line: SyncBankLine, unit: SyncUnitReport, parts: SyncEditPart[], sampleRate: number): JoinKind[] => {
  const joins = Math.max(0, parts.length - 1);
  const words = syncTakeWords(line, unit.readWords, sampleRate);
  const tokens = sayWords(unit.text);
  if (!words?.length || words.length !== tokens.length) return Array(joins).fill('stop');
  const sorted = [...parts].sort((a, b) => a.start - b.start);
  return sorted.slice(0, -1).map((part) => {
    // The last word said before the join: the one ending by the end of this part's samples.
    let w = -1;
    words.forEach(([, end], i) => {
      if (end <= part.to + 0.03) w = i;
    });
    return w === -1 ? 'stop' : (kindOf(tokens[w]) as JoinKind);
  });
};

/** The least a pause between two parts may come down to, on the timeline: the script's pause there, less the chunks' own edges. */
const joinFloor = (kind: JoinKind, join: SyncReport['join'] | undefined) => {
  const j = (join ?? {}) as Partial<Record<'wordGap' | 'commaGap' | 'stopGap' | 'leadPad' | 'trailPad', number>>;
  const want = kind === 'stop' ? j.stopGap ?? 0.25 : kind === 'comma' ? j.commaGap ?? 0.18 : j.wordGap ?? 0.12;
  return Math.max(0, want - (j.leadPad ?? 0.01) - (j.trailPad ?? 0.02));
};

/** Seconds of silence between the line's parts that may go: what each join has over its floor. Never a join that is already at or under it. */
export const pauseRoom = (parts: SyncEditPart[], kinds: JoinKind[], join: SyncReport['join'] | undefined) => {
  const sorted = [...parts].sort((a, b) => a.start - b.start);
  return sorted.slice(0, -1).map((part, i) => Math.max(0, sorted[i + 1].start - partEnd(part) - joinFloor(kinds[i] ?? 'stop', join)));
};

/**
 * The line with `amount` seconds of its pauses closed up, shared among its
 * joins by how much each has to spare; the first part stays, each later part
 * comes in by what the joins before it gave up. No sample changes.
 */
export const closeUpParts = (parts: SyncEditPart[], room: number[], amount: number): SyncEditPart[] => {
  const total = room.reduce((a, b) => a + b, 0);
  if (!(amount > 0) || !(total > 0)) return parts;
  const share = Math.min(1, amount / total);
  const sorted = [...parts].sort((a, b) => a.start - b.start);
  let shift = 0;
  const moved = new Map<SyncEditPart, number>();
  sorted.forEach((part, i) => {
    if (i > 0) shift += room[i - 1] * share;
    moved.set(part, part.start - shift);
  });
  return parts.map((part) => ({ ...part, start: moved.get(part) ?? part.start }));
};

const round3 = (n: number) => Math.round(n * 1000) / 1000;

/** Seconds two sets of parts play over each other. */
const overlapSeconds = (mine: SyncEditPart[], others: SyncEditPart[]) => {
  let total = 0;
  for (const a of mine) {
    if (a.muted || a.copy) continue;
    for (const b of others) {
      if (b.muted) continue;
      total += Math.max(0, Math.min(partEnd(a), partEnd(b)) - Math.max(a.start, b.start));
    }
  }
  return total;
};

interface Neighbours {
  prev: SyncUnitReport | null;
  next: SyncUnitReport | null;
  /** Where the next line in the original starts (measureEdits' `nextStart`). */
  nextSrc: number | null;
  /** The parts of every other line that play near this one. */
  near: SyncEditPart[];
}

/**
 * How a line would do played as `parts`, with everything else where it is:
 * its own error and the join of the line before it, measured as measureEdits
 * measures them. `null` when the parts say nothing.
 */
const tryParts = (line: SyncBankLine, unit: SyncUnitReport, parts: SyncEditPart[], around: Neighbours, report: SyncReport) => {
  const span = spokenSpan(line, parts);
  if (!span || parts.some((part) => part.start < 0)) return null;
  const offset = span.start - unit.srcStart;
  const overrun = around.nextSrc === null ? 0 : Math.max(0, span.end - around.nextSrc);
  const joinAfter = around.next?.placedStart !== null && around.next?.placedStart !== undefined ? around.next.placedStart - span.end : null;
  const mine = lineBadness({ ...unit, offset, overrun, joinAfter, silent: false }, report, MARGIN);
  const prevJoin = around.prev?.placedEnd !== null && around.prev?.placedEnd !== undefined ? span.start - around.prev.placedEnd : null;
  const prev = around.prev ? lineBadness({ ...around.prev, joinAfter: prevJoin }, report, MARGIN) : 0;
  return { mine, prev, joinAfter, overlap: overlapSeconds(parts, around.near) };
};

/** The pause amounts tried: none, and up to all the room there is, in at most this many steps. */
const CLOSE_STEPS = 15;

/**
 * The cheapest close-up, move and stretch within `limits` that brings the
 * line closest to in sync without making the line before it worse or playing
 * over another line more than it does now. Every try starts from `base`, the
 * line as it was before Auto-fix moved it, so a later pass never stacks a
 * stretch on a stretch; `current` is how it plays now. Null when nothing
 * helps by MIN_GAIN.
 */
export const bestTiming = (
  line: SyncBankLine,
  unit: SyncUnitReport,
  base: SyncEditPart[],
  current: SyncEditPart[],
  kinds: JoinKind[],
  around: Neighbours,
  report: SyncReport,
  /** `maxFaster` as it holds for this line: more than `maxStretch`, or less for one already read faster than the voice. */
  limits: AutoFixLimits,
  /** Making room for the next line: only a timing that leaves it all the room it asked for. */
  fullRoom = false
) => {
  const now = tryParts(line, unit, current, around, report);
  if (!now) return null;
  const anchor = spokenSpan(line, base)?.start ?? 0;
  const room = pauseRoom(base, kinds, report.join);
  const total = room.reduce((a, b) => a + b, 0);
  const closes = [0];
  if (total >= 0.02) {
    const step = Math.max(0.02, total / CLOSE_STEPS);
    for (let c = step; c < total - 1e-9; c += step) closes.push(round3(c));
    closes.push(round3(total));
  }
  const movesBy = (step: number) => {
    const out: number[] = [];
    for (let m = -limits.maxMove; m <= limits.maxMove + 1e-9; m += step) out.push(round3(m));
    if (!out.includes(0)) out.push(0);
    return out;
  };
  const fine = movesBy(0.01);
  const coarse = movesBy(0.02);
  const rates = [1];
  const maxFaster = limits.maxFaster ?? limits.maxStretch;
  for (let s = 0.01; s <= Math.max(limits.maxStretch, maxFaster) + 1e-9; s += 0.01)
    rates.push(...(s <= maxFaster + 1e-9 ? [round3(1 + s)] : []), ...(s <= limits.maxStretch + 1e-9 ? [round3(1 - s)] : []));
  const same = base === current;
  // Every try is the line's error as tryParts gives it, worked out from numbers alone: there are up to tens of
  // thousands of them for a line. The parts themselves are made for the best one only.
  const words = spokenParts(line, base);
  const heard = base.map((part, i) => (part.muted || part.copy ? -1 : i)).filter((i) => i >= 0);
  const near = around.near.filter((part) => !part.muted).map((part) => ({ start: part.start, end: partEnd(part) }));
  const errorOf = badnessOf({ ...unit, silent: false }, report, MARGIN);
  const prevErrorOf = around.prev ? badnessOf(around.prev, report, MARGIN) : null;
  const prevEnd = around.prev?.placedEnd ?? null;
  const nextStart = around.next?.placedStart ?? null;
  const roomJoin = (report.join?.flagJoin ?? 0.15) + MARGIN;
  let best: { closed: SyncEditPart[]; close: number; move: number; rate: number; cost: number; mine: number; prev: number } | null = null;
  for (const close of closes) {
    // Closing up more only costs more: past what the best one costs in all, nothing further can beat it.
    if (best && !(close * CLOSE_COST < best.cost - 1e-9)) break;
    const closed = closeUpParts(base, room, close);
    for (const rate of rates) {
      if (best && !(close * CLOSE_COST + Math.abs(rate - 1) * STRETCH_COST < best.cost - 1e-9)) continue;
      // The parts as shiftParts stretches them, before the move: where each starts, and how long it is.
      const starts = closed.map((part) => anchor + (part.start - anchor) / rate);
      const lengths = closed.map((part) => (part.to - part.from) / (part.rate * rate));
      const said = words.map(({ index, from, to }) => {
        const part = closed[index];
        return { start: starts[index], first: (from - part.from) / (part.rate * rate), last: (to - part.from) / (part.rate * rate) };
      });
      for (const move of close === 0 ? fine : coarse) {
        if (same && close === 0 && move === 0 && rate === 1) continue;
        if (best && !(close * CLOSE_COST + Math.abs(move) * MOVE_COST + Math.abs(rate - 1) * STRETCH_COST < best.cost - 1e-9)) continue;
        if (said.length === 0 || starts.some((start) => start + move < 0)) continue;
        let first = Infinity;
        let last = -Infinity;
        for (const part of said) {
          first = Math.min(first, part.start + move + part.first);
          last = Math.max(last, part.start + move + part.last);
        }
        const joinAfter = nextStart === null ? null : nextStart - last;
        const mine = errorOf(first - unit.srcStart, around.nextSrc === null ? 0 : Math.max(0, last - around.nextSrc), joinAfter);
        const prev = prevErrorOf ? prevErrorOf(around.prev!.offset, around.prev!.overrun, prevEnd === null ? null : first - prevEnd) : 0;
        // Never worse for the line before.
        if (prev > now.prev + EPS) continue;
        const cost = mine + prev + close * CLOSE_COST + Math.abs(move) * MOVE_COST + Math.abs(rate - 1) * STRETCH_COST;
        if (best && !(cost < best.cost - 1e-9)) continue;
        // Never more over another line.
        let overlap = 0;
        for (const i of heard) {
          const start = starts[i] + move;
          const end = start + lengths[i];
          for (const other of near) overlap += Math.max(0, Math.min(end, other.end) - Math.max(start, other.start));
        }
        if (overlap > now.overlap + 1e-6) continue;
        if (fullRoom && (overlap > 1e-6 || (joinAfter !== null && joinAfter < roomJoin))) continue;
        best = { closed, close, move, rate, cost, mine, prev };
      }
    }
  }
  if (!best) return null;
  const gain = now.mine + now.prev - (best.mine + best.prev);
  if (gain < MIN_GAIN) return null;
  return { close: best.close, move: best.move, rate: best.rate, parts: shiftParts(best.closed, anchor, best.move, best.rate) };
};

/** What a close-up, move and stretch did, in words, and what it is called. */
const timingWords = (close: number, move: number, rate: number) => {
  const parts: string[] = [];
  if (close > 0) parts.push(`closed up ${close.toFixed(2)} s of the pauses Sync added inside it`);
  if (move !== 0) parts.push(`moved ${move > 0 ? '+' : '−'}${Math.abs(move).toFixed(2)} s`);
  if (rate !== 1) parts.push(`stretched to ${rate.toFixed(2)}×, pitch kept`);
  const text = parts.length ? parts.join(', ') : 'put back where Sync placed it';
  const kind: AutoFixKind | null = parts.length === 0 ? null : parts.length > 1 ? 'timing' : close > 0 ? 'pauses' : move !== 0 ? 'move' : 'stretch';
  return { text: text.charAt(0).toUpperCase() + text.slice(1), kind };
};

/* ---------- The whole run ---------- */

const spokenAt = (units: SyncUnitReport[], from: number, step: 1 | -1) => {
  for (let i = from; i >= 0 && i < units.length; i += step) if (units[i].placedStart !== null && units[i].placedEnd !== null) return units[i];
  return null;
};

/** The lines' error around line `n` (the lines either side and itself): what a fix must make better and nothing in it worse. */
const windowOf = (report: SyncReport, n: number) => [n - 1, n, n + 1].filter((i) => i >= 0 && i < report.units.length);

const better = (before: SyncReport, after: SyncReport, n: number) => {
  let gain = 0;
  for (const i of windowOf(before, n)) {
    const was = lineBadness(before.units[i], before);
    const is = lineBadness(after.units[i], after);
    if (is > was + EPS) return null;
    gain += was - is;
  }
  return gain;
};

const leftFor = (unit: SyncUnitReport, report: SyncReport, reason?: AutoFixLeftReason, retakes = { retaken: 0, held: false }): AutoFixLeft => {
  const made = leftForTiming(unit, report, reason);
  if (made.reason === 'by_hand' || made.reason === 'changed') return made;
  if (retakes.held) return { ...made, why: `${made.why} Not read again: the next retake would have gone over your credit ceiling.` };
  if (retakes.retaken > 0)
    return {
      ...made,
      why: `Read again ${retakes.retaken === 1 ? 'once' : `${retakes.retaken} times`} in the same words, and no take fits yet. ${
        made.reason === 'too_long' ? 'It needs fewer words, and Auto-fix never changes words.' : made.reason === 'too_short' ? 'A fuller wording would fill it; Auto-fix never changes words.' : made.why
      }`,
    };
  return made;
};

const leftForTiming = (unit: SyncUnitReport, report: SyncReport, reason?: AutoFixLeftReason): AutoFixLeft => {
  const label = fitLabel(unit, report);
  const base = { key: unit.key, cueIds: unit.cueIds, text: unit.text, label, suggestion: unit.suggestion ?? null };
  if (reason === 'by_hand') return { ...base, reason, why: 'You placed or locked this line by hand, so Auto-fix left it as you have it.' };
  if (reason === 'changed') return { ...base, reason, why: 'The line changed since Sync: Dub & sync voices it again first.' };
  if (unit.silent || unit.cutOff)
    return { ...base, reason: 'needs_retake', why: unit.silent ? 'The line came back silent: it needs a retake.' : 'Its last word is cut off: it needs a retake.' };
  const over = (unit.overrun ?? 0) - report.tolerance;
  if (over > EPS)
    return {
      ...base,
      reason: 'too_long',
      why: `It still runs ${(unit.overrun ?? 0).toFixed(1)} s into the next line. Moving and stretching within your limits can't fit it: it needs a faster read or fewer words, and Auto-fix never changes words.`,
    };
  if (unit.short)
    return { ...base, reason: 'too_short', why: `It ends ${unit.shortBy.toFixed(1)} s before the speaker stops. A slower read or a fuller wording fills it; Auto-fix never changes words.` };
  if (Math.abs(unit.offset ?? 0) - report.tolerance > EPS)
    return { ...base, reason: 'off_sync', why: `It starts ${Math.abs(unit.offset ?? 0).toFixed(2)} s ${(unit.offset ?? 0) > 0 ? 'late' : 'early'}. Moving it further would crowd the line beside it or go past your limit.` };
  return { ...base, reason: 'tight_join', why: 'It ends right against the next line. There is no silence to move it into within your limits.' };
};

/**
 * Auto-fix on a synced project: every line that doesn't fit gets a better take
 * it already has, then the smallest move and stretch within `limits`. Answers
 * what to put in (one step) and what happened, line by line.
 */
export const autoDirect = (state: AutoFixState, limits: AutoFixLimits = DEFAULT_AUTO_FIX_LIMITS): AutoFixResult => {
  const startBank = state.syncBank;
  const startEdits = state.syncEdits ?? null;
  const rate = startBank.sampleRate;
  let bank = startBank;
  let base = state.syncBaseReport;
  let edits: SyncEdits | null = startEdits;
  let takes: SyncTakes | null = state.syncTakes ?? null;
  // Kept measured as it changes: each try measures only the lines it touches.
  let dub = measureDub(base, bank, edits);
  let report = dub.report;
  const dubBefore = report;
  // Where each line is in the bank: a take put in its place changes the line, not where it is.
  const lineIndex = new Map<string, number>();
  startBank.lines.forEach((l, i) => lineIndex.has(l.key) || lineIndex.set(l.key, i));
  const lineOf = (key: string): SyncBankLine | undefined => bank.lines[lineIndex.get(key) ?? -1];
  const pending = new Set((state.syncPendingLines ?? []).map(String));
  // An earlier run's work: this session's, or any still marked as Auto-fix's (after a restart).
  const own = new Set([...(state.ownEdits ?? []), ...Object.entries(startEdits ?? {}).filter(([, edit]) => isAutoEdit(edit)).map(([key]) => key)]);
  const byHand = new Set(Object.entries(startEdits ?? {}).filter(([key, edit]) => edit && !own.has(key)).map(([key]) => key));
  const rejected = new Set(state.rejectedTakes ?? []);
  const changes = new Map<string, AutoFixChange>();
  const log: AutoFixTry[] = [];
  const left: AutoFixLeft[] = [];
  const isBad = (unit: SyncUnitReport, r: SyncReport) => lineBadness(unit, r) > EPS;
  const badBefore = dubBefore.units.filter((unit) => isBad(unit, dubBefore)).length;

  /** A line changed: what it was before Auto-fix touched it stays; a take played is what the change is called, even if it was moved after. */
  const noteChange = (unit: SyncUnitReport, before: string, patch: Partial<AutoFixChange>) => {
    const had = changes.get(unit.key);
    changes.set(unit.key, {
      key: unit.key,
      cueIds: unit.cueIds,
      text: unit.text,
      after: '',
      ...had,
      ...patch,
      before: had?.before ?? before,
      kind: had?.kind === 'take' ? 'take' : patch.kind ?? had?.kind ?? 'move',
    });
  };

  // Each line as it was before Auto-fix moved it (after any take it played), and whether the user's edits had it then.
  const baseParts = new Map<string, { parts: SyncEditPart[]; hadEdit: boolean }>();
  /** Where a line an earlier run moved was before it, if it still plays the same take; null for any other line. */
  const originOf = (key: string, line: SyncBankLine) => {
    if (!own.has(key) || line.hash !== startBank.lines[lineIndex.get(key) ?? -1]?.hash) return null;
    return state.origin?.[key] ?? (isAutoEdit(startEdits?.[key]) ? syncedParts(line, rate) : null);
  };
  // Lines Auto-fix may not touch, and why.
  const skipped = new Map<string, AutoFixLeftReason>();

  /**
   * The best close-up, move and stretch for line `n` in the project as it is
   * now, and the project with it. With `nextShift`, as if the next line
   * started that much earlier: what this line would need to give up for it.
   * 'skip' for a line Auto-fix may not touch; null when nothing helps.
   */
  const planTiming = (n: number, nextShift = 0, fullRoom = false) => {
    const unit = report.units[n];
    const key = unit.key;
    if (byHand.has(key) || pending.has(key)) return 'skip' as const;
    const line = lineOf(key);
    if (!line || edits?.[key]?.locked) return 'skip' as const;
    const parts = partsOf(edits, line, rate);
    if (parts.some((part) => part.copy)) {
      skipped.set(key, 'by_hand');
      return 'skip' as const;
    }
    // An earlier run's line is measured from where it was before that run moved it, if it still plays the same take.
    const origin = originOf(key, line);
    const start = baseParts.get(key) ?? { parts: origin ?? parts, hadEdit: origin ? false : Boolean(edits?.[key]) };
    const prev = n > 0 ? spokenAt(report.units, n - 1, -1) : null;
    const nextNow = spokenAt(report.units, n + 1, 1);
    const next = nextNow && nextShift > 0 && nextNow.placedStart !== null ? { ...nextNow, placedStart: nextNow.placedStart - nextShift } : nextNow;
    const nearKeys = new Set([prev?.key, next?.key, base.units[n - 1]?.key, base.units[n + 1]?.key].filter((k): k is string => Boolean(k) && k !== key));
    const near = [...nearKeys]
      .map((k) => lineIndex.get(k) ?? -1)
      .filter((i) => i >= 0)
      .sort((a, b) => a - b)
      .map((i) => bank.lines[i])
      .flatMap((l) => partsOf(edits, l, rate).map((part) => (nextShift > 0 && l.key === nextNow?.key ? { ...part, start: part.start - nextShift } : part)));
    const kinds: JoinKind[] = takes?.[key] && takes[key].active !== SYNC_TAKE_ID ? Array(Math.max(0, start.parts.length - 1)).fill('stop') : partJoinKinds(line, unit, start.parts, rate);
    const timing = bestTiming(line, unit, start.parts, parts, kinds, { prev, next, nextSrc: base.units[n + 1]?.srcStart ?? null, near }, report, { ...limits, maxFaster: maxRateOf(unit) - 1 }, fullRoom);
    if (!timing) return null;
    const backToSync = timing.close === 0 && timing.move === 0 && timing.rate === 1 && !start.hadEdit;
    const tried: SyncEdits = { ...(edits ?? {}) };
    if (backToSync) delete tried[key];
    else tried[key] = { ...(edits?.[key] ?? {}), locked: false, parts: timing.parts, auto: autoMark(timing.parts) };
    const triedDub = remeasureDub(dub, tried, [key]);
    return { timing, start, edits: tried, dub: triedDub, report: triedDub.report, gain: better(report, triedDub.report, n) ?? -1, what: timingWords(timing.close, timing.move, timing.rate) };
  };

  /** Puts a planned timing in, and says so; `forLine` when it was to make room for that line. */
  const applyTiming = (n: number, plan: Exclude<ReturnType<typeof planTiming>, null | 'skip'>, before: string, forLine?: number) => {
    const key = report.units[n].key;
    const was = fitLabel(report.units[n], report);
    if (!baseParts.has(key)) baseParts.set(key, plan.start);
    edits = plan.edits;
    dub = plan.dub;
    report = plan.report;
    const { timing, what } = plan;
    if (!what.kind && changes.get(key)?.kind !== 'take') changes.delete(key);
    else
      noteChange(report.units[n], before, {
        kind: what.kind ?? 'take',
        move: timing.move !== 0 ? timing.move : undefined,
        rate: timing.rate !== 1 ? timing.rate : undefined,
        closed: timing.close > 0 ? timing.close : undefined,
      });
    const why = forLine === undefined ? '' : ` to make room for line ${report.units[forLine]?.cueIds[0] ?? forLine + 1}`;
    log.push({ key, text: `${what.text}${why}: ${was} → ${fitLabel(report.units[n], report)}.`, result: 'kept' });
  };

  /** The most a line may be sped up: the limit picked, and never past QUICK_RATE with a speed it was already read at. */
  const maxRateOf = (unit: SyncUnitReport) => Math.max(1, Math.min(1 + fasterOf(limits), Math.floor((QUICK_RATE / Math.max(1, unit.stretched ?? 1)) * 100 + 1e-6) / 100));

  /**
   * Whether a line may play with its first word at `at` and its last ending at
   * `end`: within the move limit of where it was (`anchor`, `anchorEnd`), or
   * further when neither its start nor its end is then as far from the
   * original's as the worse of them was.
   */
  const mayMove = (unit: SyncUnitReport, anchor: number, anchorEnd: number, at: number, end: number) =>
    Math.abs(at - anchor) <= limits.maxMove + 1e-6 ||
    Math.max(Math.abs(at - unit.srcStart), Math.abs(end - unit.srcEnd)) < Math.max(Math.abs(anchor - unit.srcStart), Math.abs(anchorEnd - unit.srcEnd)) + EPS;

  /** Runs of lines with no silence to spare (a line on its own is a run of one), one of them off its time, each placed again as one. True when any was. */
  const releaseJams = () => {
    if (limits.maxMove <= 0) return false;
    const tolerance = report.tolerance - MARGIN;
    const flagJoin = report.join?.flagJoin ?? 0.15;
    /** A line as it may be moved, or null for one Auto-fix leaves alone. */
    const shapeOf = (n: number) => {
      const unit = report.units[n];
      const line = lineOf(unit.key);
      if (!line || unit.silent || unit.placedStart === null || byHand.has(unit.key) || pending.has(unit.key) || edits?.[unit.key]?.locked) return null;
      const now = partsOf(edits, line, rate);
      if (now.some((part) => part.copy || part.muted)) return null;
      const origin = originOf(unit.key, line);
      const start = baseParts.get(unit.key) ?? { parts: origin ?? now, hadEdit: origin ? false : Boolean(edits?.[unit.key]) };
      const span = spokenSpan(line, start.parts);
      if (!span) return null;
      const anchor = span.start;
      const kinds: JoinKind[] = takes?.[unit.key] && takes[unit.key].active !== SYNC_TAKE_ID ? Array(Math.max(0, start.parts.length - 1)).fill('stop') : partJoinKinds(line, unit, start.parts, rate);
      const room = pauseRoom(start.parts, kinds, report.join);
      /** Its parts with `close` seconds of pauses closed up, read `r` times as fast, its first word at `at`. */
      const partsAt = (close: number, r: number, at: number) => shiftParts(closeUpParts(start.parts, room, close), anchor, at - anchor, r);
      /** From its first word: where its sound starts, its last word ends and its sound ends. */
      const reach = (close: number, r: number) => {
        const parts = partsAt(close, r, 0);
        return { head: -Math.min(...parts.map((p) => p.start)), words: spokenSpan(line, parts)!.end, tail: Math.max(...parts.map(partEnd)) };
      };
      return { n, unit, line, start, anchor, anchorEnd: span.end, partsAt, reach, maxClose: room.reduce((a, b) => a + b, 0) };
    };
    type Shape = NonNullable<ReturnType<typeof shapeOf>>;
    /** Any line's reach as it plays now, for the lines a run may not move. */
    const reachNow = (n: number) => {
      const unit = report.units[n];
      const line = lineOf(unit.key);
      if (!line || unit.placedStart === null || unit.placedEnd === null) return null;
      const parts = partsOf(edits, line, rate).filter((p) => !p.muted && !p.copy);
      if (parts.length === 0) return null;
      return { at: unit.placedStart, head: unit.placedStart - Math.min(...parts.map((p) => p.start)), words: unit.placedEnd - unit.placedStart, tail: Math.max(...parts.map(partEnd)) - unit.placedStart };
    };
    /** Seconds from one line's first word to the next one's, at least. Two speakers who talk over each other in the original may go on doing so. */
    const stepBetween = (a: { words: number; tail: number }, headB: number, na: number, nb: number) => {
      const least = Math.max(a.words + flagJoin + MARGIN, a.tail + headB);
      const [ua, ub] = [report.units[na], report.units[nb]];
      const talkOver = (ua.speaker || '') !== (ub.speaker || '') && ub.srcStart < ua.srcEnd;
      return talkOver && ua.placedStart !== null && ub.placedStart !== null ? Math.min(least, ub.placedStart - ua.placedStart) : least;
    };

    const spokenLines = report.units.map((unit, n) => ({ unit, n })).filter(({ unit }) => unit.placedStart !== null && !unit.silent).map(({ n }) => n);
    const shapes = spokenLines.map(shapeOf);
    const reaches = spokenLines.map(reachNow);
    let any = false;
    for (let a = 0; a < shapes.length; ) {
      if (!shapes[a]) {
        a++;
        continue;
      }
      let b = a;
      while (b + 1 < shapes.length && shapes[b + 1] && reaches[b] && reaches[b + 1] && reaches[b + 1]!.at - reaches[b]!.at - stepBetween(reaches[b]!, reaches[b + 1]!.head, spokenLines[b], spokenLines[b + 1]) < JAM_SLACK) b++;
      const run = shapes.slice(a, b + 1) as Shape[];
      const [first, last] = [a, b];
      a = b + 1;
      if (!run.some(({ unit }) => Math.abs(unit.offset ?? 0) > report.tolerance + EPS || (unit.overrun ?? 0) > report.tolerance + EPS)) continue;

      const before = first > 0 ? reaches[first - 1] : null;
      const after = last + 1 < reaches.length ? reaches[last + 1] : null;
      const head = run[0].reach(0, 1).head;
      const from = Math.max(head, before ? before.at + stepBetween(before, head, spokenLines[first - 1], run[0].n) : -Infinity);
      const lines: JamLine[] = run.map((shape, i) => {
        const { unit } = shape;
        const now = unit.placedStart as number;
        // Its own time, or as near it as the line may go.
        const own = mayMove(unit, shape.anchor, shape.anchorEnd, unit.srcStart, shape.anchorEnd + unit.srcStart - shape.anchor)
          ? unit.srcStart
          : Math.min(shape.anchor + limits.maxMove, Math.max(shape.anchor - limits.maxMove, unit.srcStart));
        return {
          src: unit.srcStart,
          want: Math.abs(now - unit.srcStart) <= tolerance ? now : own,
          maxClose: shape.maxClose,
          maxRate: maxRateOf(unit),
          step: (close, r) => {
            const reach = shape.reach(close, r);
            if (i + 1 < run.length) return stepBetween(reach, run[i + 1].reach(0, 1).head, shape.n, run[i + 1].n);
            return after ? stepBetween(reach, after.head, shape.n, spokenLines[last + 1]) : reach.tail;
          },
        };
      });
      const plans = jamPlans(lines, { from, to: after ? after.at : Infinity, tolerance });

      /** What a plan leaves off, measured as the report measures it, and what its changes count against it. */
      const costOf = (plan: JamPlan) => {
        let bad = 0;
        let changed = 0;
        run.forEach((shape, i) => {
          const { unit } = shape;
          const end = plan.at[i] + shape.reach(plan.close[i], plan.rate[i]).words;
          const next = i + 1 < run.length ? plan.at[i + 1] : after?.at ?? null;
          const nextSrc = base.units[shape.n + 1]?.srcStart ?? null;
          bad += lineBadness({ ...unit, offset: plan.at[i] - unit.srcStart, overrun: nextSrc === null ? 0 : Math.max(0, end - nextSrc), joinAfter: next === null ? null : next - end }, report, MARGIN);
          changed += plan.close[i] * CLOSE_COST + (plan.rate[i] - 1) * STRETCH_COST;
        });
        return bad + changed;
      };
      const ranked = plans.map((plan) => ({ plan, cost: costOf(plan) })).sort((x, y) => x.cost - y.cost).slice(0, 12);
      const near = [first - 1, last + 1].filter((k) => k >= 0 && k < spokenLines.length).map((k) => spokenLines[k]);
      const watched = [...run.map((shape) => shape.n), ...near];
      const errorsOf = (r: SyncReport) => watched.map((n) => lineBadness(r.units[n], r));
      const was = errorsOf(report);
      const fitted = errorsOf(dubBefore).map((bad) => bad <= EPS);
      for (const { plan } of ranked) {
        const tried: SyncEdits = { ...(edits ?? {}) };
        // A line that was in its place and stays there keeps its parts as they are.
        const moved = run.map((shape, i) => Math.abs(plan.at[i] - (shape.unit.placedStart as number)) > 0.002 || plan.close[i] > 0 || plan.rate[i] !== 1 || baseParts.has(shape.unit.key));
        run.forEach((shape, i) => {
          if (!moved[i]) return;
          const parts = shape.partsAt(plan.close[i], plan.rate[i], plan.at[i]);
          tried[shape.unit.key] = { ...(edits?.[shape.unit.key] ?? {}), locked: false, parts, auto: autoMark(parts) };
        });
        if (run.some((shape, i) => moved[i] && !mayMove(shape.unit, shape.anchor, shape.anchorEnd, plan.at[i], plan.at[i] + shape.reach(plan.close[i], plan.rate[i]).words))) continue;
        const triedDub = remeasureDub(dub, tried, run.filter((_, i) => moved[i]).map((shape) => shape.unit.key));
        const triedReport = triedDub.report;
        const is = errorsOf(triedReport);
        // No line that fitted before Auto-fix stops fitting, the worst line gets no worse, and the run as a whole is better.
        if (is.some((bad, k) => fitted[k] && bad > EPS && bad > was[k] + EPS) || Math.max(...is) > Math.max(...was) + EPS) continue;
        if (was.reduce((x, y) => x + y, 0) - is.reduce((x, y) => x + y, 0) < MIN_GAIN) continue;
        if (triedReport.summary.inSync < report.summary.inSync || triedReport.summary.overlaps > report.summary.overlaps) continue;
        const previous = report;
        edits = tried;
        dub = triedDub;
        report = triedReport;
        run.forEach((shape, i) => {
          if (!moved[i]) return;
          const { key } = shape.unit;
          if (!baseParts.has(key)) baseParts.set(key, shape.start);
          const move = round3(plan.at[i] - shape.anchor);
          const close = round3(plan.close[i]);
          const what = timingWords(close, Math.abs(move) < 0.005 ? 0 : move, plan.rate[i]);
          if (!what.kind && changes.get(key)?.kind !== 'take') changes.delete(key);
          else
            noteChange(shape.unit, fitLabel(previous.units[shape.n], previous), {
              kind: what.kind ?? 'take',
              move: Math.abs(move) < 0.005 ? undefined : move,
              rate: plan.rate[i] !== 1 ? plan.rate[i] : undefined,
              closed: close > 0 ? close : undefined,
            });
          log.push({ key, text: `${what.text}, placed with the lines run into it: ${fitLabel(previous.units[shape.n], previous)} → ${fitLabel(report.units[shape.n], report)}.`, result: 'kept' });
        });
        any = true;
        break;
      }
    }
    return any;
  };

  for (let pass = 0; pass < MAX_PASSES; pass++) {
    let changedThisPass = false;
    for (let n = 0; n < base.units.length; n++) {
      const unit0 = report.units[n];
      if (!isBad(unit0, report)) continue;
      const key = unit0.key;
      if (byHand.has(key)) {
        skipped.set(key, 'by_hand');
        continue;
      }
      if (pending.has(key)) {
        skipped.set(key, 'changed');
        continue;
      }
      const before = fitLabel(unit0, report);

      // 1. A take the line already has, words its own, that fits better. A take the user picked is theirs: it stays.
      const line0 = lineOf(key);
      const baseUnit = base.units[n];
      const list = line0 && baseUnit ? takesOf(takes, line0, baseUnit, rate) : null;
      if (line0 && list && list.active === SYNC_TAKE_ID && list.takes.length > 1 && !baseParts.has(key)) {
        let pick: { take: SyncTake; number: number; put: ReturnType<typeof putTake>; dub: DubMeasure; gain: number } | null = null;
        list.takes.forEach((take, i) => {
          if (take.id === list.active || take.cutOff || rejected.has(take.id)) return;
          if (!sameWords(takeWords(take), unit0.text) || !sameWords(take.text, unit0.text)) {
            if (pass === 0) log.push({ key, text: `Take ${i + 1} says other words, so it is not used.`, result: 'undone' });
            return;
          }
          const put = putTake({ bank, edits, baseReport: base, key, take });
          const tried = measureDub(put.baseReport, put.bank, put.edits);
          const gain = better(report, tried.report, n);
          if (gain !== null && gain >= MIN_GAIN && (!pick || gain > pick.gain)) pick = { take, number: i + 1, put, dub: tried, gain };
        });
        if (pick) {
          const chosen = pick as { take: SyncTake; number: number; put: ReturnType<typeof putTake>; dub: DubMeasure; gain: number };
          ({ bank, edits } = chosen.put);
          base = chosen.put.baseReport;
          dub = chosen.dub;
          report = dub.report;
          takes = { ...(takes ?? {}), [key]: { ...(takes?.[key] ?? list), active: chosen.take.id } };
          noteChange(unit0, before, { kind: 'take', takeId: chosen.take.id, takeNumber: chosen.number, ...(chosen.take.direction && { takeDirection: chosen.take.direction }) });
          log.push({ key, text: `Played take ${chosen.number}${chosen.take.direction ? ` (${chosen.take.direction})` : ''}, already in the project: ${before} → ${fitLabel(report.units[n], report)}.`, result: 'kept' });
          changedThisPass = true;
        }
      }

      // 2-4. The cheapest close-up, move and stretch that brings it in, always measured from the line as it was.
      const own = planTiming(n);
      if (own === 'skip') continue;
      if (own && own.gain >= MIN_GAIN && own.report.summary.overlaps <= report.summary.overlaps) {
        applyTiming(n, own, before);
        changedThisPass = true;
      } else if (own && pass === 0) {
        log.push({ key, text: `${own.what.text}: a line beside it got worse. Put back.`, result: 'undone' });
      }

      // 5. Still late with no room before it: the line before gives up the room, if it still fits once it has.
      const still = report.units[n];
      const late = (still.offset ?? 0) - (report.tolerance - MARGIN);
      if (n === 0 || !isBad(still, report) || late <= EPS) continue;
      const p = n - 1;
      // All the room it needs if the line before can give it; else what it can.
      const full = planTiming(p, late, true);
      const room = full && full !== 'skip' ? full : planTiming(p, late);
      if (!room || room === 'skip') continue;
      const saved = { bank, base, edits, dub, report };
      edits = room.edits;
      dub = room.dub;
      report = room.report;
      const then = planTiming(n);
      const joint = then && then !== 'skip' ? then : null;
      const gainPrev = joint ? better(saved.report, joint.report, p) : null;
      const gainHere = joint ? better(saved.report, joint.report, n) : null;
      if (joint && gainPrev !== null && gainHere !== null && gainHere >= MIN_GAIN && joint.report.summary.overlaps <= saved.report.summary.overlaps) {
        ({ bank, base, edits, dub, report } = saved);
        applyTiming(p, room, fitLabel(saved.report.units[p], saved.report), n);
        applyTiming(n, joint, before);
        changedThisPass = true;
      } else {
        ({ bank, base, edits, dub, report } = saved);
      }
    }
    if (releaseJams()) changedThisPass = true;
    if (!changedThisPass) break;
  }

  // What is still off once every pass is done, and why.
  const settled = measureEdits(base, bank, edits);
  for (const unit of settled.units) {
    if (!isBad(unit, settled)) continue;
    left.push(leftFor(unit, settled, skipped.get(unit.key), { retaken: state.retaken?.[unit.key] ?? 0, held: Boolean(state.held?.includes(unit.key)) }));
    if (!skipped.has(unit.key)) log.push({ key: unit.key, text: `Still ${fitLabel(unit, settled)}: left for you.`, result: 'left' });
  }

  // The whole dub, measured once more: never fewer lines in sync, never more playing over each other.
  const final = measureEdits(base, bank, edits);
  const worse = final.summary.inSync < dubBefore.summary.inSync || final.summary.overlaps > dubBefore.summary.overlaps;
  const list = [...changes.values()].map((change) => {
    const n = final.units.findIndex((u) => u.key === change.key);
    return { ...change, after: n === -1 ? change.after : fitLabel(final.units[n], final) };
  });
  const outcome: AutoFixOutcome = {
    at: Date.now(),
    strip: stripOf(dubBefore, worse ? dubBefore : final),
    lines: dubBefore.units.length,
    inSyncBefore: dubBefore.summary.inSync,
    inSyncAfter: worse ? dubBefore.summary.inSync : final.summary.inSync,
    badBefore,
    changes: worse ? [] : list,
    left: worse ? dubBefore.units.filter((unit) => isBad(unit, dubBefore)).map((unit) => leftFor(unit, dubBefore)) : left,
    log,
  };
  if (worse || list.length === 0) return { outcome, updates: null };
  return {
    outcome,
    updates: {
      syncBank: bank,
      syncBaseReport: base,
      syncEdits: edits && Object.keys(edits).length > 0 ? edits : null,
      syncReport: final,
      syncTakes: takes,
    },
  };
};
