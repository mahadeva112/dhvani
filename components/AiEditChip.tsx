import React, { createContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, ChevronUp, X } from 'lucide-react';
import { accessRefusal, loadAiAccess, runBridgeLoop, type BridgeCommand } from '../services/appBridge';

/**
 * AI apps working inside this window (Mock A, 2026-12-14): takes their
 * commands from the backend, shows a header chip while one works ("Claude ·
 * editing lines", with Stop), and a notice with Undo after it changes lines.
 * The work itself is done by App (`run`), with the app's own code and history.
 */

/** Lines an AI app changed in the open project, by cue id: what they said before, and which app. */
export type AiMarks = Map<string, { before: string; client: string }>;
export const AiMarksContext = createContext<AiMarks>(new Map());

/** What an edit_lines call answers, as far as the notice needs it. */
interface EditAnswer {
  projectId: string;
  projectName: string;
  undoKey: string | null;
  changed: { line: number; id: string }[];
}

const DOING: Record<string, string> = {
  list_projects: 'looking at projects',
  project_status: 'looking at a project',
  open_project: 'opening a project',
  read_lines: 'reading lines',
  edit_lines: 'editing lines',
  import_media: 'opening a file',
  transcribe: 'starting a transcription',
  set_voices: 'setting voices',
  mark_pauses: 'marking pauses',
  paste_script: 'placing a script',
  dub_sync: 'starting Dub & sync',
  retake_lines: 'retaking lines',
  auto_fix: 'auto-fixing the dub',
  auto_fix_report: 'reading Auto-fix',
  auto_retake: 'retaking lines that don\'t fit',
  add_music: 'adding music',
  add_video: 'adding the video',
  set_caption_style: 'styling captions',
  add_text: 'adding text',
  edit_text: 'changing a text',
  text_options: 'looking at text choices',
  clips: 'editing clips',
  add_media: 'adding to the Media bin',
  add_clip: 'adding a clip',
  v1_cut: 'cutting V1',
  video_tracks: 'changing video tracks',
  lead_in: 'setting the lead-in',
  edit_only: 'opening Edit only',
  cut_effects: 'setting cut effects',
  looks: 'colouring',
  generate_clip: 'making a clip',
  screen_text: 'replacing screen text',
  dub_lines: 'editing dub lines',
  audio_levels: 'setting levels',
  captions: 'editing captions',
  caption_looks: 'caption looks',
  markers: 'markers',
  export_davinci: 'exporting for DaVinci',
  make_smaller: 'making the video smaller',
  remove_text: 'removing text',
  export_project: 'saving the project',
  export_video: 'making the MP4',
  sync_report: 'checking the dub',
  qa_report: 'running QA',
  undo: 'undoing its change',
  translate: 'translating',
  glossary: 'reading the glossary',
  glossary_add: 'adding glossary terms',
  glossary_remove: 'removing glossary terms',
  read_line_tags: 'reading tags',
  set_line_tags: 'tagging lines',
  list_takes: 'looking at takes',
  use_take: 'choosing a take',
};

/** The chip stays this long after the last call, so a run of calls reads as one. */
const LINGER_MS = 6000;
/** Quiet this long before the panel says "finished". */
const SETTLE_MS = 2500;

/** One call in the run, as the panel lists it. */
interface Step {
  id: number;
  doing: string;
  at: number;
  done: boolean;
  failed?: boolean;
  /** An edit_lines call that changed lines: what Show and Undo act on. */
  edit?: EditAnswer;
  undone?: boolean;
}

interface Run {
  client: string;
  since: number;
  /** Last call started or finished: the panel goes LINGER_MS after it. */
  at: number;
  steps: Step[];
}

const Spark: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg className={`ai-spark shrink-0 text-[#e08a6a] ${className}`} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M12 2l2.2 7.8L22 12l-7.8 2.2L12 22l-2.2-7.8L2 12l7.8-2.2z" />
  </svg>
);

const Done: React.FC = () => (
  <span className="grid place-items-center w-[18px] h-[18px] shrink-0 rounded-full bg-gradient-to-br from-[#e08a6a] to-[#8b93ff] text-[#0b0d17]">
    <Check className="w-3 h-3" strokeWidth={3} />
  </span>
);

const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

let stepId = 0;

export const AiEditChip: React.FC<{
  run: (command: BridgeCommand) => Promise<unknown>;
  /** Takes back the call's change; `undoKey` names its undo step. */
  onUndo: (projectId: string, undoKey: string | null) => void;
  onShow: (projectId: string, cueId: string) => void;
}> = ({ run, onUndo, onShow }) => {
  const [current, setCurrent] = useState<Run | null>(null);
  const [stopped, setStopped] = useState(false);
  const [small, setSmall] = useState(false);
  const stoppedRef = useRef(false);
  stoppedRef.current = stopped;
  /** Calls still running: the panel never goes while one is. */
  const busyRef = useRef(0);
  const runRef = useRef(run);
  runRef.current = run;
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    const patch = (id: number, change: Partial<Step>) =>
      setCurrent((r) => (r ? { ...r, at: Date.now(), steps: r.steps.map((s) => (s.id === id ? { ...s, ...change } : s)) } : r));
    const take = async (command: BridgeCommand) => {
      const refusal = accessRefusal(loadAiAccess(), command.tool, (command.args ?? {}) as Record<string, unknown>);
      if (refusal) throw new Error(refusal);
      if (stoppedRef.current) throw new Error('The user pressed Stop on AI edits in Dhvani. Ask them to allow AI edits again before going on.');
      const id = ++stepId;
      const step: Step = { id, doing: DOING[command.tool] || 'working', at: Date.now(), done: false };
      setCurrent((r) => {
        const now = Date.now();
        // A new run once the last one has finished and gone quiet.
        const fresh = !r || (busyRef.current === 0 && now - r.at > LINGER_MS && !r.steps.some((s) => s.edit && !s.undone));
        const base: Run = fresh ? { client: command.client, since: now, at: now, steps: [] } : { ...r!, client: command.client, at: now };
        return { ...base, steps: [...base.steps, step].slice(-40) };
      });
      busyRef.current++;
      try {
        const result = await runRef.current(command);
        const answer = command.tool === 'edit_lines' ? (result as EditAnswer) : null;
        patch(id, { done: true, edit: answer?.changed?.length ? answer : undefined });
        return result;
      } catch (e) {
        patch(id, { done: true, failed: true });
        throw e;
      } finally {
        busyRef.current--;
      }
    };
    void runBridgeLoop(take, () => true, controller.signal);
    return () => controller.abort();
  }, []);

  const running = !!current && current.steps.some((s) => !s.done);
  // Between two calls nothing runs for a moment: wait before showing "finished",
  // so the panel does not flip glow, icon and buttons on every call.
  const [working, setWorking] = useState(false);
  useEffect(() => {
    if (running) {
      setWorking(true);
      return;
    }
    const timer = window.setTimeout(() => setWorking(false), SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [running]);
  const keep = !!current && current.steps.some((s) => s.edit && !s.undone);

  // The panel goes once the AI app has been quiet a while, unless it changed lines the user has not dismissed.
  useEffect(() => {
    if (!current || working || keep) return;
    const timer = window.setTimeout(() => setCurrent(null), LINGER_MS);
    return () => window.clearTimeout(timer);
  }, [current, working, keep]);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [current?.steps.length, small]);

  const now = useNow(!!current);

  const stop = () => {
    setStopped(true);
    setCurrent(null);
  };

  let chip: React.ReactNode = null;
  if (stopped) {
    chip = (
      <button
        type="button"
        onClick={() => setStopped(false)}
        title="AI apps cannot change anything here until you allow them again."
        className="ai-in flex items-center gap-2 h-10 px-4 rounded-2xl border border-amber-700/60 bg-[#1c1408]/95 backdrop-blur text-[13px] text-amber-200 whitespace-nowrap shadow-2xl cursor-default hover:bg-amber-900/40"
      >
        Claude stopped · <span className="font-medium text-amber-100">Allow again</span>
      </button>
    );
  } else if (current) {
    const live = [...current.steps].reverse().find((s) => !s.done);
    const changed = current.steps.reduce((n, s) => n + (s.edit && !s.undone ? s.edit.changed.length : 0), 0);
    const elapsed = clock((working ? now : current.at) - current.since);
    const head = (
      <>
        {working ? <Spark className="w-4 h-4" /> : <Done />}
        <span className="min-w-0 flex-1 whitespace-nowrap">
          <span className="font-semibold text-white">{current.client}</span>
          <span className="text-slate-400">
            {' · '}
            {small ? (live ? <span className="ai-dots">{live.doing}</span> : 'done') : working ? 'working in Dhvani' : 'finished'}
          </span>
          {small && changed > 0 && <span className="text-slate-400 tabular-nums"> · {changed} lines changed</span>}
        </span>
        <span className="text-slate-400 tabular-nums text-[12px]">{elapsed}</span>
        <button
          type="button"
          onClick={() => setSmall(!small)}
          title={small ? 'Show every step' : 'Make smaller'}
          className="grid place-items-center w-7 h-7 rounded-lg text-slate-300 hover:bg-white/10 cursor-default"
        >
          {small ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>
        {working ? (
          <button
            type="button"
            onClick={stop}
            title="Stop Claude changing anything here"
            className="h-7 px-3 rounded-lg bg-white/[0.07] text-[12px] text-slate-100 hover:bg-red-500/30 hover:text-white cursor-default"
          >
            Stop
          </button>
        ) : (
          <button type="button" aria-label="Close" onClick={() => setCurrent(null)} className="grid place-items-center w-7 h-7 rounded-lg text-slate-400 hover:bg-white/10 hover:text-white cursor-default">
            <X className="w-4 h-4" />
          </button>
        )}
      </>
    );
    chip = (
      <Smooth>
      <div className={`ai-in ${working ? 'ai-glow' : 'ai-edge'}`} title={`${current.client} in Dhvani`}>
        <div className="rounded-[15px] bg-[#0f1224]/95 backdrop-blur-xl text-[13px] text-slate-100 overflow-hidden">
          {small ? (
            <div className="flex items-center gap-2.5 h-10 pl-3 pr-1.5">{head}</div>
          ) : (
            <div className="w-[380px]">
              <div className="flex items-center gap-2.5 h-12 pl-3.5 pr-2 border-b border-white/[0.06] bg-gradient-to-r from-[#e08a6a]/[0.07] to-[#8b93ff]/[0.07]">{head}</div>
              <div ref={listRef} className="max-h-[220px] overflow-y-auto px-3.5 py-2.5 space-y-2">
                {current.steps.map((s) => (
                  <div key={s.id} className="ai-in flex items-start gap-2.5 text-[12.5px] leading-[18px]">
                    <span className="w-4 shrink-0 grid place-items-center h-[18px]">
                      {!s.done ? (
                        <span className="w-2 h-2 rounded-full bg-[#e08a6a] shadow-[0_0_8px_#e08a6a] animate-pulse" />
                      ) : s.failed ? (
                        <X className="w-3.5 h-3.5 text-red-400" />
                      ) : (
                        <Check className="w-3.5 h-3.5 text-slate-500" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      {s.edit ? (
                        <>
                          <div className={s.undone ? 'text-slate-500 line-through' : 'text-indigo-100'}>
                            Changed {s.edit.changed.length === 1 ? `line ${s.edit.changed[0].line}` : `${s.edit.changed.length} lines`} in {s.edit.projectName}
                          </div>
                          {!s.undone && (
                            <div className="flex gap-1.5 mt-1.5">
                              <button
                                type="button"
                                onClick={() => onShow(s.edit!.projectId, s.edit!.changed[0].id)}
                                className="h-7 px-3 rounded-lg bg-white/[0.07] text-[12px] text-slate-100 hover:bg-white/[0.14] cursor-default"
                              >
                                Show
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  onUndo(s.edit!.projectId, s.edit!.undoKey);
                                  setCurrent((r) => (r ? { ...r, steps: r.steps.map((x) => (x.id === s.id ? { ...x, undone: true } : x)) } : r));
                                }}
                                className="h-7 px-3 rounded-lg bg-gradient-to-r from-[#e08a6a] to-[#c9806f] text-[12px] font-semibold text-[#160d09] hover:brightness-110 cursor-default"
                              >
                                Undo
                              </button>
                            </div>
                          )}
                        </>
                      ) : s.done ? (
                        <span className={s.failed ? 'text-red-300/80' : 'text-slate-400'}>{s.doing[0].toUpperCase() + s.doing.slice(1)}</span>
                      ) : (
                        <span className="ai-dots text-slate-100">{s.doing[0].toUpperCase() + s.doing.slice(1)}</span>
                      )}
                    </div>
                    <span className="shrink-0 text-[11px] text-slate-600 tabular-nums">{clock(s.at - current.since)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
      </Smooth>
    );
  }

  return chip
    ? createPortal(
        // Bottom-right, out of the header, so it never covers tabs or buttons.
        <div className="fixed bottom-5 right-5 z-[61]">{chip}</div>,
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

/** The time now, once a second while `on`. */
function useNow(on: boolean) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!on) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [on]);
  return now;
}
