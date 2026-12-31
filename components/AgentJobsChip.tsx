import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Circle, X } from 'lucide-react';
import { cancelAgentJob, listAgentJobs, type AgentJob } from '../services/agentJobs';

/**
 * Dubs an AI app is making through Dhvani (Mock B): a chip in the header while
 * one runs (which app, the file, the language, how far), a small card with its
 * steps and Stop on a click, and a notice with Open when it is done. Each
 * finished dub is made a project here once (`onImport`), the same as one made
 * by hand.
 */

const FAST_MS = 2000;
const SLOW_MS = 10000;

export const AgentJobsChip: React.FC<{
  /** Makes the finished dub a project; answers its id, or null when another window took it. */
  onImport: (jobId: string) => Promise<string | null>;
  onOpen: (projectId: string) => void;
}> = ({ onImport, onOpen }) => {
  const [jobs, setJobs] = useState<AgentJob[]>([]);
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState<{ job: AgentJob; projectId: string | null; error?: string } | null>(null);
  const importing = useRef(new Set<string>());
  const onImportRef = useRef(onImport);
  onImportRef.current = onImport;

  useEffect(() => {
    let live = true;
    let timer = 0;
    const tick = async () => {
      const list = await listAgentJobs();
      if (!live) return;
      if (list === null) {
        // Not reachable now (or no such routes here): ask again much later.
        timer = window.setTimeout(tick, SLOW_MS * 3);
        return;
      }
      setJobs(list);
      for (const job of list) {
        if (job.state !== 'done' || job.imported || importing.current.has(job.jobId)) continue;
        importing.current.add(job.jobId);
        onImportRef
          .current(job.jobId)
          .then((projectId) => projectId && live && setNotice({ job, projectId }))
          .catch((err) => live && setNotice({ job, projectId: null, error: err instanceof Error ? err.message : String(err) }));
      }
      const running = list.some((job) => job.state === 'running');
      timer = window.setTimeout(tick, running ? FAST_MS : SLOW_MS);
    };
    void tick();
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, []);

  const running = jobs.find((job) => job.state === 'running') || null;
  useEffect(() => {
    if (!running) setOpen(false);
  }, [running]);

  return (
    <>
      {running && (
        <div className="relative">
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            aria-label={`${running.client} is dubbing ${running.name} into ${running.targetLanguage}, ${running.percent}%`}
            title={`${running.client} is dubbing ${running.name} into ${running.targetLanguage} · ${running.percent}%. Click for the steps.`}
            className={`w-[30px] h-[30px] shrink-0 grid place-items-center rounded-lg transition-colors cursor-default ${open ? 'bg-white/[0.12]' : 'bg-white/[0.06] hover:bg-white/[0.12]'}`}
          >
            {/* A ring that fills, always as wide: the names and the per cent, on hover and in the card, moved the header with every step */}
            <span
              aria-hidden="true"
              className="block w-[17px] h-[17px] rounded-full [mask:radial-gradient(circle,transparent_5px,#000_5.6px)]"
              style={{ background: `conic-gradient(var(--color-indigo-300) ${running.percent}%, #43464f 0)` }}
            />
          </button>
          {open && (
            <div className="absolute right-0 top-[40px] z-50 w-[22rem] rounded-xl border border-edge bg-[#111318] shadow-2xl p-3 grid gap-2.5">
              <div className="flex items-center justify-between text-[13px] font-semibold text-slate-100">
                <span className="truncate">
                  {running.name} · {running.targetLanguage}
                </span>
                <span className="font-mono tabular-nums text-slate-300">{running.percent}%</span>
              </div>
              <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                <div className="h-full bg-indigo-500 transition-[width] duration-500" style={{ width: `${running.percent}%` }} />
              </div>
              <div className="grid gap-1 text-[12px]">
                {running.steps.map((step) => (
                  <div key={step.phase} className={`flex items-center gap-2 ${step.done ? 'text-emerald-300' : 'text-slate-100'}`}>
                    {step.done ? <Check className="w-3.5 h-3.5" /> : <Circle className="w-3 h-3 fill-current" />}
                    <span>{step.done ? step.label : running.message || step.label}</span>
                  </div>
                ))}
              </div>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void cancelAgentJob(running.jobId).catch(() => {})}
                  className="h-7 px-3 rounded-lg border border-slate-700 text-[12px] text-slate-200 hover:bg-slate-800 cursor-default"
                >
                  Stop
                </button>
                <span className="flex-1" />
                <span className="text-[11px] text-slate-500">Started from {running.client}</span>
              </div>
            </div>
          )}
        </div>
      )}
      {notice &&
        createPortal(
          <div
            role="status"
            className={`fixed bottom-5 right-5 z-[60] flex items-center gap-3 rounded-xl border px-3.5 py-2.5 text-[12.5px] shadow-2xl ${
              notice.error ? 'border-rose-900/70 bg-[#201114] text-rose-200' : 'border-emerald-900/70 bg-[#11201b] text-emerald-100'
            }`}
          >
            <span>
              {notice.error
                ? `${notice.job.name} · ${notice.job.targetLanguage} could not be opened here: ${notice.error}`
                : `${notice.job.name} · ${notice.job.targetLanguage} is dubbed · ${notice.job.client}`}
            </span>
            {notice.projectId && (
              <button
                type="button"
                onClick={() => {
                  onOpen(notice.projectId as string);
                  setNotice(null);
                }}
                className="h-7 px-3 rounded-lg bg-emerald-600/80 hover:bg-emerald-600 text-white text-[12px] font-medium cursor-default"
              >
                Open
              </button>
            )}
            <button type="button" aria-label="Close" onClick={() => setNotice(null)} className="text-slate-400 hover:text-slate-100 cursor-default">
              <X className="w-4 h-4" />
            </button>
          </div>,
          document.body
        )}
    </>
  );
};
