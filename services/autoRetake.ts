import type { AutoFixLeft } from './autoDirector.ts';
import type { SyncReport } from './syncService';
import type { SyncTake } from './syncTakes.ts';
import type { AudioSegment } from '../types';
import { kindOf } from '../server/lib/chunkSync.js';
import { sourcePauseCuts } from '../server/lib/sourceCuts.js';
import { takeDiffers } from '../server/lib/takeChecks.js';

/**
 * Auto-fix, Phase 2: the lines the free fixes couldn't bring in are read
 * again by the voice, in the same words, and Auto-fix then picks the take
 * that fits (services/autoDirector.ts). Credits are spent here, so nothing
 * runs before the user says yes to what it may cost, and it stops at their
 * ceiling.
 *
 * What a line is asked for, by what is wrong with it:
 * - too long: a faster read, then another faster read;
 * - too short: a slower read, then a slower read with a short pause after
 *   each comma and sentence end inside it ([pause 0.3s]: how it is read,
 *   never what it says);
 * - silent or cut off: the same read again.
 * A line late or tight against the next is a timing matter a new read
 * doesn't help: it is not retaken.
 *
 * A new take must sound like the line's own (the same checks Sync makes:
 * no louder or softer than 2 dB, pitch within about a semitone); one that
 * doesn't is kept with the line's takes but never put in the dub by Auto-fix.
 */

export const RETAKES_PER_LINE_CHOICES = [1, 2, 3] as const;
export const CREDIT_CEILING_CHOICES = [250, 500, 1000, 2000, 5000] as const;

export interface AutoRetakeLimits {
  /** Retakes a line may get, at most. */
  perLine: number;
  /** Credits one run may spend, at most. */
  ceiling: number;
}

export const DEFAULT_AUTO_RETAKE: AutoRetakeLimits = { perLine: 2, ceiling: 1000 };

/** The limits as saved, or the defaults: only the choices offered are taken. */
export const autoRetakeLimitsOf = (saved: { autoFixRetakes?: unknown; autoFixCredits?: unknown } | null | undefined): AutoRetakeLimits => ({
  perLine: RETAKES_PER_LINE_CHOICES.find((v) => v === saved?.autoFixRetakes) ?? DEFAULT_AUTO_RETAKE.perLine,
  ceiling: CREDIT_CEILING_CHOICES.find((v) => v === saved?.autoFixCredits) ?? DEFAULT_AUTO_RETAKE.ceiling,
});

export type RetakeDirection = 'same' | 'faster' | 'slower';

export interface RetakeAsk {
  direction: RetakeDirection;
  /** What the voice reads, when it isn't the line as Sync read it: the line's own words with pause marks. */
  text?: string;
}

export interface RetakePlan {
  key: string;
  cueIds: (string | number)[];
  text: string;
  reason: AutoFixLeft['reason'];
  asks: RetakeAsk[];
  /** Credits one read of the line costs, about. */
  creditsEach: number;
}

/** The pause marked after a comma or sentence end inside a short line. */
export const INNER_PAUSE = 0.3;

/**
 * The line with a pause marked after each comma and sentence end inside it
 * (none after its last word, where a pause is only silence). The words stay
 * exactly as they are. Null when the line has no such place.
 */
export const withInnerPauses = (text: string, seconds = INNER_PAUSE) => {
  const tokens = String(text || '').trim().split(/\s+/).filter(Boolean);
  let marked = false;
  const out = tokens.map((token, i) => {
    if (i === tokens.length - 1 || kindOf(token) === 'word' || /\[pause/.test(tokens[i + 1] ?? '')) return token;
    marked = true;
    return `${token} [pause ${seconds}s]`;
  });
  return marked ? out.join(' ') : null;
};

const lettersIn = (text: string) => text.normalize('NFC').replace(/[^\p{L}\p{N}]/gu, '').length;

/**
 * The line as the voice is to read it with a comma where the original speaker
 * pauses, so it pauses there too: only between two words, only where the line
 * has no mark of its own. No word changes; the line takes the commas with the
 * take, if that take is used. Null when there is no such place.
 */
export const withPhraseCommas = (text: string, cues: AudioSegment[]) => {
  const cuts = (sourcePauseCuts as unknown as (cues: AudioSegment[], text: string, options: { minPause: number }) => { letters: number }[])(cues, text, { minPause: 0.3 });
  const at = new Set(cuts.map((cut) => cut.letters));
  const tokens = String(text || '').trim().split(/\s+/).filter(Boolean);
  let letters = 0;
  let marked = false;
  const out = tokens.map((token, i) => {
    letters += lettersIn(token);
    if (i === tokens.length - 1 || !at.has(letters) || kindOf(token) !== 'word' || lettersIn(token) === 0) return token;
    marked = true;
    return `${token},`;
  });
  return marked ? out.join(' ') : null;
};

/** What to ask the voice for, in order, for a line left for the user; empty when a new read can't help it. */
export const retakeAsks = (item: Pick<AutoFixLeft, 'reason'>, text: string, perLine: number, commas: string | null = null): RetakeAsk[] => {
  const asks: RetakeAsk[] =
    item.reason === 'too_long'
      ? [{ direction: 'faster' }, { direction: 'faster' }, { direction: 'faster' }]
      : item.reason === 'too_short'
        ? (() => {
            const paused = withInnerPauses(text);
            if (commas) return [{ direction: 'same' as const, text: commas }, { direction: 'slower' as const, text: commas }, { direction: 'slower' as const }];
            return paused
              ? [{ direction: 'slower' as const }, { direction: 'slower' as const, text: paused }, { direction: 'slower' as const }]
              : [{ direction: 'slower' as const }, { direction: 'slower' as const }, { direction: 'slower' as const }];
          })()
        : item.reason === 'needs_retake'
          ? [{ direction: 'same' }, { direction: 'same' }, { direction: 'same' }]
          : [];
  return asks.slice(0, Math.max(0, perLine));
};

/** Credits a read of `text` costs on a voice whose model counts `factor` per character, about. */
export const creditsFor = (text: string, factor = 1) => Math.max(1, Math.ceil(String(text || '').length * (factor > 0 ? factor : 1)));

/**
 * The retakes worth asking for: each line left that a new read could fix,
 * with what to ask and what one read costs. Lines left because the user
 * placed them by hand, or changed since Sync, are theirs.
 */
export const planRetakes = (left: AutoFixLeft[], report: SyncReport, limits: AutoRetakeLimits, factor = 1, segments: AudioSegment[] | null = null): RetakePlan[] =>
  left.flatMap((item) => {
    const unit = report.units.find((u) => u.key === item.key);
    if (!unit) return [];
    // Retake with commas (Sync settings, Line ends early): given the cues, a short line is read with a comma at the original's pauses.
    const ids = new Set(unit.cueIds.map(String));
    const commas = segments && item.reason === 'too_short' ? withPhraseCommas(unit.text, segments.filter((seg) => ids.has(String(seg.id)))) : null;
    // Read with commas only the voice gets already (Voice commas), a short line is read slower with them: with a text of its own the script would take them.
    const asks =
      item.reason === 'too_short' && unit.voiceCommas?.length
        ? Array.from({ length: Math.max(0, Math.min(3, limits.perLine)) }, (): RetakeAsk => ({ direction: 'slower' }))
        : retakeAsks(item, unit.text, limits.perLine, commas);
    if (asks.length === 0) return [];
    return [{ key: item.key, cueIds: item.cueIds, text: unit.text, reason: item.reason, asks, creditsEach: creditsFor(unit.pausedText || unit.text, factor) }];
  });

/** What the plans may cost: one read a line at least, every read asked for at most, never past the ceiling. */
export const retakeEstimate = (plans: RetakePlan[], ceiling: number) => {
  const least = plans.reduce((sum, plan) => sum + plan.creditsEach, 0);
  const most = plans.reduce((sum, plan) => sum + plan.creditsEach * plan.asks.length, 0);
  return { least: Math.min(least, ceiling), most: Math.min(most, ceiling), lines: plans.length };
};

/* ---------- The same read ---------- */

const HEADER_BYTES = 44;

/** A take's samples out of the bank, as floats. */
export const takeSamples = async (bankBlob: Blob, take: Pick<SyncTake, 'bankStart' | 'length'>, float: boolean): Promise<Float32Array> => {
  const bytes = float ? 4 : 2;
  const from = HEADER_BYTES + take.bankStart * bytes;
  const buffer = await bankBlob.slice(from, from + take.length * bytes).arrayBuffer();
  if (float) return new Float32Array(buffer);
  const ints = new Int16Array(buffer);
  const out = new Float32Array(ints.length);
  for (let i = 0; i < ints.length; i++) out[i] = ints[i] / 32768;
  return out;
};

/**
 * Why a new take doesn't sound like the line's own take, or null when it
 * does: louder or softer (only when the dub's lines aren't evened out
 * afterwards) or higher or lower, as Sync checks its own retakes.
 */
export const notSameRead = (before: Float32Array, after: Float32Array, sampleRate: number, { level = true } = {}): string | null =>
  takeDiffers(before, after, sampleRate, { level });
