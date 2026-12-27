import { autoDirect, type AutoFixLimits, type AutoFixResult, type AutoFixState } from './autoDirector.ts';
import type { SyncUnitReport } from './syncService';
import type { SyncBankLine, SyncLineEdit } from './syncEditModel';
import type { SyncTakes } from './syncTakes';

/**
 * Auto-fix off the page: autoDirect in a Worker (autoFixWorker.ts), so the
 * window goes on answering while a long dub's lines are tried. On a dub of
 * 1471 lines it once held the page still for 39 seconds.
 *
 * What a Worker answers with is a copy, and the app tells a line that was
 * not touched by it being the same object. So the answer names what is as it
 * was in the project, and the project's own is put back there.
 */

/** A list's item: its place in the project's own list when it is the same one, or the new one. */
type Item<T> = number | { new: T };
/** A record's entry: true when it is the project's own. */
type Entry<T> = true | { new: T };

const packList = <T>(list: T[], own: T[]): Item<T>[] => list.map((item, i) => (item === own[i] ? i : { new: item }));
const unpackList = <T>(list: Item<T>[], own: T[]): T[] => list.map((item) => (typeof item === 'number' ? own[item] : item.new));

const packRecord = <T>(record: Record<string, T>, own: Record<string, T> | null | undefined): [string, Entry<T>][] =>
  Object.entries(record).map(([key, value]) => [key, own?.[key] === value ? true : { new: value }]);
const unpackRecord = <T>(entries: [string, Entry<T>][], own: Record<string, T> | null | undefined): Record<string, T> =>
  Object.fromEntries(entries.map(([key, value]) => [key, value === true ? (own as Record<string, T>)[key] : value.new]));

type Updates = NonNullable<AutoFixResult['updates']>;

export interface PackedAutoFix {
  outcome: AutoFixResult['outcome'];
  updates: {
    /** Null: the project's own bank, report or takes, as they were. */
    bank: { rest: Omit<Updates['syncBank'], 'lines'>; lines: Item<SyncBankLine>[] } | null;
    base: { rest: Omit<Updates['syncBaseReport'], 'units'>; units: Item<SyncUnitReport>[] } | null;
    edits: [string, Entry<SyncLineEdit>][] | null;
    report: { rest: Omit<Updates['syncReport'], 'units'>; units: Item<SyncUnitReport>[] };
    takes: [string, Entry<SyncTakes[string]>][] | null;
    /** The takes are the project's own. */
    sameTakes: boolean;
  } | null;
}

export const packAutoFix = (state: AutoFixState, { outcome, updates }: AutoFixResult): PackedAutoFix => {
  if (!updates) return { outcome, updates: null };
  const { syncBank, syncBaseReport, syncEdits, syncReport, syncTakes } = updates;
  const { lines, ...bank } = syncBank;
  const { units: baseUnits, ...base } = syncBaseReport;
  const { units, ...report } = syncReport;
  const sameTakes = syncTakes === (state.syncTakes ?? null);
  return {
    outcome,
    updates: {
      bank: syncBank === state.syncBank ? null : { rest: bank, lines: packList(lines, state.syncBank.lines) },
      base: syncBaseReport === state.syncBaseReport ? null : { rest: base, units: packList(baseUnits, state.syncBaseReport.units) },
      edits: syncEdits && packRecord(syncEdits, state.syncEdits),
      report: { rest: report, units: packList(units, state.syncBaseReport.units) },
      takes: sameTakes || !syncTakes ? null : packRecord(syncTakes, state.syncTakes),
      sameTakes,
    },
  };
};

export const unpackAutoFix = (state: AutoFixState, { outcome, updates }: PackedAutoFix): AutoFixResult => {
  if (!updates) return { outcome, updates: null };
  const own = state.syncBaseReport.units;
  return {
    outcome,
    updates: {
      syncBank: updates.bank ? { ...updates.bank.rest, lines: unpackList(updates.bank.lines, state.syncBank.lines) } : state.syncBank,
      syncBaseReport: updates.base ? { ...updates.base.rest, units: unpackList(updates.base.units, own) } : state.syncBaseReport,
      syncEdits: updates.edits && unpackRecord(updates.edits, state.syncEdits),
      syncReport: { ...updates.report.rest, units: unpackList(updates.report.units, own) },
      syncTakes: updates.sameTakes ? state.syncTakes ?? null : updates.takes && unpackRecord(updates.takes, state.syncTakes),
    },
  };
};

/** autoDirect, off the page where there is a Worker; on the page when it could not run there. */
export const autoDirectOffPage = async (state: AutoFixState, limits: AutoFixLimits): Promise<AutoFixResult> => {
  const packed = await new Promise<PackedAutoFix | null>((resolve, reject) => {
    if (typeof Worker === 'undefined' || typeof window === 'undefined') return resolve(null);
    let worker: Worker;
    try {
      worker = new Worker(new URL('./autoFixWorker.ts', import.meta.url), { type: 'module' });
    } catch {
      return resolve(null);
    }
    worker.onmessage = (event: MessageEvent<{ packed?: PackedAutoFix; error?: string }>) => {
      worker.terminate();
      if (event.data.packed) resolve(event.data.packed);
      else reject(new Error(event.data.error || 'Auto-fix stopped.'));
    };
    // The Worker itself failed (it could not load): the page does it instead.
    worker.onerror = (event) => {
      event.preventDefault();
      worker.terminate();
      resolve(null);
    };
    try {
      worker.postMessage({ state, limits });
    } catch {
      worker.terminate();
      resolve(null);
    }
  });
  return packed ? unpackAutoFix(state, packed) : autoDirect(state, limits);
};

let pointerHeld = false;
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', () => (pointerHeld = true), true);
  for (const over of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(over, () => (pointerHeld = false), true);
}

/**
 * Once no mouse button is held: a line being dragged is put down from where
 * the dub was when the drag began, so nothing may change under it.
 */
export const pointerFree = async () => {
  while (pointerHeld) await new Promise((resolve) => setTimeout(resolve, 60));
};
