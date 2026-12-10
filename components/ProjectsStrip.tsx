import React from 'react';
import { AlertCircle, Check, FolderOpen } from 'lucide-react';
import { BatchJob } from '../types';
import { jobStage, projectName, projectWhen } from '../services/projects';

const pill = 'shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap';

const StagePill: React.FC<{ job: BatchJob }> = ({ job }) => {
  const stage = jobStage(job);
  if (stage.kind === 'dubbed')
    return (
      <span className={`${pill} bg-emerald-500/15 text-emerald-300`}>
        <Check className="w-3 h-3" /> Dubbed
      </span>
    );
  if (stage.kind === 'review') return <span className={`${pill} bg-indigo-500/15 text-indigo-300`}>In review</span>;
  if (stage.kind === 'working')
    return (
      <span className={`${pill} bg-cyan-500/15 text-cyan-300`}>
        <span className="w-2.5 h-2.5 rounded-full border-[1.5px] border-current border-r-transparent animate-spin" />
        {stage.label}…
      </span>
    );
  if (stage.kind === 'error')
    return (
      <span className={`${pill} bg-rose-500/15 text-rose-300`} title={job.errorMsg || undefined}>
        <AlertCircle className="w-3 h-3" /> Failed
      </span>
    );
  return <span className={`${pill} border border-slate-700 text-slate-400`}>Not started</span>;
};

interface ProjectsStripProps {
  /** Every saved project. */
  projects: BatchJob[];
  /** Opens one project (Open last). */
  onOpenProject?: (id: string) => void;
  /** Opens Your projects, the full window. */
  onOpenAll: () => void;
}

/**
 * Pro's first page, under the drop area and exactly its width (Mock C,
 * 2026-12-10): the header's Projects button, with the project last worked on
 * one click away.
 */
export const ProjectsStrip: React.FC<ProjectsStripProps> = ({ projects, onOpenProject, onOpenAll }) => {
  // The one worked on last, not the one made last.
  const last = projects.reduce<BatchJob | null>(
    (best, job) => (!best || (job.updatedAt ?? job.createdAt ?? 0) > (best.updatedAt ?? best.createdAt ?? 0) ? job : best),
    null
  );
  const when = last ? projectWhen(last) : '';
  return (
    <section
      aria-label="Your projects"
      className="flex flex-wrap sm:flex-nowrap items-center gap-3.5 min-w-0 px-3.5 py-3 rounded-2xl border border-edge bg-slate-900"
    >
      <span className="w-10 h-10 shrink-0 rounded-xl bg-slate-950/60 border border-edge text-slate-400 flex items-center justify-center">
        <FolderOpen className="w-[18px] h-[18px]" />
      </span>
      <span className="shrink-0 whitespace-nowrap">
        <span className="text-[14px] font-semibold text-slate-100">Projects</span>
        <span className="text-[12.5px] text-slate-400"> · {projects.length === 0 ? 'none yet' : `${projects.length} saved`}</span>
      </span>
      <span className="hidden sm:block w-px h-8 bg-edge shrink-0" aria-hidden="true" />
      <span className="flex-1 min-w-0 flex items-center gap-2">
        {last ? (
          <>
            <span className="shrink-0 text-[12.5px] text-slate-400">Last:</span>
            <span className="min-w-0 truncate text-[13px] font-semibold text-slate-100" title={projectName(last)}>
              {projectName(last)}
            </span>
            {when && <span className="shrink-0 text-[12.5px] text-slate-400 whitespace-nowrap">· {when}</span>}
            <StagePill job={last} />
          </>
        ) : (
          <span className="text-[12.5px] text-slate-500 truncate">Every dub you start is kept here until you delete it.</span>
        )}
      </span>
      {last && onOpenProject && (
        <button
          type="button"
          onClick={() => onOpenProject(last.id)}
          className="shrink-0 h-9 px-3.5 rounded-lg border border-edge bg-slate-950/60 hover:bg-slate-800 text-[13px] font-medium text-slate-200 hover:text-white transition-colors cursor-default"
          title={`Open ${projectName(last)}`}
        >
          Open last
        </button>
      )}
      <button
        type="button"
        onClick={onOpenAll}
        aria-haspopup="dialog"
        className="shrink-0 h-9 px-3.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[13px] font-semibold transition-colors cursor-default"
      >
        All projects
      </button>
    </section>
  );
};
