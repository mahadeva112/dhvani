import React, { useEffect, useState } from 'react';
import { CornerDownRight, ListChecks, Loader2, Lock, Mic, Undo2, X } from 'lucide-react';
import { createAppIcon } from './icons/createAppIcon';
import type { AutoFixChange, AutoFixLeft, AutoFixOutcome, AutoFixStripLine, FitTone } from '../services/autoDirector';
import { PageScrollLock } from './usePageScrollLock';

/**
 * Auto-fix after Sync (services/autoDirector.ts): one card under Sync's own
 * cards, and a window with what it changed line by line (each can be put back
 * on its own) and what it left for the user, with why. Before it has run on
 * this dub, the card offers to run it once.
 */

/**
 * Auto-fix's icon: the original's waveform over the dub's, their peaks lined
 * up on one sync line. Drawn as the app's other icons are (components/icons).
 */
const SyncFixDrawing = createAppIcon({
  name: 'sync-fix',
  size: 24,
  node: [
    // The original, above
    ['path', { d: 'M4 5.5v2M8 3v7M16 3.5v6M20 5v3' }],
    // The dub, below: the same shape, on the same beats
    ['path', { d: 'M4 16.5v2M8 14v7M16 14.5v6M20 16v3' }],
    // The sync line both meet on
    ['path', { d: 'M12 2v20' }],
  ],
});
export const SyncFixIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => <SyncFixDrawing className={className} />;

export interface AutoDirectorPanelProps {
  /** The last run on this dub; null before any. */
  outcome: AutoFixOutcome | null;
  undone?: boolean;
  /** Auto-fix is working out the lines now. */
  working?: boolean;
  /** Lines that don't fit now: what the offer to run counts. */
  problems: number;
  /** True while Auto-fix's step is still the last change: Undo then takes back exactly it. */
  canUndo: boolean;
  /** True while a changed line is still as Auto-fix left it. */
  canPutBack: (key: string) => boolean;
  /** Review's line numbers for a line's cues. */
  lineNumbers: (cueIds: (string | number)[]) => number[];
  onRun: () => void;
  onUndo: () => void;
  onPutBack: (key: string) => void;
  onGoTo: (cueIds: (string | number)[]) => void;
  onDismiss: () => void;
  /** Lines a new read in the same words could fix, and what that may cost: null when none could. */
  retakeOffer?: { lines: number; least: number; most: number; ceiling: number } | null;
  /** Auto-fix's retakes, once started. */
  retake?: { state: 'running' | 'done' | 'stopped'; done: number; of: number; credits: number; current?: string; held?: number; rejected?: number } | null;
  /** The line being read now, as Review numbers it. */
  retakeLine?: string;
  onRetake?: () => void;
  onStopRetake?: () => void;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

const chipTone = (label: string) =>
  label === 'fits'
    ? 'text-emerald-300 bg-emerald-500/10 border-emerald-500/30'
    : /short/.test(label)
      ? 'text-sky-300 bg-sky-500/10 border-sky-500/35'
      : /over|tight/.test(label)
        ? 'text-amber-300 bg-amber-500/10 border-amber-500/35'
        : 'text-rose-300 bg-rose-500/10 border-rose-500/35';

const Chip: React.FC<{ label: string }> = ({ label }) => (
  <span className={`inline-flex whitespace-nowrap rounded-md border px-1.5 py-px font-mono text-[11px] tabular-nums ${chipTone(label)}`}>{label}</span>
);

const WordsLocked: React.FC = () => (
  <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-px text-[11px] font-semibold text-emerald-300">
    <Lock className="w-3 h-3" aria-hidden="true" /> Words locked
  </span>
);

/** What Auto-fix did to a line, in words. */
export const changeText = (change: AutoFixChange) => {
  const parts: string[] = [];
  if (change.takeNumber) parts.push(`Played take ${change.takeNumber}${change.takeDirection ? ` (${change.takeDirection})` : ''}, already in the project`);
  if (change.closed) parts.push(`closed up ${change.closed.toFixed(2)} s of the pauses Sync added inside it`);
  if (change.move) parts.push(`moved ${change.move > 0 ? '+' : '−'}${Math.abs(change.move).toFixed(2)} s`);
  if (change.rate) parts.push(`stretched to ${change.rate.toFixed(2)}×, pitch kept`);
  const text = parts.join(', ');
  return text.charAt(0).toUpperCase() + text.slice(1);
};

const lineName = (numbers: number[]) => (numbers.length === 0 ? '—' : numbers.length === 1 ? `${numbers[0]}` : `${numbers[0]}–${numbers[numbers.length - 1]}`);

const WhatChangedWindow: React.FC<AutoDirectorPanelProps & { outcome: AutoFixOutcome; onClose: () => void; tab: 'changed' | 'left' }> = (props) => {
  const { outcome, undone, canUndo, canPutBack, lineNumbers, onUndo, onPutBack, onGoTo, onClose } = props;
  const [tab, setTab] = useState(props.tab);
  const [putBack, setPutBack] = useState<string[]>([]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const changed = outcome.changes;
  const left = outcome.left;
  return (
    <div
      className="fixed inset-0 z-50 flex items-start sm:items-center justify-center sm:p-6 bg-slate-950/80 backdrop-blur-sm overflow-y-auto animate-in fade-in duration-200"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <PageScrollLock />
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="auto-fix-title"
        className="w-full max-w-[52rem] min-h-full sm:min-h-0 sm:my-auto flex flex-col sm:rounded-[18px] bg-slate-900 border border-slate-700/80 shadow-2xl text-slate-100 overflow-hidden animate-in zoom-in-95 duration-200 motion-reduce:animate-none"
      >
        <div className="flex items-center gap-3.5 px-5 sm:px-6 py-4 border-b border-edge">
          <div className="w-[38px] h-[38px] rounded-[10px] bg-indigo-500/15 text-indigo-300 flex items-center justify-center shrink-0" aria-hidden="true">
            <SyncFixIcon className="w-[18px] h-[18px]" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 id="auto-fix-title" className="text-lg font-semibold leading-tight">
              What Auto-fix did
            </h2>
            <p className="text-[12.5px] text-slate-400 mt-0.5">
              {undone ? 'Undone: the dub is as Sync left it.' : `${plural(changed.length, 'line')} changed, ${plural(left.length, 'line')} left for you. The words are never changed.`}
            </p>
          </div>
          <WordsLocked />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 flex items-center justify-center rounded-lg border border-edge text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors shrink-0 cursor-default"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-1 px-5 sm:px-6 pt-3" role="tablist">
          {(
            [
              ['changed', `Changed (${changed.length})`],
              ['left', `Left for you (${left.length})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`h-8 px-3 rounded-lg text-[12.5px] cursor-default ${tab === id ? 'bg-slate-800 text-slate-100 font-medium' : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'}`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="px-5 sm:px-6 py-3 flex flex-col gap-2 max-h-[60vh] overflow-y-auto">
          {tab === 'changed' &&
            (changed.length === 0 ? (
              <p className="text-[13px] text-slate-400 py-6 text-center">Nothing was changed: no line could be made to fit better without changing its words.</p>
            ) : (
              changed.map((change) => {
                const back = putBack.includes(change.key);
                return (
                  <div key={change.key} className={`rounded-xl border border-edge bg-slate-800/25 px-3.5 py-2.5 flex flex-col gap-1.5 ${back ? 'opacity-50' : ''}`}>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[11.5px] text-slate-500">Line {lineName(lineNumbers(change.cueIds))}</span>
                      <Chip label={change.before} />
                      <span className="text-slate-600" aria-hidden="true">
                        →
                      </span>
                      <Chip label={back ? change.before : change.after} />
                      <span className="flex-1" />
                      <button
                        type="button"
                        onClick={() => onGoTo(change.cueIds)}
                        className="h-7 px-2.5 inline-flex items-center gap-1 rounded-lg text-[12px] text-slate-400 hover:text-slate-100 hover:bg-slate-800 cursor-default"
                      >
                        <CornerDownRight className="w-3.5 h-3.5" /> Go to line
                      </button>
                      {!undone && !back && (
                        <button
                          type="button"
                          disabled={!canPutBack(change.key)}
                          title={canPutBack(change.key) ? 'Put this line back as Sync left it' : 'The line was changed since'}
                          onClick={() => {
                            onPutBack(change.key);
                            setPutBack((keys) => [...keys, change.key]);
                          }}
                          className="h-7 px-2.5 inline-flex items-center gap-1 rounded-lg border border-slate-700 text-[12px] text-slate-200 hover:bg-slate-800 disabled:opacity-40 cursor-default"
                        >
                          <Undo2 className="w-3.5 h-3.5" /> Put back
                        </button>
                      )}
                    </div>
                    <p className="text-[14px] text-slate-100 leading-snug">{change.text}</p>
                    <p className="text-[12px] text-slate-400">{back ? 'Put back as Sync left it.' : changeText(change)}</p>
                  </div>
                );
              })
            ))}
          {tab === 'left' &&
            (left.length === 0 ? (
              <p className="text-[13px] text-slate-400 py-6 text-center">Nothing is left: every line fits.</p>
            ) : (
              left.map((item: AutoFixLeft) => (
                <div key={item.key} className="rounded-xl border border-amber-500/30 bg-amber-500/[.05] px-3.5 py-2.5 flex flex-col gap-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[11.5px] text-slate-500">Line {lineName(lineNumbers(item.cueIds))}</span>
                    <Chip label={item.label} />
                    <span className="flex-1" />
                    <button
                      type="button"
                      onClick={() => onGoTo(item.cueIds)}
                      className="h-7 px-2.5 inline-flex items-center gap-1 rounded-lg border border-slate-700 text-[12px] text-slate-200 hover:bg-slate-800 cursor-default"
                    >
                      <CornerDownRight className="w-3.5 h-3.5" /> Go to line
                    </button>
                  </div>
                  <p className="text-[14px] text-slate-100 leading-snug">{item.text}</p>
                  <p className="text-[12.5px] text-amber-200/90 leading-relaxed">{item.why}</p>
                  {item.suggestion && (
                    <p className="text-[12px] text-slate-400 rounded-lg border border-dashed border-slate-700 px-2.5 py-1.5">
                      Sync suggested a wording you could use in Review: <span className="text-slate-200">{item.suggestion}</span>
                      <span className="block text-[11px] text-slate-500 mt-0.5">Nothing changes until you use it there.</span>
                    </p>
                  )}
                </div>
              ))
            ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 px-5 sm:px-6 py-3 border-t border-edge">
          <span className="flex-1 text-[12px] text-slate-500">
            {outcome.inSyncBefore} → {outcome.inSyncAfter} of {outcome.lines} lines in sync.{' '}
            {props.retake?.credits ? `About ${props.retake.credits.toLocaleString()} credits used for retakes.` : 'No credit used.'}
          </span>
          {!undone && changed.length > 0 && (
            <button
              type="button"
              onClick={onUndo}
              disabled={!canUndo}
              title={canUndo ? 'Take back everything Auto-fix did' : 'The dub was changed since: use Undo in the app'}
              className="h-8 px-3 inline-flex items-center gap-1.5 rounded-lg border border-slate-700 text-[12.5px] text-slate-200 hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed cursor-default"
            >
              <Undo2 className="w-3.5 h-3.5" /> Undo all
            </button>
          )}
        </div>
      </section>
    </div>
  );
};

const TONE_COLOR: Record<FitTone, string> = {
  ok: 'bg-emerald-500/80',
  over: 'bg-amber-400',
  off: 'bg-rose-500',
  short: 'bg-sky-400',
  silent: 'bg-rose-700',
};

const TONE_WORD: Record<FitTone, string> = { ok: 'fits', over: 'runs over', off: 'starts off', short: 'ends early', silent: 'silent or cut off' };

/**
 * The whole dub as a strip, before Auto-fix and after: each line a mark where
 * the original says it, coloured by how it sits (green fits, amber runs over,
 * red starts off, blue ends early). A line Auto-fix changed is marked under
 * its After mark; the one being retaken pulses. A mark goes to its line.
 */
export const AutoFixStrip: React.FC<{
  strip: AutoFixStripLine[];
  changed: Set<string>;
  current?: string;
  lineNumbers: (cueIds: (string | number)[]) => number[];
  onGoTo: (cueIds: (string | number)[]) => void;
}> = ({ strip, changed, current, lineNumbers, onGoTo }) => {
  const length = Math.max(1, ...strip.map((l) => l.end));
  const row = (label: string, side: 'before' | 'after') => (
    <div className="flex items-center gap-2">
      <span className="w-11 shrink-0 text-[10.5px] text-slate-500">{label}</span>
      <div className="relative flex-1 h-3 rounded bg-slate-800/70 overflow-hidden">
        {strip.map((line) => {
          const tone = line[side];
          const name = lineName(lineNumbers(line.cueIds));
          return (
            <button
              key={line.key}
              type="button"
              tabIndex={-1}
              onClick={() => onGoTo(line.cueIds)}
              title={`Line ${name}: ${TONE_WORD[line.before]}${side === 'after' && line.after !== line.before ? ` → ${TONE_WORD[line.after]}` : ''}`}
              className={`absolute top-0 bottom-0 rounded-[2px] cursor-default transition-colors duration-500 hover:brightness-125 ${TONE_COLOR[tone]} ${
                side === 'after' && current === line.key ? 'animate-pulse ring-1 ring-white' : ''
              }`}
              style={{ left: `${(line.start / length) * 100}%`, width: `max(2px, calc(${((line.end - line.start) / length) * 100}% - 1px))` }}
            />
          );
        })}
      </div>
    </div>
  );
  const marks = strip.filter((line) => changed.has(line.key));
  return (
    <div className="flex flex-col gap-1 pl-7" aria-label="Lines before and after Auto-fix">
      {row('Before', 'before')}
      {row('After', 'after')}
      <div className="flex items-center gap-2">
        <span className="w-11 shrink-0" />
        <div className="relative flex-1 h-1.5">
          {marks.map((line) => (
            <span
              key={line.key}
              className="absolute top-0 h-1.5 w-1.5 -translate-x-1/2 rounded-full bg-indigo-300"
              style={{ left: `${(((line.start + line.end) / 2) / length) * 100}%` }}
              title={`Line ${lineName(lineNumbers(line.cueIds))}: changed by Auto-fix`}
            />
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pl-[3.25rem] text-[10.5px] text-slate-500">
        {(['ok', 'over', 'off', 'short'] as FitTone[]).map((tone) => (
          <span key={tone} className="inline-flex items-center gap-1">
            <span className={`inline-block w-2.5 h-2 rounded-[2px] ${TONE_COLOR[tone]}`} /> {TONE_WORD[tone]}
          </span>
        ))}
        <span className="inline-flex items-center gap-1">
          <span className="inline-block w-1.5 h-1.5 rounded-full bg-indigo-300" /> changed
        </span>
      </div>
    </div>
  );
};

export const AutoDirectorPanel: React.FC<AutoDirectorPanelProps> = (props) => {
  const { outcome, undone, working = false, problems, canUndo, onRun, onUndo, onDismiss, retakeOffer, retake, retakeLine, onRetake, onStopRetake } = props;
  const [open, setOpen] = useState<null | 'changed' | 'left'>(null);
  const [asking, setAsking] = useState(false);
  if (!outcome && problems === 0) return null;
  const running = retake?.state === 'running';

  const changed = outcome?.changes.length ?? 0;
  const left = outcome?.left.length ?? 0;
  const headline = !outcome
    ? `${plural(problems, 'line')} ${problems === 1 ? "doesn't" : "don't"} fit.`
    : undone
      ? 'Auto-fix undone: the dub is as Sync left it.'
      : changed > 0
        ? `Auto-fix: ${outcome.inSyncAfter} of ${outcome.lines} lines in sync (was ${outcome.inSyncBefore}).`
        : "Auto-fix couldn't make any line fit better without changing words.";
  const detail = !outcome
    ? 'Auto-fix can try takes they already have and small moves or stretches. No words change, no credit.'
    : undone
      ? ''
      : [
          changed > 0 && `${plural(changed, 'line')} fixed, ${retake?.credits ? `about ${retake.credits.toLocaleString()} credits used for retakes` : 'no credit used'}.`,
          left > 0 && `${plural(left, 'line')} left for you.`,
          retake?.held ? `${plural(retake.held, 'line')} not retaken: your credit ceiling.` : '',
          retake?.state === 'stopped' ? 'Retakes stopped.' : '',
        ]
          .filter(Boolean)
          .join(' ');

  return (
    <section
      aria-label="Auto-fix"
      className={`flex flex-col gap-2 rounded-xl border px-3.5 py-2.5 ${outcome && changed > 0 && !undone ? 'border-indigo-500/35 bg-indigo-500/[.06]' : 'border-edge bg-slate-900/70'}`}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <SyncFixIcon className="w-4 h-4 shrink-0 text-indigo-300" />
        <span className="flex-1 min-w-[12rem] text-[13px] text-slate-200">
          {headline}
          {detail && <span className="text-slate-400"> {detail}</span>}
        </span>
        <WordsLocked />
        {!outcome && (
          <button
            type="button"
            onClick={onRun}
            disabled={working}
            className="h-8 px-3 inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 border border-indigo-500 text-[12.5px] font-medium text-white cursor-default disabled:opacity-60"
          >
            {working ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> : <SyncFixIcon className="w-3.5 h-3.5" />} Auto-fix
          </button>
        )}
        {outcome && !undone && changed > 0 && (
          <button
            type="button"
            onClick={() => setOpen('changed')}
            className="h-8 px-3 inline-flex items-center gap-1.5 rounded-lg border border-slate-700 text-[12.5px] text-slate-200 hover:bg-slate-800 cursor-default"
          >
            <ListChecks className="w-3.5 h-3.5" /> What changed
          </button>
        )}
        {outcome && !undone && left > 0 && (
          <button
            type="button"
            onClick={() => setOpen('left')}
            className="h-8 px-3 inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 text-[12.5px] text-amber-200 hover:bg-amber-500/10 cursor-default"
          >
            Left for you ({left})
          </button>
        )}
        {outcome && !undone && retakeOffer && onRetake && !retake && !asking && (
          <button
            type="button"
            onClick={() => setAsking(true)}
            className="h-8 px-3 inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/50 bg-indigo-500/10 text-[12.5px] text-indigo-200 hover:bg-indigo-500/20 cursor-default"
          >
            <Mic className="w-3.5 h-3.5" /> Retake {plural(retakeOffer.lines, 'line')}
          </button>
        )}
        {running && onStopRetake && (
          <button
            type="button"
            onClick={onStopRetake}
            className="h-8 px-3 inline-flex items-center gap-1.5 rounded-lg border border-slate-700 text-[12.5px] text-slate-200 hover:bg-slate-800 cursor-default"
          >
            Stop
          </button>
        )}
        {outcome && !undone && changed > 0 && !running && (
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            title={canUndo ? 'Take back everything Auto-fix did' : 'The dub was changed since: use Undo in the app'}
            className="h-8 px-3 inline-flex items-center gap-1.5 rounded-lg border border-slate-700 text-[12.5px] text-slate-200 hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed cursor-default"
          >
            <Undo2 className="w-3.5 h-3.5" /> Undo
          </button>
        )}
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Hide"
          className="w-7 h-7 flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-200 hover:bg-slate-800 cursor-default"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
      {outcome?.strip && outcome.strip.length > 0 && !undone && (
        <AutoFixStrip
          strip={outcome.strip}
          changed={new Set(outcome.changes.map((c) => c.key))}
          current={running ? retake?.current : undefined}
          lineNumbers={props.lineNumbers}
          onGoTo={props.onGoTo}
        />
      )}
      {asking && retakeOffer && onRetake && !retake && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 pl-7 text-[12.5px] text-slate-300">
          <span className="flex-1 min-w-[14rem]">
            Read {plural(retakeOffer.lines, 'line')} again in the same words (faster, slower or with a pause), then pick the take that fits? About{' '}
            <b className="text-slate-100">
              {retakeOffer.least === retakeOffer.most ? retakeOffer.most.toLocaleString() : `${retakeOffer.least.toLocaleString()}–${retakeOffer.most.toLocaleString()}`} credits
            </b>
            , never more than your ceiling of {retakeOffer.ceiling.toLocaleString()}. The words don't change.
          </span>
          <button
            type="button"
            onClick={() => {
              setAsking(false);
              onRetake();
            }}
            className="h-8 px-3 inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 border border-indigo-500 text-[12.5px] font-medium text-white cursor-default"
          >
            <Mic className="w-3.5 h-3.5" /> Retake
          </button>
          <button type="button" onClick={() => setAsking(false)} className="h-8 px-3 rounded-lg text-[12.5px] text-slate-400 hover:text-slate-100 hover:bg-slate-800 cursor-default">
            Cancel
          </button>
        </div>
      )}
      {running && retake && (
        <div className="flex items-center gap-2 pl-7 text-[12.5px] text-slate-300" role="status">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-300" aria-hidden="true" />
          Retaking{retakeLine ? ` line ${retakeLine}` : ''} ({Math.min(retake.done + 1, retake.of)} of {retake.of})… about {retake.credits.toLocaleString()} credits so far.
        </div>
      )}
      {open && outcome && <WhatChangedWindow {...props} outcome={outcome} tab={open} onClose={() => setOpen(null)} />}
    </section>
  );
};

/**
 * Auto-fix as one button (Mock A, 2026-12-17), in Edit timing's Edit group and on the dub page beside Edit, in place of the card:
 * an amber count of lines that don't fit before it has run, a green ✓ with how many it fixed
 * after. A click opens a small panel with the same words, Run, and once it has run, what
 * changed, what is left, Retake and Undo.
 */
export const AutoFixButton: React.FC<Omit<AutoDirectorPanelProps, 'onDismiss'> & { /** With a border, as the buttons on the dub page's row over the timeline. */ framed?: boolean }> = ({ framed = false, ...props }) => {
  const { outcome, undone, working = false, problems, canUndo, onRun, onUndo, retakeOffer, retake, retakeLine, onRetake, onStopRetake } = props;
  const [open, setOpen] = useState(false);
  const [windowTab, setWindowTab] = useState<null | 'changed' | 'left'>(null);
  const [asking, setAsking] = useState(false);
  const box = React.useRef<HTMLDivElement>(null);
  const trigger = React.useRef<HTMLButtonElement>(null);
  const panel = React.useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setOpen(false);
      trigger.current?.focus({ preventScroll: true });
    };
    window.addEventListener('mousedown', down, true);
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('mousedown', down, true);
      window.removeEventListener('keydown', key, true);
    };
  }, [open]);
  React.useLayoutEffect(() => {
    if (!open || !trigger.current || !panel.current) return;
    const anchor = trigger.current.getBoundingClientRect();
    const menu = panel.current;
    menu.style.left = `${Math.max(8, Math.min(anchor.left, window.innerWidth - menu.offsetWidth - 8))}px`;
    menu.style.top = `${anchor.bottom + 6}px`;
    menu.style.maxHeight = `${Math.max(160, window.innerHeight - anchor.bottom - 20)}px`;
  });
  // Always in its place, dimmed with nothing to do: coming in by itself it moved the tools beside it.
  const idle = !outcome && problems === 0 && !working;
  const running = retake?.state === 'running';
  const changed = outcome?.changes.length ?? 0;
  const left = outcome?.left.length ?? 0;
  const fixed = Boolean(outcome && !undone && changed > 0);
  const count = !outcome || undone ? problems : left;
  const headline = !outcome
    ? `${plural(problems, 'line')} ${problems === 1 ? "doesn't" : "don't"} fit`
    : undone
      ? 'Auto-fix undone: the dub is as Sync left it.'
      : changed > 0
        ? `${outcome.inSyncAfter} of ${outcome.lines} lines in sync`
        : "Auto-fix couldn't make any line fit better without changing words.";
  const detail = !outcome
    ? 'Tries takes they already have and small moves or stretches.'
    : undone
      ? ''
      : [
          changed > 0 && `${plural(changed, 'line')} fixed, ${retake?.credits ? `about ${retake.credits.toLocaleString()} credits used for retakes` : 'no credit used'}.`,
          left > 0 && `${plural(left, 'line')} left for you.`,
          retake?.held ? `${plural(retake.held, 'line')} not retaken: your credit ceiling.` : '',
          retake?.state === 'stopped' ? 'Retakes stopped.' : '',
        ]
          .filter(Boolean)
          .join(' ');
  const tip = idle
    ? 'Auto-fix: every line fits'
    : working && !running
    ? 'Auto-fix is working. You can go on editing.'
    : !outcome
    ? `Auto-fix: ${headline}. Free, the words never change.`
    : running
      ? 'Auto-fix: retaking lines'
      : `Auto-fix: ${headline}`;
  const item = 'w-full h-8 px-2 rounded-lg flex items-center gap-2 text-left text-[12.5px] cursor-default disabled:opacity-40';
  const openWindow = (tab: 'changed' | 'left') => {
    setOpen(false);
    setWindowTab(tab);
  };

  return (
    <div ref={box} className="relative">
      <button
        ref={trigger}
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        title={tip}
        disabled={idle}
        onClick={() => setOpen((was) => !was)}
        className={`h-8 disabled:opacity-40 ${framed ? 'px-3 border border-slate-700 font-medium' : 'px-2'} rounded-lg flex items-center gap-1.5 text-xs whitespace-nowrap cursor-default hover:bg-slate-800 hover:text-white ${open ? 'bg-slate-800 text-white' : framed ? 'text-slate-200' : 'text-slate-300'}`}
      >
        {running || working ? <Loader2 className="w-4 h-4 animate-spin text-indigo-300" /> : <SyncFixIcon className="w-4 h-4 text-indigo-300" />}
        <span data-bar-label>Auto-fix</span>
        <span className="min-w-[3.75rem] inline-flex items-center gap-1">
        {fixed ? (
          <span className="min-w-4 h-4 px-1 rounded-full bg-emerald-500/15 text-emerald-300 text-[10px] font-bold inline-flex items-center justify-center">✓ {changed}</span>
        ) : null}
        {count > 0 && (
          <span className="min-w-4 h-4 px-1 rounded-full bg-amber-500/20 text-amber-300 text-[10px] font-bold inline-flex items-center justify-center tabular-nums">{count}</span>
        )}
        </span>
      </button>
      {open && (
        <div
          ref={panel}
          role="dialog"
          aria-label="Auto-fix"
          className="fixed z-40 w-[22rem] overflow-y-auto overscroll-contain rounded-xl border border-slate-700 bg-slate-900 p-3 shadow-xl shadow-black/50 flex flex-col gap-2"
        >
          <div>
            <div className="text-[13px] font-medium text-slate-100">
              {headline}
              {fixed && outcome && <span className="font-normal text-slate-500"> (was {outcome.inSyncBefore})</span>}
            </div>
            {detail && <div className="mt-0.5 text-[12px] text-slate-400">{detail}</div>}
          </div>
          {working && !running && (
            <div className="flex items-center gap-2 text-[12px] text-slate-300" role="status">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-300" aria-hidden="true" /> Working. You can go on editing.
            </div>
          )}
          {!outcome && !working && (
            <div className="flex items-center gap-2">
              <WordsLocked />
              <span className="rounded-full bg-slate-800 px-2 py-px text-[11px] font-semibold text-slate-300">No credit</span>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onRun();
                }}
                className="ml-auto h-8 px-3 inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 border border-indigo-500 text-[12.5px] font-medium text-white cursor-default"
              >
                <SyncFixIcon className="w-3.5 h-3.5" /> Run Auto-fix
              </button>
            </div>
          )}
          {running && retake && (
            <div className="flex items-center gap-2 text-[12px] text-slate-300" role="status">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-300" aria-hidden="true" />
              <span className="flex-1">
                Retaking{retakeLine ? ` line ${retakeLine}` : ''} ({Math.min(retake.done + 1, retake.of)} of {retake.of})… about {retake.credits.toLocaleString()} credits so far.
              </span>
              {onStopRetake && (
                <button type="button" onClick={onStopRetake} className="h-7 px-2 rounded-lg border border-slate-700 text-[12px] text-slate-200 hover:bg-slate-800 cursor-default">
                  Stop
                </button>
              )}
            </div>
          )}
          {asking && retakeOffer && onRetake && !retake && (
            <div className="flex flex-col gap-2 rounded-lg border border-indigo-500/30 bg-indigo-500/[.06] p-2 text-[12px] text-slate-300">
              <span>
                Read {plural(retakeOffer.lines, 'line')} again in the same words (faster, slower or with a pause), then pick the take that fits? About{' '}
                <b className="text-slate-100">
                  {retakeOffer.least === retakeOffer.most ? retakeOffer.most.toLocaleString() : `${retakeOffer.least.toLocaleString()}–${retakeOffer.most.toLocaleString()}`} credits
                </b>
                , never more than your ceiling of {retakeOffer.ceiling.toLocaleString()}. The words don't change.
              </span>
              <div className="flex justify-end gap-1.5">
                <button type="button" onClick={() => setAsking(false)} className="h-7 px-2.5 rounded-lg text-[12px] text-slate-400 hover:text-slate-100 hover:bg-slate-800 cursor-default">
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAsking(false);
                    onRetake();
                  }}
                  className="h-7 px-2.5 inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 border border-indigo-500 text-[12px] font-medium text-white cursor-default"
                >
                  <Mic className="w-3.5 h-3.5" /> Retake
                </button>
              </div>
            </div>
          )}
          {outcome && !undone && (changed > 0 || left > 0 || retakeOffer) && (
            <div className="-mx-1 border-t border-edge pt-1.5 flex flex-col">
              {changed > 0 && (
                <button type="button" onClick={() => openWindow('changed')} className={`${item} text-slate-200 hover:bg-slate-800`}>
                  <ListChecks className="w-3.5 h-3.5 text-slate-400" /> What changed ({changed})
                </button>
              )}
              {left > 0 && (
                <button type="button" onClick={() => openWindow('left')} className={`${item} text-amber-200 hover:bg-amber-500/10`}>
                  <CornerDownRight className="w-3.5 h-3.5" /> Left for you ({left})
                </button>
              )}
              {retakeOffer && onRetake && !retake && !asking && (
                <button type="button" onClick={() => setAsking(true)} className={`${item} text-indigo-200 hover:bg-indigo-500/10`}>
                  <Mic className="w-3.5 h-3.5" /> Retake {plural(retakeOffer.lines, 'line')}…
                </button>
              )}
              {changed > 0 && !running && (
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onUndo();
                  }}
                  disabled={!canUndo}
                  title={canUndo ? 'Take back everything Auto-fix did' : 'The dub was changed since: use Undo in the app'}
                  className={`${item} text-slate-200 hover:bg-slate-800 disabled:hover:bg-transparent`}
                >
                  <Undo2 className="w-3.5 h-3.5 text-slate-400" /> Undo Auto-fix
                </button>
              )}
            </div>
          )}
        </div>
      )}
      {windowTab && outcome && <WhatChangedWindow {...props} onDismiss={() => undefined} outcome={outcome} tab={windowTab} onClose={() => setWindowTab(null)} />}
    </div>
  );
};
