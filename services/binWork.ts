import type { PictureSequence } from './pictureSequence.ts';

/*
 * What a project's Media bin is bringing in, kept while its panel is away: a
 * camera's file waits for its light copy, for minutes, and the user goes on
 * elsewhere meanwhile.
 */
export interface Bringing {
  files: File[];
  bin: string;
  asOne: PictureSequence[];
  asPictures: boolean;
}
export interface BinWork {
  busy: boolean;
  message: string | null;
  /** Numbered pictures the user has not said yet what they are, the first one first. */
  asked: { sequences: PictureSequence[]; bin: string }[];
  /** What came while it was busy. */
  waiting: Bringing[];
}

const NONE: BinWork = { busy: false, message: null, asked: [], waiting: [] };
const createBinWork = () => {
  let now = NONE;
  const listeners = new Set<() => void>();
  return {
    get: () => now,
    set: (patch: Partial<BinWork>) => {
      now = { ...now, ...patch };
      listeners.forEach((tell) => tell());
    },
    subscribe: (tell: () => void) => {
      listeners.add(tell);
      return () => void listeners.delete(tell);
    },
  };
};
export type BinWorkStore = ReturnType<typeof createBinWork>;

const all = new Map<string, BinWorkStore>();
export const binWorkOf = (project: string): BinWorkStore => {
  if (!all.has(project)) all.set(project, createBinWork());
  return all.get(project)!;
};
