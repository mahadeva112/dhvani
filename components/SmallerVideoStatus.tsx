import React from 'react';
import { AlertCircle, Check, Cpu, HardDrive, Lock, X } from 'lucide-react';
import type { BatchJob } from '../types';
import { formatBytes, type SmallerProgress } from '../services/smallerVideo';
import { requestOpenLinked } from '../services/fileLinks';

/** A smaller copy's progress as the page tracks it: the server's report and when its encoding started. */
export type SmallerRun = SmallerProgress & { encodeStartedAt?: number };

/** An original kept without asking from this size up is said with a warning (Ask every time beside it). */
const KEPT_WARN_BYTES = 2 * 1024 ** 3;

const closeButton = (onClick: () => void, label: string) => (
  <button
    type="button"
    onClick={onClick}
    aria-label={label}
    className="ml-auto shrink-0 w-6 h-6 grid place-items-center rounded-md text-slate-500 hover:text-slate-200 hover:bg-slate-800 cursor-default"
  >
    <X className="w-3.5 h-3.5" />
  </button>
);

/** "about 2 min left", once enough of the copy is made to tell. */
const timeLeft = (run: SmallerRun) => {
  if (run.phase !== 'encode' || !run.encodeStartedAt || run.share < 0.03) return null;
  const elapsed = (Date.now() - run.encodeStartedAt) / 1000;
  const left = (elapsed * (1 - run.share)) / run.share;
  return left < 60 ? 'under a minute left' : `about ${Math.round(left / 60)} min left`;
};

/**
 * Mock 2's pieces of a smaller copy on Source & voice's file row: while it is
 * made, the line under the name says how far it is and a slim bar with Stop
 * sits before Replace; after, one line under the row says what came of it,
 * until closed.
 */
export const smallerVideoParts = ({
  job,
  run,
  onStop,
  onSeen,
  onAskAgain,
}: {
  job: BatchJob | null;
  run: SmallerRun | null;
  onStop?: () => void;
  onSeen?: () => void;
  onAskAgain?: () => void;
}): { meta?: React.ReactNode; extra?: React.ReactNode; below?: React.ReactNode } => {
  // A video kept as a link (Big files) that is not open yet: one click opens it from the link.
  if (job?.fileLink && !job.file) {
    return {
      below: (
        <p className="-mt-2 px-3 py-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-indigo-500/30 bg-indigo-500/[.07] text-[12.5px]" role="status">
          <HardDrive className="w-4 h-4 shrink-0 text-indigo-300" />
          <span className="min-w-0 text-slate-200">
            This project keeps a link to its video, not a copy: <span className="font-medium">{job.fileLink.name}</span>
          </span>
          <button
            type="button"
            onClick={() => requestOpenLinked(job.id)}
            className="px-2.5 py-1 rounded-lg bg-indigo-500/80 hover:bg-indigo-500 text-white text-[12px] font-semibold cursor-default"
          >
            Open video
          </button>
        </p>
      ),
    };
  }
  const copy = job?.smallerVideo;
  if (!job || !copy) return {};

  if (copy.state === 'running') {
    const pct = Math.round((run?.share ?? 0) * 100);
    const left = run ? timeLeft(run) : null;
    return {
      meta: (
        <>
          <span className="text-indigo-300">
            {run?.phase === 'upload' || !run ? `Reading the video for a ${copy.height}p copy…` : `${copy.height}p copy · ${pct}%`}
          </span>
          {left && ` · ${left}`}
        </>
      ),
      extra: (
        <div className="shrink-0 w-44 flex items-center gap-2" title={run?.encoder ? `${run.encoder} encoder · the sound is copied as it is` : 'The sound is copied as it is'}>
          <div className="flex-1 h-1.5 rounded-full bg-slate-800 overflow-hidden" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Smaller copy">
            <div className={`h-full rounded-full bg-indigo-500 transition-[width] duration-500 ${run?.phase === 'upload' ? 'w-1/4 animate-pulse' : ''}`} style={run?.phase === 'upload' ? undefined : { width: `${pct}%` }} />
          </div>
          {onStop && (
            <button
              type="button"
              onClick={onStop}
              aria-label="Stop making the smaller copy"
              title={copy.mode === 'adding' ? 'Stop: add the original instead' : 'Stop: the video stays as it is'}
              className="w-6 h-6 grid place-items-center rounded-md text-slate-400 hover:text-white hover:bg-slate-800 cursor-default"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      ),
      below: (
        <p className="-mt-2 px-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-slate-500" role="status">
          <span className="inline-flex items-center gap-1">
            <Lock className="w-3.5 h-3.5" />
            Sound copied as it is
          </span>
          <span className="inline-flex items-center gap-1">
            <HardDrive className="w-3.5 h-3.5" />
            {copy.mode === 'adding' ? 'Only the small copy will be saved in Dhvani' : 'The video stays as it is until the copy is ready'}
          </span>
          {/* Last, as they come in part-way */}
          {job.audioBuffer && (
            <span className="inline-flex items-center gap-1 text-emerald-300/90">
              <Check className="w-3.5 h-3.5" />
              Sound ready
            </span>
          )}
          {run?.encoder && (
            <span className="inline-flex items-center gap-1">
              <Cpu className="w-3.5 h-3.5" />
              {run.encoder === 'Processor' ? 'Made on the processor' : `${run.encoder} encoder`}
            </span>
          )}
        </p>
      ),
    };
  }

  const askAgain =
    copy.auto && onAskAgain ? (
      <button type="button" onClick={onAskAgain} className="text-slate-400 hover:text-slate-200 underline decoration-slate-600 underline-offset-2 cursor-default">
        Ask every time
      </button>
    ) : null;

  if (copy.state === 'done') {
    const meta =
      copy.toBytes && copy.fromBytes ? (
        <>
          {copy.height}p · <span className="text-emerald-300">{formatBytes(copy.toBytes)}</span> <span className="text-slate-500">(was {formatBytes(copy.fromBytes)})</span>
        </>
      ) : undefined;
    return {
      meta,
      below: copy.seen ? undefined : (
        <p className="-mt-2 px-3 py-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-emerald-500/30 bg-emerald-500/[.07] text-[12.5px]" role="status">
          <Check className="w-4 h-4 text-emerald-300" />
          <span className="text-emerald-100">Smaller copy {copy.mode === 'adding' ? 'added' : 'in place'}</span>
          {copy.toBytes && <span className="font-mono tabular-nums text-slate-400">{formatBytes(copy.fromBytes)} → {formatBytes(copy.toBytes)}</span>}
          {copy.toBytes && copy.fromBytes > copy.toBytes && <span className="text-slate-500">saved {formatBytes(copy.fromBytes - copy.toBytes)}</span>}
          {askAgain}
          {onSeen && closeButton(onSeen, 'Close')}
        </p>
      ),
    };
  }

  if (copy.seen) return {};
  const line = (text: React.ReactNode, tone: 'amber' | 'slate') => (
    <p
      className={`-mt-2 px-3 py-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border text-[12.5px] ${
        tone === 'amber' ? 'border-amber-500/30 bg-amber-500/[.06] text-amber-100' : 'border-edge bg-slate-900/60 text-slate-300'
      }`}
      role="status"
    >
      <AlertCircle className={`w-4 h-4 shrink-0 ${tone === 'amber' ? 'text-amber-300' : 'text-slate-400'}`} />
      <span className="min-w-0">{text}</span>
      {askAgain}
      {onSeen && closeButton(onSeen, 'Close')}
    </p>
  );

  if (copy.state === 'kept') {
    if (!copy.auto) return {};
    // A very big original saved and played whole is what freezes a slower computer: said with its size.
    const huge = copy.fromBytes >= KEPT_WARN_BYTES;
    return {
      below: line(
        huge
          ? `Big videos are added as they are, as you chose: all ${formatBytes(copy.fromBytes)} is saved and played, which can freeze a slower computer.`
          : 'Big videos are added as they are, as you chose.',
        huge ? 'amber' : 'slate'
      ),
    };
  }
  if (copy.state === 'stopped') return { below: line(copy.mode === 'adding' ? 'Stopped. The original video was added instead.' : 'Stopped. The video is as it was.', 'slate') };
  if (copy.state === 'failed') {
    return { below: line(<>{copy.mode === 'adding' ? 'The original video was added' : 'The video is as it was'}: {copy.message || 'the smaller copy could not be made.'}</>, 'amber') };
  }
  // Interrupted: Dhvani closed before the copy was ready.
  return {
    below: line(
      copy.mode === 'adding' && !job.file
        ? 'Dhvani closed before the smaller copy was ready, so this project has no video yet. Add the video again above; your work on it is kept.'
        : 'Dhvani closed before the smaller copy was ready. The video is as it was.',
      'amber'
    ),
  };
};
