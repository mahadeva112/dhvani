import React, { useEffect, useRef, useState } from 'react';
import { Archive, ListChecks } from 'lucide-react';
import { ARCHIVE_CHANGED_EVENT, readArchiveStatus, useArchive } from '../services/archive';
import { openArchive } from './ArchiveWindow';
import { ClickupPanel } from './ClickupChip';
import type { BatchJob } from '../types';

/*
 * The header's Archive and ClickUp buttons (Mock A, 2026-12-13): two icons
 * beside Projects, on the right. Archive opens the Archive window and shows
 * how many files are in the folder; ClickUp (projects opened from a task)
 * opens the task panel and shows its status colour.
 */

/** How many of the archive's files are in the folder; null while off or unread. */
const useArchiveDone = () => {
  const { plan } = useArchive();
  const [done, setDone] = useState<number | null>(null);
  useEffect(() => {
    if (!plan.active || !plan.target) {
      setDone(null);
      return;
    }
    const read = () =>
      readArchiveStatus(plan.target!, plan.files)
        .then((s) => setDone(s.files.filter((f) => f.exists).length))
        .catch(() => setDone(null));
    read();
    window.addEventListener(ARCHIVE_CHANGED_EVENT, read);
    return () => window.removeEventListener(ARCHIVE_CHANGED_EVENT, read);
  }, [plan.active, plan.target, plan.files]);
  return done;
};

const iconButton = 'relative w-[34px] h-[34px] flex items-center justify-center rounded-[9px] border transition-colors cursor-default shrink-0';

export const TaskIcons: React.FC<{ job: BatchJob }> = ({ job }) => {
  const { archive, plan } = useArchive();
  const done = useArchiveDone();
  const clickupButton = useRef<HTMLButtonElement>(null);
  const [clickupOpen, setClickupOpen] = useState(false);
  const clickup = job.clickup ?? null;

  const on = Boolean(archive?.on && plan.active);
  const all = done !== null && done === plan.files.length;
  const archiveTip = on
    ? `Archive: ${plan.folder}${done !== null ? ` · ${done} of ${plan.files.length} files in the folder` : ''}`
    : archive?.on
      ? 'Archive is on, but its name or folder isn’t ready'
      : 'Archive: name the folder and send exports there';
  const statusColor = clickup?.statusColor && clickup.statusColor !== '#87909e' ? clickup.statusColor : '#a78bfa';
  const clickupTip = clickup ? `ClickUp: ${clickup.name} · ${clickup.status}` : '';

  return (
    <>
      <button
        type="button"
        onClick={openArchive}
        title={archiveTip}
        aria-label={archiveTip}
        className={`${iconButton} ${
          on
            ? 'border-emerald-500/40 bg-emerald-500/[0.08] text-emerald-300 hover:bg-emerald-500/15'
            : archive?.on
              ? 'border-amber-500/40 text-amber-300 hover:bg-amber-500/10'
              : 'border-edge text-slate-400 hover:text-slate-100 hover:bg-slate-800/60'
        }`}
      >
        <Archive className="w-4 h-4" aria-hidden="true" />
        {(on || archive?.on) && (
          <span
            className={`absolute -top-1 -right-1 min-w-[15px] h-[15px] px-[3px] rounded-full text-[9px] font-bold leading-[15px] text-center tabular-nums ring-2 ring-[#0f1013] ${
              !on ? 'bg-amber-400 text-amber-950' : all ? 'bg-emerald-400 text-emerald-950' : 'bg-slate-700 text-slate-200'
            }`}
            aria-hidden="true"
          >
            {!on ? '!' : (done ?? '')}
          </span>
        )}
      </button>

      {clickup && (
        <>
          <button
            ref={clickupButton}
            type="button"
            onClick={() => setClickupOpen((o) => !o)}
            title={clickupTip}
            aria-label={clickupTip}
            aria-expanded={clickupOpen}
            className={`${iconButton} ${
              clickupOpen ? 'border-violet-400/60 bg-violet-500/20 text-violet-100' : 'border-violet-500/40 bg-violet-500/[0.08] text-violet-300 hover:bg-violet-500/15'
            }`}
          >
            <ListChecks className="w-4 h-4" aria-hidden="true" />
            <span className="absolute -top-1 -right-1 w-[11px] h-[11px] rounded-full ring-2 ring-[#0f1013]" style={{ background: statusColor }} aria-hidden="true" />
          </button>
          {clickupOpen && <ClickupPanel job={job} anchor={clickupButton.current} onClose={() => setClickupOpen(false)} />}
        </>
      )}
    </>
  );
};
