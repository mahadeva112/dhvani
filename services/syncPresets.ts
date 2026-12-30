import type { SyncJoinSettings } from './syncService';
// One table of length bands for the presets, the suggestion after a sync and Fit to this video.
import { lengthBandFor } from '../server/lib/lengthBands.js';
import * as JOIN_TABLES from '../server/lib/joinPresets.js';

/**
 * Line-join presets, by how long the dub runs against the original: Short
 * dub, Natural (about even), Long dub (5-15% longer), Very long dub (over
 * 15% longer). Each is Natural with a few settings changed. A preset never
 * changes the voice, the precision or the words.
 */
export type SyncJoinPreset = 'short' | 'natural' | 'long' | 'vlong' | 'custom';

/** What is on screen, on top of the length preset: anything, a voice-over, or faces. */
export type SyncScreen = 'any' | 'narration' | 'camera';

// The tables live in plain JavaScript, so the server reads the same ones (server/lib/joinPresets.js).
const NATURAL_JOIN = JOIN_TABLES.NATURAL_JOIN as SyncJoinSettings;
const LENGTH_CHANGES = JOIN_TABLES.LENGTH_CHANGES as Record<Exclude<SyncJoinPreset, 'custom'>, Partial<SyncJoinSettings>>;
const SCREEN_CHANGES = JOIN_TABLES.SCREEN_CHANGES as Record<SyncScreen, Partial<SyncJoinSettings>>;

/** The join settings of a length preset with what is on screen. */
export const syncJoinPreset = (preset: Exclude<SyncJoinPreset, 'custom'>, screen: SyncScreen = 'any'): SyncJoinSettings => ({
  ...NATURAL_JOIN,
  ...LENGTH_CHANGES[preset],
  ...SCREEN_CHANGES[screen],
});

/** The length presets as they are with nothing on screen. Natural is also what the server syncs with when no settings are sent. */
export const SYNC_JOIN_PRESETS: Record<Exclude<SyncJoinPreset, 'custom'>, SyncJoinSettings> = {
  short: syncJoinPreset('short'),
  natural: syncJoinPreset('natural'),
  long: syncJoinPreset('long'),
  vlong: syncJoinPreset('vlong'),
};

/**
 * What else a preset sets: for faces on screen, Strict timing. Wording
 * suggestions are left as the user set them (off unless turned on).
 */
export const presetExtras = (screen: SyncScreen) => ({
  timingProtection: screen === 'camera' ? ('strict' as const) : ('warn' as const),
});

export const SYNC_JOIN_PRESET_OPTIONS: { id: SyncJoinPreset; label: string; sub: string; hint: string }[] = [
  { id: 'short', label: 'Short dub', sub: 'over 5% shorter', hint: 'The dub runs over 5% shorter than the original. More room between the lines, and pauses open where the original pauses.' },
  { id: 'natural', label: 'Natural (recommended)', sub: 'within 5%', hint: 'The dub runs about as long as the original, within 5%. Room to breathe between lines.' },
  { id: 'long', label: 'Long dub', sub: '5-15% longer', hint: 'The dub runs 5-15% longer. Pauses shrink further, and the dub ends with the original.' },
  { id: 'vlong', label: 'Very long dub', sub: 'over 15% longer', hint: 'The dub runs over 15% longer. The tightest pauses, and a long line may be read up to 1.1x.' },
  { id: 'custom', label: 'Custom', sub: 'your settings', hint: 'Your own settings, in the sections of this window.' },
];

export const SYNC_SCREEN_OPTIONS: { id: SyncScreen; label: string; sub: string; hint: string }[] = [
  { id: 'any', label: 'Any', sub: 'no extra rule', hint: '' },
  { id: 'narration', label: 'Narration', sub: 'voice-over', hint: 'A voice-over: after a long pause every paragraph starts on time, and the lines between take up the slack.' },
  { id: 'camera', label: 'On-camera', sub: 'faces on screen', hint: 'Faces on screen: lines must start within 200 ms of the original (Strict), with tight joins. Visual lip-sync is not checked.' },
];

/**
 * How long the dub's lines run against the original's, from a sync report:
 * the seconds each line takes as voiced, from its first word to its last,
 * over the seconds the original speaker took for it. Null with nothing voiced.
 */
export const dubLengthRatio = (units: { silent?: boolean; speech: number; read?: number; srcStart: number; srcEnd: number }[]) => {
  // As the voice read it (`read`), as Sync measures it after voicing (server/lib/syncRefit.js); older reports have only `speech`.
  const lengthOf = (unit: { speech: number; read?: number }) => (typeof unit.read === 'number' && unit.read > 0 ? unit.read : unit.speech);
  const voiced = units.filter((unit) => !unit.silent && lengthOf(unit) > 0 && unit.srcEnd > unit.srcStart);
  const original = voiced.reduce((sum, unit) => sum + unit.srcEnd - unit.srcStart, 0);
  return original > 0 ? voiced.reduce((sum, unit) => sum + lengthOf(unit), 0) / original : null;
};

/** The length preset for a dub that runs `ratio` times as long as the original (server/lib/lengthBands.js). */
export const presetForRatio = (ratio: number): Exclude<SyncJoinPreset, 'custom'> => lengthBandFor(ratio) as Exclude<SyncJoinPreset, 'custom'>;

/** The preset a synced dub suits, and how much longer or shorter it runs (+0.25 for 25% longer); null before a sync. */
export const presetSuggestion = (units: Parameters<typeof dubLengthRatio>[0] | null | undefined) => {
  const ratio = units ? dubLengthRatio(units) : null;
  return ratio === null ? null : { preset: presetForRatio(ratio), change: ratio - 1 };
};
