import React, { useEffect, useRef, useState } from 'react';
import { BookOpenCheck, Loader2, X } from 'lucide-react';
import type { ScriptFinding, ScriptFindingKind } from '../../types';
import { findingState, kindCounts } from '../../services/scriptCheck';
import { ToolTip, toolIcon } from './ReviewMenus';
import { FixText } from './GrammarPanel';

export type ScriptCheckScope = 'unchecked' | 'picked' | 'shown' | 'all';

const KIND: Record<ScriptFindingKind, { label: string; look: string }> = {
  meaning: { label: 'Meaning', look: 'bg-rose-500/15 text-rose-300' },
  flow: { label: 'Flow', look: 'bg-amber-500/15 text-amber-300' },
  pause: { label: 'Pause', look: 'bg-sky-500/15 text-sky-300' },
};

/**
 * Review's Check meaning & flow button: asks which lines the text model
 * should read, then starts. Stops inside a phrase are found without it, so
 * they can be looked at for free. Never runs by itself.
 */
export function ScriptCheckButton({
  unchecked,
  picked,
  shown,
  total,
  pauses,
  language,
  busy,
  disabled,
  onStart,
  onShow,
}: {
  /** Lines not read as they are now. */
  unchecked: number;
  picked: number;
  shown: number;
  total: number;
  /** Stops inside a phrase, found in code. */
  pauses: number;
  language: string;
  busy: boolean;
  disabled?: boolean;
  onStart: (scope: ScriptCheckScope) => void;
  /** Opens the panel with what is known already. */
  onShow: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<ScriptCheckScope>('all');
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    setScope(picked > 0 ? 'picked' : unchecked > 0 && unchecked < total ? 'unchecked' : 'all');
    const away = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', esc);
    };
    // Picked once per opening: a later tick doesn't move the user's choice.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const options: { id: ScriptCheckScope; label: string; count: number }[] = [
    ...(unchecked > 0 && unchecked < total ? [{ id: 'unchecked' as const, label: 'Lines not checked yet', count: unchecked }] : []),
    ...(picked > 0 ? [{ id: 'picked' as const, label: 'Picked lines only', count: picked }] : []),
    ...(shown < total ? [{ id: 'shown' as const, label: 'Lines shown now', count: shown }] : []),
    { id: 'all', label: 'All lines', count: total },
  ];
  return (
    <div ref={box} className="group relative">
      <button
        type="button"
        disabled={disabled || total === 0}
        onClick={() => (busy ? onShow() : setOpen((v) => !v))}
        aria-expanded={open}
        aria-label="Check meaning and flow"
        className={toolIcon(open)}
      >
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <BookOpenCheck className="w-4 h-4" />}
      </button>
      {!open && (
        <ToolTip
          title={busy ? 'Checking meaning and flow' : 'Check meaning and flow'}
          detail={
            busy
              ? 'what is found comes in the side panel'
              : unchecked === 0
                ? 'every line was read against the original'
                : `${unchecked} line${unchecked === 1 ? '' : 's'} not checked${pauses ? `, ${pauses} pause${pauses === 1 ? '' : 's'} inside a phrase` : ''}`
          }
        />
      )}
      {open && (
        <div role="dialog" aria-label="Check meaning and flow" className="absolute right-0 top-10 z-40 w-80 rounded-xl border border-slate-700 bg-slate-950 shadow-2xl p-3 text-[12.5px]">
          <div className="font-medium text-slate-100 mb-1.5">Check meaning and flow on</div>
          {options.map((o) => (
            <label key={o.id} className="flex items-center gap-2 py-1.5 cursor-default text-slate-200">
              <input type="radio" name="script-check-scope" className="accent-indigo-500" checked={scope === o.id} onChange={() => setScope(o.id)} />
              <span>
                {o.label} <span className="text-slate-500 tabular-nums">· {o.count}</span>
              </span>
            </label>
          ))}
          <p className="mt-2 pt-2 border-t border-edge text-slate-400 leading-relaxed">
            Reads each {language} line against the original: meaning lost or changed, word order that follows the original, pauses inside a phrase. The lines go to your text model, which costs a little. Nothing changes until you accept it.
          </p>
          <div className="flex gap-2 mt-3">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onStart(scope);
              }}
              className="flex-1 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white font-medium cursor-default"
            >
              Check
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onShow();
              }}
              title="Opens the panel without asking the text model"
              className="px-3 py-1.5 rounded-lg border border-edge text-slate-300 hover:bg-slate-800 cursor-default"
            >
              {pauses ? `Show ${pauses} pause${pauses === 1 ? '' : 's'}, free` : 'Show results'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * What the check found, beside the cues: one card a sentence, what is wrong
 * in plain words, and the fix line by line when a safe one was found. Accept
 * puts it in the script; Looks right drops it. A card whose lines were edited
 * since is gone by itself: those lines count as not checked again.
 */
export function ScriptCheckPanel({
  running,
  error,
  findings,
  handled,
  unchecked,
  total,
  textOf,
  cueLabel,
  fontSize,
  onAccept,
  onDismiss,
  onUndo,
  onJump,
  onCheck,
  onStop,
  onClose,
}: {
  running: { done: number; of: number } | null;
  error: string | null;
  /** What is open now. */
  findings: ScriptFinding[];
  /** What was accepted or said to be right while the panel was open, to take back. */
  handled: ScriptFinding[];
  unchecked: number;
  total: number;
  textOf: (id: string) => string | null;
  cueLabel: (id: string) => string;
  fontSize: number;
  onAccept: (findings: ScriptFinding[]) => void;
  onDismiss: (finding: ScriptFinding) => void;
  onUndo: (finding: ScriptFinding) => void;
  onJump: (id: string) => void;
  /** Reads the lines not checked yet. */
  onCheck: () => void;
  onStop: () => void;
  onClose: () => void;
}) {
  const [kind, setKind] = useState<ScriptFindingKind | 'all'>('all');
  const counts = kindCounts(findings);
  const shown = kind === 'all' ? findings : findings.filter((f) => f.problems.some((p) => p.kind === kind));
  const [focus, setFocus] = useState<string | null>(null);
  const focused = shown.find((f) => f.id === focus) ?? shown[0] ?? null;
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focused) list.current?.querySelector(`[data-finding="${CSS.escape(focused.id)}"]`)?.scrollIntoView({ block: 'nearest' });
    // Only when another card takes the focus.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focused?.id]);
  const canFix = (f: ScriptFinding) => f.lines.some((l) => l.after !== undefined && l.after !== l.before);
  const after = (id: string) => {
    const at = shown.findIndex((f) => f.id === id);
    setFocus((shown[at + 1] ?? shown[at - 1])?.id ?? null);
  };
  const act = (f: ScriptFinding, what: 'accept' | 'dismiss') => {
    after(f.id);
    if (what === 'accept') onAccept([f]);
    else onDismiss(f);
  };
  const onKey = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement).closest('button') && e.key === 'Enter') return;
    if (!focused) return;
    if (e.key === 'Enter' && canFix(focused)) {
      e.preventDefault();
      act(focused, 'accept');
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const at = shown.findIndex((f) => f.id === focused.id);
      const next = shown[(at + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length];
      setFocus(next.id);
      onJump(next.lines[0].id);
    }
  };
  const fixable = shown.filter(canFix);
  const chip = (id: ScriptFindingKind | 'all', label: string, count: number) => (
    <button
      key={id}
      type="button"
      aria-pressed={kind === id}
      onClick={() => setKind(id)}
      className={`px-2 py-1 rounded-lg text-[11.5px] font-medium cursor-default ${kind === id ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-200'}`}
    >
      {label} <span className="inline-block min-w-[2ch] tabular-nums text-slate-500">{count}</span>
    </button>
  );
  return (
    <div className="absolute inset-0 z-20 flex flex-col bg-slate-900 outline-none" tabIndex={-1} onKeyDown={onKey}>
      <div className="flex items-center gap-2 px-4 sm:px-5 pt-4 pb-3">
        <BookOpenCheck className="w-4 h-4 text-slate-400" />
        <div className="flex-1 min-w-0">
          <h2 className="text-[15px] font-semibold text-slate-100">Meaning and flow</h2>
          <p className="text-[11.5px] text-slate-400 tabular-nums" aria-live="polite">
            {running
              ? `Read ${running.done} of ${running.of} lines…`
              : unchecked === 0
                ? `All ${total} lines checked · ${findings.length} left to look at`
                : `${unchecked === total ? 'No line' : `${total - unchecked} of ${total} lines`} checked for meaning · ${findings.length} left to look at`}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="w-7 h-7 flex items-center justify-center rounded-lg border border-edge text-slate-400 hover:text-slate-100 hover:bg-slate-800 cursor-default"
          title="Close. What was found stays for the next time."
          aria-label="Close meaning and flow"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
      <div role="group" aria-label="Show" className="flex flex-wrap gap-0.5 px-3 pb-2 border-b border-edge">
        {chip('all', 'All', findings.length)}
        {chip('meaning', 'Meaning', counts.meaning)}
        {chip('flow', 'Flow', counts.flow)}
        {chip('pause', 'Pause', counts.pause)}
      </div>

      <div ref={list} className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-3 space-y-2.5">
        {error && <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">{error}</div>}
        {!running && shown.length === 0 && (
          <div className="px-1 py-2 text-xs text-slate-400">
            {unchecked === 0 ? 'Nothing left to look at.' : `Nothing found yet. ${unchecked} line${unchecked === 1 ? ' has' : 's have'} not been checked for meaning.`}
          </div>
        )}
        {shown.map((f) => {
          const on = focused?.id === f.id;
          return (
            <div
              key={f.id}
              data-finding={f.id}
              onClick={() => {
                setFocus(f.id);
                onJump(f.lines[0].id);
              }}
              className={`rounded-xl border px-3 py-2.5 bg-slate-950/60 cursor-default ${on ? 'border-indigo-400/70' : 'border-edge hover:border-slate-600'}`}
            >
              {f.problems.map((p, n) => (
                <p key={n} className="flex items-start gap-2 text-[12px] text-slate-300 leading-snug mb-1.5">
                  <span className={`shrink-0 text-[10.5px] px-1.5 py-0.5 rounded-full ${KIND[p.kind].look}`}>{KIND[p.kind].label}</span>
                  <span className="pt-px">{p.what}</span>
                </p>
              ))}
              {f.lines.map((l) => (
                <div key={l.id} className="flex items-baseline gap-2">
                  <span className="shrink-0 w-9 font-mono text-[11px] text-slate-500 tabular-nums">{cueLabel(l.id)}</span>
                  <div className="min-w-0 flex-1">
                    <FixText from={l.before} to={l.after ?? l.before} fontSize={fontSize} />
                  </div>
                </div>
              ))}
              {f.says && <p className="text-[11.5px] text-slate-500 mt-1">It says now: {f.says}</p>}
              {!canFix(f) && <p className="text-[11.5px] text-slate-400 mt-1">No safe fix was found. Change the line by hand if it is wrong.</p>}
              <div className="flex gap-2 mt-2">
                {canFix(f) && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      act(f, 'accept');
                    }}
                    className="px-3 py-1 rounded-lg bg-emerald-500/90 hover:bg-emerald-400 text-slate-950 text-xs font-medium cursor-default"
                  >
                    Accept
                  </button>
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    act(f, 'dismiss');
                  }}
                  className="px-3 py-1 rounded-lg border border-edge text-slate-300 hover:bg-slate-800 text-xs cursor-default"
                >
                  Looks right
                </button>
                {on && <span className="self-center text-[11px] text-slate-500 ml-auto">{canFix(f) ? 'Enter · ↑↓' : '↑↓'}</span>}
              </div>
            </div>
          );
        })}
        {handled.map((f) => {
          const state = findingState({ ...f, dismissed: true }, textOf);
          if (state === 'gone') return null;
          return (
            <div key={f.id} className="rounded-xl border border-edge px-3 py-2 text-xs text-slate-500 flex items-center gap-2">
              <span className="font-mono tabular-nums">{cueLabel(f.lines[0].id)}</span>
              <span className="flex-1">{state === 'fixed' ? 'Accepted' : 'Looks right'}</span>
              <button type="button" onClick={() => onUndo(f)} className="underline hover:text-slate-200 cursor-default">
                Undo
              </button>
            </div>
          );
        })}
      </div>

      {/* Under the cards, not over them: it comes and goes while they are being answered. */}
      {running && (
        <div className="flex items-center gap-2 px-4 py-2.5 border-t border-edge text-xs text-slate-400">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          <span className="flex-1">Your text model is reading the lines.</span>
          <button type="button" onClick={onStop} className="underline hover:text-slate-200 cursor-default">
            Stop
          </button>
        </div>
      )}
      {!running && unchecked > 0 && (
        <div className="flex items-center gap-3 border-t border-edge px-4 py-2 text-xs text-slate-400">
          <span className="flex-1">Reading them uses your text model, which costs a little.</span>
          <button type="button" onClick={onCheck} className="px-3 py-1 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white font-medium cursor-default">
            Check {unchecked} {unchecked === 1 ? 'line' : 'lines'}
          </button>
        </div>
      )}

      {fixable.length > 1 && (
        <div className="px-4 py-3 border-t border-edge">
          <button
            type="button"
            onClick={() => onAccept(fixable)}
            className="w-full py-1.5 rounded-lg border border-emerald-500/50 text-emerald-300 hover:bg-emerald-500/10 text-xs cursor-default"
          >
            Accept all {kind === 'all' ? '' : `${KIND[kind].label.toLowerCase()} `}fixes ({fixable.length})
          </button>
        </div>
      )}
    </div>
  );
}
