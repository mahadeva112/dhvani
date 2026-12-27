/*
 * The thresholds the server's preview uses (server/lib/syncPreview.js and
 * syncDub.js), so a line re-timed or re-placed here is called long, tight or
 * short exactly as the server would call it at the same length.
 */

/** Seconds a line may run past its slot at each precision (SyncPrecision) before it is long. */
export const ALLOWED_OVERFLOW: Record<'lipsync' | 'phrase' | 'loose', number> = { lipsync: 0.15, phrase: 0.3, loose: 0.6 };
export const TIGHT_SHARE = 0.9;
export const SUGGESTION_MARGIN = 0.92;
export const LENGTHEN_FILL = 0.95;
const SHORT_SHARE = 0.6;
const MIN_SHORT_GAP = 1;
/** True when `seconds` of dub leave too much of `spoken` seconds of original unsaid. */
export const isShortSpeech = (seconds: number, spoken: number) => seconds < spoken * SHORT_SHARE && spoken - seconds >= MIN_SHORT_GAP;

/** A trimmed line within this many seconds of its trim already matches it. */
export const TRIM_TOLERANCE = 0.2;
/** True when a trimmed line's estimate is off its trim, so it needs a new wording to match. */
export const wantsChange = (unit: { estimate: number; wantSeconds?: number }) =>
  unit.wantSeconds !== undefined && Math.abs(unit.estimate - unit.wantSeconds) > TRIM_TOLERANCE;

/** The length bands (Short / Natural / Long / Very long) Fit and the presets share; see server/lib/lengthBands.js. */
export { LENGTH_BANDS, BAND_PAUSE_MOVES, lengthBandFor } from '../server/lib/lengthBands.js';
