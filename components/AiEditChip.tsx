import React, { createContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { accessRefusal, loadAiAccess, runBridgeLoop, type BridgeCommand } from '../services/appBridge';
import { aiWork, phaseOf, sentenceOf, worthShowing } from '../services/aiWork';
import type { BatchJob } from '../types';
import { AiChoices, AiList, AiMark, AiShare, AiWorkContext, FileButton, PauseStop, taskNote, useAiState, useNow, type AiWorkActions } from './AiWorkParts';

/**
 * AI apps working inside this window: takes their commands from the backend
 * and hands them to App (`run`), which does the work with the app's own code
 * and history. Outside Video edit, what they do shows in a small panel at the
 * bottom right (Mock A, 2026-12-25): what it does now and why, the changes
 * with a way back for each, its question, and how far a long job is. In Video
 * edit the bar over the timeline shows the same (AiWorkParts), and this is away.
 */

/** Lines an AI app changed in the open project, by cue id: what they said before, and which app. */
export type AiMarks = Map<string, { before: string; client: string }>;
export const AiMarksContext = createContext<AiMarks>(new Map());

export const AI_STOPPED = 'The user pressed Stop on AI edits in Dhvani. Ask them to allow AI edits again before going on.';

const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export const AiEditChip: React.FC<{
  run: (command: BridgeCommand) => Promise<unknown>;
  /** A project as it is now, to tell which changes still stand. */
  job: (projectId: string) => BatchJob | null;
  actions: AiWorkActions;
}> = ({ run, job, actions }) => {
  const { works, latest, stopped, paused, bar, undoneAt } = useAiState();
  const [small, setSmall] = useState(false);
  const runRef = useRef(run);
  runRef.current = run;

  useEffect(() => {
    const controller = new AbortController();
    const take = async (command: BridgeCommand) => {
      const refusal = accessRefusal(loadAiAccess(), command.tool, (command.args ?? {}) as Record<string, unknown>);
      if (refusal) throw new Error(refusal);
      if (aiWork.get().stopped) throw new Error(AI_STOPPED);
      return runRef.current(command);
    };
    void runBridgeLoop(take, () => true, controller.signal);
    return () => controller.abort();
  }, []);

  const work = latest === null ? undefined : works[latest];
  const now = useNow(Boolean(work));
  let chip: React.ReactNode = null;
  if (stopped && bar === null) {
    chip = (
      <button
        type="button"
        onClick={() => aiWork.allow()}
        title="AI apps cannot change anything here until you allow them again."
        className="ai-in flex items-center gap-2 h-10 px-4 rounded-2xl border border-amber-700/60 bg-[#1c1408]/95 backdrop-blur text-[13px] text-amber-200 whitespace-nowrap shadow-2xl cursor-default hover:bg-amber-900/40"
      >
        {work?.client ?? 'The AI app'} stopped · <span className="font-medium text-amber-100">Allow again</span>
      </button>
    );
  } else if (!stopped && work && bar !== work.projectId && worthShowing(work, now)) {
    const phase = phaseOf(work, now, paused);
    const { say, why } = sentenceOf(work, phase);
    const live = phase === 'working' || phase === 'making';
    const over = phase === 'done' || phase === 'resting';
    const note = over ? taskNote(work, undoneAt) : null;
    const project = job(work.projectId);
    const quiet = 'h-7 px-2.5 shrink-0 rounded-md text-[12px] whitespace-nowrap cursor-default';
    chip = (
      <Smooth>
        <div data-ai-ui="" data-ai-phase={phase} role="region" aria-label={`${work.client} at work`} className={`ai-in ${live ? 'ai-glow' : 'ai-edge'}`}>
          <div className="w-[380px] rounded-[15px] bg-[#17171b]/[0.97] text-[12.5px] text-slate-100 overflow-hidden">
            <div className="flex items-center gap-2.5 h-11 pl-3.5 pr-2">
              <AiMark phase={phase} />
              <span className="min-w-0 flex-1 truncate">
                <span className="font-semibold text-white">{work.client}</span>
                <span className="text-slate-400"> · {work.projectName}</span>
              </span>
              <span className="text-slate-400 tabular-nums text-[12px]">{clock((over ? work.at : now) - work.since)}</span>
              <button type="button" aria-expanded={!small} aria-label={small ? 'Show everything it did' : 'Make smaller'} title={small ? 'Show everything it did' : 'Make smaller'} onClick={() => setSmall(!small)} className="grid place-items-center w-7 h-7 rounded-md text-slate-300 hover:bg-white/10 cursor-default">
                {small ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </button>
            </div>
            <div className="px-3.5 pb-2.5 leading-[18px]" aria-live="polite">
              <span className={work.failed && phase === 'resting' ? 'text-rose-300' : 'text-slate-100'}>{say}</span>
              {why && <span className="text-slate-400"> · {why}</span>}
              {note && <div className={note.bad ? 'text-amber-300' : 'text-slate-400'}>{note.text}</div>}
              {phase === 'making' && <div className="mt-1.5"><AiShare work={work} now={now} /></div>}
            </div>
            {!small && work.changes.length + work.steps.length > 0 && (
              <div className="border-t border-white/[0.07]">
                <AiList work={work} job={project} onGo={(c) => 'kind' in c && actions.show(work.projectId, c)} />
              </div>
            )}
            <div className="flex items-center justify-end gap-1.5 px-2 py-2 border-t border-white/[0.07]">
              {phase === 'asking' ? (
                <AiChoices work={work} />
              ) : over ? (
                <>
                  <FileButton work={work} />
                  {work.changes.length > 0 && (
                    <button type="button" onClick={() => actions.putBack(work.projectId, work.changes.map((c) => c.id)) && aiWork.undone()} title="Puts everything it changed back, in one step. What you changed since stays." className={`${quiet} text-slate-200 bg-white/[0.07] hover:bg-white/[0.14]`}>
                      All back
                    </button>
                  )}
                  <button type="button" onClick={() => aiWork.keep(work.projectId)} className={`${quiet} bg-[#e08a6a] text-[#1a0f0a] font-semibold hover:brightness-110`}>
                    {work.changes.length > 0 ? 'Keep' : 'Close'}
                  </button>
                </>
              ) : (
                <PauseStop client={work.client} phase={phase} />
              )}
            </div>
          </div>
        </div>
      </Smooth>
    );
  }

  return chip
    ? createPortal(
        // Bottom-right, out of the header, so it never covers tabs or buttons.
        <AiWorkContext.Provider value={actions}><div className="fixed bottom-5 right-5 z-[61]">{chip}</div></AiWorkContext.Provider>,
        document.body
      )
    : null;
};

/**
 * Grows and shrinks to its content with a short ease instead of jumping: new
 * steps, the small/large switch and the last lines all glide.
 */
const Smooth: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const inner = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const el = inner.current;
    if (!el) return;
    const read = () => setSize({ w: el.offsetWidth, h: el.offsetHeight });
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div className="ai-smooth" style={size ? { width: size.w, height: size.h } : undefined}>
      <div ref={inner} className="w-max">{children}</div>
    </div>
  );
};
