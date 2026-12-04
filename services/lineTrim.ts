import { MAX_EDIT_RATE, MIN_EDIT_RATE, partsOf, spokenSpan, type SyncBank, type SyncEditPart, type SyncEdits } from './syncEditModel.ts';

/**
 * Simple Mode's trim, as ElevenLabs Dubbing does it: drag a dub line's edge
 * and the line fills the new length. The line's words are stretched into the
 * box at once (speed, pitch kept), so it is heard straight away; Regenerate
 * then voices it again, read a bit faster or slower toward the box, and the
 * new take is stretched to fill it exactly. Speed stays within what Edit
 * timing allows (MIN_EDIT_RATE to MAX_EDIT_RATE).
 */

export type TrimBox = { start: number; end: number };

/** Shortest a line can be trimmed to, seconds. */
export const MIN_TRIM_BOX = 0.3;

/** The shortest and longest a line of `length` seconds (as it plays now) may be trimmed to. */
export const trimRange = (length: number) => ({
  min: Math.max(MIN_TRIM_BOX, length / MAX_EDIT_RATE),
  max: length / MIN_EDIT_RATE,
});

const clampRate = (rate: number) => Math.min(MAX_EDIT_RATE, Math.max(MIN_EDIT_RATE, rate));

/**
 * `edits` with line `key` stretched so its words fill `box`: every part keeps
 * its place in the line, scaled together, copies left alone. Null when the
 * line is not in the bank or says nothing.
 */
export const trimLineTo = (edits: SyncEdits | null | undefined, key: string, box: TrimBox, bank: SyncBank): SyncEdits | null => {
  const line = bank.lines.find((l) => l.key === key);
  if (!line || box.end - box.start < MIN_TRIM_BOX / 2) return null;
  const parts = partsOf(edits, line, bank.sampleRate);
  const span = spokenSpan(line, parts);
  if (!span || span.end - span.start <= 0) return null;
  // How much longer (k > 1) or shorter the words get, held to speeds every part can take.
  let k = (box.end - box.start) / (span.end - span.start);
  for (const part of parts) if (!part.copy) k = Math.min(part.rate / MIN_EDIT_RATE, Math.max(part.rate / MAX_EDIT_RATE, k));
  const moved = parts.map((part): SyncEditPart => (part.copy ? part : { ...part, start: box.start + (part.start - span.start) * k, rate: part.rate / k }));
  return { ...edits, [key]: { ...edits?.[key], parts: moved, locked: edits?.[key]?.locked ?? false, trim: { start: box.start, end: box.end } } };
};

/**
 * `edits` with the take now in line `key`'s bank place played whole and
 * stretched into its trim box: its first word at the box's start, its last
 * at the box's end (as near as the speed limits let it). The box is let go.
 * `box` is the line's own unless given (putting a take in may have dropped
 * the line's edit). Null when there is no box or the line is not in the bank.
 */
export const fitTakeToTrim = (
  edits: SyncEdits | null | undefined,
  key: string,
  bank: SyncBank,
  box: TrimBox | undefined = edits?.[key]?.trim
): SyncEdits | null => {
  const edit = edits?.[key];
  const line = bank.lines.find((l) => l.key === key);
  if (!box || !line || line.speech <= 0) return null;
  const rate = clampRate(line.speech / Math.max(0.01, box.end - box.start));
  const whole: SyncEditPart = {
    id: `${key}#0`,
    start: box.start - line.lead / rate,
    from: 0,
    to: line.length / bank.sampleRate,
    rate,
    gainDb: 0,
    fadeIn: 0,
    fadeOut: 0,
    muted: false,
  };
  const copies = edit?.parts.filter((part) => part.copy) ?? [];
  const { trim: _done, ...rest } = edit ?? { locked: false, parts: [] };
  return { ...edits, [key]: { ...rest, parts: [whole, ...copies] } };
};

/** The lines trimmed and not voiced again yet. */
export const trimmedKeys = (edits: SyncEdits | null | undefined) => Object.keys(edits ?? {}).filter((key) => edits?.[key]?.trim);

/** How to read the line again for its box: a bit faster to fill a shorter one, slower for a longer one. */
export const trimDirection = (spoken: number, box: TrimBox): 'faster' | 'slower' | 'same' => {
  const k = (box.end - box.start) / Math.max(0.01, spoken);
  return k < 0.95 ? 'faster' : k > 1.05 ? 'slower' : 'same';
};
