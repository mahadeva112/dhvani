import { useSyncExternalStore } from 'react';
import { apiGet, apiJson } from './apiClient.ts';
import { cleanMade, cleanTransition, type MadeEffect } from './comp/made.ts';

/*
 * The effects made in Dhvani and kept on this computer
 * (server/lib/madeEffects.js), one list for the whole page: Motion's Library
 * and AI apps. What an effect is and may do is in services/comp/made.ts.
 */

/** As the file has it. One this Dhvani may not run (made in a newer one) is not shown, but never dropped from the file either. */
type Filed = { id: string } & Record<string, unknown>;
interface Kept {
  rev: number;
  effects: Filed[];
}
let kept: Kept = { rev: 0, effects: [] };
let usable: MadeEffect[] = [];
/** The transitions among them (services/joins.ts): kept in one file, listed apart. */
let transitions: MadeEffect[] = [];
const listeners = new Set<() => void>();
const show = (next: Kept) => {
  kept = next;
  usable = next.effects.map(cleanMade).filter((e): e is MadeEffect => e !== null);
  transitions = next.effects.map(cleanTransition).filter((e): e is MadeEffect => e !== null);
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const effectsNow = () => usable;
export const useEffects = () => useSyncExternalStore(subscribe, effectsNow);
export const transitionsNow = () => transitions;
export const useTransitions = () => useSyncExternalStore(subscribe, transitionsNow);
export const loadEffects = async () => {
  show(await apiGet<Kept>('/effects'));
  return usable;
};

const same = (a: string, b: string) => a.normalize('NFC').trim().toLowerCase() === b.normalize('NFC').trim().toLowerCase();
/** The one kept effect a name (or an id) means. */
export const findEffect = (all: MadeEffect[], asked: string) => all.find((e) => e.id === asked) ?? all.find((e) => same(e.name, asked));

let line: Promise<unknown> = Promise.resolve();
/** Makes one change of the list and keeps it. Changed in another window meanwhile, it is made again on that. */
const changeEffects = (change: (now: Filed[]) => Filed[]): Promise<void> => {
  const run = async () => {
    // As they are now: the page may not have asked for them yet, and must never write over them.
    await loadEffects();
    for (let tries = 0; ; tries++) {
      const next = change(kept.effects);
      try {
        show(await apiJson<Kept>('/effects', { method: 'PUT', body: { rev: kept.rev, effects: next }, retry: false }));
        return;
      } catch (err) {
        if (tries >= 3 || (err as { code?: string })?.code !== 'effects_changed') throw err;
        await loadEffects();
      }
    }
  };
  const mine = line.then(run, run);
  line = mine.catch(() => {});
  return mine;
};
/** Kept in its own place when it is there already, else first. */
export const saveEffect = (made: MadeEffect) => {
  const filed = { ...made, at: Date.now() };
  return changeEffects((now) => (now.some((e) => e.id === made.id) ? now.map((e) => (e.id === made.id ? filed : e)) : [filed, ...now]));
};
export const deleteEffect = (id: string) => changeEffects((now) => now.filter((e) => e.id !== id));
