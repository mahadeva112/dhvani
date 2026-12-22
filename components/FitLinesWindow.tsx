import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, Gauge, Loader2, Pencil, Play, RefreshCw, Timer, X } from 'lucide-react';
import { CenteredPanel } from './CenteredPanel';
import { diffWords } from '../services/wordDiff';
import { speedOfWording, type FitFix, type FitItem } from '../services/fitLines';
import type { SyncPreviewUnit } from '../services/syncService';

/**
 * Fit lines before the dub (2026-12-22): Dub & sync opens it only when some
 * lines would run past their place, before anything is voiced. The user's rule:
 * everything right first, and the meaning not changed at all. So a line's own
 * words are read a little faster where that is enough; only past that is a
 * shorter wording asked for, and only one that passed two meaning checks is
 * shown. Where there is none the words stay, and the row says how far it still
 * runs over. Nothing goes into the script until
 * the user presses the button, and any row can be left as it is.
 */

type Answer = { text: string | null; backTranslation?: string; reason?: 'deep' | 'none' | 'length' | 'meaning' };

type Row =
  | { state: 'asking' }
  | { state: 'failed'; message: string }
  /** What brings the line in: its own words faster, or a wording and the speed it needs. */
  | { state: 'fix'; text?: string; backTranslation?: string; rate: number; over: number };

/** Lines asked for side by side: the text model answers slowly, and more at once only queue behind each other. */
const AT_ONCE = 3;

const ownWords = (item: FitItem): Row => ({ state: 'fix', rate: item.rate, over: item.over });
const startRow = (item: FitItem): Row => (item.kind === 'wording' ? { state: 'asking' } : ownWords(item));

/** The row a line's answer gives: the wording when it fits, else its own words, a little faster. */
const rowOf = (item: FitItem, answer: Answer, allowed: number): Row => {
  const speed = answer.text ? speedOfWording(item.unit, answer.text, allowed) : null;
  return answer.text && speed ? { state: 'fix', text: answer.text, backTranslation: answer.backTranslation, ...speed } : ownWords(item);
};

const speedLabel = (rate: number) => `${rate.toFixed(2)}×`;

export const FitLinesWindow: React.FC<{
  /** The lines to fit, or null when closed. */
  items: FitItem[] | null;
  totalLines: number;
  /** Seconds a line may run past its place and still count as fitting. */
  allowed: number;
  onAsk: (item: FitItem, signal: AbortSignal) => Promise<Answer>;
  /** A line's cues as the script numbers them. */
  numberOf: (unit: SyncPreviewUnit) => string | undefined;
  onClose: () => void;
  /** Closes the window and opens the line in Review. */
  onOpenLine: (unit: SyncPreviewUnit) => void;
  /** Puts the fixes in the script, then starts the dub. */
  onDub: (fixes: FitFix[]) => void;
}> = ({ items, totalLines, allowed, onAsk, numberOf, onClose, onOpenLine, onDub }) => {
  const [rows, setRows] = useState<Record<string, Row>>({});
  /** Rows the user left as they are. */
  const [left, setLeft] = useState<Set<string>>(new Set());
  const run = useRef<AbortController | null>(null);
  // The lines stay on screen while the window plays its closing animation.
  const [held, setHeld] = useState<{ items: FitItem[]; total: number }>({ items: [], total: 0 });

  const ask = async (item: FitItem, signal: AbortSignal) => {
    const put = (row: Row) => !signal.aborted && setRows((r) => ({ ...r, [item.unit.key]: row }));
    put({ state: 'asking' });
    try {
      put(rowOf(item, await onAsk(item, signal), allowed));
    } catch (err) {
      put({ state: 'failed', message: err instanceof Error && err.message ? err.message : 'The text model did not answer.' });
    }
  };

  useEffect(() => {
    if (!items) return;
    const controller = new AbortController();
    run.current = controller;
    setHeld({ items, total: totalLines });
    setLeft(new Set());
    setRows(Object.fromEntries(items.map((item) => [item.unit.key, startRow(item)])));
    const waiting = items.filter((item) => item.kind === 'wording');
    const next = async (): Promise<void> => {
      const item = waiting.shift();
      if (!item || controller.signal.aborted) return;
      await ask(item, controller.signal);
      return next();
    };
    for (let i = 0; i < AT_ONCE; i++) void next();
    return () => controller.abort();
    // A new list is a new check; onAsk is the same question whatever render it came from.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);

  const list = items ?? held.items;
  const total = items ? totalLines : held.total;
  const rowFor = (item: FitItem) => rows[item.unit.key] ?? startRow(item);
  const asking = list.filter((item) => rowFor(item).state === 'asking' && !left.has(item.unit.key)).length;
  const fixes: FitFix[] = list.flatMap((item) => {
    const row = rowFor(item);
    return row.state === 'fix' && !left.has(item.unit.key) ? [{ unit: item.unit, text: row.text, rate: row.rate }] : [];
  });
  /** Lines that would still run past their place: left as they are, failed, or their own words with too little time. */
  const stays = list.filter((item) => {
    const row = rowFor(item);
    if (left.has(item.unit.key)) return true;
    return row.state === 'failed' || (row.state === 'fix' && row.over > allowed + 1e-6);
  }).length;
  const toggle = (key: string) =>
    setLeft((was) => {
      const now = new Set(was);
      if (!now.delete(key)) now.add(key);
      return now;
    });

  const small = 'h-7 px-2.5 inline-flex items-center gap-1.5 rounded-lg border border-slate-700 text-[12px] font-medium text-slate-300 hover:text-white hover:bg-slate-800 cursor-default whitespace-nowrap';

  return (
    <CenteredPanel open={items !== null} onClose={onClose} label="Fit lines before the dub" className="max-w-[860px] h-[min(760px,100%)] !overflow-hidden">
      <header className="flex items-center gap-3 px-5 pt-4 pb-3 border-b border-edge shrink-0">
        <span className="w-9 h-9 rounded-[10px] flex items-center justify-center shrink-0 bg-indigo-500/15 text-indigo-300">
          <Timer className="w-[18px] h-[18px]" />
        </span>
        <span className="min-w-0 flex-1">
          <h2 className="text-[15px] font-semibold text-slate-100">Fit lines before the dub</h2>
          <p className="text-[12px] text-slate-400">
            {list.length} of {total} line{total === 1 ? '' : 's'} would run past their place. Nothing is voiced or changed yet.
          </p>
        </span>
        <button type="button" onClick={onClose} aria-label="Close" className="w-8 h-8 rounded-full text-slate-400 hover:text-slate-100 hover:bg-slate-800 flex items-center justify-center cursor-default">
          <X className="w-4 h-4" />
        </button>
      </header>

      <ul className="flex-1 min-h-0 overflow-y-auto overscroll-contain divide-y divide-edge">
        {list.map((item) => {
          const { unit } = item;
          const row = rowFor(item);
          const off = left.has(unit.key);
          return (
            <li key={unit.key} data-fit-line={unit.key} className="px-5 py-3.5 flex gap-4">
              <span className="w-12 shrink-0 text-[12px] tabular-nums text-slate-500 pt-0.5">
                <span className="block text-slate-300 font-medium">{numberOf(unit) ?? unit.index + 1}</span>
                <span className="block text-amber-300" title="How far the line would run past its place">
                  +{unit.overflow.toFixed(1)} s
                </span>
              </span>
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-[12px] text-slate-500">{unit.sourceText}</p>
                {row.state === 'fix' && row.text && !off ? (
                  <>
                    <p className="text-[14px] leading-relaxed text-slate-100">
                      {diffWords(unit.text, row.text).map((part, i) =>
                        part.type === 'del' ? null : part.type === 'ins' ? (
                          <ins key={i} className="no-underline rounded bg-emerald-500/15 text-emerald-200">
                            {part.text}
                          </ins>
                        ) : (
                          <span key={i}>{part.text}</span>
                        )
                      )}
                    </p>
                    <p className="text-[12.5px] leading-relaxed text-slate-500">Before: {unit.text}</p>
                  </>
                ) : (
                  <p className="text-[14px] leading-relaxed text-slate-100">{unit.text}</p>
                )}
                {row.state === 'fix' && row.text && !off && row.backTranslation && <p className="text-[12px] text-slate-400">In English: {row.backTranslation}</p>}
                <p className="flex flex-wrap items-center gap-x-1.5 text-[12px]" aria-live="polite">
                  {off ? (
                    <span className="text-slate-400">Left as it is.</span>
                  ) : row.state === 'asking' ? (
                    <span className="flex items-center gap-1.5 text-slate-400">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" /> Looking for a shorter wording with the same meaning
                    </span>
                  ) : row.state === 'failed' ? (
                    <span className="text-rose-300">{row.message} The words stay as they are.</span>
                  ) : row.over > allowed + 1e-6 ? (
                    <span className="text-amber-300">
                      No shorter wording keeps the full meaning, so the words stay. Read {speedLabel(row.rate)}, still {row.over.toFixed(1)} s over.
                    </span>
                  ) : row.text ? (
                    <span className="flex items-center gap-1.5 text-emerald-300">
                      <Check className="w-3.5 h-3.5" /> Shorter, meaning checked twice{row.rate > 1 ? `, read ${speedLabel(row.rate)}` : ''}
                    </span>
                  ) : (
                    <span className="flex items-center gap-1.5 text-emerald-300">
                      <Gauge className="w-3.5 h-3.5" /> Same words, read {speedLabel(row.rate)}
                    </span>
                  )}
                </p>
              </div>
              <div className="shrink-0 pt-0.5 flex flex-col items-end gap-1.5">
                {row.state === 'asking' ? (
                  !off && (
                    <button type="button" onClick={() => toggle(unit.key)} className={small}>
                      Stop looking
                    </button>
                  )
                ) : row.state === 'fix' ? (
                  <>
                    <button type="button" onClick={() => toggle(unit.key)} className={small}>
                      {off ? 'Use the fix' : 'Leave as is'}
                    </button>
                    {row.over > allowed + 1e-6 && (
                      <button type="button" onClick={() => onOpenLine(unit)} className={small}>
                        <Pencil className="w-3.5 h-3.5" /> Edit it myself
                      </button>
                    )}
                  </>
                ) : row.state === 'failed' ? (
                  <button type="button" onClick={() => run.current && void ask(item, run.current.signal)} className={small}>
                    <RefreshCw className="w-3.5 h-3.5" /> Try again
                  </button>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>

      <footer className="flex flex-wrap items-center gap-3 px-5 py-3.5 border-t border-edge shrink-0">
        <p className="min-w-0 flex-1 text-[12px] text-slate-400">
          {asking > 0
            ? `Checking ${asking} more line${asking === 1 ? '' : 's'}.`
            : stays > 0
              ? `${stays} line${stays === 1 ? '' : 's'} will still run past ${stays === 1 ? 'its' : 'their'} place.`
              : 'Every line should fit. Lengths are an estimate until the voice reads them.'}
        </p>
        <button type="button" onClick={onClose} className="h-9 px-4 rounded-xl border border-slate-700 text-[13px] font-medium text-slate-200 hover:bg-slate-800 cursor-default whitespace-nowrap">
          Back to Review
        </button>
        <button
          type="button"
          onClick={() => onDub(fixes)}
          disabled={asking > 0}
          className="h-9 px-4 inline-flex items-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-[13px] font-semibold disabled:bg-slate-800 disabled:text-slate-500 cursor-default whitespace-nowrap"
        >
          {fixes.length > 0 ? (
            <>
              Use {fixes.length} fix{fixes.length === 1 ? '' : 'es'} and dub <ArrowRight className="w-4 h-4" />
            </>
          ) : (
            <>
              <Play className="w-4 h-4 fill-current" /> Dub as it is
            </>
          )}
        </button>
      </footer>
    </CenteredPanel>
  );
};
