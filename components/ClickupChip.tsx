import React, { useEffect, useState } from 'react';
import { Check, ExternalLink, FileText, Film, FolderOpen, ListChecks, Loader2, TriangleAlert, X } from 'lucide-react';
import { Select } from './Select';
import { StatusPill } from './ClickupTasks';
import { AnchoredPopover } from './AnchoredPopover';
import { openArchive } from './ArchiveWindow';
import { useArchive } from '../services/archive';
import { categoryById } from '../server/lib/archiveNamer.js';
import {
  CLICKUP_CHANGED_EVENT,
  dropTaskScript,
  hasScript,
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
import { StableLabel } from './StableLabel';

/*
 * The ClickUp task panel (Mock C, 2026-12-13), opened from the header's
 * Task menu on projects opened from a ClickUp task. It shows the
 * task in full (titles, type, language, due, links), the script waiting to be
 * placed, the Logs, and Log to ClickUp, which puts a line on top of the task's
 * Logs and moves its status only to the one picked.
 */

const KEEP = '__keep__';

const Row: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="flex items-start gap-3 py-1.5 border-b border-dashed border-slate-800 last:border-0 text-[12.5px]">
    <span className="w-24 shrink-0 text-slate-500">{label}</span>
    <span className="min-w-0 flex-1 text-slate-100 break-words">{children}</span>
  </div>
);

const LinkButton: React.FC<{ icon: React.ComponentType<{ className?: string }>; label: string; url: string }> = ({ icon: Icon, label, url }) => (
  <button
    type="button"
    onClick={() => openOutside(url)}
    className="h-7 px-2.5 rounded-lg border border-slate-700 hover:bg-slate-800 text-[11.5px] text-slate-200 inline-flex items-center gap-1.5 cursor-default"
  >
    <Icon className="w-3.5 h-3.5" /> {label}
  </button>
);

/** The ClickUp task's panel, opened from the header's Task menu. */
export const ClickupPanel: React.FC<{ job: BatchJob; anchor: HTMLElement | null; onClose: () => void }> = ({ job, anchor, onClose }) => {
  const link = job.clickup as ProjectClickup;
  const { plan } = useArchive();
  const open = true;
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
  const send = (detail: { clickup?: ProjectClickup; patch?: Partial<BatchJob> }) =>
    window.dispatchEvent(new CustomEvent(CLICKUP_CHANGED_EVENT, { detail: { jobId: job.id, ...detail } }));

  const log = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await logToClickup(link.taskId, text.trim(), moveTo !== KEEP ? moveTo : undefined);
      setTask(r.task);
      setLogged(true);
      setMoveTo(KEEP);
      send({ clickup: { ...link, status: r.task.status, statusColor: r.task.statusColor, loggedAt: Date.now() } });
    } catch (e: any) {
      setError(e?.message || 'ClickUp did not take the log.');
    } finally {
      setBusy(false);
    }
  };

  // The task's language and the project's, when an older Dhvani read them wrong.
  const taskLang = task?.language || '';
  const taskCode = task?.archive.fields.lang || '';
  const archiveLang = job.archive?.fields?.lang || '';
  const wrongLanguage = Boolean(task && taskLang && (job.language !== taskLang || (archiveLang && archiveLang !== taskCode)));
  const useTaskLanguage = () =>
    send({
      patch: {
        language: taskLang,
        ...(job.archive ? { archive: { ...job.archive, fields: { ...job.archive.fields, lang: taskCode } } } : {}),
      },
    });

  const logs = (task?.logs ?? '').split('\n').filter(Boolean);
  const cat = task ? categoryById(task.archive.category) : null;

  return (
    <>
      {open && (
        <AnchoredPopover anchor={anchor} onClose={onClose} width={460} height={640} label="ClickUp task">
          <div className="flex items-start gap-2 px-4 pt-3.5 pb-3 border-b border-slate-800">
            <span className="w-9 h-9 rounded-xl bg-violet-500/15 text-violet-300 flex items-center justify-center shrink-0">
              <ListChecks className="w-[18px] h-[18px]" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[14px] font-semibold text-slate-100 leading-snug">{task?.englishTitle || link.name}</span>
              <span className="mt-1 flex items-center gap-2">
                <StatusPill status={status} color={color} />
                {task?.due && (
                  <span className="text-[11.5px] text-slate-400">
                    due {new Date(`${task.due}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
                  </span>
                )}
              </span>
            </span>
            <button type="button" onClick={() => onClose()} aria-label="Close" className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/5 cursor-default">
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-3.5">
            {task === null && !error && (
              // As tall as what comes in its place, so the link buttons under it stay.
              <p className="min-h-[164px] flex items-center justify-center gap-2 text-[12.5px] text-slate-400">
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Reading the task…
              </p>
            )}

            {wrongLanguage && (
              <div className="flex items-center gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/[0.07] px-3 py-2.5">
                <TriangleAlert className="w-4 h-4 text-amber-300 shrink-0" />
                <span className="min-w-0 flex-1 text-[12px] text-amber-100">
                  The task is in {taskLang}; this project is set to {job.language || 'another language'}
                  {archiveLang && archiveLang !== taskCode ? ` (archive: ${archiveLang})` : ''}.
                </span>
                <button type="button" onClick={useTaskLanguage} className="h-7 px-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-amber-950 text-[11.5px] font-semibold cursor-default shrink-0">
                  Use {taskLang}
                </button>
              </div>
            )}

            {task && (
              <div>
                <Row label="Title">{task.localTitle || '—'}</Row>
                {task.thumbnailText && <Row label="Thumbnail">{task.thumbnailText}</Row>}
                <Row label="Type">
                  {task.kind || '—'}
                  {cat && <span className="text-slate-500"> · archive {cat.ref} {cat.id === 'instagram' ? 'Instagram' : 'Dubbed YouTube'}</span>}
                </Row>
                <Row label="Dub language">{taskLang || '—'}</Row>
                <Row label="Video">
                  <span className="font-mono text-[12px]">{task.video.id || '—'}</span>
                  {task.video.platform && <span className="text-slate-500"> · {task.video.platform === 'IG' ? 'Instagram' : 'YouTube'}</span>}
                </Row>
                <Row label="Archive">
                  <button type="button" onClick={openArchive} className="font-mono text-[11.5px] text-emerald-300 hover:underline text-left break-all cursor-default">
                    {plan.folder ?? 'Not named yet'}
                  </button>
                </Row>
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <LinkButton icon={ExternalLink} label="Open in ClickUp" url={link.url} />
              {(task?.link || link.link) && <LinkButton icon={Film} label="Original video" url={(task?.link || link.link)!} />}
              {task && hasScript(task) && <LinkButton icon={FolderOpen} label="Script folder" url={task.scriptLink} />}
            </div>

            {script && (
              <div className="flex items-center gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/[0.06] px-3 py-2.5">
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
                    onClose();
                  }}
                  className="h-7 px-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-amber-950 text-[11.5px] font-semibold cursor-default shrink-0"
                >
                  Place script
                </button>
              </div>
            )}

            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">Logs</p>
              <div className="rounded-lg bg-slate-950/70 border border-slate-800 px-2.5 py-2 font-mono text-[11px] leading-relaxed text-slate-300 max-h-40 overflow-y-auto">
                {logs.length ? (
                  logs.map((l, i) => (
                    <div key={i} className={`whitespace-pre-wrap break-words ${i === 0 && logged ? 'text-emerald-300' : ''}`}>
                      {l}
                    </div>
                  ))
                ) : (
                  <span className="text-slate-600">{task ? 'Nothing logged yet.' : '…'}</span>
                )}
              </div>
            </div>
          </div>

          <div className="px-4 py-3 border-t border-slate-800 bg-slate-950/40">
            <p className="flex items-center gap-2 mb-1">
              <span className="shrink-0 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Log to ClickUp</span>
              {/* On the heading's row: under the button it lifted the whole foot */}
              {error && (
                <span role="alert" className="min-w-0 flex items-center gap-1 text-[12px] text-rose-300" title={error}>
                  <TriangleAlert className="w-3.5 h-3.5 shrink-0" /> <span className="truncate">{error}</span>
                </span>
              )}
            </p>
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              spellCheck={false}
              className="w-full h-9 px-3 rounded-lg bg-slate-950/60 border border-slate-700 text-[12.5px] text-slate-100 focus:outline-none focus:border-violet-500/60"
            />
            <div className="mt-2 flex items-center gap-2">
              <Select
                value={moveTo}
                onChange={setMoveTo}
                ariaLabel="Move the task to"
                className="flex-1 min-w-0"
                options={[{ value: KEEP, label: `Status stays: ${status}` }, ...statuses.filter((s) => s.status !== status).map((s) => ({ value: s.status, label: `Move to ${s.status}` }))]}
              />
              <button
                type="button"
                onClick={() => void log()}
                disabled={busy || (!text.trim() && moveTo === KEEP) || !task}
                className="h-9 px-3.5 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-white text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-default shrink-0"
              >
                <StableLabel at={busy ? 1 : logged ? 2 : 0} className="gap-1.5">
                  <>Log to ClickUp</>
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> {logged ? 'Logged' : 'Log to ClickUp'}
                  </>
                  <>
                    <Check className="w-3.5 h-3.5" /> Logged
                  </>
                </StableLabel>
              </button>
            </div>
          </div>
        </AnchoredPopover>
      )}
    </>
  );
};
