import { useSyncExternalStore } from 'react';

/*
 * The timeline heard while the playhead is dragged (Resolve's audio
 * scrubbing): each move gives a tenth of a second of what is there. The
 * ruler, the picture's own line and the frame steps wrap their seek in
 * `scrub`; the player (App.tsx) then plays that moment as well as going there.
 */

const KEY = 'dhvani.scrubSound';
let on = true;
try {
  on = localStorage.getItem(KEY) !== 'off';
} catch {
  // On, for this window.
}
const listeners = new Set<() => void>();
export const scrubSoundOn = () => on;
export const setScrubSound = (next: boolean) => {
  if (next === on) return;
  on = next;
  try {
    localStorage.setItem(KEY, next ? 'on' : 'off');
  } catch {
    // Kept for this window only.
  }
  listeners.forEach((l) => l());
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const useScrubSound = () => useSyncExternalStore(subscribe, scrubSoundOn);

let scrubbing = false;
/** Runs a seek that is part of a drag or a frame step. */
export const scrub = <T>(seek: () => T): T => {
  scrubbing = true;
  try {
    return seek();
  } finally {
    scrubbing = false;
  }
};
export const isScrubbing = () => scrubbing;

/** Shortest time between two moments heard; each lasts longer than this, so they run into one another. */
export const SCRUB_EVERY = 65;
/**
 * Hands on the places of a drag no quicker than `every` ms: the first at once,
 * and always the last, so what is heard ends where the playhead stopped.
 */
export const paced = (
  hear: (t: number) => void,
  every = SCRUB_EVERY,
  clock: { now: () => number; later: (run: () => void, ms: number) => unknown } = { now: () => performance.now(), later: (run, ms) => window.setTimeout(run, ms) }
) => {
  let last = -Infinity;
  let waiting: number | null = null;
  let set = false;
  const give = (t: number) => {
    last = clock.now();
    waiting = null;
    hear(t);
  };
  return (t: number) => {
    const wait = last + every - clock.now();
    if (wait <= 0 && !set) return give(t);
    waiting = t;
    if (set) return;
    set = true;
    clock.later(() => {
      set = false;
      if (waiting !== null) give(waiting);
    }, Math.max(0, wait));
  };
};
