/*
 * Where each project's playhead was, on this computer: a project opened again,
 * after Dhvani was closed or the page read anew too, starts where the user
 * left it, not at 0:00 (user, 2026-12-29). Not part of the project: no save of
 * it, no Undo step, and it isn't working on it.
 */

export interface LastPlaceStore {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

const KEY = 'dhvani.lastPlace.v1:';
/** This near the start (s), it is the start: nothing to keep. */
const START = 0.5;
/** While playing, where it is now is kept this often, for a Dhvani that closes without warning. */
export const KEEP_MS = 5000;

const local = (): LastPlaceStore | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
};

export const keepLastPlace = (projectId: string, time: number, store = local()) => {
  if (!Number.isFinite(time)) return;
  try {
    if (Math.abs(time) < START) store?.removeItem(KEY + projectId);
    else store?.setItem(KEY + projectId, String(Math.round(time * 1000) / 1000));
  } catch {
    // Full, or not allowed: the project opens at its start, as before.
  }
};

/** 0 when nothing is kept. */
export const lastPlaceOf = (projectId: string, store = local()): number => {
  try {
    const time = Number(store?.getItem(KEY + projectId) ?? 0);
    return Number.isFinite(time) ? time : 0;
  } catch {
    return 0;
  }
};

export const forgetLastPlace = (projectId: string, store = local()) => {
  try {
    store?.removeItem(KEY + projectId);
  } catch {
    // Nothing was kept.
  }
};
