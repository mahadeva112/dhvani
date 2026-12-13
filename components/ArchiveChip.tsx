import React, { useEffect, useState } from 'react';
import { Archive } from 'lucide-react';
import { ARCHIVE_CHANGED_EVENT, readArchiveStatus, useArchive } from '../services/archive';
import { openArchive } from './ArchiveWindow';

/*
 * The header's Archive chip (Mock A): the project's archive name and how many
 * of its files are in the folder; a quiet "Archive" while it is off. Opens the
 * Archive window.
 */
export const ArchiveChip: React.FC = () => {
  const { jobId, archive, plan } = useArchive();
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

  if (!jobId) return null;
  const on = Boolean(archive?.on && plan.active);
  const short = plan.folder && plan.folder.length > 26 ? `${plan.folder.slice(0, 24)}…` : plan.folder;
  return (
    <button
      type="button"
      onClick={openArchive}
      title={on ? `Exports go to ${plan.target}` : archive?.on ? 'Archive is on, but its name or folder isn’t ready' : 'Archive: name the folder and send exports there'}
      className={`hidden md:inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full border text-[11.5px] whitespace-nowrap shrink-0 cursor-default transition-colors ${
        on
          ? 'border-emerald-500/40 bg-emerald-500/[0.08] text-emerald-300 hover:bg-emerald-500/15'
          : archive?.on
            ? 'border-amber-500/40 text-amber-300 hover:bg-amber-500/10'
            : 'border-dashed border-slate-700 text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
      }`}
    >
      <Archive className="w-3.5 h-3.5" aria-hidden="true" />
      {on ? (
        <>
          <span className="font-mono text-emerald-100">{short}</span>
          {done !== null && (
            <span className={`ml-0.5 px-1.5 rounded-full text-[10.5px] font-semibold tabular-nums ${done === plan.files.length ? 'bg-emerald-500 text-emerald-950' : 'bg-emerald-500/20 text-emerald-300'}`}>
              {done}/{plan.files.length}
            </span>
          )}
        </>
      ) : (
        'Archive'
      )}
    </button>
  );
};
