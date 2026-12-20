import React, { createContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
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

export const AiEditChip: React.FC<{
  run: (command: BridgeCommand) => Promise<unknown>;
  /** Takes back the call's change; `undoKey` names its undo step. */
  onUndo: (projectId: string, undoKey: string | null) => void;
  onShow: (projectId: string, cueId: string) => void;
}> = ({ run, onUndo, onShow }) => {
  const [working, setWorking] = useState<{ client: string; doing: string; at: number; since: number; count: number } | null>(null);
  const [stopped, setStopped] = useState(false);
  const [notice, setNotice] = useState<(EditAnswer & { client: string }) | null>(null);
  const stoppedRef = useRef(false);
  stoppedRef.current = stopped;
  /** Calls still running: the chip never goes while one is. */
  const busyRef = useRef(0);
  const runRef = useRef(run);
  runRef.current = run;

  useEffect(() => {
    const controller = new AbortController();
    const take = async (command: BridgeCommand) => {
      const refusal = accessRefusal(loadAiAccess(), command.tool, (command.args ?? {}) as Record<string, unknown>);
      if (refusal) throw new Error(refusal);
      if (stoppedRef.current) throw new Error('The user pressed Stop on AI edits in Dhvani. Ask them to allow AI edits again before going on.');
      const doing = DOING[command.tool] || 'working';
      setWorking((w) => ({ client: command.client, doing, at: Date.now(), since: w?.since ?? Date.now(), count: w?.count ?? 0 }));
      busyRef.current++;
      try {
        const result = await runRef.current(command);
        if (command.tool === 'edit_lines') {
          const answer = result as EditAnswer;
          if (answer?.changed?.length) {
            setNotice({ ...answer, client: command.client });
            setWorking((w) => (w ? { ...w, count: w.count + answer.changed.length } : w));
          }
        }
        return result;
      } finally {
        busyRef.current--;
        setWorking((w) => (w ? { ...w, at: Date.now() } : w));
      }
    };
    void runBridgeLoop(take, () => true, controller.signal);
    return () => controller.abort();
  }, []);

  // The chip goes once the AI app has been quiet a while.
  useEffect(() => {
    if (!working) return;
    const timer = window.setTimeout(() => {
      if (busyRef.current > 0) setWorking((w) => (w ? { ...w } : w)); // still running: wait again
      else setWorking(null);
    }, LINGER_MS);
    return () => window.clearTimeout(timer);
  }, [working]);

  return (
    <>
      {stopped ? (
        <button
          type="button"
          onClick={() => setStopped(false)}
          title="AI apps cannot change anything here until you allow them again."
          className="flex items-center gap-2 h-[34px] px-3 rounded-full border border-amber-800/70 bg-amber-950/30 text-xs text-amber-200 whitespace-nowrap cursor-default hover:bg-amber-900/30"
        >
          AI stopped · Allow again
        </button>
      ) : (
        working && (
          <div
            title={`${working.client} is ${working.doing} in Dhvani${working.count ? ` · ${working.count} lines changed` : ''}`}
            className="ai-glow min-w-0 max-w-[22rem]"
          >
            <div className="flex items-center gap-2 h-[31px] pl-2.5 pr-1 rounded-full bg-[#11142a] text-xs text-slate-100 whitespace-nowrap">
              <svg className="ai-spark w-3.5 h-3.5 shrink-0 text-[#d97757]" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M12 2l2.2 7.8L22 12l-7.8 2.2L12 22l-2.2-7.8L2 12l7.8-2.2z" />
              </svg>
              <span className="truncate min-w-0">
                <span className="font-medium">{working.client}</span>
                <span className="text-slate-400"> · {working.doing}…</span>
                {working.count > 0 && <span className="text-slate-400 tabular-nums"> · {working.count} lines</span>}
              </span>
              <Elapsed since={working.since} />
              <button
                type="button"
                onClick={() => {
                  setStopped(true);
                  setWorking(null);
                }}
                title="Stop the AI app changing anything here"
                className="h-[25px] px-2.5 rounded-full bg-white/[0.06] text-slate-200 hover:bg-red-500/25 hover:text-white cursor-default"
              >
                Stop
              </button>
            </div>
          </div>
        )
      )}
      {notice &&
        createPortal(
          <div
            role="status"
            className="fixed bottom-5 right-5 z-[60] flex items-center gap-3 rounded-xl border border-indigo-900/70 bg-[#141a2b] px-3.5 py-2.5 text-[12.5px] text-indigo-100 shadow-2xl"
          >
            <span>
              {notice.client} changed {notice.changed.length === 1 ? `line ${notice.changed[0].line}` : `${notice.changed.length} lines`} in {notice.projectName}
            </span>
            <button
              type="button"
              onClick={() => {
                onShow(notice.projectId, notice.changed[0].id);
              }}
              className="h-7 px-3 rounded-lg border border-indigo-800 text-[12px] text-indigo-100 hover:bg-indigo-900/40 cursor-default"
            >
              Show
            </button>
            <button
              type="button"
              onClick={() => {
                onUndo(notice.projectId, notice.undoKey);
                setNotice(null);
              }}
              className="h-7 px-3 rounded-lg bg-indigo-600/80 hover:bg-indigo-600 text-white text-[12px] font-medium cursor-default"
            >
              Undo
            </button>
            <button type="button" aria-label="Close" onClick={() => setNotice(null)} className="text-slate-400 hover:text-slate-100 cursor-default">
              <X className="w-4 h-4" />
            </button>
          </div>,
          document.body
        )}
    </>
  );
};

/** How long the AI app has been working in this run, as m:ss. */
const Elapsed: React.FC<{ since: number }> = ({ since }) => {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const s = Math.max(0, Math.floor((now - since) / 1000));
  return <span className="text-slate-400 tabular-nums shrink-0">{Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}</span>;
};
