/*
 * Sync settings, Best sync and Balance lines for AI apps (MCP tools
 * dhvani_app_sync_settings, dhvani_app_tune_sync, dhvani_app_balance_lines).
 * What they work out, apart from the window: App.tsx puts it in the project.
 */
import { apiJson } from './apiClient.ts';
import { withJobRecovery } from './syncResult.ts';
import { syncJoinPreset } from './syncPresets.ts';
import { forNewProject, heldByHand, REVOICE_KEYS, regroupCost } from './syncAutoFit.ts';
import { FIT_MODE_KEYS, JOIN_SETTING_RANGES } from '../server/lib/syncSettings.js';
import type { SyncDrift, SyncJoinSettings, SyncOptions, SyncRequest } from './syncService';
import type { AudioSegment } from '../types';

const RANGES = JOIN_SETTING_RANGES as unknown as Record<string, [number, number]>;
const LENGTHS = ['short', 'natural', 'long', 'vlong'] as const;
const PRECISIONS = ['lipsync', 'phrase', 'loose'];
const VOICE_AGAIN = new Set<string>([...REVOICE_KEYS, ...(FIT_MODE_KEYS as string[])]);

/** The settings as an AI app reads them, with what each number may be. */
export const syncSettingsForAi = (options: SyncOptions) => ({
  preset: options.preset === 'custom' ? 'custom' : options.preset,
  lengthAuto: options.lengthAuto !== false,
  precision: options.precision,
  voicing: options.voicing,
  timingProtection: options.timingProtection ?? 'warn',
  join: options.join,
  ranges: Object.fromEntries(Object.entries(RANGES).filter(([key]) => !VOICE_AGAIN.has(key))),
});

export interface SettingChange {
  key: string;
  from: unknown;
  to: unknown;
}

/**
 * `options` with what an AI app asked for put in. A length preset goes in
 * first, single settings on top of it. A setting there is no such thing as,
 * or one that voices lines again by itself, is an error, never skipped in
 * silence; a number outside its range is brought to its nearest end and said.
 */
export const changeSyncSettings = (options: SyncOptions, wanted: Record<string, unknown>): { options: SyncOptions; changes: SettingChange[]; clamped: string[] } => {
  const { preset, precision, voicing, join: asked, ...unknown } = wanted;
  const stray = Object.keys(unknown).filter((key) => unknown[key] !== undefined);
  if (stray.length) throw new Error(`Not a sync setting: ${stray.join(', ')}.`);
  let next: SyncOptions = { ...options };
  // Auto: Sync measures this video itself and picks the settings, before the next dub.
  if (preset === 'auto') next = forNewProject({ ...next, fitOnSync: true });
  else if (preset !== undefined) {
    if (!LENGTHS.some((id) => id === preset)) throw new Error(`preset is one of auto, ${LENGTHS.join(', ')}.`);
    const id = preset as (typeof LENGTHS)[number];
    const join = syncJoinPreset(id, options.screen ?? 'any');
    // Read faster and Best of 3 takes cost credits: a preset picked from here leaves them as the user has them.
    for (const key of REVOICE_KEYS) (join as unknown as Record<string, unknown>)[key] = options.join[key];
    next = { ...next, preset: id, join, lengthAuto: false, fitted: undefined };
  }
  if (precision !== undefined) {
    if (!PRECISIONS.includes(String(precision))) throw new Error(`precision is one of ${PRECISIONS.join(', ')}.`);
    next.precision = precision as SyncOptions['precision'];
  }
  if (voicing !== undefined) {
    if (voicing !== 'lines' && voicing !== 'continuous') throw new Error('voicing is lines or continuous.');
    next.voicing = voicing;
  }
  const clamped: string[] = [];
  const entries = Object.entries((asked && typeof asked === 'object' ? asked : {}) as Record<string, unknown>);
  if (entries.length) {
    const join = { ...next.join } as unknown as Record<string, unknown>;
    for (const [key, value] of entries) {
      if (VOICE_AGAIN.has(key)) throw new Error(`${key} has lines voiced again on every Sync, which costs credits: the user sets it in Sync settings.`);
      if (!(key in join)) throw new Error(`Not a sync setting: ${key}.`);
      const range = RANGES[key];
      if (range) {
        if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${key} is a number from ${range[0]} to ${range[1]}.`);
        join[key] = Math.min(range[1], Math.max(range[0], value));
        if (join[key] !== value) clamped.push(key);
      } else {
        if (typeof value !== 'boolean') throw new Error(`${key} is true or false.`);
        join[key] = value;
      }
    }
    // Custom: Sync's own Fit leaves the settings as they are from here.
    if (Object.keys(join).some((key) => join[key] !== (next.join as unknown as Record<string, unknown>)[key])) next = { ...next, preset: 'custom', join: join as unknown as SyncJoinSettings, fitted: undefined };
  }
  const changes: SettingChange[] = [
    ...(['preset', 'precision', 'voicing'] as const).filter((key) => next[key] !== options[key]).map((key) => ({ key, from: options[key], to: next[key] })),
    ...(heldByHand(next) !== heldByHand(options) ? [{ key: 'auto', from: !heldByHand(options), to: !heldByHand(next) }] : []),
  ];
  for (const key of Object.keys(next.join) as (keyof SyncJoinSettings)[]) if (next.join[key] !== options.join[key]) changes.push({ key, from: options.join[key], to: next.join[key] });
  return { options: next, changes, clamped };
};

/** What the next Dub & sync would voice anew because the settings join the cues differently; null when nothing. */
export const voicesAnew = (segments: AudioSegment[], from: SyncOptions, to: SyncOptions) => {
  // One continuous read is cut into its lines again, whichever way they are joined.
  if (from.voicing === to.voicing && to.voicing === 'continuous') return null;
  if (from.voicing !== to.voicing) return { lines: segments.length, characters: segments.reduce((sum, seg) => sum + (seg.textTarget || seg.targetText || '').length, 0) };
  const cost = regroupCost(segments, from.join, to.join);
  return cost.lines > 0 ? cost : null;
};

/* ------------------------------------------------------------ Best sync -- */

export interface TuneScore {
  cost: number;
  drift: SyncDrift;
  tooLong: number;
  /** Cues of lines whose first word is off. */
  startsOff: number;
  conflicts: number;
  tightJoins: number;
}

export interface TuneResult {
  join: SyncJoinSettings;
  changes: { key: keyof SyncJoinSettings; from: unknown; to: unknown }[];
  before: TuneScore;
  after: TuneScore;
  tries: number;
  refused: Record<string, number>;
  needsVoice: number;
  stopped: 'done' | 'tries' | 'time';
}

/** Tries join settings on the takes of a finished sync (POST /api/sync/tune). Spends nothing and changes nothing. */
export const findBestSync = (
  { syncRun, join, also, locked, jobId }: { syncRun: string; join: SyncJoinSettings; also?: SyncJoinSettings[]; locked?: SyncRequest['locked']; jobId: string },
  { signal }: { signal?: AbortSignal } = {}
): Promise<TuneResult> => withJobRecovery(jobId, signal, () => apiJson<TuneResult>('/sync/tune', { body: { syncRun, join, also, locked, jobId }, signal }));

const share = (count: number, of: number) => `${count} of ${of}`;

/** One measurement of the dub, in words an AI app can pass on. */
export const driftForAi = (drift: SyncDrift) => ({
  cues: drift.cues,
  onTime: share(drift.onTime, drift.cues),
  overHalfSecond: drift.overHalf,
  overOneSecond: drift.overOne,
  overTwoSeconds: drift.overTwo,
  medianSeconds: drift.median,
  worstSeconds: drift.max,
  ...(drift.untimed > 0 && { notMeasured: drift.untimed }),
});

export const tuneForAi = (result: TuneResult) => ({
  tried: result.tries,
  better: result.changes.length > 0,
  settings: result.changes,
  before: driftForAi(result.before.drift),
  after: driftForAi(result.after.drift),
  tooLong: { before: result.before.tooLong, after: result.after.tooLong },
  inLinesStartingOff: { before: result.before.startsOff, after: result.after.startsOff },
  ...(result.needsVoice > 0 && { notTriedForCredits: result.needsVoice }),
  ...(result.stopped !== 'done' && { stoppedEarly: result.stopped === 'time' ? 'It ran out of time; these are the best so far.' : 'It ran out of tries; these are the best so far.' }),
});

/** The server can't measure this dub as it is now: restarted since, or a locked line plays another take. Placed once more from its own takes, it can. */
export const needsPlacing = (err: unknown) => ['sync_run_missing', 'sync_run_old'].includes(String((err as { code?: string } | null)?.code));

/** How often Best sync starts over because lines were held elsewhere while it was measuring. */
export const MOST_TUNE_ROUNDS = 3;

/**
 * Measures until the lines held in place are the same after it as before.
 * Trying settings takes from seconds to minutes, and the user can move a line
 * meanwhile: what was found for the old places is not true of the new ones.
 * `held` gives those lines now, `look` measures with them, and `stillFree`
 * throws when something else changed that placing the dub again would drop.
 */
export const measureSettled = async <Held, Found>({ held, look, stillFree, done }: {
  held: () => Held;
  look: (held: Held) => Promise<Found>;
  stillFree: () => void;
  /** Nothing is going to be placed with it, so it needn't be true of the lines moved since. */
  done: (found: Found) => boolean;
}): Promise<Found> => {
  for (let round = 1; ; round++) {
    const at = held();
    const found = await look(at);
    if (done(found)) return found;
    stillFree();
    if (JSON.stringify(held()) === JSON.stringify(at)) return found;
    if (round >= MOST_TUNE_ROUNDS) throw new Error('Lines were moved or locked each time while the settings were tried, so nothing was changed. Call again when the edits are done.');
  }
};

/** True when the dub placed with the new settings came out clearly worse than it was. */
export const cameOutWorse = (before: SyncDrift, after: SyncDrift | undefined) =>
  !after || after.cost > before.cost + 0.02 || after.overTwo > before.overTwo + Math.ceil(before.cues / 200) || after.untimed > before.untimed + Math.ceil(before.cues / 100);
