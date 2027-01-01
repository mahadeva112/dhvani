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
 * for a file that never opened (not a format it can play) or keeps failing.
 */
export const revive = (el: RevivedMedia, now: number = performance.now()): boolean => {
  if (!el.error || el.readyState < 1) return false;
  const lately = (failures.get(el) ?? []).filter((at) => now - at < FAILS_OVER);
  if (lately.length >= MOST_REVIVALS) return false;
  failures.set(el, [...lately, now]);
  el.load();
  return true;
};
