import React, { useEffect, useState } from 'react';
import { AlertTriangle, ArrowRight, Columns2, RefreshCw, X } from 'lucide-react';
import type { ElevenTranslation } from '../types';

/** Date.now(), again every `ms` while `ms` is set. */
const useNow = (ms: number | null) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!ms) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(timer);
  }, [ms]);
  return now;
};

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, '0')}`;
const credits = (n: number) => n.toLocaleString('en-US');

/** The ElevenLabs mark used on its cards: two letters, no logo. */
export const ElevenMark: React.FC<{ className?: string }> = ({ className = 'w-8 h-8 text-[11px]' }) => (
  <span className={`rounded-lg bg-slate-100 text-slate-900 font-bold flex items-center justify-center shrink-0 ${className}`} aria-hidden="true">
    EL
  </span>
);

/**
 * Pro's "ElevenLabs' translation" card, between Translate and Paste. ElevenLabs
 * Dubbing translates the sound itself; only its lines are kept. Costs the
 * user's ElevenLabs credits, so each start first shows what it sends and costs.
 */
export const ElevenTranslationCard: React.FC<{
  run: ElevenTranslation | null;
  targetLanguage: string;
  /** Seconds of the source. */
  seconds: number;
  /** Credits it is thought to take. */
  estimate: number;
  /** True once the estimate comes from a measured run. */
  measured: boolean;
  /** Reads the credits left on the ElevenLabs account. */
  loadCredits: () => Promise<{ used: number; limit: number } | null>;
  disabled: boolean;
  /** False when Dhvani cannot translate (no engine, or the same language): no Compare. */
  canCompare: boolean;
  onStart: (use: ElevenTranslation['use']) => void;
  onCancel: () => void;
  onCompare: () => void;
  onDismiss: () => void;
}> = ({ run, targetLanguage, seconds, estimate, measured, loadCredits, disabled, canCompare, onStart, onCancel, onCompare, onDismiss }) => {
  const [asking, setAsking] = useState<ElevenTranslation['use'] | null>(null);
  const [stopping, setStopping] = useState(false);
  const [left, setLeft] = useState<number | null>(null);
  const working = run?.status === 'sending' || run?.status === 'dubbing';
  const now = useNow(working ? 1000 : null);

  useEffect(() => {
    let live = true;
    loadCredits()
      .then((c) => live && setLeft(c ? Math.max(0, c.limit - c.used) : null))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [loadCredits, run?.status]);

  const short = left !== null && left < estimate;
  const cost = (
    <span className="flex items-center gap-1.5 text-[11.5px] text-slate-300">
      <span className={`w-1.5 h-1.5 rounded-full ${short ? 'bg-rose-400' : 'bg-amber-400'}`} aria-hidden="true" />
      {measured ? 'About' : 'Up to about'} {credits(estimate)} credits for {clock(seconds)}
      {left !== null && <span className={short ? 'text-rose-300' : 'text-slate-500'}> · {credits(left)} left</span>}
    </span>
  );

  const elapsed = run ? Math.max(0, (now - run.startedAt) / 1000) : 0;
  const expected = run?.expectedSeconds || Math.max(90, seconds * 1.5);
  const share = Math.min(0.95, elapsed / expected);

  return (
    <section
      aria-label="ElevenLabs' translation"
      className={`rounded-xl border bg-slate-950/40 p-3.5 flex flex-col gap-3 ${working ? 'border-indigo-500 ring-4 ring-indigo-500/10' : 'border-edge'}`}
    >
      <div className="flex items-start gap-2.5">
        <ElevenMark />
        <span className="min-w-0 flex-1">
          <span className="block text-[13.5px] font-semibold text-slate-100">ElevenLabs' translation</span>
          <span className="block text-[12px] text-slate-400 mt-0.5 leading-snug">
            ElevenLabs Dubbing translates the sound; only its {targetLanguage} lines are kept.
          </span>
        </span>
      </div>

      {working ? (
        <div className="flex flex-col gap-2" role="status" aria-live="polite">
          <div className="flex items-center gap-2 text-[12.5px] text-slate-200">
            <RefreshCw className="w-4 h-4 animate-spin text-indigo-300" aria-hidden="true" />
            <span>{run?.status === 'sending' ? 'Sending the sound to ElevenLabs…' : 'ElevenLabs is dubbing…'}</span>
            <span className="ml-auto font-mono text-slate-400 tabular-nums">
              {clock(elapsed)} / ~{clock(expected)}
            </span>
          </div>
          <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
            <div className="h-full bg-indigo-500 transition-[width] duration-1000" style={{ width: `${Math.round(share * 100)}%` }} />
          </div>
          {run?.use === 'compare' && <p className="text-[11px] text-slate-500">Dhvani's translation runs at the same time. Compare opens when both are ready.</p>}
          {stopping ? (
            <div className="flex flex-col gap-2 p-2.5 rounded-lg bg-slate-900 border border-edge">
              <p className="text-[11.5px] text-slate-300 leading-snug">Stop and remove this dub from ElevenLabs? Credits it already took may not come back.</p>
              <div className="flex gap-2 justify-end">
                <button type="button" onClick={() => setStopping(false)} className="h-8 px-3 rounded-lg border border-edge hover:bg-slate-800 text-[12px] text-slate-200 cursor-default">
                  Keep going
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setStopping(false);
                    onCancel();
                  }}
                  className="h-8 px-3 rounded-lg bg-rose-600 hover:bg-rose-500 text-[12px] font-semibold text-white cursor-default"
                >
                  Stop it
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setStopping(true)}
              className="h-9 flex items-center justify-center gap-2 rounded-xl border border-slate-700 hover:bg-slate-800 text-slate-200 text-[13px] font-medium cursor-default"
            >
              <X className="w-4 h-4" /> Cancel
            </button>
          )}
        </div>
      ) : run?.status === 'done' && run.use === 'compare' ? (
        <button
          type="button"
          onClick={onCompare}
          className="h-10 flex items-center justify-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold cursor-default"
        >
          <Columns2 className="w-4 h-4" /> Compare the two translations
        </button>
      ) : asking ? (
        <div className="flex flex-col gap-2.5 p-3 rounded-lg bg-slate-900 border border-amber-500/40">
          <p className="text-[12px] text-slate-200 leading-snug">
            Send {clock(seconds)} of sound to ElevenLabs Dubbing{asking === 'compare' ? ', and translate with Dhvani at the same time' : ''}?
          </p>
          <ul className="text-[11.5px] text-slate-400 leading-snug list-disc pl-4 flex flex-col gap-0.5">
            <li>
              {measured ? 'About' : 'Up to about'} {credits(estimate)} ElevenLabs credits{left !== null ? `; ${credits(left)} left` : ''}.
            </li>
            <li>It makes a whole dub and charges for it, 2–5 minutes. Only its lines are used.</li>
            <li>The dub also shows in your ElevenLabs Dubbing list.</li>
          </ul>
          {short && (
            <p className="flex items-start gap-1.5 text-[11.5px] text-rose-300">
              <AlertTriangle className="w-3.5 h-3.5 mt-px shrink-0" aria-hidden="true" /> That may be more credits than are left.
            </p>
          )}
          <div className="flex gap-2 justify-end">
            <button type="button" onClick={() => setAsking(null)} className="h-8 px-3 rounded-lg border border-edge hover:bg-slate-800 text-[12px] text-slate-200 cursor-default">
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                const use = asking;
                setAsking(null);
                onStart(use);
              }}
              className="h-8 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-[12px] font-semibold text-white flex items-center gap-1.5 cursor-default"
            >
              Send to ElevenLabs <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex flex-col gap-0.5">
            {cost}
            <span className="text-[11px] text-slate-500 pl-3">It makes a whole dub and charges for it. 2–5 minutes.</span>
          </div>
          {run?.status === 'failed' && (
            <p className="flex items-start gap-2 p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/25 text-[12px] text-rose-200 leading-snug">
              <AlertTriangle className="w-4 h-4 mt-px text-rose-300 shrink-0" aria-hidden="true" />
              <span className="flex-1">{run.error || 'ElevenLabs could not make this translation.'}</span>
              <button type="button" onClick={onDismiss} aria-label="Dismiss" className="text-rose-300 hover:text-rose-100 cursor-default">
                <X className="w-3.5 h-3.5" />
              </button>
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setAsking('apply')}
              disabled={disabled}
              className="flex-[1_1_9rem] h-10 px-3 whitespace-nowrap rounded-xl border border-slate-600 bg-slate-900 hover:bg-slate-800 text-[13px] font-semibold text-slate-100 disabled:opacity-40 cursor-default"
            >
              Use ElevenLabs' lines
            </button>
            {canCompare && (
              <button
                type="button"
                onClick={() => setAsking('compare')}
                disabled={disabled}
                title="Translates with Dhvani too, then shows both side by side to pick line by line"
                className="flex-[1_1_9rem] h-10 px-3 whitespace-nowrap rounded-xl border border-slate-600 bg-slate-900 hover:bg-slate-800 text-[13px] font-semibold text-slate-100 flex items-center justify-center gap-1.5 disabled:opacity-40 cursor-default"
              >
                <Columns2 className="w-4 h-4 text-slate-400" aria-hidden="true" /> Compare with Dhvani's
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
};
