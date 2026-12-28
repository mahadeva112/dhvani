/*
 * A project's undo history as it is saved, most of it written once.
 *
 * The history was written whole with every save: a thousand steps and ten
 * thousand versions of lines, about 20 MB, two or three times an edit, each
 * holding the page still for about 150 ms, more the longer one had been
 * editing (2026-12-27). A step or a version never changes once made, so runs
 * of them are now put in files of their own (packs), which the storage writes
 * once (services/filesApart.ts), and a save writes only what came since the
 * last pack.
 */
import { jsonText, stepFromStored, toStoredHistory, type ProjectHistory, type ProjectHistoryStep, type StoredStep } from './projectHistory.ts';

/** A run of steps or versions, as JSON in a file. */
export interface Pack {
  file: Blob;
  count: number;
  /** What JSON cannot hold (a clip's file), by its place in the run: kept in the record. */
  odd?: [number, unknown][];
}

export interface PackedHistory {
  stored: 2;
  pool: { packs: Pack[]; rest: unknown[] };
  /** The first step apart: it stays when the oldest steps go. `skip`: the steps of the first pack that went. */
  steps: { first: StoredStep; skip: number; packs: Pack[]; rest: StoredStep[] };
  at: number;
  compactedAt: number;
}

interface Known {
  pack: Pack;
  items: readonly unknown[];
}

/** The packs a project's history was last saved with or read from, and what is in each. */
export interface KnownPacks {
  pool: Known[];
  steps: Known[];
}

/** Items a pack is made of at least. */
const POOL_RUN = 256;
const STEPS_RUN = 64;
/** The newest stay out of a pack: an undo, or an edit that joins the last step, changes those. */
const NEWEST_OUT = 16;
/** Characters a pack holds at least, so that its file is kept apart from the record (APART_MIN_BYTES). */
const PACK_MIN_TEXT = 128 * 1024;

/** The packs that still hold `items`, in order: `skip` items of the first are gone, `used` items are in them. */
const stillHeld = (items: readonly unknown[], before: readonly Known[]) => {
  const packs: Known[] = [];
  let used = 0;
  let skip = 0;
  if (items.length === 0) return { packs, skip, used };
  for (const known of before) {
    let from = 0;
    if (packs.length === 0) {
      from = known.items.indexOf(items[0]);
      if (from < 0) continue;
    }
    const held = known.items.length - from;
    if (used + held > items.length) break;
    let same = true;
    for (let i = 0; same && i < held; i++) same = known.items[from + i] === items[used + i];
    if (!same) break;
    if (packs.length === 0) skip = from;
    packs.push(known);
    used += held;
  }
  return { packs, skip, used };
};

type Encoded = { text: string; odd: [number, unknown][] };

const packed = (items: readonly unknown[], before: readonly Known[], run: number, encode: (from: number, to: number) => Encoded) => {
  const { packs, skip, used } = stillHeld(items, before);
  const end = items.length - NEWEST_OUT;
  let at = used;
  while (at + run <= end) {
    let to = at + run;
    let made = encode(at, to);
    while (made.text.length < PACK_MIN_TEXT && to < end) {
      to = Math.min(end, at + (to - at) * 2);
      made = encode(at, to);
    }
    if (made.text.length < PACK_MIN_TEXT) break;
    packs.push({
      pack: { file: new Blob([made.text], { type: 'application/json' }), count: to - at, ...(made.odd.length > 0 && { odd: made.odd }) },
      items: items.slice(at, to),
    });
    at = to;
  }
  return { packs, skip, at };
};

/** Whether JSON gives `value` back as it is (a key set to undefined comes back without it, as in a .dhvani file). */
const isPlain = (value: unknown): boolean => {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value !== 'object') return false;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) if (!isPlain(value[i])) return false;
    return true;
  }
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return false;
  return Object.values(value).every((item) => item === undefined || isPlain(item));
};

const poolText = (pool: readonly unknown[]) => (from: number, to: number): Encoded => {
  const odd: [number, unknown][] = [];
  const texts: string[] = [];
  for (let i = from; i < to; i++) {
    if (isPlain(pool[i])) texts.push(jsonText(pool[i]));
    else {
      odd.push([i - from, pool[i]]);
      texts.push('null');
    }
  }
  return { text: `[${texts.join(',')}]`, odd };
};

/** Stands for "the same as in the step before". */
const SAME = 0;
type Pieces = StoredStep['segments'];
type PiecesText = (number[] | typeof SAME)[];

const piecesText = (pieces: Pieces, before: Pieces | undefined): PiecesText => pieces.map((piece, k) => (piece === before?.[k] ? SAME : Array.from(piece)));
const piecesFrom = (text: PiecesText, before: Pieces | undefined): Pieces =>
  text.map((piece, k) => {
    if (piece !== SAME) return Int32Array.from(piece);
    if (!before?.[k]) throw new Error('A step of the undo history points at one that is not there.');
    return before[k];
  });

const stepsText = (steps: readonly StoredStep[]) => (from: number, to: number): Encoded => {
  const out = steps.slice(from, to).map((step, n) => {
    const prev = n > 0 ? steps[from + n - 1] : undefined;
    const { dub } = step;
    const was = prev?.dub;
    return {
      ...step,
      segments: piecesText(step.segments, prev?.segments),
      dub: dub && {
        ...dub,
        bank: dub.bank && { rest: dub.bank.rest, lines: piecesText(dub.bank.lines, was?.bank?.lines) },
        base: dub.base && { rest: dub.base.rest, units: piecesText(dub.base.units, was?.base?.units) },
        edits: dub.edits && dub.edits === was?.edits ? SAME : dub.edits,
        takes: dub.takes && dub.takes === was?.takes ? SAME : dub.takes,
      },
    };
  });
  return { text: JSON.stringify(out), odd: [] };
};

type StepText = Omit<StoredStep, 'segments' | 'dub'> & { segments: PiecesText; dub: any };

const stepsFrom = (texts: StepText[]): StoredStep[] => {
  let prev: StoredStep | undefined;
  return texts.map((text) => {
    const { dub } = text;
    const was = prev?.dub;
    const step = {
      ...text,
      segments: piecesFrom(text.segments, prev?.segments),
      dub: dub && {
        ...dub,
        bank: dub.bank && { rest: dub.bank.rest, lines: piecesFrom(dub.bank.lines, was?.bank?.lines) },
        base: dub.base && { rest: dub.base.rest, units: piecesFrom(dub.base.units, was?.base?.units) },
        edits: dub.edits === SAME ? was!.edits : dub.edits,
        takes: dub.takes === SAME ? was!.takes : dub.takes,
      },
    } as StoredStep;
    prev = step;
    return step;
  });
};

/** `history` as it is saved, using again every pack of `before` that still holds; `known` is given back with the next save. */
export const packHistory = (history: ProjectHistory, before?: KnownPacks): { stored: PackedHistory; known: KnownPacks } => {
  const { steps: cut } = toStoredHistory(history);
  const pool = packed(history.pool, before?.pool ?? [], POOL_RUN, poolText(history.pool));
  const after = history.steps.slice(1);
  const steps = packed(after, before?.steps ?? [], STEPS_RUN, stepsText(cut.slice(1)));
  return {
    stored: {
      stored: 2,
      pool: { packs: pool.packs.map((k) => k.pack), rest: history.pool.slice(pool.at) },
      steps: { first: cut[0], skip: steps.skip, packs: steps.packs.map((k) => k.pack), rest: cut.slice(1 + steps.at) },
      at: history.at,
      compactedAt: history.compactedAt,
    },
    known: { pool: pool.packs, steps: steps.packs },
  };
};

export const isPackedHistory = (value: unknown): value is PackedHistory => Boolean(value) && typeof value === 'object' && (value as PackedHistory).stored === 2;

const read = async <T>(pack: Pack): Promise<T[]> => {
  const items = JSON.parse(await pack.file.text()) as T[];
  if (!Array.isArray(items) || items.length !== pack.count) throw new Error('A part of the undo history is not whole.');
  return items;
};

/** The history back from its saved form, and its packs for the next save. Throws when a pack cannot be read. */
export const unpackHistory = async (stored: PackedHistory): Promise<{ history: ProjectHistory; known: KnownPacks }> => {
  const known: KnownPacks = { pool: [], steps: [] };
  const pool: unknown[] = [];
  const poolRuns = await Promise.all(stored.pool.packs.map((pack) => read<unknown>(pack)));
  poolRuns.forEach((items, k) => {
    const pack = stored.pool.packs[k];
    for (const [i, value] of pack.odd ?? []) items[i] = value;
    known.pool.push({ pack, items });
    for (const item of items) pool.push(item);
  });
  for (const item of stored.pool.rest) pool.push(item);

  const steps: ProjectHistoryStep[] = [stepFromStored(stored.steps.first)];
  const stepRuns = await Promise.all(stored.steps.packs.map((pack) => read<StepText>(pack)));
  stepRuns.forEach((texts, k) => {
    const items = stepsFrom(texts).map(stepFromStored);
    known.steps.push({ pack: stored.steps.packs[k], items });
    for (const step of k === 0 ? items.slice(stored.steps.skip) : items) steps.push(step);
  });
  for (const step of stored.steps.rest) steps.push(stepFromStored(step));
  if (!(stored.at >= 0 && stored.at < steps.length)) throw new Error('The undo history is not whole.');
  return { history: { pool, steps, at: stored.at, compactedAt: stored.compactedAt }, known };
};
