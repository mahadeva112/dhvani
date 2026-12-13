import React from 'react';
import { Archive } from 'lucide-react';
import { Select } from './Select';
import { updateArchive, useArchive, type ArchiveRole } from '../services/archive';
import { openArchive } from './ArchiveWindow';

/*
 * Mock C: one line in an export window saying where this export goes, the
 * project's archive folder or wherever the user picks, and switching it.
 * The choice is the project's (Archive's switch), so every export follows it.
 */
export const ArchiveSaveTo: React.FC<{ role: ArchiveRole; className?: string }> = ({ role, className = '' }) => {
  const { jobId, archive, plan } = useArchive();
  if (!jobId) return null;
  const file = plan.files.find((f) => f.role === role);
  const ready = Boolean(plan.target && plan.folder && plan.issues.every((i) => i.level !== 'error') && file);
  const on = Boolean(archive?.on && ready);
  return (
    <div
      className={`flex items-center gap-2 pl-1.5 pr-2.5 py-1.5 rounded-xl border text-[12px] min-w-0 transition-colors ${
        on ? 'border-emerald-500/30 bg-emerald-500/[0.07]' : 'border-slate-800 bg-slate-950/40'
      } ${className}`}
    >
      <span className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${on ? 'bg-emerald-500/15 text-emerald-300' : 'bg-slate-800 text-slate-400'}`}>
        <Archive className="w-3.5 h-3.5" aria-hidden="true" />
      </span>
      <span className="text-slate-400 shrink-0">Save to</span>
      {ready ? (
        <Select
          size="sm"
          value={on ? 'archive' : 'ask'}
          onChange={(v) => archive && updateArchive({ ...archive, on: v === 'archive' })}
          options={[
            { value: 'archive', label: `Archive · ${file!.folder}`, description: 'Named for Archives, into the project’s archive folder' },
            { value: 'ask', label: 'Ask where to save', description: 'As always' },
          ]}
          ariaLabel="Where this export goes"
          menuWidth={300}
          className="shrink-0"
        />
      ) : (
        <button type="button" onClick={openArchive} className="text-indigo-300 hover:text-indigo-200 cursor-default shrink-0">
          {archive ? 'Finish the archive name' : 'Set up the archive'}
        </button>
      )}
      {on && (
        <span className="font-mono text-[11px] text-emerald-200/70 truncate ml-auto" title={file!.name}>
          {file!.name}
        </span>
      )}
    </div>
  );
};
