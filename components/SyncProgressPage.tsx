import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, X } from 'lucide-react';
import { SYNC_STEPS, type SyncProgress, type SyncReport } from '../services/syncService';
import type { DubProgress } from '../services/elevenLabsService';
import { syncFraction } from './SyncPanel';

/**
 * The Dub step while Dub & sync runs: what Sync is doing, how far it is, and
 * Cancel, with no settings. Sync reports its step and counts (how many lines
 * it has voiced, not which); the times, each step's length and the activity
 * are measured here, from when those change. Once a sync it watched ends, the
 * page shows the result until Open the dub.
 */

type Phase = (typeof SYNC_STEPS)[number]['phase'];

/** What each step is for, under its name. */
const STEP_WHY: Record<Phase, string> = {
  units: 'Where each line starts and stops in the original.',
  voicing: 'The voice reads each line for its own slot.',
  fitting: 'Each take against the time its line has.',
  placing: "Chunks go on the original's words; pauses close up.",
  rendering: 'One file, with loudness, breaths and fades as set.',
  checking: 'Lists the lines worth a listen.',
  suggesting: 'Shorter or fuller wordings for lines that are off.',
};

export interface SyncRunEntry {
  at: number;
  text: string;
  /** Seconds the thing took, shown at the right. */
  took?: number;
  strong?: boolean;
  /** An entry of a kind that counts up (word checks, suggestions) is updated in place, not added again. */
  kind?: string;
}

export interface SyncRun {
  startedAt: number;
  endedAt: number | null;
  log: SyncRunEntry[];
  /** Per step (1-based): when it last started, and the seconds it has run before that. */
  steps: Record<number, { start: number | null; took: number }>;
  /** When the first line was voiced and how many were by then, for the estimate of what is left. */
  voicingFrom: { at: number; voiced: number } | null;
  /** The last progress Sync reported, for the counts once it has ended (App clears its own). */
  last: SyncProgress | null;
}

const MAX_LOG = 80;
const stepLabel = (step: number) => SYNC_STEPS[step - 1]?.label ?? 'Working';

const push = (log: SyncRunEntry[], entry: SyncRunEntry) => {
  const last = log[log.length - 1];
  const next = entry.kind && last?.kind === entry.kind ? [...log.slice(0, -1), entry] : [...log, entry];
  return next.length > MAX_LOG ? next.slice(next.length - MAX_LOG) : next;
};

/**
 * Follows one sync as it runs: when it started, each step's length, and what
 * happened, from the progress Sync reports. Kept by the step (not the page),
 * so leaving the Dub step and coming back keeps it.
 */
export const useSyncRun = (
  isSyncing: boolean,
  progress: SyncProgress | null,
  waitingFor: string | null,
  /** What voice expression Natural did before the lines were voiced: heard ahead of Dub, or how many parts it is hearing now. */
  expressionNote: string | null = null
): SyncRun | null => {
  const [run, setRun] = useState<SyncRun | null>(null);
  const last = useRef<SyncProgress | null>(null);

  useEffect(() => {
    const now = Date.now();
    if (isSyncing) {
      setRun((r) => (r && r.endedAt === null ? r : { startedAt: now, endedAt: null, log: [{ at: now, text: 'Dub & sync started', strong: true }], steps: {}, voicingFrom: null, last: null }));
    } else {
      setRun((r) => {
        if (!r || r.endedAt !== null) return r;
        const steps = { ...r.steps };
        for (const key of Object.keys(steps)) {
          const s = steps[Number(key)];
          if (s.start !== null) steps[Number(key)] = { start: null, took: s.took + (now - s.start) / 1000 };
        }
        return { ...r, endedAt: now, steps };
      });
    }
    last.current = null;
  }, [isSyncing]);

  useEffect(() => {
    if (!isSyncing || !waitingFor) return;
    setRun((r) => (r ? { ...r, log: push(r.log, { at: Date.now(), text: `Waiting for “${waitingFor}” to finish dubbing`, kind: 'waiting' }) } : r));
  }, [isSyncing, waitingFor]);

  useEffect(() => {
    if (!isSyncing || !expressionNote) return;
    setRun((r) => (r ? { ...r, log: push(r.log, { at: Date.now(), text: expressionNote, kind: 'expression' }) } : r));
  }, [isSyncing, expressionNote]);

  useEffect(() => {
    if (!isSyncing || !progress || progress.step < 1) return;
    const prev = last.current;
    last.current = progress;
    setRun((r) => {
      if (!r) return r;
      const now = Date.now();
      let { log, voicingFrom } = r;
      const steps = { ...r.steps };
      if (!prev || prev.step !== progress.step) {
        if (prev) {
          const was = steps[prev.step];
          const took = was?.start ? (was.took ?? 0) + (now - was.start) / 1000 : was?.took ?? 0;
          steps[prev.step] = { start: null, took };
          if (prev.step === 1 && progress.unitCount > 0) log = push(log, { at: now, text: `Read the source timings: ${progress.unitCount} lines`, took });
          else if (prev.step === 2)
            log = push(log, {
              at: now,
              text: prev.unitsToVoice > 0 ? `Voiced ${Math.min(prev.unitsVoiced, prev.unitsToVoice)} of ${prev.unitsToVoice} lines` : 'Every line kept its take',
              took,
              strong: true,
              // In place of the last "n of m lines voiced", which says the same.
              kind: 'voiced',
            });
          else log = push(log, { at: now, text: `${stepLabel(prev.step)}: done`, took });
        }
        steps[progress.step] = { start: now, took: steps[progress.step]?.took ?? 0 };
        if (progress.step === 2 && prev && prev.step > 2) log = push(log, { at: now, text: `Voicing ${progress.unitsToVoice - prev.unitsToVoice} long lines again for a take that fits` });
      }
      if (progress.step === 2 && progress.unitCount > 0 && (!prev || prev.step !== 2) && progress.unitsToVoice < progress.unitCount) {
        const kept = progress.unitCount - progress.unitsToVoice;
        log = push(log, { at: now, text: `${kept} ${kept === 1 ? 'line keeps its take' : 'lines keep their takes'}: nothing in ${kept === 1 ? 'it' : 'them'} changed` });
      }
      if (progress.step === 2 && prev && progress.unitsVoiced > prev.unitsVoiced) {
        log = push(log, { at: now, text: `${Math.min(progress.unitsVoiced, progress.unitsToVoice)} of ${progress.unitsToVoice} lines voiced`, kind: 'voiced' });
        if (!voicingFrom) voicingFrom = { at: now, voiced: progress.unitsVoiced };
      }
      if (progress.wordChecksTotal && progress.wordChecksDone !== prev?.wordChecksDone)
        log = push(log, { at: now, text: `Word timing checked on ${progress.wordChecksDone ?? 0} of ${progress.wordChecksTotal} lines`, kind: 'words' });
      if (progress.suggestionsTotal > 0 && progress.suggestionsDone !== prev?.suggestionsDone)
        log = push(log, { at: now, text: `${progress.suggestionsDone} of ${progress.suggestionsTotal} wordings suggested`, kind: 'suggest' });
      return { ...r, log, steps, voicingFrom, last: progress };
    });
  }, [isSyncing, progress]);

  return run;
};

/**
 * Whether the Dub step shows this page: while a sync runs, and once one it
 * watched has ended with a new report, until Open the dub. Decided while
 * rendering, not after, so the moment the sync ends the page turns into
 * Dubbed with nothing in between (deciding it in an effect drew the whole dub
 * page for a moment, then this page again, fading in a second time). A
 * cancelled or failed sync leaves the report as it was and goes straight back.
 */
export const useSyncPageView = (
  isSyncing: boolean,
  jobId: string | null,
  report: SyncReport | null,
  onDubStep: boolean
): { show: boolean; done: SyncReport | null; open: () => void } => {
  /** The project being dubbed, the report it had when the sync started, and whether that sync has ended. */
  const [watch, setWatch] = useState<{ jobId: string; before: SyncReport | null; ended: boolean } | null>(null);
  const finished = Boolean(!isSyncing && watch && watch.jobId === jobId && onDubStep && report && report !== watch.before);
  if (isSyncing) {
    // A sync started while the last one's result shows is a new one to watch.
    if (jobId && (watch?.jobId !== jobId || watch.ended)) setWatch({ jobId, before: report, ended: false });
  } else if (watch && !finished) setWatch(null);
  else if (watch && !watch.ended) setWatch({ ...watch, ended: true });
  return { show: isSyncing || finished, done: finished ? report : null, open: () => setWatch(null) };
};

const clock = (seconds: number) => {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const timeOfDay = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

export interface SyncProgressPageProps {
  run: SyncRun | null;
  progress: SyncProgress | null;
  /** A continuous read: how far the one take is. */
  reading?: DubProgress | null;
  waitingFor?: string | null;
  isCancelling?: boolean;
  onCancel: () => void;
  /** The sync this page watched has ended: its report, shown until Open the dub. */
  done?: SyncReport | null;
  onOpen: () => void;
  characters: number;
  /** "00_Tanmay Bhat Podcast · Eleven v4 · line by line". */
  about: string;
  /** Suggestions are asked for, so the last step runs. */
  suggesting?: boolean;
  /** What Sync's own Fit to this video changed before it started (AutoFitPanel). */
  fitNote?: React.ReactNode;
}

export const SyncProgressPage: React.FC<SyncProgressPageProps> = ({
  run,
  progress,
  reading = null,
  waitingFor = null,
  isCancelling = false,
  onCancel,
  done = null,
  onOpen,
  characters,
  about,
  suggesting = false,
  fitNote = null,
}) => {
  // Once it has ended, the counts are the last ones Sync reported.
  if (!progress && done) progress = run?.last ?? null;
  // The clocks tick while it runs.
  const [, tick] = useState(0);
  useEffect(() => {
    if (done) return;
    const timer = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => window.clearInterval(timer);
  }, [done]);
  const now = Date.now();

  const steps = SYNC_STEPS.filter((s) => s.phase !== 'suggesting' || suggesting || (progress?.step ?? 0) === 7 || (done?.summary.suggestionsAsked ?? 0) > 0);
  const step = done ? SYNC_STEPS.length + 1 : progress?.step ?? 0;
  const waiting = Boolean(waitingFor) && !done;
  const unitCount = progress?.unitCount ?? 0;
  const toVoice = progress?.unitsToVoice ?? 0;
  const voiced = Math.min(progress?.unitsVoiced ?? 0, toVoice);
  const kept = step >= 2 && unitCount > 0 ? Math.max(0, unitCount - toVoice) : 0;
  const continuous = Boolean(reading && reading.phase !== 'done' && reading.totalChars > 0);
  const readShare = continuous ? Math.min(1, reading!.charsDone / reading!.totalChars) : 0;
  /*
   * A continuous read runs in the app before Sync itself starts, so Sync has
   * no progress yet: the read is what moves the bar. It is most of the time
   * (about 25 s of 32 on a 31-line dub), so it takes the bar to 70%; Sync's
   * own steps fill the rest.
   */
  const readingFirst = !progress && !done && Boolean(reading && reading.phase !== 'done');
  const READ_SHARE_OF_BAR = 0.7;
  // Whether this run read in one take first, so Sync's own steps go on from where the read left the bar.
  const readThisRun = useRef<{ startedAt: number | null; read: boolean }>({ startedAt: null, read: false });
  if (readThisRun.current.startedAt !== (run?.startedAt ?? null)) readThisRun.current = { startedAt: run?.startedAt ?? null, read: false };
  if (readingFirst && continuous) readThisRun.current.read = true;
  const fraction = readingFirst
    ? 0.02 + readShare * (READ_SHARE_OF_BAR - 0.02)
    : readThisRun.current.read && !done
      ? READ_SHARE_OF_BAR + syncFraction(progress) * (1 - READ_SHARE_OF_BAR)
      : syncFraction(progress);
  // Never backwards within one run: Sync starts at its first step once the read is in.
  const highest = useRef<{ startedAt: number | null; pct: number }>({ startedAt: null, pct: 0 });
  const runStart = run?.startedAt ?? null;
  if (highest.current.startedAt !== runStart) highest.current = { startedAt: runStart, pct: 0 };
  const rawPct = done ? 100 : waiting ? null : Math.round(Math.min(0.98, fraction) * 100);
  if (rawPct !== null) highest.current.pct = Math.max(highest.current.pct, rawPct);
  const pct = rawPct === null ? null : highest.current.pct;

  const tookOf = (n: number) => {
    const s = run?.steps[n];
    if (!s) return null;
    // A step still open when the page turns to Dubbed (its end is noted just after) runs to now.
    return s.took + (s.start !== null ? (now - s.start) / 1000 : 0);
  };
  const detailOf = (n: number, phase: Phase): string => {
    const state = n < step ? 'done' : n === step ? 'now' : 'next';
    if (state === 'next') return 'Next';
    if (!progress && !done) return 'Working…';
    switch (phase) {
      case 'units':
        return unitCount > 0 ? `${unitCount} lines` : state === 'done' ? 'Done' : 'Working…';
      case 'voicing':
        if (state === 'now') return continuous ? `Reading in one take · ${Math.round(readShare * 100)}%` : toVoice > 0 ? `${voiced} of ${toVoice} lines` : 'Working…';
        return toVoice === 0 && unitCount > 0 ? 'Every line kept its take' : `${toVoice || unitCount} voiced${kept ? `, ${kept} kept` : ''}`;
      case 'placing':
        if (state === 'now') return progress?.wordChecksTotal ? `Word timing ${progress.wordChecksDone ?? 0} of ${progress.wordChecksTotal}` : 'Working…';
        return 'On the original';
      case 'suggesting':
        if (state === 'now') return progress && progress.suggestionsTotal > 0 ? `${progress.suggestionsDone} of ${progress.suggestionsTotal}` : 'Working…';
        return done ? `${done.summary.suggested} suggested` : 'Done';
      case 'fitting':
        return state === 'now' ? 'Working…' : done ? `${done.summary.lines - done.summary.exceeded} fit, ${done.summary.exceeded} run long` : 'Done';
      case 'checking':
        return state === 'now' ? 'Working…' : done ? `${done.summary.exceeded + done.summary.short} worth a listen` : 'Done';
      default:
        return state === 'now' ? 'Working…' : 'Done';
    }
  };

  // What is left of the voicing, at the rate the lines have come in so far; nothing is guessed for the other steps.
  const vf = run?.voicingFrom;
  const leftToVoice =
    !done && step === 2 && vf && voiced > vf.voiced && toVoice > voiced ? ((now - vf.at) / 1000 / (voiced - vf.voiced)) * (toVoice - voiced) : null;
  const elapsed = run ? ((done && run.endedAt ? run.endedAt : now) - run.startedAt) / 1000 : 0;

  /** Short words for each step, for the one status line. */
  const SHORT: Record<Phase, string> = {
    units: 'Reading timings',
    voicing: 'Voicing',
    fitting: 'Fitting',
    placing: 'Placing',
    rendering: 'Rendering',
    checking: 'Checking',
    suggesting: 'Suggesting',
  };
  const phaseNow = SYNC_STEPS[step - 1]?.phase as Phase | undefined;
  const nowLine = waiting
    ? `Starts when “${waitingFor}” finishes`
    : done
      ? null
      : readingFirst
        ? reading!.phase === 'listening'
          ? `Hearing the original${reading!.passageCount ? ` ${reading!.passagesDone} of ${reading!.passageCount}` : ''}`
          : continuous
            ? `${SHORT.voicing} · one take`
            : 'Starting…'
      : !progress || !phaseNow
        ? 'Starting…'
        : step === 2 && continuous
          ? `${SHORT.voicing} · one take`
          : step === 2 && toVoice > 0
            ? `${SHORT.voicing} ${voiced} of ${toVoice}`
            : SHORT[phaseNow];
  const stepNo = phaseNow ? steps.findIndex((s) => s.phase === phaseNow) + 1 : 0;
  const [showDetails, setShowDetails] = useState(false);

  const log = [...(run?.log ?? [])];
  if (done && run) log.push({ at: run.endedAt ?? now, text: `Done: ${done.summary.inSync} of ${done.summary.lines} lines in sync`, took: elapsed, strong: true });

  const offCount = done ? done.summary.exceeded + done.summary.short : 0;

  return (
    <div className="flex-1 w-full flex justify-center px-4 py-10 animate-in fade-in duration-200">
      <div className="w-full max-w-[520px] flex flex-col gap-4" aria-live="polite">
        <div className="flex items-end justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-[17px] font-semibold text-slate-50">
              {waiting ? 'Waiting in line' : done ? 'Dubbed' : isCancelling ? 'Cancelling' : 'Dubbing'}
            </h1>
            <p className="mt-0.5 text-[12.5px] text-slate-400 truncate">
              {done
                ? `${done.summary.inSync} of ${done.summary.lines} lines in sync${done.summary.exceeded ? ` · ${done.summary.exceeded} long` : ''}${done.summary.short ? ` · ${done.summary.short} early` : ''}`
                : nowLine}
            </p>
          </div>
          <span className="text-[26px] leading-none font-semibold text-slate-100 tabular-nums">{pct === null ? '' : `${pct}%`}</span>
        </div>

        {/* One bar */}
        <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden" aria-hidden>
          {pct === null ? (
            <div className="h-full w-1/3 bg-gradient-to-r from-indigo-500 to-cyan-400 animate-[dubsweep_1.4s_ease-in-out_infinite]" />
          ) : (
            <div
              className={`h-full rounded-full transition-[width] duration-500 ${done ? 'bg-emerald-400' : 'bg-gradient-to-r from-indigo-500 to-cyan-400'}`}
              style={{ width: `${Math.max(2, pct)}%` }}
            />
          )}
        </div>

        <p className="flex flex-wrap gap-x-3 gap-y-1 text-[11.5px] text-slate-500 tabular-nums">
          {!done && stepNo > 0 && (
            <span>
              Step {stepNo} of {steps.length}
            </span>
          )}
          {run && <span>{clock(elapsed)}</span>}
          {leftToVoice !== null && <span>~{clock(leftToVoice)} left</span>}
        </p>

        <div className="flex items-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => setShowDetails((v) => !v)}
            aria-expanded={showDetails}
            className="h-8 px-2 -ml-2 rounded-lg text-[12px] text-slate-500 hover:text-slate-300 hover:bg-white/[0.04] cursor-default"
          >
            {showDetails ? 'Hide details' : 'Details'}
          </button>
          <span className="flex-1" />
          {done ? (
            <button
              type="button"
              onClick={onOpen}
              autoFocus
              title={offCount > 0 ? 'The lines worth a listen are marked on the dub lane.' : undefined}
              className="h-9 px-4 inline-flex items-center gap-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[13px] font-semibold cursor-default"
            >
              Open the dub <ArrowRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onCancel}
              disabled={isCancelling}
              title="Keeps running if you leave this page; the header shows it."
              className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-lg border border-slate-700 text-[12.5px] font-medium text-slate-300 hover:bg-slate-800 disabled:opacity-50 cursor-default"
            >
              <X className="w-3.5 h-3.5" /> {waiting ? 'Take out of line' : isCancelling ? 'Cancelling…' : 'Cancel'}
            </button>
          )}
        </div>

        {/* Under the buttons: it comes and changes while they are there */}
        {fitNote}

        {showDetails && (
          <div className="rounded-xl border border-edge bg-slate-900/60 px-3.5 py-3 flex flex-col gap-3 text-[12px]">
            <ol className="flex flex-col gap-1" aria-label="Steps">
              {steps.map((s) => {
                const n = SYNC_STEPS.indexOf(s) + 1;
                const state = waiting ? 'next' : n < step ? 'done' : n === step ? 'now' : 'next';
                const took = tookOf(n);
                return (
                  <li key={s.phase} className={`flex items-center gap-2 ${state === 'next' ? 'text-slate-600' : state === 'now' ? 'text-slate-100' : 'text-slate-400'}`}>
                    {state === 'done' ? (
                      <Check className="w-3 h-3 text-emerald-400 shrink-0" />
                    ) : (
                      <span className={`w-1.5 h-1.5 mx-[3px] rounded-full shrink-0 ${state === 'now' ? 'bg-cyan-400' : 'bg-slate-700'}`} />
                    )}
                    <span className="flex-1 truncate" title={STEP_WHY[s.phase]}>
                      {s.label}
                      {state !== 'next' && <span className="text-slate-500"> · {detailOf(n, s.phase)}</span>}
                    </span>
                    {took !== null && state !== 'next' && <span className="font-mono tabular-nums text-slate-500">{clock(took)}</span>}
                  </li>
                );
              })}
            </ol>
            {log.length > 0 && (
              <ol className="max-h-40 overflow-y-auto custom-scrollbar border-t border-edge pt-2 flex flex-col gap-0.5" aria-label="Activity">
                {log
                  .slice()
                  .reverse()
                  .map((e, i) => (
                    <li key={`${e.at}-${i}`} className={`grid grid-cols-[3.6rem_minmax(0,1fr)] gap-2 ${e.strong ? 'text-slate-300' : 'text-slate-500'}`}>
                      <span className="font-mono tabular-nums text-slate-600">{timeOfDay(e.at).slice(0, 5)}</span>
                      <span className="truncate" title={e.text}>
                        {e.text}
                      </span>
                    </li>
                  ))}
              </ol>
            )}
            <p className="text-[11px] text-slate-600">
              {about} · {characters.toLocaleString()} characters
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
