import React, { useEffect, useState } from 'react';
import { Check, ExternalLink, FileText, ListChecks, Loader2, TriangleAlert, X } from 'lucide-react';
import { Select } from './Select';
import { StatusPill } from './ClickupTasks';
import { useArchive } from '../services/archive';
import {
  CLICKUP_CHANGED_EVENT,
  dropTaskScript,
  logToClickup,
  openOutside,
  pasteScript,
  readClickupTask,
  taskScriptFor,
  type ClickupStatus,
  type ClickupTask,
  type ProjectClickup,
} from '../services/clickup';
import type { BatchJob } from '../types';

/*
 * The header's ClickUp chip (Mock C, 2026-12-13), beside Archive, on projects
 * opened from a ClickUp task: the task's status; a panel with its Logs, the
 * script waiting to be placed, and Log to ClickUp, which puts a line on top of
 * the task's Logs and moves its status only to the one picked.
 */

const KEEP = '__keep__';

export const ClickupChip: React.FC<{ job: BatchJob }> = ({ job }) => {
  const link = job.clickup as ProjectClickup;
  const { plan } = useArchive();
  const [open, setOpen] = useState(false);
  const [task, setTask] = useState<ClickupTask | null>(null);
  const [statuses, setStatuses] = useState<ClickupStatus[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [moveTo, setMoveTo] = useState(KEEP);
  const [busy, setBusy] = useState(false);
  const [logged, setLogged] = useState(false);
  const script = taskScriptFor(job.id);
  const transcribed = (job.segments?.length ?? 0) > 0;

  useEffect(() => {
    if (!open) return;
    setError(null);
    setLogged(false);
    setMoveTo(KEEP);
    setText(plan.folder ? `🎙 Dub done in Dhvani → ${plan.folder}` : '🎙 Dub done in Dhvani');
    readClickupTask(link.taskId)
      .then((r) => {
        setTask(r.task);
        setStatuses(r.statuses);
      })
      .catch((e) => setError(e?.message || 'ClickUp could not be read.'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, link.taskId]);

  const status = task?.status ?? link.status;
  const color = task?.statusColor ?? link.statusColor;
  const changed = (next: Partial<ProjectClickup>) =>
    window.dispatchEvent(new CustomEvent(CLICKUP_CHANGED_EVENT, { detail: { jobId: job.id, clickup: { ...link, ...next } } }));

  const log = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await logToClickup(link.taskId, text.trim(), moveTo !== KEEP ? moveTo : undefined);
      setTask(r.task);
      setLogged(true);
      setMoveTo(KEEP);
      changed({ status: r.task.status, statusColor: r.task.statusColor, loggedAt: Date.now() });
    } catch (e: any) {
      setError(e?.message || 'ClickUp did not take the log.');
    } finally {
      setBusy(false);
    }
  };

  const logs = (task?.logs ?? '').split('\n').filter(Boolean).slice(0, 6);

  return (
    <span className="relative hidden md:inline-flex shrink-0">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        title={`ClickUp task: ${link.name}`}
        aria-expanded={open}
        className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full border border-violet-500/40 bg-violet-500/[0.08] text-violet-200 hover:bg-violet-500/15 text-[11.5px] whitespace-nowrap cursor-default"
      >
        <ListChecks className="w-3.5 h-3.5" aria-hidden="true" />
        ClickUp
        <span className="text-violet-300/80 capitalize">· {status}</span>
        {script && transcribed && <span className="w-1.5 h-1.5 rounded-full bg-amber-400" aria-label="A script is waiting" />}
      </button>

      {open && (
        <>
          <span className="fixed inset-0 z-[60]" onClick={() => setOpen(false)} aria-hidden="true" />
          <div
            role="dialog"
            aria-label="ClickUp task"
            className="absolute left-0 top-9 z-[61] w-[26rem] rounded-2xl border border-slate-700 bg-slate-900/[0.98] backdrop-blur shadow-2xl shadow-black/60 p-3.5"
          >
            <div className="flex items-start gap-2">
              <span className="min-w-0 flex-1">
                <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">ClickUp task</span>
                <span className="block text-[13.5px] font-semibold text-slate-100 leading-snug mt-0.5">{link.name}</span>
              </span>
              <button type="button" onClick={() => openOutside(link.url)} title="Open in ClickUp" aria-label="Open in ClickUp" className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/5 cursor-default">
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/5 cursor-default">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="mt-2">
              <StatusPill status={status} color={color} />
            </div>

            {script && (
              <div className="mt-3 flex items-center gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/[0.06] px-3 py-2">
                <FileText className="w-4 h-4 text-amber-300 shrink-0" />
                <span className="min-w-0 flex-1 text-[12px] text-amber-100">
                  <span className="block truncate">{script.name}</span>
                  <span className="block text-amber-200/70">{transcribed ? 'Ready to place on the lines.' : 'Placed after Transcribe.'}</span>
                </span>
                <button
                  type="button"
                  disabled={!transcribed}
                  onClick={() => {
                    pasteScript({ file: script });
                    dropTaskScript(job.id);
                    setOpen(false);
                  }}
                  className="h-7 px-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-amber-950 text-[11.5px] font-semibold cursor-default"
                >
                  Place script
                </button>
              </div>
            )}

            <p className="mt-3 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Logs</p>
            <div className="mt-1 rounded-lg bg-slate-950/70 border border-slate-800 px-2.5 py-2 font-mono text-[11px] leading-relaxed text-slate-400 min-h-[3rem]">
              {task === null && !error ? (
                <span className="inline-flex items-center gap-1.5">
                  <Loader2 className="w-3 h-3 animate-spin" /> Reading…
                </span>
              ) : logs.length ? (
                logs.map((l, i) => (
                  <div key={i} className={`truncate ${i === 0 && logged ? 'text-emerald-300' : ''}`} title={l}>
                    {l}
                  </div>
                ))
              ) : (
                <span className="text-slate-600">Nothing logged yet.</span>
              )}
            </div>

            <p className="mt-3 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Log to ClickUp</p>
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              spellCheck={false}
              className="mt-1 w-full h-9 px-3 rounded-lg bg-slate-950/60 border border-slate-700 text-[12.5px] text-slate-100 focus:outline-none focus:border-violet-500/60"
            />
            <div className="mt-2 flex items-center gap-2">
              <span className="text-[12px] text-slate-400 shrink-0">Status</span>
              <Select
                value={moveTo}
                onChange={setMoveTo}
                ariaLabel="Move the task to"
                className="flex-1 min-w-0"
                options={[{ value: KEEP, label: `Keep: ${status}` }, ...statuses.filter((s) => s.status !== status).map((s) => ({ value: s.status, label: `Move to ${s.status}` }))]}
              />
              <button
                type="button"
                onClick={() => void log()}
                disabled={busy || (!text.trim() && moveTo === KEEP) || !task}
                className="h-9 px-3.5 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-white text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-default shrink-0"
              >
                {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : logged ? <Check className="w-3.5 h-3.5" /> : null}
                {logged ? 'Logged' : 'Log to ClickUp'}
              </button>
            </div>
            {error && (
              <p className="mt-2 flex items-start gap-1.5 text-[12px] text-rose-300">
                <TriangleAlert className="w-3.5 h-3.5 shrink-0 mt-px" /> {error}
              </p>
            )}
          </div>
        </>
      )}
    </span>
  );
};
