/*
 * Balance the lines: the same script, word for word, divided over the lines
 * so a sentence, a clause or a phrase ends where its line does. The work is in
 * server/lib/lineBalance.js, which the translation uses too.
 */
import type { AudioSegment } from '../types';
import { balanceLines as balance, letters } from '../server/lib/lineBalance.js';

/** Letters a second the voice said in a dub, from its report's lines; undefined with too little to go by. */
export const dubLetterRate = (units: { text: string; read?: number; speech: number; silent?: boolean }[] | null | undefined) => {
  const voiced = (units ?? []).filter((unit) => !unit.silent && (unit.read || unit.speech) > 0);
  if (voiced.length < 5) return undefined;
  return voiced.reduce((sum, unit) => sum + letters(unit.text), 0) / voiced.reduce((sum, unit) => sum + (unit.read || unit.speech), 0);
};

export interface BalancedLine {
  line: number;
  before: string;
  after: string;
}

export interface LineBalance {
  edits: BalancedLine[];
  /** Lines with a sentence end in the middle that the original doesn't have there, before and after. */
  brokenBefore: number;
  brokenAfter: number;
}

export interface BalanceOptions {
  /** Letters the dub says a second. */
  rate?: number;
  keep?: number[];
  from?: number;
  to?: number;
  /** The dub's language by name, for places between words without a mark. */
  language?: string;
}

/** Divides the script anew; see server/lib/lineBalance.js. */
export const balanceLines = (segments: AudioSegment[], options: BalanceOptions = {}): LineBalance => balance(segments, options) as LineBalance;
