/**
 * What a dub in "Dub many" will take, before it is begun: said the same by the
 * window (batchDub.ts) and by the backend to an AI app (batchShared.ts).
 */

/** Characters spoken in a minute, about, and what a dub reads for each: its own length and the lines read twice. */
const CHARS_PER_MINUTE = 900;
const CREDITS_PER_CHAR = 1.5;
const RETAKE_SHARE = 0.1;

/** Credits one dub of a file takes, about. */
export const dubCredits = (seconds: number, { retake, factor = 1 }: { retake: boolean; factor?: number }) =>
  Math.round((Math.max(0, seconds) / 60) * CHARS_PER_MINUTE * CREDITS_PER_CHAR * factor * (retake ? 1 + RETAKE_SHARE : 1));

/** Minutes one dub takes on its own, about. */
export const dubMinutes = (seconds: number) => (Math.max(0, seconds) / 60) * 0.9 + 2;

/** The limit set when the user gives none: a quarter over the estimate, rounded up. */
export const usualLimit = (credits: number) => Math.max(1000, Math.ceil((credits * 1.25) / 1000) * 1000);
