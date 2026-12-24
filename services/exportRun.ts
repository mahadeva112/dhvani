import type { ListKind } from './exportView.ts';

/*
 * One press of Export: every ticked file, made one after another. One that
 * fails says why and the rest still go; Stop ends the one being made and
 * leaves the others. It lives outside the window's parts, so what is looked at
 * meanwhile does not matter.
 */

/** What a file is made with: when to stop, and a word on how it goes. */
export interface MakeContext {
  signal: AbortSignal;
  /** 0 to 1, for one that takes long. */
  share: (n: number) => void;
  /** What it is doing: "Drawing the captions". */
  step: (text: string) => void;
}

/** A file that was saved. */
export interface Made {
  /** Its name as saved, when it is not the one asked for (that was taken). */
  name?: string;
  /** Its size, or what is worth knowing about it. */
  note?: string;
  /** Shows it in its folder. */
  reveal?: () => Promise<unknown>;
  /** What can be done with it next, drawn under its row. */
  more?: unknown;
}

/** Not saved because one is there already, and only the user can say it may be written over: `replace` makes it after all. */
export class TakenError extends Error {
  replace: ExportJob['make'];
  constructor(message: string, replace: ExportJob['make']) {
    super(message);
    this.name = 'TakenError';
    this.replace = replace;
  }
}

export interface ExportJob {
  kind: ListKind;
  name: string;
  /** How many files it is, when it is a folder of them. */
  count?: number;
  make: (ctx: MakeContext) => Promise<Made>;
}

export interface RunItem extends ExportJob {
  state: 'waiting' | 'making' | 'saved' | 'failed' | 'stopped';
  share: number | null;
  step?: string;
  error?: string;
  /** One is there already: makes it over that one. */
  replace?: ExportJob['make'];
  made?: Made;
}

export interface ExportRun {
  items: RunItem[];
  going: boolean;
}

let run: ExportRun | null = null;
let stopper: AbortController | null = null;
const listeners = new Set<() => void>();
const set = (next: ExportRun | null) => {
  run = next;
  listeners.forEach((f) => f());
};

export const subscribeRun = (f: () => void) => {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
};
export const currentRun = () => run;

/** Works through the ones waiting. Only one run at a time. */
const work = async (): Promise<ExportRun> => {
  const abort = new AbortController();
  stopper = abort;
  // The run it began with: one put away meanwhile is not written to any more.
  const mine = () => stopper === abort;
  const patch = (at: number, change: Partial<RunItem>) => {
    if (run && mine()) set({ ...run, items: run.items.map((item, i) => (i === at ? { ...item, ...change } : item)) });
  };
  for (let at = 0; run && mine() && at < run.items.length; at++) {
    const item: RunItem = run.items[at];
    if (item.state !== 'waiting') continue;
    if (abort.signal.aborted) {
      patch(at, { state: 'stopped' });
      continue;
    }
    patch(at, { state: 'making', share: null, step: undefined });
    try {
      const made = await item.make({ signal: abort.signal, share: (share) => patch(at, { share }), step: (step) => patch(at, { step }) });
      patch(at, { state: 'saved', made, share: 1, step: undefined });
    } catch (err) {
      if (abort.signal.aborted) patch(at, { state: 'stopped', share: null, step: undefined });
      else patch(at, { state: 'failed', error: err instanceof Error ? err.message : String(err), replace: err instanceof TakenError ? err.replace : undefined, share: null, step: undefined });
    }
  }
  const ended: ExportRun = { items: run?.items ?? [], going: false };
  if (run && mine()) set(ended);
  if (mine()) stopper = null;
  return ended;
};

/** Makes the files. Null when others are still being made. */
export const startRun = (jobs: ExportJob[]): Promise<ExportRun> | null => {
  if (run?.going || jobs.length === 0) return null;
  set({ items: jobs.map((job) => ({ ...job, state: 'waiting', share: null })), going: true });
  return work();
};

const again = (change: (item: RunItem) => RunItem) => {
  if (!run || run.going) return null;
  set({ items: run.items.map(change), going: true });
  return work();
};
/** The failed and stopped ones once more; the saved ones stay saved, and those that are there already are not asked for again. */
export const tryAgain = () => again((item) => (item.state === 'saved' || item.replace ? item : { ...item, state: 'waiting', error: undefined, share: null }));
/** Those that are there already, written over. */
export const replaceTaken = () => again((item) => (item.replace ? { ...item, make: item.replace, replace: undefined, state: 'waiting', error: undefined, share: null } : item));

export const stopRun = () => stopper?.abort();

/** Puts the run away: back to the list. One still going is stopped. */
export const clearRun = () => {
  stopper?.abort();
  stopper = null;
  if (run) set(null);
};

/** How many files there are, and how many of them are saved. */
export const countOf = (of: ExportRun): { all: number; saved: number } => {
  const sum = (items: RunItem[]) => items.reduce((n, item) => n + (item.count ?? 1), 0);
  return { all: sum(of.items), saved: sum(of.items.filter((item) => item.state === 'saved')) };
};

/** How far one kind's files are, together: 0 to 1; null when the run has none of it. */
export const shareOfKind = (of: ExportRun, kind: ListKind): number | null => {
  const mine = of.items.filter((item) => item.kind === kind);
  return mine.length === 0 ? null : mine.reduce((sum, item) => sum + (item.state === 'saved' ? 1 : item.state === 'making' ? item.share ?? 0 : 0), 0) / mine.length;
};
