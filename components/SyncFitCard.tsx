import React, { useEffect, useRef, useState } from 'react';
import { Check, Loader2, Ruler, X } from 'lucide-react';
import { FlowArrow } from './FlowArrow';
import { fitJoinSettings, type SyncFit, type SyncJoinSettings } from '../services/syncService';
import type { presetSuggestion } from '../services/syncPresets';
import { reportError } from '../services/errorPopup';
import { describeChange, presetName, type SyncFitSource } from './SyncJoinSettings';

type PresetSuggestion = NonNullable<ReturnType<typeof presetSuggestion>>;

const ms = (seconds: number) => `${Math.round(seconds * 1000)} ms`;
const percent = (share: number) => `${Math.round(share * 100)}%`;

/** Settings Chunk sync replaces with its own (server/lib/syncDub.js). */
const NOT_WITH_CHUNKS = new Set<string>(['minGap', 'gapShare', 'shortenPauses', 'maxPauseTake']);

const FIT_LABELS: Partial<Record<keyof SyncJoinSettings, string>> = {
  unitGap: 'Join cues closer than',
  minGap: 'Least silence between lines',
  speakerGap: 'Least silence at a new speaker',
  gapShare: 'Keep of the original’s pause',
  shortenPauses: 'Shorten pauses when a line runs long',
  maxPauseTake: 'Most taken from one pause',
  flagJoin: 'Flag joins tighter than',
};

const fitValue = (key: keyof SyncJoinSettings, value: number | boolean) =>
  typeof value === 'boolean' ? (value ? 'On' : 'Off') : key === 'gapShare' || key === 'maxPauseTake' ? percent(value) : ms(value);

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

  const { measured, note } = fit;
  // With Chunk sync some settings do nothing: what it would change of them is not shown as if it did.
  const changes = fit.changes.filter((change) => !join.chunkSync || !NOT_WITH_CHUNKS.has(change.key));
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
