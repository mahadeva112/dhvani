import {
  presetExtras,
  syncJoinPreset,
  SYNC_JOIN_PRESETS,
  SYNC_JOIN_PRESET_OPTIONS,
  SYNC_SCREEN_OPTIONS,
  SyncJoinPreset,
  SyncJoinSettings,
  SyncOptions,
  SyncScreen,
  type SyncFitMode,
  type SpeakerFitRates,
} from '../services/syncService';
import { AudioSegment } from '../types';
import { JOIN_SETTING_RANGES } from '../server/lib/syncSettings.js';
import { isOwnCustom, lengthPresetOf } from '../services/syncAutoFit';

/**
 * How Sync's settings are read, picked and named: the length presets, Auto,
 * and settings as saved. The window that shows them is SyncSettingsPages.tsx.
 */

const LENGTH_PRESETS = Object.keys(SYNC_JOIN_PRESETS) as Exclude<SyncJoinPreset, 'custom'>[];

/** The length preset `join` matches exactly with `screen`, or Custom. */
export const joinPresetOf = (join: SyncJoinSettings, screen: SyncScreen = 'any'): SyncJoinPreset => {
  const keys = Object.keys(SYNC_JOIN_PRESETS.natural) as (keyof SyncJoinSettings)[];
  const match = LENGTH_PRESETS.find((id) => {
    const preset = syncJoinPreset(id, screen);
    return keys.every((key) => preset[key] === join[key]);
  });
  return match ?? 'custom';
};

const RANGES: Record<string, number[]> = JOIN_SETTING_RANGES;
/** Saved join settings, filled in from Natural wherever one is missing or not a usable value. */
export const readJoinSettings = (saved: unknown): SyncJoinSettings => {
  const join: SyncJoinSettings = { ...SYNC_JOIN_PRESETS.natural };
  if (!saved || typeof saved !== 'object') return join;
  const record = saved as Record<string, unknown>;
  (Object.keys(join) as (keyof SyncJoinSettings)[]).forEach((key) => {
    const value = record[key];
    if (typeof join[key] === 'boolean' && typeof value === 'boolean') (join[key] as boolean) = value;
    // Off, ask or auto; from before they had modes, on was auto and off was off.
    if (typeof join[key] === 'string') {
      const mode = value === true ? 'auto' : value === false ? 'off' : value;
      if (mode === 'off' || mode === 'ask' || mode === 'auto') (join as unknown as Record<string, SyncFitMode>)[key] = mode;
    }
    if (typeof join[key] === 'number' && typeof value === 'number' && Number.isFinite(value)) {
      // The server's own ranges, so a saved value is kept inside the same limits Sync holds it to.
      const range = RANGES[key];
      (join[key] as number) = range ? Math.min(range[1], Math.max(range[0], value)) : value;
    }
  });
  return join;
};

/** What Fit to this video measures from: the cues, and the dub's speaking rate. */
export interface SyncFitSource {
  speakerRates?: SpeakerFitRates;
  segments: AudioSegment[];
  charsPerSecond: number;
  /** True when the rate was measured from this dub (or a sample read of its voice), not a typical one. */
  rateMeasured: boolean;
  /** True when that rate came from a sample read of the voice, not from the dub. */
  rateSample?: boolean;
}

/** A length preset with what is on screen, as one choice: its join settings and the options it sets with them. */
export const applyJoinPreset = (o: SyncOptions, preset: SyncJoinPreset, screen: SyncScreen): SyncOptions =>
  preset === 'custom' ? { ...o, preset, screen } : { ...o, preset, screen, join: syncJoinPreset(preset, screen), ...presetExtras(screen) };

/** True while Sync picks the dub length itself when pressed: Auto, with Fit on Sync on, and not the user's own Custom. */
export const isAutoLength = (o: SyncOptions) => o.fitOnSync !== false && o.lengthAuto !== false && !isOwnCustom(o);

/** A length picked by hand: that preset, which Sync then keeps (Auto off). */
export const pickLengthByHand = (o: SyncOptions, preset: SyncJoinPreset): SyncOptions => ({
  ...applyJoinPreset(o, preset, o.screen ?? 'any'),
  lengthAuto: false,
});

/**
 * Auto: Sync picks the length when pressed, so Fit on Sync goes on with it.
 * The user's own Custom settings go back to the length they came from, since
 * Sync's fit leaves Custom alone.
 */
export const pickAutoLength = (o: SyncOptions): SyncOptions => ({
  ...(isOwnCustom(o) ? applyJoinPreset(o, lengthPresetOf(o), o.screen ?? 'any') : o),
  lengthAuto: true,
  fitOnSync: true,
});

/** The Auto choice beside the length presets. */
export const AUTO_LENGTH_HINT = 'Sync measures the video when you press it (no credit) and picks the length that suits the dub.';

/** A length preset's name, without "(recommended)". */
export const presetName = (preset: SyncJoinPreset) => (SYNC_JOIN_PRESET_OPTIONS.find((p) => p.id === preset)?.label ?? 'Custom').replace(' (recommended)', '');

/** "25% longer", "8% shorter", "about as long". */
export const describeChange = (change: number) =>
  Math.abs(change) < 0.01 ? 'about as long' : `${Math.round(Math.abs(change) * 100)}% ${change > 0 ? 'longer' : 'shorter'}`;

/** A preset's name with what is on screen: "Long dub · Narration". */
export const joinPresetLabel = (options: Pick<SyncOptions, 'preset' | 'screen'> & Partial<Pick<SyncOptions, 'join' | 'fitted'>>) =>
  [
    // Settings Fit to this video left read as the preset it started from, fitted: "Long dub, fitted".
    options.preset === 'custom' && options.join && options.fitted && !isOwnCustom({ preset: options.preset, join: options.join, fitted: options.fitted })
      ? `${presetName(options.fitted.preset)}, fitted`
      : (SYNC_JOIN_PRESET_OPTIONS.find((p) => p.id === options.preset)?.label ?? 'Custom').replace(' (recommended)', ''),
    options.screen && options.screen !== 'any' && SYNC_SCREEN_OPTIONS.find((s) => s.id === options.screen)?.label,
  ]
    .filter(Boolean)
    .join(' · ');
