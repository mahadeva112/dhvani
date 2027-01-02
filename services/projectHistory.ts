import type { AudioSegment, BatchJob } from '../types';
import { describeChange } from './reviewHistory.ts';
import type { SyncTake, SyncTakes } from './syncTakes.ts';

/**
 * The project's one undo history: every change to the script and to the dub
 * (Review, Edit timing, the T window, the voice changer, Sync) is a step,
 * from the first change to the last, kept with the project, so Done, closing
 * the window or the app loses nothing. Undo, Redo or a click in the History
 * list puts every one of those things back as it was at that step.
 *
 * A step holds what the project was, not the audio: lines, takes and edits
 * point at samples in the dub's bank. Between two Syncs the bank only grows
 * (takes and voice changes are added after its samples), so the bank of the
 * newest step holds the samples of every older one; all of them are one
 * "sync" (syncEpoch). A Sync makes a new bank: the one before it is kept
 * apart (services/storageService.ts, history banks), for the last
 * KEPT_SYNCS Syncs. A step of a Sync whose bank was let go keeps only its
 * script, which is how undo still goes back to the very first change.
 *
 * Each version of a cue, a bank line, a report line, a line's takes and a
 * line's edits is held once in a pool and steps point at it, so a project
 * keeps a thousand steps without a copy of the dub per step.
 */

/** What a step puts back. */
export const HISTORY_FIELDS = [
  'segments',
  'syncBank',
  'syncBaseReport',
  'syncEdits',
  'syncAudioTracks',
  'videoInserts',
  'syncTakes',
  'syncChangedVoices',
  'syncLineSeeds',
  'syncLineTakes',
  'syncTakeChoices',
  'syncDeclinedTakes',
  'syncPendingLines',
  'syncPendingWords',
  'syncSpeakerLevels',
  'syncMarkers',
  'syncSeed',
  'syncEpoch',
  'endSlide',
  'subtitleEdits',
  'captionStyle',
  'videoRuns',
  'videoTrim',
  'leadIn',
  'videoMedia',
  'videoTimelines',
  'videoTracks',
  'videoMix',
  'videoTexts',
  'videoFrame',
  'videoLooks',
  'videoCutFx',
  'videoTransform',
  'videoFormat',
  'captionCues',
  'cast',
  'speakerProfiles',
  'paceEdits',
] as const satisfies readonly (keyof BatchJob)[];

export type HistoryField = (typeof HISTORY_FIELDS)[number];
export type HistoryState = Pick<BatchJob, HistoryField>;

/** The small fields kept as one value per step. */
const OTHER_FIELDS = [
  'syncChangedVoices',
  'syncLineSeeds',
  'syncLineTakes',
  'syncTakeChoices',
  'syncDeclinedTakes',
  'syncPendingLines',
  'syncPendingWords',
  'syncSpeakerLevels',
  'syncMarkers',
  'syncAudioTracks',
  'videoInserts',
] as const satisfies readonly HistoryField[];

/**
 * Video edit, the captions, the Cast and the pace marks, each pooled on its
 * own (a step with a new text holds the old Media bin by ref). A step made
 * before they took part in Undo has none of them: going back to it leaves
 * them as they are.
 */
const EXTRA_FIELDS = [
  'endSlide',
  'subtitleEdits',
  'captionStyle',
  'videoRuns',
  'videoTrim',
  'leadIn',
  'videoMedia',
  'videoTimelines',
  'videoTracks',
  'videoMix',
  'videoTexts',
  'videoFrame',
  'videoLooks',
  'videoCutFx',
  'videoTransform',
  'videoFormat',
  'captionCues',
  'cast',
  'speakerProfiles',
  'paceEdits',
] as const satisfies readonly HistoryField[];

/** Steps kept; the oldest go first, never the first step. */
export const HISTORY_STEP_LIMIT = 1000;
/** A pause longer than this starts a new step, for changes that say they are one (typing, a slider). */
export const HISTORY_MERGE_MS = 1500;
/** A key that begins so names one run of work (a voice change over many lines): its steps are one, however long it takes. */
export const RUN_KEY = 'run:';
/** Whether a step was made by an AI app: its key begins so, a run's too. */
export const isAiStep = (key: string | undefined) => /^(run:)?ai-/.test(key ?? '');
/** The Syncs before the one playing whose bank is kept, so undo can go back past them. */
export const KEPT_SYNCS = 3;
/** Where undo stops on a project that had no history yet. */
export const FIRST_STEP_LABEL = 'Before your first change';

type Ref = number;

interface PackedDub {
  /** The Sync the step's bank belongs to; null before any. */
  epoch: string | null;
  /**
   * The seed Sync voices with, so a Sync after undo finds the lines that Sync
   * voiced. Not a change of its own: Sync sets it as it starts.
   */
  seed: number | null;
  bank: { rest: Ref; lines: Ref[] } | null;
  base: { rest: Ref; units: Ref[] } | null;
  edits: Record<string, Ref> | null;
  takes: Record<string, Ref> | null;
  other: Ref;
  /** EXTRA_FIELDS, by name; unset on a step made before they took part. */
  extra?: Record<string, Ref>;
}

export interface ProjectHistoryStep {
  label: string;
  time: number;
  /** Steps with the same key close together are one step. */
  key?: string;
  segments: Ref[];
  /** Null when only the script of this step is kept: its Sync's bank was let go. */
  dub: PackedDub | null;
}

export interface ProjectHistory {
  pool: unknown[];
  /** steps[0] is where undo stops. */
  steps: ProjectHistoryStep[];
  /** The step the project is at now. */
  at: number;
  /** The pool's size when it was last cleared of values no step uses. */
  compactedAt: number;
}

/* ---------- The pool ---------- */

/** A value's JSON, worked out once for each object. */
const jsonOf = new WeakMap<object, string>();
const json = (value: unknown) => {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'undefined';
  let text = jsonOf.get(value);
  if (text === undefined) {
    text = JSON.stringify(value) ?? 'undefined';
    jsonOf.set(value, text);
  }
  return text;
};

export const jsonText = json;

/** A pool being added to: each value found by identity first, then by content. */
const writer = (pool: unknown[]) => {
  const next = [...pool];
  const byValue = new Map<unknown, Ref>();
  let byText: Map<string, Ref> | null = null;
  pool.forEach((value, i) => byValue.set(value, i));
  const ref = (value: unknown): Ref => {
    const known = byValue.get(value);
    if (known !== undefined) return known;
    if (!byText) {
      byText = new Map();
      next.forEach((v, i) => byText!.set(json(v), i));
    }
    const text = json(value);
    let i = byText.get(text);
    if (i === undefined) {
      i = next.length;
      next.push(value);
      byText.set(text, i);
    }
    byValue.set(value, i);
    return i;
  };
  return { pool: next, ref };
};

const packMap = (value: Record<string, unknown> | null | undefined, ref: (v: unknown) => Ref) =>
  value ? Object.fromEntries(Object.entries(value).map(([key, v]) => [key, ref(v)])) : null;

const otherOf = (state: HistoryState) => Object.fromEntries(OTHER_FIELDS.map((field) => [field, state[field] ?? null]));

const pack = (state: HistoryState, ref: (v: unknown) => Ref): Omit<ProjectHistoryStep, 'label' | 'time' | 'key'> => {
  const bank = state.syncBank;
  const base = state.syncBaseReport;
  // The bank's id is where the server holds its samples, not what the dub is: the app gives it back.
  const bankRest = bank ? (({ lines: _lines, bankId: _id, ...rest }) => rest)(bank) : null;
  const baseRest = base ? (({ units: _units, ...rest }) => rest)(base) : null;
  return {
    segments: (state.segments || []).map(ref),
    dub: {
      epoch: state.syncEpoch ?? null,
      seed: state.syncSeed ?? null,
      bank: bank ? { rest: ref(bankRest), lines: bank.lines.map(ref) } : null,
      base: base ? { rest: ref(baseRest), units: base.units.map(ref) } : null,
      edits: packMap(state.syncEdits, ref),
      takes: packMap(state.syncTakes, ref),
      other: ref(otherOf(state)),
      extra: Object.fromEntries(EXTRA_FIELDS.map((field) => [field, ref(state[field] ?? null)])),
    },
  };
};

const unpackMap = <T>(value: Record<string, Ref> | null, pool: unknown[]) =>
  value ? (Object.fromEntries(Object.entries(value).map(([key, i]) => [key, pool[i]])) as Record<string, T>) : null;

/** What step `index` puts back, the bank without its id; only the script when its Sync's bank was let go. */
export const stateAt = (history: ProjectHistory, index = history.at): { state: Partial<HistoryState>; scriptOnly: boolean } => {
  const step = history.steps[index];
  const { pool } = history;
  const segments = step.segments.map((i) => pool[i]) as AudioSegment[];
  if (!step.dub) return { state: { segments }, scriptOnly: true };
  const { dub } = step;
  const other = pool[dub.other] as Record<string, unknown>;
  const state: Partial<HistoryState> = {
    segments,
    syncEpoch: dub.epoch,
    syncSeed: dub.seed,
    syncBank: dub.bank ? ({ ...(pool[dub.bank.rest] as object), lines: dub.bank.lines.map((i) => pool[i]) } as HistoryState['syncBank']) : null,
    syncBaseReport: dub.base ? ({ ...(pool[dub.base.rest] as object), units: dub.base.units.map((i) => pool[i]) } as HistoryState['syncBaseReport']) : null,
    syncEdits: unpackMap(dub.edits, pool) as HistoryState['syncEdits'],
    syncTakes: unpackMap(dub.takes, pool) as HistoryState['syncTakes'],
  };
  for (const field of OTHER_FIELDS) {
    // Older steps were made before video inserts took part in Undo.
    if (field === 'videoInserts' && !(field in other)) continue;
    (state as Record<string, unknown>)[field] = other[field] ?? null;
  }
  if (dub.extra) {
    for (const field of EXTRA_FIELDS) {
      // Unset, not null, where there was none: the app reads these as `job.cast || {}`, never as null.
      if (field in dub.extra) (state as Record<string, unknown>)[field] = pool[dub.extra[field]] ?? undefined;
      // A step from before there were several timelines is of the one there was.
      else if (field === 'videoTimelines') state.videoTimelines = undefined;
      // One from before V1 could be rearranged has it whole.
      else if (field === 'videoRuns') state.videoRuns = undefined;
      // One from before the end slide has none.
      else if (field === 'endSlide') state.endSlide = undefined;
    }
  }
  return { state, scriptOnly: false };
};

const sameRefs = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The pool without values no step uses, once enough of them have piled up. */
const compact = (history: ProjectHistory): ProjectHistory => {
  if (history.pool.length <= history.compactedAt * 2 + 256) return history;
  const used = new Map<Ref, Ref>();
  const pool: unknown[] = [];
  const move = (i: Ref) => {
    let j = used.get(i);
    if (j === undefined) {
      j = pool.length;
      used.set(i, j);
      pool.push(history.pool[i]);
    }
    return j;
  };
  const moveMap = (value: Record<string, Ref> | null) => (value ? Object.fromEntries(Object.entries(value).map(([k, i]) => [k, move(i)])) : null);
  const steps = history.steps.map((step) => ({
    ...step,
    segments: step.segments.map(move),
    dub: step.dub && {
      epoch: step.dub.epoch,
      seed: step.dub.seed,
      bank: step.dub.bank && { rest: move(step.dub.bank.rest), lines: step.dub.bank.lines.map(move) },
      base: step.dub.base && { rest: move(step.dub.base.rest), units: step.dub.base.units.map(move) },
      edits: moveMap(step.dub.edits),
      takes: moveMap(step.dub.takes),
      other: move(step.dub.other),
      ...(step.dub.extra && { extra: moveMap(step.dub.extra)! }),
    },
  }));
  return { ...history, pool, steps, compactedAt: pool.length };
};

/* ---------- Steps ---------- */

/** A history whose one step is `state`, where undo stops. */
export const startProjectHistory = (state: HistoryState, label = FIRST_STEP_LABEL, now = Date.now()): ProjectHistory => {
  const { pool, ref } = writer([]);
  const step = { ...pack(state, ref), label, time: now };
  return { pool, steps: [step], at: 0, compactedAt: pool.length };
};

/**
 * The history of a project that kept only the script's (Review's): its steps
 * as script steps, the one it was at with the dub as it is now.
 */
export const fromReviewHistory = (
  review: { pool: AudioSegment[]; steps: { cues: number[]; label: string; time: number; key?: string }[]; at: number },
  state: HistoryState
): ProjectHistory => {
  const { pool, ref } = writer([]);
  const steps: ProjectHistoryStep[] = review.steps.map((step, n) => {
    const segments = step.cues.map((i) => review.pool[i]);
    return n === review.at
      ? { ...pack({ ...state, segments }, ref), label: step.label, time: step.time, ...(step.key ? { key: step.key } : {}) }
      : { segments: segments.map(ref), dub: null, label: step.label, time: step.time, ...(step.key ? { key: step.key } : {}) };
  });
  return { pool, steps, at: Math.min(review.at, steps.length - 1), compactedAt: pool.length };
};

/** Whether the project is still as step `history.at` left it. */
export const isAt = (history: ProjectHistory, state: HistoryState) => {
  const { ref } = writer(history.pool);
  const packed = pack(state, ref);
  const step = history.steps[history.at];
  // A value new to the pool has a ref no step holds, so the refs alone tell.
  if (!sameRefs(packed.segments, step.segments)) return false;
  if (!step.dub) return true;
  // A step from before Video edit and the rest took part in Undo says nothing about them.
  const { extra: nowExtra, ...nowDub } = packed.dub!;
  const { extra: stepExtra, ...stepDub } = step.dub;
  // Nor does one from before something the project could have since (V1 rearranged, an end slide), while it has none.
  const extraNow = stepExtra && Object.fromEntries(Object.entries(nowExtra!).filter(([field]) => field in stepExtra || (state[field as HistoryField] ?? null) !== null));
  return sameRefs({ ...nowDub, seed: null }, { ...stepDub, seed: null }) && (!stepExtra || sameRefs(extraNow, stepExtra));
};

/** The history with the project as it is now as a step of its own ("Other changes") when no step has it yet. */
export const catchUpProject = (history: ProjectHistory, state: HistoryState, now = Date.now()): ProjectHistory =>
  isAt(history, state) ? history : push(history, state, { label: 'Other changes', now });

/**
 * A new step with `after`, after the one the project is at; steps undone
 * before it are dropped. A change made where the history didn't see it (the
 * project differs from the step it is at) first becomes a step of its own,
 * "Other changes", so undo never loses it. With `key`, a step right after one
 * with the same key, while nothing is undone, joins it.
 */
export const recordProjectStep = (
  history: ProjectHistory | null | undefined,
  before: HistoryState,
  after: HistoryState,
  { label, key, now = Date.now() }: { label: string; key?: string; now?: number }
): ProjectHistory => {
  let h = history ?? startProjectHistory(before, FIRST_STEP_LABEL, now);
  if (history && !isAt(history, before)) h = push(h, before, { label: 'Other changes', now });
  return push(h, after, { label, key, now });
};

/** The step the project is at, with `state` as what it left: something it was waiting for came in (a take's words timed). No step of its own, and the steps undone stay. */
export const amendProjectStep = (history: ProjectHistory, state: HistoryState): ProjectHistory => {
  const { pool, ref } = writer(history.pool);
  const steps = [...history.steps];
  steps[history.at] = { ...steps[history.at], ...pack(state, ref) };
  return compact({ ...history, pool, steps });
};

const push = (history: ProjectHistory, state: HistoryState, { label, key, now }: { label: string; key?: string; now: number }): ProjectHistory => {
  const { pool, ref } = writer(history.pool);
  const packed = pack(state, ref);
  const steps = history.steps.slice(0, history.at + 1);
  const last = steps[steps.length - 1];
  const nothingUndone = history.at === history.steps.length - 1;
  if (key && nothingUndone && steps.length > 1 && last.key === key && (key.startsWith(RUN_KEY) || now - last.time < HISTORY_MERGE_MS)) {
    steps[steps.length - 1] = { ...last, ...packed, time: now };
  } else {
    steps.push({ ...packed, label, time: now, ...(key ? { key } : {}) });
  }
  if (steps.length > HISTORY_STEP_LIMIT) steps.splice(1, steps.length - HISTORY_STEP_LIMIT);
  return compact({ pool, steps, at: steps.length - 1, compactedAt: history.compactedAt });
};

/** The history at step `index`, or null when there is no such step or it is there already. */
export const moveTo = (history: ProjectHistory, index: number): ProjectHistory | null =>
  index < 0 || index >= history.steps.length || index === history.at ? null : { ...history, at: index };

const hasScript = (value: unknown) => {
  const seg = value as { textTarget?: string; targetText?: string } | null;
  return Boolean((seg?.textTarget || seg?.targetText || '').trim());
};

/**
 * The lowest step Undo (the button, Ctrl+Z) goes to, so Undo never takes the
 * page away: with a dub, the first step that has one; before the dub, the
 * first step with a script. Going past the dub took it out of the project and
 * the app back to the transcript, where there is no Redo. The History list
 * still goes to any step. When no step qualifies, the step the project is at.
 */
export const undoFloor = (history: ProjectHistory, hasDub: boolean): number => {
  const first = history.steps.findIndex((step) => (hasDub ? Boolean(step.dub?.epoch) : step.segments.some((ref) => hasScript(history.pool[ref]))));
  return first < 0 ? history.at : Math.min(first, history.at);
};

/**
 * Where the script comes from once a step's cues are back. The user's own
 * script gone with the step (no dub words, no dub) leaves the transcript
 * waiting for one again; words back on a waiting transcript are that script.
 */
export const sourceAtStep = (source: BatchJob['targetSource'], segments: AudioSegment[], hasDub: boolean): BatchJob['targetSource'] => {
  const words = segments.some(hasScript);
  if (source === 'custom' && !words && !hasDub) return 'pending';
  return source === 'pending' && words ? 'custom' : source;
};

/** What Undo and Redo would do, by the steps' names; null where there is nothing to do. `floor`: the lowest step Undo goes to. */
export const historyLabels = (history: ProjectHistory | null | undefined, floor = 0) => ({
  undo: history && history.at > floor ? history.steps[history.at].label : null,
  redo: history && history.at < history.steps.length - 1 ? history.steps[history.at + 1].label : null,
});

/** The steps as the History list shows them. */
export const historyEntries = (history: ProjectHistory | null | undefined) =>
  (history?.steps || []).map((step) => ({ label: step.label, time: step.time, scriptOnly: !step.dub }));

/* ---------- On disk ---------- */

/** Refs a stored list is cut into: a piece the step before has the same is that step's piece. */
const PIECE = 64;
type Pieces = Int32Array[];

const piecesOf = (refs: Ref[], before: Pieces | undefined): Pieces => {
  const out: Pieces = [];
  for (let at = 0, k = 0; at < refs.length; at += PIECE, k++) {
    const end = Math.min(refs.length, at + PIECE);
    const prev = before?.[k];
    let same = prev !== undefined && prev.length === end - at;
    for (let i = at; same && i < end; i++) if (prev![i - at] !== refs[i]) same = false;
    out.push(same ? prev! : Int32Array.from(refs.slice(at, end)));
  }
  return out;
};

/** A step's takes or edits (key to ref): the step before's own object when they are the same. */
const mapLike = (refs: Record<string, Ref> | null, before: Record<string, Ref> | null | undefined) => {
  if (!refs || !before || refs === before) return refs;
  const keys = Object.keys(refs);
  if (keys.length !== Object.keys(before).length) return refs;
  for (const key of keys) if (before[key] !== refs[key]) return refs;
  return before;
};

const refsOf = (pieces: Pieces): Ref[] => {
  const out: Ref[] = [];
  for (const piece of pieces) for (let i = 0; i < piece.length; i++) out.push(piece[i]);
  return out;
};

/**
 * A history as it is written to disk. Each step's lists of refs (a cue, bank
 * line and report line each) are cut into pieces, and a piece that is the
 * same as the step before's is that very piece, as are its takes and edits
 * when they are the same: IndexedDB writes an object held twice once. A thousand steps of a 1500-line synced project hold four
 * and a half million refs, nearly all repeats of the step before, and wrote
 * them all with every save; now about one piece a step is new.
 */
export interface StoredProjectHistory {
  stored: 1;
  pool: unknown[];
  steps: (Omit<ProjectHistoryStep, 'segments' | 'dub'> & {
    segments: Pieces;
    dub: (Omit<PackedDub, 'bank' | 'base'> & { bank: { rest: Ref; lines: Pieces } | null; base: { rest: Ref; units: Pieces } | null }) | null;
  })[];
  at: number;
  compactedAt: number;
}

export type StoredStep = StoredProjectHistory['steps'][number];

/** Steps already in their stored form: a step never changes, so each is cut once. */
const storedSteps = new WeakMap<ProjectHistoryStep, StoredStep>();

export const toStoredHistory = (history: ProjectHistory): StoredProjectHistory => {
  let before: StoredStep | undefined;
  const steps = history.steps.map((step) => {
    let out = storedSteps.get(step);
    if (!out) {
      const prev = before;
      out = {
        ...step,
        segments: piecesOf(step.segments, prev?.segments),
        dub: step.dub && {
          ...step.dub,
          bank: step.dub.bank && { rest: step.dub.bank.rest, lines: piecesOf(step.dub.bank.lines, prev?.dub?.bank?.lines) },
          base: step.dub.base && { rest: step.dub.base.rest, units: piecesOf(step.dub.base.units, prev?.dub?.base?.units) },
          edits: mapLike(step.dub.edits, prev?.dub?.edits),
          takes: mapLike(step.dub.takes, prev?.dub?.takes),
        },
      };
      storedSteps.set(step, out);
    }
    before = out;
    return out;
  });
  return { stored: 1, pool: history.pool, steps, at: history.at, compactedAt: history.compactedAt };
};

export const isStoredHistory = (value: unknown): value is StoredProjectHistory =>
  Boolean(value) && typeof value === 'object' && (value as StoredProjectHistory).stored === 1 && Array.isArray((value as StoredProjectHistory).steps);

export const stepFromStored = (step: StoredStep): ProjectHistoryStep => ({
  ...step,
  segments: refsOf(step.segments),
  dub: step.dub && {
    ...step.dub,
    bank: step.dub.bank && { rest: step.dub.bank.rest, lines: refsOf(step.dub.bank.lines) },
    base: step.dub.base && { rest: step.dub.base.rest, units: refsOf(step.dub.base.units) },
  },
});

export const fromStoredHistory = (stored: StoredProjectHistory): ProjectHistory => ({
  pool: stored.pool,
  steps: stored.steps.map(stepFromStored),
  at: stored.at,
  compactedAt: stored.compactedAt,
});

/**
 * The project's cues, bank lines, report lines, takes and edits as the very
 * objects the step it is at holds, where they are the same: read from a
 * .dhvani file (JSON) they are copies, and a copy is written to disk a second
 * time with every save and found in the history by its text, not by itself.
 * Only the fields that change are returned.
 */
export const shareWithHistory = (state: Partial<HistoryState>, history: ProjectHistory): Partial<HistoryState> => {
  const step = history.steps[history.at];
  if (!step) return {};
  const { pool } = history;
  const same = (value: unknown, ref: Ref | undefined) => {
    const kept = ref === undefined ? undefined : pool[ref];
    return kept !== undefined && kept !== value && json(kept) === json(value) ? kept : value;
  };
  const list = <T>(values: T[] | null | undefined, refs: Ref[] | undefined) => {
    if (!values || !refs || values.length !== refs.length) return null;
    let changed = false;
    const out = values.map((value, i) => {
      const next = same(value, refs[i]) as T;
      if (next !== value) changed = true;
      return next;
    });
    return changed ? out : null;
  };
  const map = <T>(values: Record<string, T> | null | undefined, refs: Record<string, Ref> | null | undefined) => {
    if (!values || !refs) return null;
    let changed = false;
    const out = Object.fromEntries(
      Object.entries(values).map(([key, value]) => {
        const next = same(value, refs[key]) as T;
        if (next !== value) changed = true;
        return [key, next];
      })
    );
    return changed ? out : null;
  };
  const out: Partial<HistoryState> = {};
  const segments = list(state.segments, step.segments);
  if (segments) out.segments = segments;
  const dub = step.dub;
  if (!dub || (state.syncEpoch ?? null) !== dub.epoch) return out;
  const lines = list(state.syncBank?.lines, dub.bank?.lines);
  if (lines && state.syncBank) out.syncBank = { ...state.syncBank, lines };
  const units = list(state.syncBaseReport?.units, dub.base?.units);
  if (units && state.syncBaseReport) out.syncBaseReport = { ...state.syncBaseReport, units } as HistoryState['syncBaseReport'];
  const takes = map(state.syncTakes, dub.takes);
  if (takes) out.syncTakes = takes as HistoryState['syncTakes'];
  const edits = map(state.syncEdits, dub.edits);
  if (edits) out.syncEdits = edits as HistoryState['syncEdits'];
  return out;
};

/* ---------- Syncs ---------- */

/** The Syncs the steps' banks belong to, newest last (by the last step of each). */
export const epochsIn = (history: ProjectHistory): string[] => {
  const last = new Map<string, number>();
  history.steps.forEach((step, n) => {
    if (step.dub?.epoch) last.set(step.dub.epoch, n);
  });
  return [...last.entries()].sort((a, b) => a[1] - b[1]).map(([epoch]) => epoch);
};

/**
 * Lets go of the Syncs before the KEPT_SYNCS newest besides `current`: their
 * steps keep only their script. Returns the history and the Syncs let go,
 * whose banks can be deleted.
 */
export const keepRecentSyncs = (history: ProjectHistory, current: string | null | undefined, keep = KEPT_SYNCS) => {
  const others = epochsIn(history).filter((epoch) => epoch !== current);
  const dropped = others.slice(0, Math.max(0, others.length - keep));
  if (dropped.length === 0) return { history, dropped };
  const gone = new Set(dropped);
  const steps = history.steps.map((step) => (step.dub?.epoch && gone.has(step.dub.epoch) ? { ...step, dub: null } : step));
  return { history: compact({ ...history, steps }), dropped };
};

/* ---------- What a step did, in words ---------- */

const activeOf = (line: { takes: SyncTake[]; active: string } | undefined) => line?.takes.find((take) => take.id === line.active);

const takeName = (line: { takes: SyncTake[]; active: string }) => {
  if (line.active === 'sync') return 'Sync take';
  const n = line.takes.filter((take) => take.id !== 'sync').findIndex((take) => take.id === line.active);
  return n < 0 ? 'a take' : `Take ${n + 1}`;
};

const changedKeys = (a: Record<string, unknown> | null | undefined, b: Record<string, unknown> | null | undefined) =>
  [...new Set([...Object.keys(a || {}), ...Object.keys(b || {})])].filter((key) => a?.[key] !== b?.[key] && json(a?.[key]) !== json(b?.[key]));

/**
 * A change to a list of things with ids (texts, looks, clips): added, deleted,
 * or one of them changed, whose changes close together join (a slider drag).
 */
const listChange = (
  before: readonly { id: string }[] | null | undefined,
  after: readonly { id: string }[] | null | undefined,
  one: string,
  many: string,
  key: string
): { label: string; key?: string } => {
  const a = new Map((before || []).map((item) => [item.id, item]));
  const b = new Map((after || []).map((item) => [item.id, item]));
  const added = [...b.keys()].filter((id) => !a.has(id));
  const gone = [...a.keys()].filter((id) => !b.has(id));
  const Cap = (word: string) => word[0].toUpperCase() + word.slice(1);
  if (added.length > 0 && gone.length === 0) return { label: added.length === 1 ? `Add ${one}` : `Add ${added.length} ${many}` };
  if (gone.length > 0 && added.length === 0) return { label: gone.length === 1 ? `Delete ${one}` : `Delete ${gone.length} ${many}` };
  if (added.length > 0) return { label: Cap(many) };
  const edited = [...b.keys()].filter((id) => a.get(id) !== b.get(id) && json(a.get(id)) !== json(b.get(id)));
  if (edited.length === 1) return { label: Cap(one), key: `${key}:${edited[0]}` };
  return { label: Cap(many), key };
};

/** Words and looks being typed or tried join into one step; each trim, move, cut and join on the timeline is its own, as in Resolve. */
const captionChange = (before: HistoryState['subtitleEdits'], after: HistoryState['subtitleEdits']): { label: string; key?: string } => {
  for (const [name, edit] of Object.entries(after ?? {})) {
    const was = before?.[name]?.cues;
    if (!was && edit.cues.some((cue) => cue.placed || cue.voice)) return { label: 'Caption timing' };
    if (!was || was === edit.cues) continue;
    if (edit.cues.length > was.length) return { label: 'Caption cut or added' };
    if (edit.cues.length < was.length) return { label: 'Caption joined or removed' };
    if (edit.cues.some((cue, n) => cue.start !== was[n].start || cue.end !== was[n].end)) return { label: 'Caption timing' };
  }
  return { label: 'Captions', key: 'captions' };
};

/**
 * What a change did, in a few words, and the key that joins it with the next
 * one like it; null when it changed nothing a step puts back.
 */
export const describeProjectChange = (before: HistoryState, after: HistoryState): { label: string; key?: string } | null => {
  const changed = HISTORY_FIELDS.filter((field) => field !== 'syncSeed' && before[field] !== after[field] && json(before[field]) !== json(after[field]));
  if (changed.length === 0) return null;
  const segments = after.segments || [];
  const lineOf = (key: string) => {
    const i = segments.findIndex((seg) => String(seg.id) === key);
    return i < 0 ? `line ${key}` : `line ${i + 1}`;
  };
  const Line = (key: string) => lineOf(key).replace(/^l/, 'L');
  const lines = (keys: string[]) => (keys.length === 1 ? lineOf(keys[0]) : `${keys.length} lines`);

  if (changed.includes('syncEpoch') && after.syncBank && before.syncBank) return { label: 'Sync again' };
  if (changed.includes('syncEpoch') && after.syncBank) return { label: 'Sync' };
  if (changed.includes('syncEpoch') && !after.syncBank && before.syncBank) return { label: 'Voice changer: the whole dub' };

  if (changed.includes('syncTakes')) {
    const keys = changedKeys(before.syncTakes as SyncTakes, after.syncTakes as SyncTakes);
    const voiced = keys.filter((key) => {
      const was = activeOf(before.syncTakes?.[key]);
      const now = activeOf(after.syncTakes?.[key]);
      return Boolean(now?.voiceId && now.voiceId !== was?.voiceId);
    });
    if (voiced.length > 0 && voiced.length === keys.length) return { label: `Voice change on ${lines(voiced)}` };
    const picked = keys.filter((key) => (before.syncTakes?.[key]?.active ?? 'sync') !== (after.syncTakes?.[key]?.active ?? 'sync'));
    if (picked.length === 1) return { label: `${Line(picked[0])}: ${takeName(after.syncTakes![picked[0]])} in the dub` };
    if (picked.length > 1) return { label: `Takes in the dub on ${picked.length} lines` };
    const grew = keys.filter((key) => (after.syncTakes?.[key]?.takes.length ?? 0) > (before.syncTakes?.[key]?.takes.length ?? 0));
    if (grew.length > 0) return { label: `New take of ${lines(grew)}` };
    return { label: `Takes of ${lines(keys)}` };
  }
  if (changed.includes('segments')) {
    const a = before.segments || [];
    const moved = a.length === segments.length ? segments.map((_, i) => i).filter((i) => json(a[i]?.dubPlace) !== json(segments[i]?.dubPlace)) : [];
    if (moved.length > 0 && moved.every((i) => json({ ...a[i], dubPlace: null }) === json({ ...segments[i], dubPlace: null }))) {
      return moved.length === 1
        ? { label: `Move line ${moved[0] + 1} on the dub lane`, key: `place:${segments[moved[0]].id}` }
        : { label: `Move ${moved.length} lines on the dub lane` };
    }
    const change = describeChange(a, segments);
    if (change) return change;
  }
  if (changed.includes('syncLineSeeds')) {
    const keys = changedKeys(before.syncLineSeeds, after.syncLineSeeds).filter((key) => after.syncLineSeeds?.[key] !== undefined);
    if (keys.length > 0) return { label: `Retake ${lines(keys)} at the next Sync` };
  }
  if (changed.includes('videoTimelines')) return { label: 'Timeline' };
  if (changed.includes('endSlide') && before.endSlide?.on !== after.endSlide?.on && !changed.includes('syncBank')) return { label: after.endSlide?.on ? 'End slide' : 'End slide taken off' };
  if (changed.includes('syncTakeChoices')) return { label: `Take chosen for ${lines(changedKeys(before.syncTakeChoices, after.syncTakeChoices))}` };
  if (changed.includes('syncEdits')) return { label: 'Audio edit' };
  if (changed.includes('syncSpeakerLevels')) return { label: 'Speaker level', key: 'levels' };
  if (changed.includes('syncMarkers')) return { label: 'Markers', key: 'markers' };
  if (changed.includes('syncAudioTracks')) {
    // A fader or a knob of the mixer on the way: one step, as the mix's own.
    const ids = (tracks: HistoryState['syncAudioTracks']) => (tracks ?? []).map((t) => `${t.id}:${t.name}:${t.place ?? ''}`).join();
    if (changed.every((k) => k === 'syncAudioTracks' || k === 'videoMix') && ids(before.syncAudioTracks) === ids(after.syncAudioTracks)) return { label: 'Track sound', key: 'trackSound' };
    return { label: 'Tracks' };
  }
  if (changed.includes('videoInserts')) return listChange(before.videoInserts, after.videoInserts, 'clip', 'clips', 'insert');
  if (changed.includes('syncChangedVoices')) return { label: 'Voice changer' };
  if (changed.includes('videoTexts') && before.videoTexts && after.videoTexts && before.videoTexts.length === after.videoTexts.length) {
    // Trimmed or moved in time: a step of its own each time, as the captions'.
    const was = new Map(before.videoTexts.map((t) => [t.id, t]));
    if (after.videoTexts.every((t) => was.has(t.id)) && after.videoTexts.some((t) => t.start !== was.get(t.id)!.start || t.end !== was.get(t.id)!.end)) return { label: 'Text timing' };
  }
  if (changed.includes('videoTexts')) return listChange(before.videoTexts, after.videoTexts, 'text', 'texts', 'text');
  if (changed.includes('videoLooks')) return listChange(before.videoLooks, after.videoLooks, 'look', 'looks', 'look');
  if (changed.includes('videoCutFx')) return listChange(before.videoCutFx, after.videoCutFx, 'cut effect', 'cut effects', 'cut effect');
  if (changed.includes('videoMedia')) return listChange(before.videoMedia, after.videoMedia, 'media', 'media', 'media');
  if (changed.includes('subtitleEdits')) return captionChange(before.subtitleEdits, after.subtitleEdits);
  if (changed.includes('captionStyle')) return { label: 'Caption look', key: 'captionStyle' };
  if (changed.includes('videoTransform')) {
    // Only its fades, or something else of V1's too.
    const rest = (t: typeof before.videoTransform) => JSON.stringify({ ...t, fades: undefined, rendered: undefined });
    const fades = JSON.stringify(before.videoTransform?.fades ?? []) !== JSON.stringify(after.videoTransform?.fades ?? []);
    return fades && (rest(before.videoTransform) === rest(after.videoTransform) || !before.videoTransform || !after.videoTransform) ? { label: 'V1 fade', key: 'videoFades' } : { label: 'V1 transform', key: 'videoTransform' };
  }
  if (changed.includes('videoFrame')) return { label: 'Frame', key: 'videoFrame' };
  if (changed.includes('videoMix')) return { label: 'Video sound mix', key: 'videoMix' };
  if (changed.includes('videoRuns')) return { label: 'V1 pieces' };
  if (changed.includes('videoTrim')) return { label: 'Video trim', key: 'videoTrim' };
  if (changed.includes('leadIn')) return { label: 'Lead-in', key: 'leadIn' };
  if (changed.includes('videoTracks')) return { label: 'Video tracks' };
  if (changed.includes('cast') || changed.includes('speakerProfiles')) return { label: 'Cast', key: 'cast' };
  if (changed.includes('paceEdits')) return { label: 'Pace and pauses', key: 'pace' };
  return { label: 'Change' };
};
