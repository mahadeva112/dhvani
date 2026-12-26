/**
 * Watches the clock of the player's sound (an AudioContext's currentTime).
 *
 * A sound context can die while it goes on saying it is "running": nothing is
 * heard, its clock stands still, and so does everything played through it,
 * the picture included. No video would play in any project until the page was
 * loaded again (user report, 2026-12-26). Its state tells nothing then; only
 * the clock does.
 */

/** A running clock that stands still this long, ms, is dead. An output that wakes slowly (Bluetooth) needs less. */
export const DEAD_AFTER = 2000;
/** Two looks further apart than this, ms: it was paused between them, or the page stood still. A hidden window looks once a second. */
const GAP = 2500;
/** New sounds made one after another without the clock ever moving: then it is not the context's doing. */
export const MOST_RESTARTS = 3;

export const createSoundClockWatch = () => {
  let clock = -1;
  let movedAt = 0;
  let lookedAt = -Infinity;
  let restarts = 0;
  return {
    /** Call often while something plays, with a context that says it is running. True when it is dead and a new one should take its place. */
    look(currentTime: number, now: number): boolean {
      const first = clock < 0;
      const gap = now - lookedAt > GAP;
      lookedAt = now;
      if (first || gap || currentTime !== clock) {
        if (!first && currentTime > clock) restarts = 0;
        clock = currentTime;
        movedAt = now;
        return false;
      }
      if (now - movedAt < DEAD_AFTER || restarts >= MOST_RESTARTS) return false;
      restarts++;
      clock = -1;
      return true;
    },
  };
};
