import { wantsChange } from '../../services/fitThresholds.ts';
import type { SyncPreviewUnit } from '../../services/syncService';

/** How a dub line sits in its time: past it, only just in it, or done while the speaker still talks. */
export type FitTone = 'long' | 'tight' | 'short';

export interface LineFit {
  tone: FitTone;
  /** By how much, for the pointer resting on the line: the line itself shows only its mark. */
  words: string;
}

/*
 * A line's mark while Review's Fit button is on, all it says about its fit
 * (picked 2026-12-27), in one set of colours: red too long, amber just fits,
 * blue ends early. In Cues, one line to a row, a small dot after its last
 * word; in Script, where lines run on in a paragraph, a thin line under its
 * words, since a dot there does not say which line it is for.
 */
export const FIT_DOT: Record<FitTone, string> = {
  long: 'bg-rose-400/85',
  tight: 'bg-amber-400/80',
  short: 'bg-sky-400/85',
};
/** Low enough to clear the signs that hang under Indian letters, and unbroken where one still meets it. */
const UNDER = 'underline decoration-2 underline-offset-[6px] [text-decoration-skip-ink:none]';
export const FIT_LINE: Record<FitTone, string> = {
  long: `${UNDER} decoration-rose-400/85`,
  tight: `${UNDER} decoration-amber-400/80`,
  short: `${UNDER} decoration-sky-400/85`,
};

/** A line's fit to mark it by; nothing for one that fits, or has no words. A trimmed line is judged against its trim. */
export const lineFitOf = (unit: SyncPreviewUnit): LineFit | null => {
  if (!unit.text.trim()) return null;
  if (unit.wantSeconds !== undefined)
    return wantsChange(unit)
      ? {
          tone: unit.estimate > unit.wantSeconds ? 'long' : 'short',
          words: `Trimmed to ${unit.wantSeconds.toFixed(1)} s, now about ${unit.estimate.toFixed(1)} s`,
        }
      : null;
  if (unit.status === 'long') return { tone: 'long', words: `Too long by ${unit.overflow.toFixed(1)} s` };
  if (unit.status === 'short') return { tone: 'short', words: `Ends ${unit.underflow.toFixed(1)} s early` };
  if (unit.status === 'tight') return { tone: 'tight', words: 'Fits, just' };
  return null;
};
