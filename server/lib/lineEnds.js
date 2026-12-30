/**
 * Where a dub line may end, and when it ends too early: shared by Sync
 * (syncDub.js) and a take put in the dub (placeTake.js), so both place a line
 * alike.
 */

/** A line is filled (spreadPauses) only when it leaves at least this many seconds of the original. */
export const MIN_FILL_GAP = 0.4;

/** True when `read` seconds of voice leave much of `spoken` seconds of original empty: its pauses may open further. */
export const isEarlyLine = (read, spoken, { spreadPauses, fillUnder }) =>
  spreadPauses === true && read > 0 && read < spoken * fillUnder && spoken - read >= MIN_FILL_GAP;

/** The latest `unit` may end with the pause after it protected: a little into it, never up to the next line. */
export const protectedEndOf = (unit, { protectedSlack = 0, minGap = 0 }) =>
  unit.srcEnd + Math.min(protectedSlack, Math.max(0, (unit.gapAfter ?? 0) - minGap));
