import React, { useEffect, useRef, useState } from 'react';
import { Check, Loader2, TriangleAlert } from 'lucide-react';

/**
 * Nothing that shows, goes or changes by itself moves what is beside it
 * (user rule, 2026-12-31, docs/no-shift-mock.html). A label with several
 * states has them all in one place, one over the other, so it is as wide as
 * its widest from the start; only the one `at` is seen and read out.
 */
export const StableLabel: React.FC<{ at: number; className?: string; align?: 'start' | 'center' | 'end'; children: React.ReactNode[] }> = ({ at, className = '', align = 'center', children }) => (
  <span className={`inline-grid ${className}`}>
    {children.map((label, i) => (
      <span
        key={i}
        aria-hidden={i === at ? undefined : true}
        className={`[grid-area:1/1] inline-flex items-center gap-[inherit] whitespace-nowrap ${align === 'start' ? 'justify-start' : align === 'end' ? 'justify-end' : 'justify-center'} ${i === at ? '' : 'invisible [&_.animate-spin]:animate-none'}`}
      >
        {label}
      </span>
    ))}
  </span>
);

export type SaveState = 'saved' | 'saving' | 'error';

/** A save shorter than this is not told: most are, and the words would blink at every edit. */
export const SAVING_TOLD_AFTER_MS = 1000;

/** The save state as it is shown: "Saving" only once it takes a while, a fault at once and until it is over. */
export const useToldSave = (state: SaveState): SaveState => {
  const [told, setTold] = useState(state);
  const last = useRef(told);
  last.current = told;
  useEffect(() => {
    // After a fault, trying again shows at once.
    if (state !== 'saving' || last.current !== 'saved') return setTold(state);
    const timer = window.setTimeout(() => setTold('saving'), SAVING_TOLD_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [state]);
  return state === 'error' ? 'error' : told;
};

/** Whether the dub is saved, in the status bar's right corner, always as wide. */
export const SaveSlot: React.FC<{ told: SaveState; message?: string; onRetry?: () => void }> = ({ told, message, onRetry }) => (
  <span aria-live="polite" data-save={told} className="shrink-0 inline-flex" title={told === 'saving' ? 'You hear your edits already; the dub’s file is being made' : told === 'saved' ? 'The dub’s file is up to date with your edits' : undefined}>
    <StableLabel at={told === 'saved' ? 0 : told === 'saving' ? 1 : 2} align="end" className="gap-1">
      {[
        <span key="saved" className="flex items-center gap-1 text-emerald-300/90"><Check className="w-3 h-3" /> Saved</span>,
        <span key="saving" className="flex items-center gap-1 text-slate-300"><Loader2 className="w-3 h-3 animate-spin" /> Saving…</span>,
        <button key="error" type="button" onClick={onRetry} tabIndex={told === 'error' ? undefined : -1} title={`${message || 'The dub could not be saved.'} Click to try again.`} className="flex items-center gap-1 font-medium text-white cursor-default"><TriangleAlert className="w-3 h-3" /> Not saved</button>,
      ]}
    </StableLabel>
  </span>
);

/** Why the dub is not saved, and the way out: it stays until it is saved. */
export const SaveFault: React.FC<{ message?: string; onRetry?: () => void }> = ({ message, onRetry }) => (
  <span role="alert" className="min-w-0 flex items-center gap-2 text-rose-50">
    <span className="min-w-0 truncate" title={message}>{message || 'The dub could not be saved.'}</span>
    {onRetry && (
      <button type="button" onClick={onRetry} className="shrink-0 h-[20px] px-2 rounded-[3px] bg-white/15 hover:bg-white/25 text-white font-medium whitespace-nowrap cursor-default">
        Try again
      </button>
    )}
  </span>
);
