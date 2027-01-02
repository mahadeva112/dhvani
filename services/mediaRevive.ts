/**
 * Opens a sound or a video again after it failed while it was being used.
 *
 * A jump in a file can fail (Chromium: "PIPELINE_ERROR_READ: demuxer seek
 * failed", seen when the playhead is dragged back and forth quickly). The
 * element is dead from then on: it says it is playing, but its time stands
 * still, whatever is pressed. The original's sound is the player's clock, so
 * Space did nothing at all until the page was loaded again (user report,
 * 2027-01-01). The file itself is fine: loaded again, it plays on.
 */

/** The parts of an <audio> or <video> this uses. */
export interface RevivedMedia {
  readonly readyState: number;
  readonly error: unknown;
  load(): void;
}

/** This many failures within FAILS_OVER, and the file is given up. */
export const MOST_REVIVALS = 5;
/** Failures are counted over this long, ms. */
export const FAILS_OVER = 30_000;

const failures = new WeakMap<object, number[]>();

/**
 * Call on the element's `error`. True when it is being loaded again: its time
 * is 0 and it is paused then, so the caller puts it back where it was. False
 * for a file that never opened (components/useOpenAgain.ts sees to that) or keeps failing.
 */
export const revive = (el: RevivedMedia, now: number = performance.now()): boolean => {
  if (!el.error || el.readyState < 1 || !notTooOften(el, now)) return false;
  el.load();
  return true;
};

/* ---------- A file that failed before it ever opened ---------- */

/** How long to wait before each new try at opening it, ms. */
export const OPEN_AGAIN_AFTER = [250, 1000, 2500];

/**
 * How long to wait before trying it again, after `tries` of them; null to give
 * up and say so. One that can be read (`readable`) is tried once more only:
 * then it is its format that cannot play.
 */
export const openAgainAfter = (tries: number, readable: boolean): number | null => (tries < (readable ? 1 : OPEN_AGAIN_AFTER.length) ? OPEN_AGAIN_AFTER[tries] : null);

/**
 * Whether the file behind `url` can be read at all: its first bytes. A file
 * changed, moved or deleted since it was picked says the same to a <video> as
 * a format it cannot play ("Format error"), so the file itself is asked.
 */
export const canRead = async (url: string, wait = 3000): Promise<boolean> => {
  const stop = new AbortController();
  const late = setTimeout(() => stop.abort(), wait);
  try {
    const answer = await fetch(url, { headers: { Range: 'bytes=0-15' }, signal: stop.signal });
    if (!answer.ok) return false;
    const reader = answer.body?.getReader();
    const first = await reader?.read();
    await reader?.cancel().catch(() => {});
    return Boolean(first?.value?.length);
  } catch {
    return false;
  } finally {
    clearTimeout(late);
  }
};

/** Counts what is done for `of`, and says no once it was done MOST_REVIVALS times within FAILS_OVER. */
export const notTooOften = (of: object, now: number = performance.now()): boolean => {
  const lately = (failures.get(of) ?? []).filter((at) => now - at < FAILS_OVER);
  if (lately.length >= MOST_REVIVALS) return false;
  failures.set(of, [...lately, now]);
  return true;
};
