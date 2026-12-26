import React, { useEffect, useId, useRef, useState } from 'react';
import { FlowArrow } from './FlowArrow';
import { Check, ChevronRight, Loader2, RotateCcw, Ruler, X } from 'lucide-react';
import {
  fitJoinSettings,
  presetExtras,
  syncJoinPreset,
  SYNC_JOIN_PRESETS,
  SYNC_JOIN_PRESET_OPTIONS,
  SYNC_SCREEN_OPTIONS,
  SyncFit,
  SyncJoinPreset,
  SyncJoinSettings,
  SyncOptions,
  SyncScreen,
  type SyncFitMode,
  type SpeakerFitRates,
} from '../services/syncService';
import type { presetSuggestion } from '../services/syncPresets';

type PresetSuggestion = NonNullable<ReturnType<typeof presetSuggestion>>;
import { AudioSegment } from '../types';
import { JOIN_SETTING_RANGES } from '../server/lib/syncSettings.js';
import { reportError } from '../services/errorPopup';
import { isOwnCustom, lengthPresetOf } from '../services/syncAutoFit';
import { Select, type SelectOption } from './Select';
import { fitsToVoice } from '../services/fitToVoice';
import { autoFixLimitsOf, DEFAULT_AUTO_FIX_LIMITS, MOVE_CHOICES, STRETCH_CHOICES } from '../services/autoDirector';
import { autoRetakeLimitsOf, CREDIT_CEILING_CHOICES, RETAKES_PER_LINE_CHOICES } from '../services/autoRetake';

/**
 * How Sync joins its lines: a preset, and the settings it fills in, one
 * section each in the Sync settings window. Changing any setting
 * makes the preset Custom. The two settings that change the audio itself are
 * marked, and are off in every preset (see server/lib/syncSettings.js).
 */

const sectionLabel = 'text-[10.5px] uppercase tracking-wider font-semibold text-slate-500';

const ms = (seconds: number) => `${Math.round(seconds * 1000)} ms`;
const percent = (share: number) => `${Math.round(share * 100)}%`;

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
/** A slider's ends: the range the server holds the setting to. */
const bounds = (key: keyof SyncJoinSettings) => ({ min: RANGES[key][0], max: RANGES[key][1] });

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

const ChangesAudio = () => (
  <span className="px-1.5 py-px rounded-md bg-amber-500/15 text-amber-300 text-[10.5px] font-medium">Changes audio</span>
);

const UsesAlignment = () => (
  <span
    title="Uses ElevenLabs forced alignment: one request per line, and an ElevenLabs key"
    className="px-1.5 py-px rounded-md bg-indigo-500/15 text-indigo-300 text-[10.5px] font-medium"
  >
    Uses alignment
  </span>
);

type Badge = 'audio' | 'alignment';
const Badges: React.FC<{ badge?: Badge }> = ({ badge }) =>
  badge === 'audio' ? <ChangesAudio /> : badge === 'alignment' ? <UsesAlignment /> : null;

/** Puts one setting back to its default; shown only while it differs. */
const ResetOne: React.FC<{ show: boolean; label: string; onClick: () => void }> = ({ show, label, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    title={`Back to the default: ${label}`}
    aria-label={`Back to the default: ${label}`}
    tabIndex={show ? 0 : -1}
    className={`w-6 h-6 shrink-0 flex items-center justify-center rounded-md text-slate-500 hover:text-slate-100 hover:bg-slate-800 transition-colors cursor-default ${
      show ? '' : 'invisible'
    }`}
  >
    <RotateCcw className="w-3.5 h-3.5" />
  </button>
);

/** A setting's name and what it does, on the left of its row. */
const RowText: React.FC<{ htmlFor: string; label: React.ReactNode; hint?: React.ReactNode; badge?: Badge }> = ({ htmlFor, label, hint, badge }) => (
  <div className="min-w-0">
    <label htmlFor={htmlFor} className="flex flex-wrap items-center gap-1.5 text-[13px] text-slate-200 cursor-default">
      {label}
      <Badges badge={badge} />
    </label>
    {hint && <span className="block text-[11.5px] text-slate-400 mt-0.5">{hint}</span>}
  </div>
);

const rowClass = (disabled?: boolean) =>
  `grid gap-x-6 gap-y-2 py-3 lg:grid-cols-[minmax(0,1fr)_minmax(15rem,21rem)] lg:items-center transition-opacity ${disabled ? 'opacity-45' : ''}`;

const Slider: React.FC<{
  id: string;
  label: React.ReactNode;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (value: number) => string;
  hint?: React.ReactNode;
  disabled?: boolean;
  /** The default, marked on the track; the setting can be put back to it. */
  def?: number;
  badge?: Badge;
  onChange: (value: number) => void;
}> = ({ id, label, value, min, max, step, format, hint, disabled, def, badge, onChange }) => {
  const changed = def !== undefined && value !== def;
  const at = def === undefined ? 0 : Math.min(1, Math.max(0, (def - min) / (max - min || 1)));
  return (
    <div className={rowClass(disabled)}>
      <RowText htmlFor={id} label={label} hint={hint} badge={badge} />
      <div className="flex items-center gap-2.5">
        <span className="relative flex-1 flex items-center">
          <input
            id={id}
            type="range"
            min={min}
            max={max}
            step={step}
            value={value}
            disabled={disabled}
            onChange={(e) => onChange(Number(e.target.value))}
            className="w-full accent-indigo-500 cursor-default disabled:cursor-not-allowed"
          />
          {def !== undefined && (
            <span
              aria-hidden="true"
              title={`Default: ${format(def)}`}
              className="absolute -top-1 w-0.5 h-1.5 rounded-full bg-slate-500"
              style={{ left: `calc(${at * 100}% + ${(0.5 - at) * 14}px - 1px)` }}
            />
          )}
        </span>
        <span
          className={`min-w-[4.5rem] h-7 px-1.5 flex items-center justify-center rounded-md border bg-slate-950 tabular-nums text-[12px] ${
            changed ? 'border-amber-400/40 text-amber-200' : 'border-slate-700 text-slate-300'
          }`}
        >
          {format(value)}
        </span>
        <ResetOne show={changed && !disabled} label={def === undefined ? '' : format(def)} onClick={() => def !== undefined && onChange(def)} />
      </div>
    </div>
  );
};

const Toggle: React.FC<{
  label: React.ReactNode;
  hint?: React.ReactNode;
  checked: boolean;
  disabled?: boolean;
  def?: boolean;
  badge?: Badge;
  onChange: (checked: boolean) => void;
}> = ({ label, hint, checked, disabled, def, badge, onChange }) => {
  const id = useId();
  const changed = def !== undefined && checked !== def;
  return (
    <div className={`flex items-start gap-4 py-3 transition-opacity ${disabled ? 'opacity-45' : ''}`}>
      <div className="flex-1 min-w-0">
        <RowText htmlFor={id} label={label} hint={hint} badge={badge} />
      </div>
      <div className="flex items-center gap-2.5 shrink-0 pt-0.5">
        <button
          id={id}
          type="button"
          role="switch"
          aria-checked={checked}
          disabled={disabled}
          onClick={() => onChange(!checked)}
          className={`relative w-9 h-5 rounded-full transition-colors cursor-default disabled:cursor-not-allowed ${checked ? 'bg-indigo-500' : 'bg-slate-700'}`}
        >
          <span className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-slate-100 transition-transform ${checked ? 'translate-x-4' : ''}`} />
        </button>
        <ResetOne show={changed && !disabled} label={def ? 'On' : 'Off'} onClick={() => def !== undefined && onChange(def)} />
      </div>
    </div>
  );
};

/** A setting picked from a short list, laid out as a row like the sliders. */
const SelectRow: React.FC<{
  id: string;
  label: React.ReactNode;
  hint?: React.ReactNode;
  badge?: Badge;
  value: string | number;
  disabled?: boolean;
  /** Shown while the value differs from the default, to put it back. */
  reset?: { show: boolean; label: string; onClick: () => void };
  onChange: (value: string) => void;
  options: SelectOption[];
}> = ({ id, label, hint, badge, value, disabled, reset, onChange, options }) => (
  <div className={rowClass(disabled)}>
    <RowText htmlFor={id} label={label} hint={hint} badge={badge} />
    <div className="flex items-center gap-2.5">
      <Select id={id} value={String(value)} onChange={onChange} disabled={disabled} className="flex-1" options={options} />
      <ResetOne show={Boolean(reset?.show) && !disabled} label={reset?.label ?? ''} onClick={() => reset?.onClick()} />
    </div>
  </div>
);

/** A titled group of settings in a section. An advanced group starts folded. */
export const SettingsCard: React.FC<{ title: string; advanced?: boolean; changed?: boolean; children: React.ReactNode }> = ({
  title,
  advanced,
  changed,
  children,
}) =>
  advanced ? (
    <details className="group rounded-xl border border-edge bg-slate-800/20">
      <summary className="flex items-center gap-2 px-4 py-2.5 list-none cursor-default text-[12px] font-semibold text-slate-300 hover:text-slate-100 [&::-webkit-details-marker]:hidden">
        <ChevronRight className="w-3.5 h-3.5 transition-transform group-open:rotate-90" />
        {title}
        <span className="font-normal text-slate-500">· advanced</span>
        {changed && <span title="Changed from the default" className="w-1.5 h-1.5 rounded-full bg-amber-400" />}
      </summary>
      <div className="px-4 border-t border-edge divide-y divide-slate-800/70">{children}</div>
    </details>
  ) : (
    <div className="rounded-xl border border-edge bg-slate-800/20">
      <div className="px-4 py-2.5 border-b border-edge text-[12px] font-semibold text-slate-300">{title}</div>
      <div className="px-4 divide-y divide-slate-800/70">{children}</div>
    </div>
  );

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

const FIT_LABELS: Partial<Record<keyof SyncJoinSettings, string>> = {
  unitGap: 'Join cues closer than',
  minGap: 'Minimum gap',
  speakerGap: 'Gap at a speaker change',
  gapShare: 'Keep of the original pause',
  shortenPauses: 'Shorten pauses',
  maxPauseTake: 'Most taken from one pause',
  flagJoin: 'Flag joins tighter than',
};

const fitValue = (key: keyof SyncJoinSettings, value: number | boolean) =>
  typeof value === 'boolean' ? (value ? 'On' : 'Off') : key === 'gapShare' || key === 'maxPauseTake' ? percent(value) : ms(value);

/** The join settings each group holds, to mark a group whose settings Fit to this video set. */
const GROUP_KEYS: Record<'gaps' | 'pauses' | 'grouping' | 'review', (keyof SyncJoinSettings)[]> = {
  gaps: ['minGap', 'speakerGap', 'gapShare'],
  pauses: ['shortenPauses', 'maxPauseTake'],
  grouping: ['unitGap'],
  review: ['flagJoin'],
};

/**
 * Fit to this video: measures the speaker's pauses and the dub's length, and
 * lists what it would change, each with its reason. Nothing changes until
 * Apply.
 */
export const FitCard: React.FC<{
  source: SyncFitSource;
  join: SyncJoinSettings;
  disabled?: boolean;
  onApply: (changes: Partial<SyncJoinSettings>) => void;
  /** What the last sync measured: how much longer the dub's lines ran, and the length preset that suits it. */
  suggestion?: PresetSuggestion | null;
  /** Fit to this video when I Sync: on unless turned off. */
  fitOnSync?: boolean;
}> = ({ source, join, disabled, onApply, suggestion, fitOnSync = false }) => {
  const [fit, setFit] = useState<SyncFit | null>(null);
  const [measuring, setMeasuring] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const revision = useRef(0);
  useEffect(() => {
    revision.current++; setFit(null); setError(null); setMeasuring(false);
    return () => { revision.current++; };
  }, [source.segments, source.charsPerSecond, source.rateMeasured, source.rateSample, source.speakerRates, join]);

  const measure = async () => {
    const requestRevision = revision.current;
    setMeasuring(true);
    setError(null);
    try {
      const result = await fitJoinSettings({ ...source, join });
      if (revision.current === requestRevision) setFit(result);
    } catch (err) {
      if (revision.current === requestRevision) {
        setError("Couldn't measure this video.");
        reportError(err, { title: "This video couldn't be measured", safe: 'Your join settings are unchanged.' });
      }
    } finally {
      if (revision.current === requestRevision) setMeasuring(false);
    }
  };

  if (!fit) {
    return (
      <div className="flex flex-col gap-2 rounded-lg border border-indigo-500/30 bg-indigo-500/5 px-3 py-2.5">
        <div className="flex items-start gap-2">
          <Ruler className="w-4 h-4 mt-0.5 shrink-0 text-indigo-300" />
          <span>
            <span className="block text-[13px] font-medium text-slate-200">Fit to this video</span>
            <span className="block text-[11.5px] text-slate-400 mt-0.5">
              Measures the original speaker's pauses and how much longer the dub runs, and sets the gaps, grouping and pauses to match.
              {fitOnSync ? ' Sync also does this by itself when you press it.' : ' Nothing changes until you apply.'}
            </span>
          </span>
        </div>
        <button
          type="button"
          onClick={measure}
          disabled={disabled || measuring || source.segments.length === 0}
          className="self-start flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-700 text-[12.5px] text-slate-200 hover:bg-slate-800 transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-default"
        >
          {measuring ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Ruler className="w-3.5 h-3.5" />}
          {measuring ? 'Measuring…' : 'Measure the original'}
        </button>
        {suggestion && (
          <span className="text-[12px] text-slate-400">
            Last sync: the dub's lines ran {describeChange(suggestion.change)} than the original's ·{' '}
            <span className="text-emerald-300">{presetName(suggestion.preset)} suits it</span>
          </span>
        )}
        {error && <span className="text-[11.5px] text-rose-300">{error}</span>}
      </div>
    );
  }

  const { changes, measured, note } = fit;
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-indigo-500/30 bg-indigo-500/5 px-3 py-2.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[13px] font-medium text-slate-200">
          {changes.length === 0 ? 'Nothing to change' : `Measured: ${changes.length} ${changes.length === 1 ? 'change' : 'changes'}`}
        </span>
        <span className="text-[11.5px] text-slate-500 shrink-0">
          {measured.lines} lines · {measured.speakers} {measured.speakers === 1 ? 'speaker' : 'speakers'}
        </span>
      </div>
      {note && <span className="text-[11.5px] text-slate-400">{note}</span>}
      {measured.rateBasis && <span className="text-[11.5px] text-indigo-300">Rate basis: {measured.rateBasis} · {measured.measuredLines ?? 0} lines use previous dub rates · {measured.estimatedLines ?? 0} use a typical rate. Fit remains a duration estimate.</span>}
      {!note && changes.length === 0 && <span className="text-[11.5px] text-slate-400">Your settings already match how this video is spoken.</span>}
      {changes.length > 0 && (
        <ul className="flex flex-col">
          {changes.map((change) => (
            <li key={change.key} className="flex items-start justify-between gap-2 py-1.5 border-t border-edge">
              <span className="min-w-0">
                <span className="block text-[12.5px] text-slate-200">{FIT_LABELS[change.key] ?? change.key}</span>
                <span className="block text-[11.5px] text-slate-400">{change.reason}</span>
              </span>
              <span className="shrink-0 tabular-nums text-[12px] text-indigo-300">
                {fitValue(change.key, change.from)} <FlowArrow className="mx-0.5" /> {fitValue(change.key, change.to)}
              </span>
            </li>
          ))}
        </ul>
      )}
      <span className="text-[11px] text-slate-500">Line edges, breaths and the settings that change the audio stay as they are.</span>
      <div className="flex gap-2">
        {changes.length > 0 && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              onApply(Object.fromEntries(changes.map((c) => [c.key, c.to])) as Partial<SyncJoinSettings>);
              setFit(null);
            }}
            className="flex items-center gap-1.5 h-8 px-3 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-[12.5px] font-medium text-white transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-default"
          >
            <Check className="w-3.5 h-3.5" /> Apply
          </button>
        )}
        <button
          type="button"
          onClick={() => setFit(null)}
          className="flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-700 text-[12.5px] text-slate-300 hover:bg-slate-800 transition-colors cursor-default"
        >
          <X className="w-3.5 h-3.5" /> {changes.length > 0 ? 'Keep current' : 'Close'}
        </button>
      </div>
    </div>
  );
};

/** Fit to this video when I Sync: on unless turned off (services/syncAutoFit.ts). */
export const FitOnSyncToggle: React.FC<{ on: boolean; disabled?: boolean; onChange: (on: boolean) => void }> = ({ on, disabled, onChange }) => (
  <label className="flex items-start gap-2.5 rounded-lg border border-edge bg-slate-800/20 px-3 py-2.5 text-[13px] text-slate-200 cursor-default">
    <input type="checkbox" checked={on} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 accent-indigo-500" />
    <span>
      Fit to this video when I Sync
      <span className="block text-[11.5px] text-slate-400 mt-0.5">
        {on
          ? 'Sync measures the original first (no credit) and applies the changes only when the preview has no fewer lines in sync, then shows what changed, with Undo. A Custom preset you set yourself is left alone.'
          : 'Off: Sync uses the settings as they are. Fit to this video still measures and applies when you ask.'}
      </span>
    </span>
  </label>
);

/**
 * Auto-fix after Sync (services/autoDirector.ts), under Fit to this video:
 * on unless turned off, and with it on, how far a line may move and stretch.
 * The words are never changed and nothing is voiced, so it costs no credit.
 */
export const AutoFixToggle: React.FC<{
  options: Pick<SyncOptions, 'autoFix' | 'autoFixMove' | 'autoFixStretch' | 'autoFixRetakes' | 'autoFixCredits'>;
  disabled?: boolean;
  onChange: (patch: Partial<Pick<SyncOptions, 'autoFix' | 'autoFixMove' | 'autoFixStretch' | 'autoFixRetakes' | 'autoFixCredits'>>) => void;
}> = ({ options, disabled, onChange }) => {
  const on = options.autoFix !== false;
  const limits = autoFixLimitsOf(options, fitsToVoice());
  const retakes = autoRetakeLimitsOf(options);
  return (
    <div className="flex flex-col gap-2.5 rounded-lg border border-edge bg-slate-800/20 px-3 py-2.5 text-[13px] text-slate-200">
      <label className="flex items-start gap-2.5 cursor-default">
        <input type="checkbox" checked={on} disabled={disabled} onChange={(e) => onChange({ autoFix: e.target.checked })} className="mt-0.5 accent-indigo-500" />
        <span className="flex-1">
          Auto-fix lines that don't fit, after Sync
          <span className="ml-2 inline-flex items-center rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-px text-[10.5px] font-semibold text-emerald-300 align-middle">Words locked</span>
          <span className="block text-[11.5px] text-slate-400 mt-0.5">
            {on
              ? 'After Sync, each line that doesn\'t fit gets a take it already has, or a small move or stretch, and a line pushed late by the one before it goes back to its own time. Lines that fit still fit after. No words change and nothing is voiced, so no credit. One Undo takes it all back.'
              : 'Off: Sync leaves the lines as it placed them. The card after Sync can still run it once.'}
          </span>
        </span>
      </label>
      {on && (
        <div className="grid sm:grid-cols-2 gap-2 pl-6">
          <label className="flex flex-col gap-1 text-[12px] text-slate-400">
            Move a line off its place, at most
            <Select
              value={String(limits.maxMove)}
              disabled={disabled}
              onChange={(v) => onChange({ autoFixMove: Number(v) })}
              options={MOVE_CHOICES.map((v) => ({ value: String(v), label: `±${v.toFixed(2)} s`, ...(v === DEFAULT_AUTO_FIX_LIMITS.maxMove && { hint: 'default' }) }))}
              ariaLabel="Move a line, at most"
              size="sm"
            />
          </label>
          <label className="flex flex-col gap-1 text-[12px] text-slate-400">
            Stretch a line, at most (pitch kept)
            <Select
              value={String(limits.maxStretch)}
              disabled={disabled}
              onChange={(v) => onChange({ autoFixStretch: Number(v) })}
              options={STRETCH_CHOICES.map((v) => ({ value: String(v), label: v === 0 ? 'No stretch' : `±${Math.round(v * 100)}%`, ...(v === DEFAULT_AUTO_FIX_LIMITS.maxStretch && { hint: 'default' }) }))}
              ariaLabel="Stretch a line, at most"
              size="sm"
            />
            {limits.maxFaster !== undefined && <span className="text-[11px] text-slate-500 leading-snug">A line that runs long may play up to {(1 + limits.maxFaster).toFixed(2)}× faster: Fit to the voice's speed is on.</span>}
          </label>
          <label className="flex flex-col gap-1 text-[12px] text-slate-400">
            Retakes a line may get, at most
            <Select
              value={String(retakes.perLine)}
              disabled={disabled}
              onChange={(v) => onChange({ autoFixRetakes: Number(v) })}
              options={RETAKES_PER_LINE_CHOICES.map((v) => ({ value: String(v), label: `${v}`, ...(v === 2 && { hint: 'default' }) }))}
              ariaLabel="Retakes a line may get, at most"
              size="sm"
            />
          </label>
          <label className="flex flex-col gap-1 text-[12px] text-slate-400">
            Credits retakes may spend, at most
            <Select
              value={String(retakes.ceiling)}
              disabled={disabled}
              onChange={(v) => onChange({ autoFixCredits: Number(v) })}
              options={CREDIT_CEILING_CHOICES.map((v) => ({ value: String(v), label: v.toLocaleString(), ...(v === 1000 && { hint: 'default' }) }))}
              ariaLabel="Credits retakes may spend, at most"
              size="sm"
            />
          </label>
          <p className="sm:col-span-2 text-[11.5px] text-slate-500">
            Retakes read a line again in the same words, faster or slower. They use credits, so Auto-fix shows what they may cost and waits for your yes.
          </p>
        </div>
      )}
    </div>
  );
};

/** The groups of join settings, each a section of the Sync settings window. */
export type SyncJoinSection = 'chunks' | 'long' | 'gaps' | 'pauses' | 'edges' | 'fit' | 'grouping' | 'review';

export const JOIN_SECTIONS: { id: SyncJoinSection; title: string }[] = [
  { id: 'chunks', title: 'Chunk sync' },
  { id: 'gaps', title: 'Gaps between lines' },
  { id: 'pauses', title: 'Pauses inside a line' },
  { id: 'long', title: 'When a line still runs long' },
  { id: 'edges', title: 'Line edges' },
  { id: 'fit', title: "When a line doesn't fit" },
  { id: 'grouping', title: 'Grouping' },
  { id: 'review', title: 'Review' },
];

/** The join settings each section holds, to mark a section changed from the default. */
const SECTION_KEYS: Record<SyncJoinSection, (keyof SyncJoinSettings)[]> = {
  long: ['bestTakes', 'speedFit', 'maxVoiceSpeed', 'maxRevoice'],
  chunks: ['chunkSync', 'gateOpenDb', 'gateHysteresisDb', 'minSliceLength', 'minSilenceLength', 'leadPad', 'trailPad', 'chunkGapShare', 'wordGap', 'commaGap', 'stopGap', 'maxChunkGap', 'punctuationPriority', 'joinSpokenChunks'],
  gaps: ['preserveLongPauses', 'protectedPause', 'minGap', 'speakerGap', 'gapShare', 'breathClear', 'removeBreaths', 'breathReduction'],
  pauses: ['matchSourcePauses', 'unmatchedPause', 'cutAtSourcePauses', 'sourceCutMinPause', 'sourceCutMaxInsert', 'shortenPauses', 'minInnerPause', 'maxPauseTake', 'tightenSilences', 'tightMinPause', 'tightMargin', 'checkCutWords', 'spliceCrossfade'],
  edges: ['tailFloorDb', 'tailHold', 'edgeFade'],
  fit: ['maxLateStart', 'anchorWeight', 'endByVideo', 'endSlack'],
  grouping: ['unitGap', 'maxUnit'],
  review: ['flagJoin'],
};

/** A section's settings in one line, for the section list and the closed rail. */
export const joinSectionSummary = (section: SyncJoinSection, options: SyncOptions): string => {
  const { join } = options;
  switch (section) {
    case 'chunks':
      return join.chunkSync
        ? `Split below ${join.gateOpenDb} dB · pauses to ${percent(join.chunkGapShare)}${join.punctuationPriority ? ' · words, then commas, then sentence ends' : ''}`
        : 'Off: each line is placed whole';
    case 'long':
      return join.bestTakes === 'off' && join.speedFit === 'off'
        ? 'Nothing is voiced again'
        : [join.bestTakes !== 'off' && `Best of 3 takes: ${FIT_MODE_LABEL[join.bestTakes]}`, join.speedFit !== 'off' && `Read faster: ${FIT_MODE_LABEL[join.speedFit]}`].filter(Boolean).join(' · ');
    case 'gaps':
      return `${ms(join.minGap)} at least · ${ms(join.speakerGap)} at a new speaker`;
    case 'pauses':
      return [
        join.matchSourcePauses && `Only where the original pauses`,
        join.chunkSync && join.cutAtSourcePauses && 'cut at its pauses',
        join.shortenPauses ? `${join.matchSourcePauses ? 's' : 'S'}hortened to ${ms(join.minInnerPause)} at least when long` : !join.matchSourcePauses && 'Never shortened',
        join.tightenSilences && 'silences tightened when still long',
      ].filter(Boolean).join(' · ');
    case 'edges':
      return `Tail to ${join.tailFloorDb} dB, held ${ms(join.tailHold)}`;
    case 'fit':
      return [
        `${options.timingProtection === 'strict' ? 'Strict' : 'Flagged'} when it starts over ${ms(join.maxLateStart)} late`,
        join.endByVideo && 'ends with the original',
      ].filter(Boolean).join(' · ');
    case 'grouping':
      return `Cues under ${ms(join.unitGap)} apart are one line, usually up to ${join.maxUnit} s`;
    case 'review':
      return `Flags joins under ${ms(join.flagJoin)}`;
  }
};

/** True while a section still holds a value Fit to this video set. */
export const joinSectionMeasured = (section: SyncJoinSection, fitted: Partial<SyncJoinSettings>, join: SyncJoinSettings) =>
  section in GROUP_KEYS && GROUP_KEYS[section as keyof typeof GROUP_KEYS].some((key) => key in fitted && fitted[key] === join[key]);

/** How many of a section's settings differ from Natural, the default. */
export const joinSectionChangedCount = (section: SyncJoinSection, options: SyncOptions) =>
  SECTION_KEYS[section].filter((key) => options.join[key] !== SYNC_JOIN_PRESETS.natural[key]).length +
  (section === 'fit' && options.timingProtection === 'strict' ? 1 : 0);

/** A section's settings put back to Natural, the default; the others stay as they are. */
export const resetJoinSection = (section: SyncJoinSection, options: SyncOptions): SyncOptions => {
  const join = { ...options.join };
  SECTION_KEYS[section].forEach((key) => {
    (join as Record<string, unknown>)[key] = SYNC_JOIN_PRESETS.natural[key];
  });
  return {
    ...options,
    join,
    preset: joinPresetOf(join, options.screen),
    ...(section === 'fit' ? { timingProtection: 'warn' as const } : {}),
  };
};

/** What each section is for, under its title, and the words a search of the window finds it by. */
export const JOIN_SECTION_INFO: Record<SyncJoinSection, { description: string; terms: string }> = {
  chunks: {
    description: "Splits each dub line where it goes quiet and places every chunk on the original's words. The voice is never stretched.",
    terms: 'chunks split word timing alignment read faster fastest speed pauses comma sentence threshold hysteresis slice silence pad reaper samanvaya',
  },
  long: {
    description: 'With every pause shrunk a line still has more words than time: it is voiced again, the words as they are, for a take that fits.',
    terms: 'long line best of 3 takes take read faster speed pace direction ask auto off voiced again revoice shorter wording suggest',
  },
  gaps: {
    description: 'The silence between one line and the next, long pauses that stay clear, and what happens to breaths there.',
    terms: 'minimum gap speaker change original pause protect long pauses breaths breath reduction',
  },
  pauses: {
    description: 'Pauses the original never made are cut, and when a line runs long its silence is taken out. Words are never cut.',
    terms: 'pause original shorten shortest kept tighten silences room tone around words cut word timing alignment splice crossfade',
  },
  edges: {
    description: 'Where a line counts as finished, so the next one can start, and a fade for a line that stops abruptly.',
    terms: 'tail decay hold fade abrupt edge',
  },
  fit: {
    description: 'What Sync does with a line too long for its time, and how late it may start before it is flagged or held.',
    terms: 'late start latest strict warn timing protection locked',
  },
  grouping: {
    description: 'Close cues by the same speaker are voiced as one line, so the voice flows across them.',
    terms: 'join cues group longest joined line unit',
  },
  review: {
    description: 'What is flagged on the dub lane after a sync.',
    terms: 'flag joins tight review',
  },
};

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

/** What a preset sets, in words, for the table under the picker. */
const presetRows = (join: SyncJoinSettings, options: SyncOptions): [string, string][] => [
  ['Shrink a pause to', join.chunkGapShare >= 1 ? 'Kept as voiced' : percent(join.chunkGapShare)],
  ['Shortest pause · word / comma / sentence end', `${Math.round(join.wordGap * 1000)} / ${Math.round(join.commaGap * 1000)} / ${ms(join.stopGap)}`],
  ['Longest a chunk need wait', `${join.maxChunkGap} s`],
  ['Pick the best of 3 takes', FIT_MODE_LABEL[join.bestTakes]],
  ['Read a long line faster', join.speedFit === 'off' ? 'Off' : `${FIT_MODE_LABEL[join.speedFit]}, up to ${join.maxVoiceSpeed.toFixed(2)}×`],
  ['The dub ends with the original', join.endByVideo ? `Yes, within ${join.endSlack} s` : 'No'],
  ['Every paragraph starts on time', join.preserveLongPauses ? `After pauses over ${join.protectedPause} s` : 'No'],
  ['Lines after a long pause or a new speaker', join.anchorWeight > 3 ? 'Pull hard to start on time' : 'Pull a little harder'],
  ['A line starting late', options.timingProtection === 'strict' ? `Held within ${ms(join.maxLateStart)} (Strict)` : `Flagged past ${ms(join.maxLateStart)}`],
  ['Wordings suggested', [options.suggest && 'shorter', options.suggestLonger && 'fuller'].filter(Boolean).join(' and ') || 'None'],
];

const FIT_MODE_LABEL: Record<SyncFitMode, string> = { off: 'Off', ask: 'Ask', auto: 'Auto' };

/** Off, Ask or Auto for one way of fitting a line that still runs long. */
const ModeRow: React.FC<{
  label: string;
  hint: string;
  value: SyncFitMode;
  def: SyncFitMode;
  disabled?: boolean;
  onChange: (value: SyncFitMode) => void;
}> = ({ label, hint, value, def, disabled, onChange }) => (
  <div className={`flex items-start gap-4 py-3 transition-opacity ${disabled ? 'opacity-45' : ''}`}>
    <div className="flex-1 min-w-0">
      <span className="block text-[13px] text-slate-200">
        {label}
        {value !== def && <span className="ml-1.5 inline-block w-1.5 h-1.5 rounded-full bg-amber-400 align-middle" aria-label="changed" />}
      </span>
      <span className="block text-[11.5px] text-slate-400 mt-0.5">{hint}</span>
    </div>
    <div role="radiogroup" aria-label={label} className="shrink-0 flex rounded-lg border border-edge bg-slate-950 p-0.5">
      {(['off', 'ask', 'auto'] as const).map((mode) => (
        <button
          key={mode}
          type="button"
          role="radio"
          aria-checked={value === mode}
          disabled={disabled}
          onClick={() => onChange(mode)}
          className={`h-7 px-2.5 rounded-md text-[11.5px] cursor-default disabled:cursor-not-allowed ${
            value === mode ? (mode === 'off' ? 'bg-slate-800 text-slate-200' : 'bg-indigo-500/25 text-indigo-100 font-medium') : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          {FIT_MODE_LABEL[mode]}
        </button>
      ))}
    </div>
  </div>
);

/** One row of choices, as Basics lays its pickers out. */
const ChoiceRow: React.FC<{
  label: string;
  choices: { id: string; label: string; sub: string; hint: string }[];
  value: string;
  /** The choice the last sync suggests, marked under its name. */
  suggested?: string;
  disabled?: boolean;
  onPick: (id: string) => void;
}> = ({ label, choices, value, suggested, disabled, onPick }) => (
  <div role="radiogroup" aria-label={label} className="grid gap-1 p-1 rounded-xl bg-slate-950 border border-edge" style={{ gridTemplateColumns: `repeat(${choices.length}, minmax(0, 1fr))` }}>
    {choices.map((choice) => {
      const on = value === choice.id;
      return (
        <button
          key={choice.id}
          type="button"
          role="radio"
          aria-checked={on}
          disabled={disabled}
          title={choice.hint || undefined}
          onClick={() => onPick(choice.id)}
          className={`rounded-lg px-2 py-2 text-center transition-colors cursor-default disabled:cursor-not-allowed ${
            on ? 'bg-slate-800 text-slate-100 ring-1 ring-slate-600' : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
          }`}
        >
          <span className="block text-[12.5px] font-medium">{choice.label.replace(' (recommended)', '')}</span>
          {choice.id === suggested ? (
            <span className="block text-[11px] text-emerald-300 truncate">suits this dub</span>
          ) : (
            <span className="block text-[11px] text-slate-500 truncate">{choice.id === 'natural' ? 'within 5% · recommended' : choice.sub}</span>
          )}
        </button>
      );
    })}
  </div>
);

/**
 * The line-join presets: one by how long the dub runs against the original,
 * and on top of it, what is on screen. Picking either fills in every join
 * setting; changing any setting makes it Custom.
 */
export const JoinPresetPicker: React.FC<{
  options: SyncOptions;
  onOptionsChange: React.Dispatch<React.SetStateAction<SyncOptions>>;
  disabled?: boolean;
  /** Lists only the sections changed from the default, from the note under Custom. */
  onShowChanged?: () => void;
  /** The length preset the last sync suits, and how much longer (+) or shorter its dub ran. */
  suggestion?: PresetSuggestion | null;
}> = ({ options, onOptionsChange, disabled, onShowChanged, suggestion }) => {
  const screen = options.screen ?? 'any';
  // Settings Fit to this video left show as the length they started from, fitted; Custom is only the user's own.
  const fittedFrom = options.preset === 'custom' && !isOwnCustom(options) ? lengthPresetOf(options) : null;
  const lengthNow: SyncJoinPreset = fittedFrom ?? options.preset;
  const auto = isAutoLength(options);
  const pickLength = (preset: string) =>
    onOptionsChange((o) => (preset === 'auto' ? pickAutoLength(o) : pickLengthByHand(o, preset as SyncJoinPreset)));
  const lengthChoices = [
    { id: 'auto', label: 'Auto', sub: auto ? `now ${presetName(lengthNow).replace(' dub', '')}` : 'picks when you Sync', hint: AUTO_LENGTH_HINT },
    ...SYNC_JOIN_PRESET_OPTIONS,
  ];
  const pickScreen = (next: string) =>
    onOptionsChange((o) =>
      o.preset === 'custom' && isOwnCustom(o) ? { ...o, screen: next as SyncScreen } : applyJoinPreset(o, lengthPresetOf(o), next as SyncScreen)
    );
  const hint = auto
    ? `${AUTO_LENGTH_HINT} Now ${presetName(lengthNow)}${fittedFrom ? ', fitted' : ''}. Picking a length keeps that one.`
    : fittedFrom
    ? `${presetName(fittedFrom)}, with Fit to this video's changes on it. Picking a length puts the preset back as it is.`
    : [SYNC_JOIN_PRESET_OPTIONS.find((p) => p.id === options.preset)?.hint, SYNC_SCREEN_OPTIONS.find((s) => s.id === screen)?.hint].filter(Boolean).join(' ');
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-col gap-1.5">
        <span className="text-[11.5px] text-slate-400">By how long the dub runs</span>
        <ChoiceRow
          label="Line joins by the dub's length"
          choices={lengthChoices}
          value={auto ? 'auto' : lengthNow}
          suggested={auto ? undefined : suggestion?.preset}
          disabled={disabled}
          onPick={pickLength}
        />
      </div>
      {!auto && suggestion && suggestion.preset !== lengthNow && (
        <div className="flex flex-wrap items-center gap-2.5 rounded-lg border border-amber-400/35 bg-amber-400/10 px-3 py-2 text-[12px] text-amber-100">
          <Ruler className="w-3.5 h-3.5 text-amber-300 shrink-0" />
          <span>
            In the last sync the dub ran {describeChange(suggestion.change)} than the original.{' '}
            <span className="font-semibold">{presetName(suggestion.preset)}</span> suits it better.
          </span>
          <span className="flex-1" />
          <button
            type="button"
            disabled={disabled}
            onClick={() => pickLength(suggestion.preset)}
            className="shrink-0 h-7 px-3 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white font-medium cursor-default disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Use {presetName(suggestion.preset)}
          </button>
        </div>
      )}
      <div className="flex flex-col gap-1.5">
        <span className="text-[11.5px] text-slate-400">
          By what is on screen <span className="text-slate-500">· adds to the length preset</span>
        </span>
        <ChoiceRow label="Line joins by what is on screen" choices={SYNC_SCREEN_OPTIONS} value={screen} disabled={disabled} onPick={pickScreen} />
      </div>
      {hint && (
        <span className="text-[11.5px] text-slate-400">
          {hint}
          {options.preset === 'custom' && onShowChanged && (
            <>
              {' '}
              <button type="button" onClick={onShowChanged} className="text-indigo-300 hover:text-indigo-200 underline underline-offset-2 cursor-default">
                Show what changed
              </button>
            </>
          )}
        </span>
      )}
      <details className="rounded-lg border border-edge bg-slate-950/40">
        <summary className="px-3 py-2 text-[12px] text-slate-300 cursor-default select-none">
          What <span className="font-semibold text-slate-100">{joinPresetLabel(options)}</span> sets
        </summary>
        <table className="w-full text-[12px]">
          <tbody>
            {presetRows(options.join, options).map(([what, value]) => (
              <tr key={what} className="border-t border-edge/80">
                <td className="px-3 py-1.5 text-slate-400">{what}</td>
                <td className="px-3 py-1.5 text-right text-slate-100">{value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
};

/** One on/off setting, laid out as the join sections lay theirs out. */
export const SettingToggle = Toggle;

/** The settings of one join section, in titled groups. Changing any of them makes the preset Custom. */
export const SyncJoinSectionControls: React.FC<{
  section: SyncJoinSection;
  options: SyncOptions;
  onOptionsChange: React.Dispatch<React.SetStateAction<SyncOptions>>;
  disabled?: boolean;
}> = ({ section, options, onOptionsChange, disabled }) => {
  const { join } = options;
  const D = SYNC_JOIN_PRESETS.natural;
  const strict = options.timingProtection === 'strict';
  const set = <K extends keyof SyncJoinSettings>(key: K, value: SyncJoinSettings[K]) =>
    onOptionsChange((o) => {
      const next = { ...o.join, [key]: value };
      return { ...o, join: next, preset: joinPresetOf(next, o.screen) };
    });
  const changed = (...keys: (keyof SyncJoinSettings)[]) => keys.some((key) => join[key] !== D[key]);

  const db = (value: number) => `${Math.round(value)} dB`;
  const chunksOff = disabled || !join.chunkSync;
  // A line still too long is fitted only with Chunk sync.
  const longOff = chunksOff;
  const wrap = (children: React.ReactNode) => <div className="flex flex-col gap-3">{children}</div>;

  switch (section) {
    case 'chunks':
      return wrap(
        <>
          <SettingsCard title="Chunks">
            <Toggle
              label="Place each line as chunks"
              hint="Splits each dub line where it goes quiet, as REAPER's Dynamic split does, and places every chunk on the original's words, as Samanvaya does. The voice is never stretched; only silence between chunks is left out. Off: each line is placed whole."
              checked={join.chunkSync}
              disabled={disabled}
              def={D.chunkSync}
              onChange={(v) => set('chunkSync', v)}
            />
            <Toggle
              label="Check splits against word timing"
              hint="Times each line's words with ElevenLabs forced alignment, one request per line, so no split falls inside a word. A line whose words can't be timed is placed whole."
              checked={join.checkCutWords}
              disabled={chunksOff}
              def={D.checkCutWords}
              badge="alignment"
              onChange={(v) => set('checkCutWords', v)}
            />
          </SettingsCard>
          <SettingsCard title="Pauses between chunks">
            <Slider id="sync-chunk-share" label="Shrink a pause to" value={join.chunkGapShare} {...bounds('chunkGapShare')} step={0.05} format={percent} disabled={chunksOff}
              def={D.chunkGapShare} onChange={(v) => set('chunkGapShare', v)} hint="Of what the voice left, at least. A pause also grows where the original pauses longer." />
            <Toggle
              label="Shrink in punctuation order"
              hint="Pauses between words first, then at commas, and a sentence end's only when the line still doesn't fit."
              checked={join.punctuationPriority}
              disabled={chunksOff}
              def={D.punctuationPriority}
              onChange={(v) => set('punctuationPriority', v)}
            />
            <Toggle
              label="Join chunks said in one go"
              hint="Where the original speaker doesn't pause, the dub doesn't either: those chunks play back to back at the shortest pause below. A line's first chunk, and one after a pause the original has, still land on their own word."
              checked={join.joinSpokenChunks}
              disabled={chunksOff}
              def={D.joinSpokenChunks}
              onChange={(v) => set('joinSpokenChunks', v)}
            />
            <Slider id="sync-word-gap" label="Shortest pause between words" value={join.wordGap} {...bounds('wordGap')} step={0.01} format={ms} disabled={chunksOff}
              def={D.wordGap} onChange={(v) => set('wordGap', v)} />
            <Slider id="sync-comma-gap" label="Shortest pause at a comma" value={join.commaGap} {...bounds('commaGap')} step={0.01} format={ms} disabled={chunksOff}
              def={D.commaGap} onChange={(v) => set('commaGap', v)} />
            <Slider id="sync-stop-gap" label="Shortest pause at a sentence end" value={join.stopGap} {...bounds('stopGap')} step={0.01} format={ms} disabled={chunksOff}
              def={D.stopGap} onChange={(v) => set('stopGap', v)} />
            <Slider id="sync-max-chunk-gap" label="Longest a chunk need wait" value={join.maxChunkGap} {...bounds('maxChunkGap')} step={0.05} format={ms} disabled={chunksOff}
              def={D.maxChunkGap} onChange={(v) => set('maxChunkGap', v)} />
          </SettingsCard>
          <SettingsCard title="Split, as REAPER Dynamic split" advanced changed={changed('gateOpenDb', 'gateHysteresisDb', 'minSliceLength', 'minSilenceLength', 'leadPad', 'trailPad')}>
            <Slider id="sync-gate-open" label="Threshold" value={join.gateOpenDb} {...bounds('gateOpenDb')} step={1} format={db} disabled={chunksOff}
              def={D.gateOpenDb} onChange={(v) => set('gateOpenDb', v)} hint="A chunk starts when the voice rises above this." />
            <Slider id="sync-gate-hysteresis" label="Hysteresis" value={join.gateHysteresisDb} {...bounds('gateHysteresisDb')} step={1} format={db} disabled={chunksOff}
              def={D.gateHysteresisDb} onChange={(v) => set('gateHysteresisDb', v)} hint={`It ends only when the voice falls below ${Math.round(join.gateOpenDb + join.gateHysteresisDb)} dB, so a word's dying sound stays in.`} />
            <Slider id="sync-min-slice" label="Min slice length" value={join.minSliceLength} {...bounds('minSliceLength')} step={0.01} format={ms} disabled={chunksOff}
              def={D.minSliceLength} onChange={(v) => set('minSliceLength', v)} />
            <Slider id="sync-min-silence" label="Min silence length" value={join.minSilenceLength} {...bounds('minSilenceLength')} step={0.01} format={ms} disabled={chunksOff}
              def={D.minSilenceLength} onChange={(v) => set('minSilenceLength', v)} hint="A shorter silence doesn't split." />
            <Slider id="sync-lead-pad" label="Leading pad" value={join.leadPad} {...bounds('leadPad')} step={0.005} format={ms} disabled={chunksOff}
              def={D.leadPad} onChange={(v) => set('leadPad', v)} />
            <Slider id="sync-trail-pad" label="Trailing pad" value={join.trailPad} {...bounds('trailPad')} step={0.005} format={ms} disabled={chunksOff}
              def={D.trailPad} onChange={(v) => set('trailPad', v)} />
          </SettingsCard>
        </>
      );
    case 'long':
      return wrap(
        <>
          <SettingsCard title="Tried in this order">
            <p className="text-[12px] text-slate-400 py-2">
              Tried in this order, only on lines that don't fit with every pause shrunk. The words never change. Ask makes the new take and keeps it aside: you listen in Review and choose. Auto uses it at once, and Review can put the first take back.
            </p>
            <ModeRow
              label="Pick the best of 3 takes"
              hint="Voices the line twice more, with the same voice, settings and lines around it, and keeps the take that fits its slot. Takes of one line differ by 5-10% on their own."
              value={join.bestTakes}
              def={D.bestTakes}
              disabled={longOff}
              onChange={(v) => set('bestTakes', v)}
            />
            <ModeRow
              label="Read it faster"
              hint="Only as much faster as the line needs. Multilingual v2 and Cartesia sonic-3 raise the voice's speed; Eleven v3 and v4 ignore speed and read with a calm pace direction instead (about 12% shorter). The audio is never stretched."
              value={join.speedFit}
              def={D.speedFit}
              disabled={longOff}
              onChange={(v) => set('speedFit', v)}
            />
            <Slider id="sync-max-voice-speed" label="Fastest read" value={join.maxVoiceSpeed} {...bounds('maxVoiceSpeed')} step={0.01}
              format={(v) => `${v.toFixed(2)}×`} disabled={longOff || join.speedFit === 'off'} def={D.maxVoiceSpeed}
              onChange={(v) => set('maxVoiceSpeed', v)} hint="Of the voice's own speed, on voices that take speed. Automatic speed adjustment is capped at 1.10×." />
            <Slider id="sync-max-revoice" label="Lines voiced again per sync, at most" value={join.maxRevoice} {...bounds('maxRevoice')} step={1}
              format={(v) => (v === 0 ? 'None' : `${v}`)} disabled={longOff || (join.speedFit === 'off' && join.bestTakes === 'off')} def={D.maxRevoice}
              onChange={(v) => set('maxRevoice', v)} hint="The longest lines first. Each costs its characters again for every take tried." />
            <div className={`flex items-start gap-4 py-3 ${disabled ? 'opacity-45' : ''}`}>
              <div className="flex-1 min-w-0">
                <span className="block text-[13px] text-slate-200">Suggest a shorter wording</span>
                <span className="block text-[11.5px] text-slate-400 mt-0.5">Shown in Review for you to take or leave. The script never changes on its own.</span>
              </div>
              <div role="radiogroup" aria-label="Suggest a shorter wording" className="shrink-0 flex rounded-lg border border-edge bg-slate-950 p-0.5">
                {[false, true].map((on) => (
                  <button
                    key={String(on)}
                    type="button"
                    role="radio"
                    aria-checked={options.suggest === on}
                    disabled={disabled}
                    onClick={() => onOptionsChange((o) => ({ ...o, suggest: on }))}
                    className={`h-7 px-2.5 rounded-md text-[11.5px] cursor-default disabled:cursor-not-allowed ${
                      options.suggest === on ? (on ? 'bg-indigo-500/25 text-indigo-100 font-medium' : 'bg-slate-800 text-slate-200') : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {on ? 'Suggest' : 'Off'}
                  </button>
                ))}
              </div>
            </div>
            <div className="py-2.5 text-[11.5px] text-slate-400 flex flex-col gap-1">
              <span className="text-[12px] text-slate-200 font-medium">Always, in every mode</span>
              <span>Locked lines, takes you picked and takes you chose or kept are never voiced again.</span>
              <span>A new take whose voice sits more than 6% higher or lower than the one it would replace is not used; with Even out loudness off, nor one more than 2 dB louder or softer.</span>
              <span>A new take must finish every word, and with the word check on, every word is found where it should be.</span>
            </div>
          </SettingsCard>
        </>
      );
    case 'gaps':
      return wrap(
        <>
          <SettingsCard title="Gaps">
            <Slider id="sync-min-gap" label="Minimum gap" value={join.minGap} {...bounds('minGap')} step={0.01} format={ms} disabled={disabled}
              def={D.minGap} onChange={(v) => set('minGap', v)}
              hint="The least silence between one line's tail and the next line, however little the original speaker paused." />
            <Slider id="sync-speaker-gap" label="Gap at a speaker change" value={join.speakerGap} {...bounds('speakerGap')} step={0.01} format={ms} disabled={disabled}
              def={D.speakerGap} onChange={(v) => set('speakerGap', v)} />
            <Slider id="sync-gap-share" label="Keep of the original pause" value={join.gapShare} {...bounds('gapShare')} step={0.05} format={percent} disabled={disabled}
              def={D.gapShare} onChange={(v) => set('gapShare', v)}
              hint="Up to 0.6 s. A longer original pause lends the rest of its time to a line that runs long." />
          </SettingsCard>
          <SettingsCard title="Long pauses">
            <Toggle label="Protect long pauses" checked={join.preserveLongPauses} disabled={disabled} def={D.preserveLongPauses}
              onChange={(v) => set('preserveLongPauses', v)} hint="Keeps long breaks between source lines clear and preserves long silence inside the dub. A line too long to finish before a protected break is flagged in the results." />
            <Slider id="sync-protected-pause" label="Protect pauses at least" value={join.protectedPause} {...bounds('protectedPause')} step={0.1}
              format={(v) => `${v.toFixed(1)} s`} disabled={disabled || !join.preserveLongPauses} def={D.protectedPause} onChange={(v) => set('protectedPause', v)}
              hint="Protects breaks by duration. It does not detect scene cuts in the video." />
          </SettingsCard>
          <SettingsCard title="Breaths">
            <Toggle
              label="Keep breaths clear"
              hint="A breath before a line's first word never plays over the end of the line before."
              checked={join.breathClear}
              disabled={disabled}
              def={D.breathClear}
              onChange={(v) => set('breathClear', v)}
            />
            <Toggle
              label="Reduce or remove breaths"
              hint="Reduces detected breaths before, between and after words. Use 100% to silence them."
              checked={join.removeBreaths}
              disabled={disabled}
              def={D.removeBreaths}
              badge="audio"
              onChange={(v) => set('removeBreaths', v)}
            />
            <Slider id="sync-breath-reduction" label="Breath reduction" value={join.breathReduction} {...bounds('breathReduction')} step={0.05} format={percent}
              disabled={disabled || !join.removeBreaths} def={D.breathReduction} onChange={(v) => set('breathReduction', v)} hint="0% keeps breaths; 100% removes detected breaths. Lower values keep a softer breath." />
          </SettingsCard>
        </>
      );
    case 'pauses':
      return wrap(
        <>
          {join.chunkSync && (
            <p className="text-[12px] text-indigo-200 rounded-lg bg-indigo-500/10 border border-indigo-500/25 px-3 py-2">
              Chunk sync is on: pauses are shrunk between chunks instead (see Chunk sync). These apply when it is off.
            </p>
          )}
          <SettingsCard title="Match the original">
            <Toggle
              label="Pause only where the original pauses"
              hint="A pause the original speaker never made is cut down to a word gap, even when the line fits. Needs the original's word timestamps."
              checked={join.matchSourcePauses}
              disabled={disabled}
              def={D.matchSourcePauses}
              onChange={(v) => set('matchSourcePauses', v)}
            />
            <Slider id="sync-unmatched-pause" label="Cut such a pause to" value={join.unmatchedPause} {...bounds('unmatchedPause')} step={0.01} format={ms}
              disabled={disabled || !join.matchSourcePauses} def={D.unmatchedPause} onChange={(v) => set('unmatchedPause', v)} />
            <Toggle
              label="Cut at the original's pauses"
              hint="Sync cuts the dub at the original speaker's pauses, between words if the voice reads on. The next part follows the original speaker as closely as the timing allows. Requires Chunk sync."
              checked={join.cutAtSourcePauses}
              disabled={disabled || !join.chunkSync}
              def={D.cutAtSourcePauses}
              onChange={(v) => set('cutAtSourcePauses', v)}
            />
            <Slider id="sync-source-cut-min" label="Pauses of the original from" value={join.sourceCutMinPause} {...bounds('sourceCutMinPause')} step={0.05} format={ms}
              disabled={disabled || !join.chunkSync || !join.cutAtSourcePauses} def={D.sourceCutMinPause} onChange={(v) => set('sourceCutMinPause', v)} />
            <Slider id="sync-source-cut-insert" label="Most silence a cut adds" value={join.sourceCutMaxInsert} {...bounds('sourceCutMaxInsert')} step={0.05} format={ms}
              disabled={disabled || !join.chunkSync || !join.cutAtSourcePauses} def={D.sourceCutMaxInsert} onChange={(v) => set('sourceCutMaxInsert', v)} />
          </SettingsCard>
          <SettingsCard title="When a line runs long">
            <Toggle
              label="Shorten pauses when a line runs long"
              hint="Only silence between words is taken out."
              checked={join.shortenPauses}
              disabled={disabled}
              def={D.shortenPauses}
              onChange={(v) => set('shortenPauses', v)}
            />
            <Slider id="sync-min-inner-pause" label="Shortest pause kept" value={join.minInnerPause} {...bounds('minInnerPause')} step={0.01} format={ms}
              disabled={disabled || !join.shortenPauses} def={D.minInnerPause} onChange={(v) => set('minInnerPause', v)} />
            <Slider id="sync-max-pause-take" label="Most taken from one pause" value={join.maxPauseTake} {...bounds('maxPauseTake')} step={0.05} format={percent}
              disabled={disabled || !join.shortenPauses} def={D.maxPauseTake} onChange={(v) => set('maxPauseTake', v)} />
          </SettingsCard>
          <SettingsCard title="Tighten silences">
            <Toggle
              label="Tighten silences when a line still runs long"
              hint="Measures each line's own room tone, then takes silence from its end and from its pauses, longest first, until it fits. Words are never cut."
              checked={join.tightenSilences}
              disabled={disabled}
              def={D.tightenSilences}
              onChange={(v) => set('tightenSilences', v)}
            />
            <Slider id="sync-tight-min-pause" label="Shortest pause left" value={join.tightMinPause} {...bounds('tightMinPause')} step={0.01} format={ms}
              disabled={disabled || !join.tightenSilences} def={D.tightMinPause} onChange={(v) => set('tightMinPause', v)} />
            <Slider id="sync-tight-margin" label="Silence kept around words" value={join.tightMargin} {...bounds('tightMargin')} step={0.01} format={ms}
              disabled={disabled || !join.tightenSilences} def={D.tightMargin} onChange={(v) => set('tightMargin', v)}
              hint="Left before and after every sound, so a word's start and its dying sound stay whole." />
            <Toggle
              label="Check cuts against word timing"
              hint="Times the words of each line it tightens with ElevenLabs forced alignment, and keeps every cut clear of them. One request per tightened line; a line whose words can't be timed is left as it is."
              checked={join.checkCutWords}
              disabled={disabled || !join.tightenSilences}
              def={D.checkCutWords}
              badge="alignment"
              onChange={(v) => set('checkCutWords', v)}
            />
          </SettingsCard>
          <SettingsCard title="Splices">
            <Slider id="sync-splice-crossfade" label="Splice crossfade" badge="audio" value={join.spliceCrossfade} {...bounds('spliceCrossfade')} step={0.001}
              format={(v) => (v === 0 ? 'Off' : ms(v))} disabled={disabled || (!join.shortenPauses && !join.matchSourcePauses)} def={D.spliceCrossfade}
              onChange={(v) => set('spliceCrossfade', v)} hint="Smooths room tone where a pause is shortened. Off keeps every sample as voiced." />
          </SettingsCard>
        </>
      );
    case 'edges':
      return wrap(
        <SettingsCard title="Where a line ends">
          <SelectRow
            id="sync-tail-floor"
            label="Tail ends below"
            value={join.tailFloorDb}
            disabled={disabled}
            reset={{ show: join.tailFloorDb !== D.tailFloorDb, label: `${D.tailFloorDb} dB`, onClick: () => set('tailFloorDb', D.tailFloorDb) }}
            onChange={(v) => set('tailFloorDb', Number(v))}
            options={[
              ...(![-60, -70, -80].includes(join.tailFloorDb) ? [{ value: String(join.tailFloorDb), label: `${join.tailFloorDb} dB`, hint: 'custom' }] : []),
              { value: '-60', label: '-60 dB', hint: 'shortest tail' },
              { value: '-70', label: '-70 dB', hint: 'keeps the full decay' },
              { value: '-80', label: '-80 dB', hint: 'longest tail' },
            ]}
          />
          <Slider id="sync-tail-hold" label="Tail hold" value={join.tailHold} {...bounds('tailHold')} step={0.005} format={ms} disabled={disabled}
            def={D.tailHold} onChange={(v) => set('tailHold', v)} hint="Extra silence kept after the last word before the line counts as finished." />
          <SelectRow
            id="sync-edge-fade"
            label="Fade for a line that stops abruptly"
            badge="audio"
            value={join.edgeFade}
            disabled={disabled}
            reset={{ show: join.edgeFade !== D.edgeFade, label: D.edgeFade === 0 ? 'Off' : ms(D.edgeFade), onClick: () => set('edgeFade', D.edgeFade) }}
            onChange={(v) => set('edgeFade', Number(v))}
            options={[
              ...(![0, 0.01, 0.02].includes(join.edgeFade) ? [{ value: String(join.edgeFade), label: ms(join.edgeFade), hint: 'custom' }] : []),
              { value: '0', label: 'Off', hint: '3 ms micro-fade only where needed' },
              { value: '0.01', label: '10 ms' },
              { value: '0.02', label: '20 ms' },
            ]}
          />
        </SettingsCard>
      );
    case 'fit':
      return wrap(
        <>
          <SettingsCard title="What Sync tries, in order">
            <ol className="flex flex-col gap-1.5 py-3 text-[12.5px] text-slate-300">
              {['Shorten the pauses inside it, then tighten its silences', 'Move the lines around it, never over each other', 'Flag it with a shorter wording, never squeeze it'].map(
                (step, n) => (
                  <li key={step} className="flex items-center gap-2.5">
                    <span className="w-5 h-5 shrink-0 rounded-full bg-indigo-500/20 text-indigo-300 text-[10.5px] flex items-center justify-center">{n + 1}</span>
                    {step}
                  </li>
                )
              )}
            </ol>
          </SettingsCard>
          <SettingsCard title="Late starts">
            <Slider id="sync-max-late" label="Latest a line may start" value={join.maxLateStart} {...bounds('maxLateStart')} step={0.01} format={ms} disabled={disabled}
              def={D.maxLateStart} onChange={(v) => set('maxLateStart', v)}
              hint={strict ? 'Strict keeps every line within this of its original line.' : 'A line pushed later than this after its original line is listed for review.'} />
            <SelectRow
              id="sync-timing-protection"
              label="Timing protection"
              hint="With Strict, a line that still can't fit is placed as early as it can go and flagged, never left out. Locked lines keep their place unless the lines before them need the room, and are flagged when they move."
              value={strict ? 'strict' : 'warn'}
              disabled={disabled}
              reset={{ show: strict, label: 'Warn', onClick: () => onOptionsChange((o) => ({ ...o, timingProtection: 'warn' })) }}
              // Not a line-join setting: changing it keeps the preset.
              onChange={(v) => onOptionsChange((o) => ({ ...o, timingProtection: v === 'strict' ? 'strict' : 'warn' }))}
              options={[
                { value: 'warn', label: 'Warn', hint: 'list lines that start later than this' },
                { value: 'strict', label: 'Strict', hint: 'keep every line within this' },
              ]}
            />
          </SettingsCard>
          <SettingsCard title="Anchors and the end">
            <Slider id="sync-anchor-weight" label="Lines that must start on time" value={join.anchorWeight} {...bounds('anchorWeight')} step={1}
              format={(v) => `${v}× pull`} disabled={disabled} def={D.anchorWeight} onChange={(v) => set('anchorWeight', v)}
              hint="How much harder a line after a long pause, or by a new speaker, pulls to start with its original. The lines around it take up the difference." />
            <Toggle
              label="The dub ends with the original"
              hint="The last line ends by the original's end, so a long dub's extra time is shared across every line instead of piling up at the end. If it still can't, the last line is flagged."
              checked={join.endByVideo}
              disabled={disabled}
              def={D.endByVideo}
              onChange={(v) => set('endByVideo', v)}
            />
            <Slider id="sync-end-slack" label="May run past the end by" value={join.endSlack} {...bounds('endSlack')} step={0.1}
              format={(v) => `${v.toFixed(1)} s`} disabled={disabled || !join.endByVideo} def={D.endSlack} onChange={(v) => set('endSlack', v)} />
          </SettingsCard>
        </>
      );
    case 'grouping':
      return wrap(
        <SettingsCard title="Joining cues">
          <Slider id="sync-unit-gap" label="Join cues closer than" value={join.unitGap} {...bounds('unitGap')} step={0.05} format={ms} disabled={disabled}
            def={D.unitGap} onChange={(v) => set('unitGap', v)} hint="Cues this close, by the same speaker, are voiced as one line so the voice flows across them." />
          <Slider id="sync-max-unit" label="Longest joined line" value={join.maxUnit} {...bounds('maxUnit')} step={1} format={(v) => `${v} s`} disabled={disabled}
            def={D.maxUnit} onChange={(v) => set('maxUnit', v)} hint="An unfinished sentence may stay together for up to 30 s, even past this limit." />
        </SettingsCard>
      );
    case 'review':
      return wrap(
        <SettingsCard title="Flags">
          <Slider id="sync-flag-join" label="Flag joins tighter than" value={join.flagJoin} {...bounds('flagJoin')} step={0.01} format={(v) => (v === 0 ? 'Off' : ms(v))}
            disabled={disabled} def={D.flagJoin} onChange={(v) => set('flagJoin', v)} hint="Silence between one line's last word and the next line's first." />
        </SettingsCard>
      );
  }
};
