import os from 'node:os';

/*
 * Lines played at another speed, kept between edit renders so a render
 * stretches only what changed (ffmpeg starts once for every line it
 * stretches). A two-hour dub placed at 1.05× is over a thousand of them: with
 * room for 200, and the oldest let go first, each render threw away the very
 * lines the next one began with, so none was ever used again and every edit
 * took a minute and a half to reach the file (2026-12-27).
 *
 * So a render says first what it needs. Room is made only from what it does
 * not need, and what still has no room is not kept: the rest stay useful.
 */

const MB = 1024 * 1024;
/** A thirty-second of this computer's memory, 128 MB at least and 1 GB at most (about 100 minutes of speech). */
export const STRETCH_CACHE_BYTES = Math.min(1024 * MB, Math.max(128 * MB, Math.round(os.totalmem() / 32)));

export const createStretchCache = (limit = STRETCH_CACHE_BYTES) => {
  /** owner → key → samples. */
  const kept = new Map();
  let needed = new Map();
  let bytes = 0;

  const remove = (owner, key) => {
    const own = kept.get(owner);
    const samples = own?.get(key);
    if (!samples) return;
    bytes -= samples.byteLength;
    own.delete(key);
    if (own.size === 0) kept.delete(owner);
  };

  return {
    /** A render begins: `keys` is a Map of owner (a bank) → Set of the keys it will ask for. */
    begin: (keys) => {
      needed = keys;
    },
    get: (owner, key) => kept.get(owner)?.get(key) ?? null,
    set: (owner, key, samples) => {
      remove(owner, key);
      if (bytes + samples.byteLength > limit) {
        for (const [other, own] of [...kept]) {
          for (const old of [...own.keys()]) {
            if (bytes + samples.byteLength <= limit) break;
            if (!needed.get(other)?.has(old)) remove(other, old);
          }
        }
      }
      if (bytes + samples.byteLength > limit) return;
      if (!kept.has(owner)) kept.set(owner, new Map());
      kept.get(owner).set(key, samples);
      bytes += samples.byteLength;
    },
    /** Bank `from` goes on as `to`, its samples where they were and new ones after them (a retake): its lines are not stretched again. */
    move: (from, to) => {
      const own = kept.get(from);
      if (!own || from === to) return;
      for (const key of [...(kept.get(to)?.keys() ?? [])]) remove(to, key);
      kept.delete(from);
      kept.set(to, own);
    },
    /** A bank went, or came again with other samples. */
    drop: (owner) => {
      for (const key of [...(kept.get(owner)?.keys() ?? [])]) remove(owner, key);
    },
    get bytes() {
      return bytes;
    },
  };
};
