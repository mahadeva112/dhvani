import { LIST_KINDS, type ListKind } from './exportView.ts';

/*
 * What is ticked in the Export window: the kinds, and the files of each. Kept
 * on this computer as an export starts, so the next dub opens with last time's
 * ticks and only Export is left to press.
 */

export interface Ticks {
  on: ListKind[];
  picks: Partial<Record<ListKind, string[]>>;
}

/** What a kind starts with: the file most people want of it. */
const START: Record<ListKind, string[]> = { video: [], srt: ['srt'], audio: ['wav'], davinci: ['package'], project: ['full'], script: ['docx'], edl: ['V1'] };

/** Every speaker of the dub: speakers have other names in the next project. */
const ALL_STEMS = 'stem:*';
const isStem = (id: string) => id.startsWith('stem:');

/** The files ticked of a kind, of those there are in this project. Never none: a kind that is ticked saves something. */
export const picksOf = (ticks: Ticks, kind: ListKind, there: string[]): string[] => {
  const kept = ticks.picks[kind] ?? [];
  const picked = there.filter((id) => kept.includes(id) || (isStem(id) && kept.includes(ALL_STEMS)));
  if (picked.length > 0) return picked;
  const start = there.filter((id) => START[kind].includes(id));
  return start.length > 0 ? start : there.slice(0, 1);
};

const inOrder = (kinds: ListKind[]) => LIST_KINDS.filter((k) => kinds.includes(k));

/** Ticks a kind, or takes its tick off. Its files stay picked for when it is ticked again. */
export const flipKind = (ticks: Ticks, kind: ListKind): Ticks => ({ ...ticks, on: ticks.on.includes(kind) ? ticks.on.filter((k) => k !== kind) : inOrder([...ticks.on, kind]) });

/** Ticks one file, or takes its tick off; the kind follows: on with its first file, off with its last. */
export const flipPick = (ticks: Ticks, kind: ListKind, id: string, there: string[]): Ticks => {
  const now = ticks.on.includes(kind) ? picksOf(ticks, kind, there) : [];
  const next = now.includes(id) ? now.filter((x) => x !== id) : there.filter((x) => x === id || now.includes(x));
  return { on: next.length > 0 ? inOrder([...ticks.on, kind]) : ticks.on.filter((k) => k !== kind), picks: { ...ticks.picks, [kind]: next } };
};

/** As kept for the next project: every speaker ticked means every speaker of that one too. */
export const forNextTime = (ticks: Ticks, there: Partial<Record<ListKind, string[]>>): Ticks => {
  const picks = { ...ticks.picks };
  for (const kind of ticks.on) {
    const offered = there[kind];
    if (!offered) continue;
    const picked = picksOf(ticks, kind, offered);
    const stems = offered.filter(isStem);
    picks[kind] = stems.length > 0 && stems.every((id) => picked.includes(id)) ? [...picked.filter((id) => !isStem(id)), ALL_STEMS] : picked;
  }
  return { on: ticks.on, picks };
};

const KEY = 'dhvani.exportTicks';

/** Last time's ticks, or null when nothing was exported yet. */
export const readTicks = (): Ticks | null => {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (!raw || !Array.isArray(raw.on)) return null;
    const picks: Ticks['picks'] = {};
    for (const kind of LIST_KINDS) {
      const ids = raw.picks?.[kind];
      if (Array.isArray(ids)) picks[kind] = ids.filter((id: unknown) => typeof id === 'string').slice(0, 60);
    }
    return { on: inOrder(raw.on), picks };
  } catch {
    return null;
  }
};

export const keepTicks = (ticks: Ticks) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(ticks));
  } catch {
    /* Not kept: the next export starts with the one it is opened on. */
  }
};
