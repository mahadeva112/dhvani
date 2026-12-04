import { partsOf, type SyncBank, type SyncEdits } from './syncEditModel.ts';

/**
 * Simple Mode's per-line sound, as ElevenLabs Dubbing Studio's clip panel
 * has it: a line's volume and taking a line out of the dub. Both are kept in
 * the line's edit parts (gain and mute), the same fields Edit timing uses,
 * so Pro shows them and the project's Undo takes them back.
 */

/** Quietest and loudest a line can be set, dB. */
export const LINE_GAIN_MIN = -24;
export const LINE_GAIN_MAX = 6;

const ownParts = (edits: SyncEdits | null | undefined, key: string) => (edits?.[key]?.parts ?? []).filter((part) => !part.copy);

/** A line's volume in dB as set (its first part's), 0 when untouched. */
export const lineGainDb = (edits: SyncEdits | null | undefined, key: string): number => ownParts(edits, key)[0]?.gainDb ?? 0;

/** A line taken out of the dub: every part of its own muted. */
export const lineMuted = (edits: SyncEdits | null | undefined, key: string): boolean => {
  const own = ownParts(edits, key);
  return own.length > 0 && own.every((part) => part.muted);
};

const changeParts = (
  edits: SyncEdits | null | undefined,
  key: string,
  bank: SyncBank,
  change: (part: ReturnType<typeof partsOf>[number]) => ReturnType<typeof partsOf>[number]
): SyncEdits | null => {
  const line = bank.lines.find((l) => l.key === key);
  if (!line) return null;
  const parts = partsOf(edits, line, bank.sampleRate).map((part) => (part.copy ? part : change(part)));
  return { ...edits, [key]: { ...edits?.[key], parts, locked: edits?.[key]?.locked ?? false } };
};

/** `edits` with every part of line `key` at `db` (held to the range above); copies keep theirs. Null when the line is not in the bank. */
export const setLineGain = (edits: SyncEdits | null | undefined, key: string, db: number, bank: SyncBank): SyncEdits | null => {
  const gainDb = Math.round(Math.min(LINE_GAIN_MAX, Math.max(LINE_GAIN_MIN, db)) * 10) / 10;
  return changeParts(edits, key, bank, (part) => ({ ...part, gainDb }));
};

/** `edits` with line `key` taken out of the dub (`muted`) or put back; its timing and words stay. Null when the line is not in the bank. */
export const setLineMuted = (edits: SyncEdits | null | undefined, key: string, muted: boolean, bank: SyncBank): SyncEdits | null =>
  changeParts(edits, key, bank, (part) => ({ ...part, muted }));

/** The keys of lines taken out of the dub. */
export const mutedLineKeys = (edits: SyncEdits | null | undefined): string[] => Object.keys(edits ?? {}).filter((key) => lineMuted(edits, key));
