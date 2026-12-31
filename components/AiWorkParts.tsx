import React, { createContext, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Check, ChevronDown, Crosshair, Eye, FolderOpen, Pause, Play, Redo2, Square, Undo2, X } from 'lucide-react';
import { AiToolsIcon } from './icons/railIcons';
import { StableLabel } from './StableLabel';
import type { LaneClock } from './SyncEditTimeline';
import type { BatchJob } from '../types';
import { stopRun } from '../services/exportRun';
import { revealExportedVideo } from '../services/videoExport';
import { changeState, pictureBefore, type AiChange, type ChangeState } from '../services/aiChanges';
import { aiWork, CHIP_LEAST, chipRows, inWords, madeBeforeUndo, phaseOf, secondsLeft, sentenceOf, worthShowing, type AiPhase, type AiStep, type AiWork } from '../services/aiWork';

/**
 * An AI app's work, shown where it happens (Mock A, 2026-12-25): its own
 * track under the dub, one line over the timeline with what it does and why,
 * and every change to look at and put back alone. Outside Video edit the same
 * line and list are the small panel (AiEditChip).
 */

export interface AiWorkActions {
  /** Puts these changes back (or does them again), those alone; how many it did. */
  putBack: (projectId: string, ids: string[], to?: 'before' | 'after') => number;
  /** Shows a change's script line in Review. */
  show: (projectId: string, change: AiChange) => void;
}
export const AiWorkContext = createContext<AiWorkActions | null>(null);

export const useAiState = () => useSyncExternalStore(aiWork.subscribe, aiWork.get);

/** The time now, once a second while `on`. */
export const useNow = (on: boolean) => {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!on) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [on]);
  return on ? Math.max(now, Date.now()) : now;
};

/** The work on this project, while there is something of it to show. */
export const useAiWork = (projectId: string | null | undefined): { work: AiWork; phase: AiPhase; now: number } | null => {
  const { works, paused } = useAiState();
  const work = projectId ? works[projectId] : undefined;
  const now = useNow(Boolean(work));
  return work && worthShowing(work, now) ? { work, phase: phaseOf(work, now, paused), now } : null;
};

/** The project's picture as it was before the AI app's work, while the user holds the button; null otherwise. */
export const useAiBefore = (job: BatchJob | null | undefined): Partial<BatchJob> | null => {
  const { works, before } = useAiState();
  const work = job ? works[job.id] : undefined;
  return useMemo(() => (before && job && work ? pictureBefore(job, work.changes) : null), [before, job, work]);
};

const statesOf = (job: BatchJob | null | undefined, changes: AiChange[]) => new Map(changes.map((c) => [c.id, changeState(job, c)]));

const button = 'h-7 px-2.5 shrink-0 rounded-md inline-flex items-center gap-1.5 text-[12px] whitespace-nowrap cursor-default disabled:opacity-40';
const quiet = `${button} text-slate-200 bg-white/[0.07] hover:bg-white/[0.14] disabled:hover:bg-white/[0.07]`;
const strong = `${button} bg-[#e08a6a] text-[#1a0f0a] font-semibold hover:brightness-110`;

/** The AI app's mark: fading while it works, still when it does not. */
export const AiMark: React.FC<{ phase: AiPhase; className?: string }> = ({ phase, className = 'w-4 h-4' }) =>
  phase === 'done' ? (
    <span className={`${className} grid place-items-center shrink-0 rounded-full bg-[#e08a6a] text-[#1a0f0a]`}><Check className="w-[70%] h-[70%]" strokeWidth={3} /></span>
  ) : (
    <AiToolsIcon className={`${className} shrink-0 text-[#e08a6a] ${phase === 'working' || phase === 'making' ? 'ai-work' : ''}`} />
  );

/** Put back or done again, told in the title when it cannot be. */
export const BackButton: React.FC<{ projectId: string; change: AiChange; state: ChangeState; label?: boolean }> = ({ projectId, change, state, label }) => {
  const actions = useContext(AiWorkContext);
  if (state === 'touched' || change.historyOnly)
    return <span className="shrink-0 text-[12px] text-slate-500 whitespace-nowrap" title={change.historyOnly ? 'A whole dub is gone back to from the history (Undo and history)' : 'You changed it since, so it is yours now'}>{change.historyOnly ? 'In the history' : 'Changed since'}</span>;
  const back = state === 'back';
  const name = back ? `Do it again: ${change.title}` : `Put back: ${change.title}`;
  return (
    <button
      type="button"
      aria-label={name}
      title={`${name}. Only this one changes.`}
      onClick={(e) => {
        e.stopPropagation();
        if (actions?.putBack(projectId, [change.id], back ? 'after' : 'before') && !back) aiWork.undone();
      }}
      className={label ? quiet : 'w-6 h-6 shrink-0 grid place-items-center rounded-md text-slate-300 hover:bg-white/15 hover:text-white cursor-default'}
    >
      {back ? <Redo2 className="w-3.5 h-3.5" /> : <Undo2 className="w-3.5 h-3.5" />}
      {label && (back ? 'Do it again' : 'Put back')}
    </button>
  );
};

/** Its plan and its changes in one list: what is still to do can be taken out, what is done put back. */
export const AiList: React.FC<{ work: AiWork; job: BatchJob | null | undefined; onGo?: (change: AiChange | AiStep) => void }> = ({ work, job, onGo }) => {
  const states = useMemo(() => statesOf(job, work.changes), [job, work.changes]);
  const steps = work.steps.filter((s) => s.state !== 'done');
  if (steps.length + work.changes.length === 0) return <p className="px-3 py-2.5 text-[12.5px] text-slate-400">Nothing changed so far.</p>;
  return (
    <ul className="py-1 max-h-[260px] overflow-y-auto custom-scrollbar">
      {work.changes.map((c) => {
        const state = states.get(c.id)!;
        return (
          <li key={c.id} className="flex items-center gap-2 pl-3 pr-1.5 min-h-8 hover:bg-white/[0.04]">
            <span aria-hidden="true" className={`w-2 h-2 shrink-0 rounded-[2px] ${state === 'back' ? 'border border-slate-500' : 'bg-[#e08a6a]'}`} />
            <button type="button" onClick={() => onGo?.(c)} disabled={!onGo} className="min-w-0 flex-1 py-1 text-left text-[12.5px] leading-[17px] cursor-default">
              <span className={state === 'back' ? 'text-slate-500 line-through' : 'text-slate-100'}>{c.title}</span>
              <span className="text-slate-400"> · {c.what}</span>
            </button>
            <BackButton projectId={work.projectId} change={c} state={state} />
          </li>
        );
      })}
      {steps.map((s) => (
        <li key={`s${s.id}`} className="flex items-center gap-2 pl-3 pr-1.5 min-h-8 hover:bg-white/[0.04]">
          <span aria-hidden="true" className={`w-2 h-2 shrink-0 rounded-[2px] border border-dashed ${s.state === 'skipped' ? 'border-slate-600' : 'border-[#e08a6a]'} ${s.state === 'now' ? 'ai-work bg-[#e08a6a]' : ''}`} />
          <button type="button" onClick={() => onGo?.(s)} disabled={!onGo || s.at === null} className="min-w-0 flex-1 py-1 text-left text-[12.5px] leading-[17px] cursor-default">
            <span className={s.state === 'skipped' ? 'text-slate-500 line-through' : 'text-slate-300'}>{s.what}</span>
            {s.why && <span className="text-slate-500"> · {s.why}</span>}
          </button>
          {s.state === 'now' ? (
            <span className="shrink-0 px-1.5 text-[12px] text-[#f0a98d]">Now</span>
          ) : (
            <button type="button" onClick={() => aiWork.skip(work.projectId, s.id)} title={s.state === 'skipped' ? 'Put this step back in the plan' : 'Take this step out: it will not be done'} className="h-6 px-2 shrink-0 rounded-md text-[12px] text-slate-300 hover:bg-white/15 whitespace-nowrap cursor-default">
              {s.state === 'skipped' ? 'Do it' : 'Skip'}
            </button>
          )}
        </li>
      ))}
    </ul>
  );
};

/** The buttons of a question: the first is what the AI app would do. */
export const AiChoices: React.FC<{ work: AiWork }> = ({ work }) => (
  <>
    {work.question!.choices.map((choice, i) => (
      <button key={choice} type="button" onClick={() => aiWork.answer(work.projectId, choice)} className={i === 0 ? strong : quiet}>
        {choice}
      </button>
    ))}
  </>
);

/** How far long work is: a bar and a true percentage, never "done" before it is. */
export const AiShare: React.FC<{ work: AiWork; now: number }> = ({ work, now }) => {
  const task = work.task;
  if (!task || task.state !== 'running') return null;
  const left = secondsLeft(task, now);
  return (
    <span className="shrink-0 inline-flex items-center gap-2 text-[12px] text-slate-300 tabular-nums whitespace-nowrap">
      <span aria-hidden="true" className="w-24 h-1 rounded-full bg-white/15 overflow-hidden">
        <span className={`block h-full rounded-full bg-[#e08a6a] ${task.share === null ? 'ai-work w-1/3' : ''}`} style={task.share === null ? undefined : { width: `${task.share * 100}%` }} />
      </span>
      {task.share !== null && <span className="min-w-[4ch] text-right">{Math.floor(task.share * 100)}%</span>}
      {left !== null && <span className="text-slate-400 min-w-[7.5rem]">about {inWords(left)} left</span>}
    </span>
  );
};

/** What became of the long work it started, once that is over. */
export const taskNote = (work: AiWork, undoneAt: number | null): { text: string; bad: boolean } | null => {
  const { task } = work;
  if (!task || task.state === 'running') return null;
  if (task.state === 'failed') return { text: `${task.kind === 'making the MP4' ? 'The MP4 was not made' : 'It did not work'}: ${task.error}`, bad: true };
  if (task.kind !== 'making the MP4') return null;
  if (madeBeforeUndo(work, undoneAt)) return { text: 'The MP4 was made before you put that back', bad: true };
  return { text: `MP4 made${task.path ? ` · ${task.path.split(/[\\/]/).pop()}` : ''}`, bad: false };
};

export const PauseStop: React.FC<{ client: string; phase: AiPhase; small?: boolean }> = ({ client, phase, small }) => {
  const { paused, works } = useAiState();
  const making = Object.values(works).some((w) => w.task?.state === 'running' && w.task.kind === 'making the MP4');
  return (
    <>
      <button type="button" onClick={() => aiWork.pause(!paused)} aria-label={paused ? 'Go on' : 'Pause'} title={paused ? `Let ${client} go on` : `${client} finishes what it is on and waits; an MP4 being made goes on`} className={paused ? `${strong} font-normal!` : quiet}>
        {paused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
        {!small && <StableLabel at={paused ? 1 : 0}>{['Pause', 'Go on']}</StableLabel>}
      </button>
      {phase !== 'done' && (
        <button type="button" onClick={() => (making && stopRun(), aiWork.stop())} aria-label="Stop" title={`${client} can change nothing more here until you allow it again${making ? ', and the MP4 is not made' : ''}. What it did stays, to keep or put back.`} className={`${button} text-slate-200 bg-white/[0.07] hover:bg-red-500/40 hover:text-white`}>
          <Square className="w-3 h-3" />
          {!small && 'Stop'}
        </button>
      )}
    </>
  );
};

/** Shows the file it made in its folder. */
export const FileButton: React.FC<{ work: AiWork }> = ({ work }) => {
  const path = work.task?.state === 'done' && work.task.kind === 'making the MP4' ? work.task.path : undefined;
  return path ? (
    <button type="button" onClick={() => void revealExportedVideo(path).catch(() => {})} title={path} className={quiet}>
      <FolderOpen className="w-3 h-3" /> Show file
    </button>
  ) : null;
};

/** Where a change shows best: a little into it, when a text has come in. */
const lookAt = (c: { at: number | null; end: number | null }) => (c.at === null ? null : c.at + Math.min(0.8, Math.max(0, (c.end ?? c.at) - c.at) / 2));

/**
 * The picture goes where the AI app works until the user touches anything in
 * Video edit; Follow in the bar brings it back.
 */
export const useAiFollow = (projectId: string | null | undefined, onSeek: (t: number) => void, playing: boolean) => {
  const state = useAiState();
  const work = projectId ? state.works[projectId] : undefined;
  const active = Boolean(work && work.finished === null);
  useEffect(() => {
    if (!active) return;
    const mine = (e: Event) => {
      if (e.isTrusted && !(e.target as Element | null)?.closest?.('[data-ai-ui]')) aiWork.follow(false);
    };
    window.addEventListener('pointerdown', mine, true);
    window.addEventListener('keydown', mine, true);
    window.addEventListener('wheel', mine, { capture: true, passive: true });
    return () => {
      window.removeEventListener('pointerdown', mine, true);
      window.removeEventListener('keydown', mine, true);
      window.removeEventListener('wheel', mine, true);
    };
  }, [active]);
  const step = work?.steps.find((s) => s.state === 'now');
  const last = work?.changes.reduce<AiChange | null>((a, c) => (c.at !== null && (!a || c.time >= a.time) ? c : a), null) ?? null;
  const spot = step && (!last || step.at !== null) ? step : last;
  const at = spot ? lookAt(spot) : null;
  const seek = useRef({ onSeek, playing });
  seek.current = { onSeek, playing };
  const stamp = `${step?.id ?? ''}:${last?.id ?? ''}:${last?.time ?? 0}`;
  useEffect(() => {
    if (active && state.follow && !seek.current.playing && at !== null) seek.current.onSeek(at);
    // Each new change or step goes there once, not each time its place is worked out again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, state.follow, stamp]);
  return { following: active && state.follow, hand: active ? spot?.at ?? null : null };
};

/** Whether the bar below has anything to show on this project. */
export const useAiBarOn = (projectId: string | null | undefined) => {
  const shown = useAiWork(projectId);
  const { stopped } = useAiState();
  return Boolean(projectId && (stopped || shown));
};

/**
 * What it does and why, or its question, and the few buttons that go with it. It takes the place of the file's name in
 * Video edit's status bar (2026-12-31): a row of its own over the timeline made the picture smaller whenever it came.
 * `note`: something the app has to say, shown in place of what the AI app does.
 */
export const AiBar: React.FC<{ job: BatchJob; onSeek: (t: number) => void; note?: React.ReactNode }> = ({ job, onSeek, note: told }) => {
  const shown = useAiWork(job.id);
  const { stopped, picked, follow, undoneAt } = useAiState();
  const actions = useContext(AiWorkContext);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const [walking, setWalking] = useState(false);
  const changes = shown?.work.changes;
  const states = useMemo(() => statesOf(job, changes ?? []), [job, changes]);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setOpen(false);
    };
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('keydown', key, true);
    };
  }, [open]);
  // Held only while the button is: a pointer let go elsewhere, or the bar gone, ends it.
  useEffect(() => {
    const up = () => aiWork.before(false);
    window.addEventListener('pointerup', up);
    window.addEventListener('blur', up);
    return () => {
      window.removeEventListener('pointerup', up);
      window.removeEventListener('blur', up);
      up();
    };
  }, []);
  // The small panel stays away while the bar is there.
  useEffect(() => {
    aiWork.bar(job.id);
    return () => aiWork.bar(null);
  }, [job.id]);
  const go = (c: AiChange | AiStep) => {
    aiWork.pick('kind' in c ? c.id : `step:${c.id}`);
    const at = lookAt(c);
    if (at !== null) onSeek(at);
  };
  // One after the other, a moment each.
  const goRef = useRef(go);
  goRef.current = go;
  useEffect(() => {
    if (!walking) return;
    const all = (aiWork.get().works[job.id]?.changes ?? []).filter((c) => c.at !== null).sort((a, b) => a.at! - b.at!);
    let n = 0;
    const next = () => {
      if (n >= all.length) return setWalking(false);
      goRef.current(all[n++]);
    };
    next();
    const timer = window.setInterval(next, 1600);
    return () => window.clearInterval(timer);
  }, [walking, job.id]);

  if (stopped)
    return (
      <div data-ai-ui="" className="ai-bar min-w-0 flex-1 h-full flex items-center gap-2 text-[12px] text-slate-200">
        <Square className="w-3.5 h-3.5 shrink-0 text-amber-300" />
        <span className="min-w-0 flex-1 truncate">{told ?? 'You stopped the AI app: it can change nothing here.'}</span>
        {shown && shown.work.changes.length > 0 && <button type="button" onClick={() => aiWork.keep(job.id)} className={quiet}>Keep what it did</button>}
        <button type="button" onClick={() => aiWork.allow()} className={strong}>Allow again</button>
      </div>
    );
  if (!shown) return null;
  const { work, phase, now } = shown;
  const { say, why } = sentenceOf(work, phase);
  const pick = work.changes.find((c) => c.id === picked) ?? null;
  const on = work.changes.filter((c) => states.get(c.id) === 'on' && !c.historyOnly);
  const planned = work.steps.filter((s) => s.state !== 'skipped');
  const gone = planned.filter((s) => s.state === 'done').length + (planned.some((s) => s.state === 'now') ? 1 : 0);
  const note = taskNote(work, undoneAt);
  const over = phase === 'done' || phase === 'resting';
  return (
    <div data-ai-ui="" data-ai-phase={phase} role="region" aria-label={`${work.client} at work`} className="ai-bar relative min-w-0 flex-1 h-full flex items-center gap-2 text-[12px]">
      <AiMark phase={phase} />
      <span className="shrink-0 font-semibold text-white">{work.client}</span>
      {/* Never over its question or a change being looked at: their buttons say nothing without the words */}
      {told && phase !== 'asking' && (!pick || walking) ? (
        <span className="min-w-0 flex-1 flex">{told}</span>
      ) : pick && !walking && phase !== 'asking' ? (
        // A chip picked on the track: what it is, and to put it back.
        <>
          <span className="min-w-0 flex-1 truncate">
            <span className="text-slate-100">{pick.title}</span>
            <span className="text-slate-400"> · {pick.what}</span>
          </span>
          {pick.cueId && actions && <button type="button" onClick={() => actions.show(job.id, pick)} title="Its words, in Review" className={`${quiet} ai-wide`}>Show the line</button>}
          <BackButton projectId={job.id} change={pick} state={states.get(pick.id)!} label />
          <button type="button" aria-label="Let go" title="Let go of this change" onClick={() => aiWork.pick(null)} className="w-6 h-6 shrink-0 grid place-items-center rounded-md text-slate-400 hover:bg-white/15 hover:text-white cursor-default"><X className="w-3.5 h-3.5" /></button>
        </>
      ) : (
        <span aria-live="polite" className="min-w-0 flex-1 truncate" title={why ? `${say}. ${why}` : say}>
          <span className={work.failed && phase === 'resting' ? 'text-rose-300' : 'text-slate-100'}>{say}</span>
          {why && <span className="text-slate-400"> · {why}</span>}
          {over && note && <span className={note.bad ? 'text-amber-300' : 'text-slate-400'}> · {note.text}</span>}
        </span>
      )}
      <AiShare work={work} now={now} />
      {phase === 'asking' ? (
        <AiChoices work={work} />
      ) : (
        <>
          {(work.changes.length > 0 || planned.length > 0) && (
            <div ref={box} className="relative shrink-0">
              <button type="button" aria-expanded={open} aria-haspopup="true" onClick={() => setOpen((v) => !v)} title="Everything it did and will do" className={quiet}>
                <span className="tabular-nums">{planned.length > 0 && !over ? `${gone} of ${planned.length}` : `${work.changes.length} change${work.changes.length === 1 ? '' : 's'}`}</span>
                <ChevronDown className="w-3 h-3 text-slate-400" />
              </button>
              {open && (
                <div className="absolute right-0 bottom-full mb-1.5 z-50 w-[380px] rounded-lg border border-slate-700 bg-[#1b1b1f] shadow-xl shadow-black/60">
                  {work.goal && <p className="px-3 pt-2.5 pb-1 text-[12.5px] text-slate-300">{work.goal}</p>}
                  <AiList work={work} job={job} onGo={(c) => (go(c), setOpen(false))} />
                </div>
              )}
            </div>
          )}
          {!over && (
            // Always there, lit while the picture follows: coming and going by itself it pushed the buttons beside it.
            <button type="button" aria-pressed={follow} onClick={() => aiWork.follow(!follow)} title={follow ? `The picture goes where ${work.client} works, until you touch something` : `The picture goes where ${work.client} works again, until you touch something`} className={`${follow ? `${button} bg-[#e08a6a]/25 text-[#ffd9ca]` : quiet} ai-wide`}>
              <Crosshair className="w-3 h-3" /> Follow
            </button>
          )}
          {over && <FileButton work={work} />}
          {over && on.some((c) => c.picture) && (
            <button
              type="button"
              onPointerDown={(e) => e.button === 0 && aiWork.before(true)}
              onKeyDown={(e) => (e.key === ' ' || e.key === 'Enter') && (e.preventDefault(), aiWork.before(true))}
              onKeyUp={() => aiWork.before(false)}
              title="The picture as it was before, for as long as you hold this. The sound stays as it is."
              className={`${quiet} select-none touch-none`}
            >
              <Eye className="w-3 h-3" /> Hold: before
            </button>
          )}
          {over && work.changes.filter((c) => c.at !== null).length > 1 && (
            <button type="button" aria-pressed={walking} onClick={() => setWalking((v) => !v)} title="Goes to each change in turn" className={`${quiet} ai-wide`}>
              {walking ? <Square className="w-3 h-3" /> : <Play className="w-3 h-3" />} Show each
            </button>
          )}
          {over && on.length > 0 && (
            <button type="button" onClick={() => actions?.putBack(job.id, on.map((c) => c.id)) && aiWork.undone()} title="Puts everything it changed back, in one step. What you changed since stays." className={quiet}>
              <Undo2 className="w-3 h-3" /> All back
            </button>
          )}
          {!over && <PauseStop client={work.client} phase={phase} />}
          {over && (
            <button type="button" onClick={() => aiWork.keep(job.id)} title="The changes stay as they are and this goes. Undo still has them." className={strong}>
              Keep
            </button>
          )}
        </>
      )}
    </div>
  );
};

const CHIP_PX = 22;
const GAP_PX = 3;

interface Chip {
  key: string;
  start: number;
  end: number;
  change?: AiChange;
  step?: AiStep;
  asks?: boolean;
}

const chipsOf = (work: AiWork): Chip[] => [
  ...work.steps
    // A step whose change has landed in its place shows as that change.
    .filter((s) => s.at !== null && s.state !== 'done' && !(s.state === 'skipped' && work.finished !== null) && !(s.state === 'now' && work.changes.some((c) => c.at !== null && c.time >= (s.since ?? 0) && c.at <= s.end! && (c.end ?? c.at) >= s.at!)))
    .map((step) => ({ key: `step:${step.id}`, start: step.at!, end: step.end ?? step.at!, step })),
  ...work.changes.filter((c) => c.at !== null).map((change) => ({ key: change.id, start: change.at!, end: change.end ?? change.at!, change })),
  ...(work.question && work.question.answer === null && work.question.at !== null ? [{ key: 'ask', start: work.question.at, end: work.question.at, asks: true }] : []),
];

/** Its track over the foot of the timeline: what it will do (dashed), what it did (filled), what it asks. */
export const useAiLane = (job: BatchJob | null | undefined, hand: number | null, onSeek: (t: number) => void) => {
  const shown = useAiWork(job?.id);
  const { picked } = useAiState();
  const work = shown?.work;
  const states = useMemo(() => statesOf(job, work?.changes ?? []), [job, work?.changes]);
  const items = useMemo(() => (work ? chipsOf(work) : []), [work]);
  if (!shown || !work || items.length === 0) return null;
  const pickedChange = work.changes.find((c) => c.id === picked);
  return {
    height: (seconds: number) => {
      const rows = Math.max(1, ...chipRows(items, seconds).map((c) => c.row + 1));
      return rows * (CHIP_PX + GAP_PX) + GAP_PX * 2;
    },
    render: (clock: LaneClock) =>
      chipRows(items, clock.windowSeconds).map(({ key, start, end, row, change, step, asks }) => {
        if (!clock.onScreen(start, Math.max(end, start + clock.windowSeconds * CHIP_LEAST))) return null;
        const state = change ? states.get(change.id) : undefined;
        const back = state === 'back' || step?.state === 'skipped';
        const look = asks
          ? 'bg-[#e08a6a] text-[#1a0f0a] font-semibold'
          : step
            ? `border border-dashed ${back ? 'border-slate-600 text-slate-500' : 'border-[#e08a6a]/80 text-[#f3c3b0]'} ${step.state === 'now' ? 'ai-work' : ''}`
            : back
              ? 'border border-slate-600 text-slate-500'
              : 'bg-[#8a4d38] text-[#ffe9e0] border border-[#b56a50]';
        const name = asks ? 'Asks you' : change ? change.title : step!.what;
        return (
          <div
            key={key}
            data-ai-chip={key}
            data-no-gap=""
            title={asks ? work.question!.text : change ? `${change.title} · ${change.what}${back ? ' (put back)' : ''}` : `${step!.state === 'skipped' ? 'Taken out' : 'Will do'}: ${step!.what}${step!.why ? ` · ${step!.why}` : ''}`}
            onClick={() => {
              if (!asks) aiWork.pick(picked === key ? null : key);
              const at = lookAt({ at: start, end });
              if (at !== null) onSeek(at);
            }}
            className={`absolute flex items-center gap-1 pl-1.5 pr-0.5 rounded-[3px] text-[12px] leading-none whitespace-nowrap cursor-default ${look} ${picked === key ? 'ring-1 ring-white' : ''}`}
            style={{ left: `${clock.pct(start)}%`, width: `${Math.max(CHIP_LEAST * 100 - 0.4, clock.pct(end) - clock.pct(start))}%`, bottom: GAP_PX + row * (CHIP_PX + GAP_PX), height: CHIP_PX }}
          >
            <span className={`min-w-0 flex-1 truncate leading-[16px] ${back ? 'line-through' : ''}`}>{name}{change && <span className="opacity-75"> · {change.what}</span>}</span>
            {change && state !== 'touched' && !change.historyOnly && <BackButton projectId={work.projectId} change={change} state={state!} />}
            {step && step.state !== 'now' && (
              <button type="button" aria-label={step.state === 'skipped' ? `Do it after all: ${step.what}` : `Skip: ${step.what}`} title={step.state === 'skipped' ? 'Put this step back in the plan' : 'Take this step out: it will not be done'} onClick={(e) => (e.stopPropagation(), aiWork.skip(work.projectId, step.id))} className="w-5 h-5 shrink-0 grid place-items-center rounded hover:bg-white/15 cursor-default">
                {step.state === 'skipped' ? <Redo2 className="w-3 h-3" /> : <X className="w-3 h-3" />}
              </button>
            )}
          </div>
        );
      }),
    /** Over every track: where it works now, and where a picked change is and was. */
    over: (clock: LaneClock) => (
      <>
        {hand !== null && !pickedChange && clock.onScreen(hand, hand) && <span aria-hidden="true" data-ai-hand="" className="absolute inset-y-0 w-0 border-l border-[#e08a6a]" style={{ left: `${clock.pct(hand)}%` }} />}
        {pickedChange?.was && clock.onScreen(pickedChange.was.start, pickedChange.was.end) && (
          <span aria-hidden="true" data-ai-was="" className="absolute inset-y-0 border-x border-dashed border-slate-300/70 bg-white/[0.04]" style={{ left: `${clock.pct(pickedChange.was.start)}%`, width: `${clock.pct(pickedChange.was.end) - clock.pct(pickedChange.was.start)}%` }}>
            <span className="absolute left-1 top-1 px-1 rounded-[2px] bg-black/80 text-[12px] leading-[16px] text-slate-200 whitespace-nowrap">Was here</span>
          </span>
        )}
        {pickedChange && pickedChange.at !== null && clock.onScreen(pickedChange.at, pickedChange.end ?? pickedChange.at) && (
          <span aria-hidden="true" data-ai-is="" className="absolute inset-y-0 border-x border-[#e08a6a] bg-[#e08a6a]/10" style={{ left: `${clock.pct(pickedChange.at)}%`, width: `${Math.max(0.1, clock.pct(pickedChange.end ?? pickedChange.at) - clock.pct(pickedChange.at))}%` }} />
        )}
      </>
    ),
  };
};
