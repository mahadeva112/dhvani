import React, { useMemo, useState } from 'react';
import { Check } from 'lucide-react';
import type { BatchJob } from '../../types';
import { toolPrimaryButton, toolSecondaryButton } from '../ToolWindow';
import type { OwnStyles } from '../../services/ownStyles';
import { projectName } from '../../services/projects';
import { styleSources, type StyleSource } from '../../services/styleMake';
import { field, partBody, partFoot } from './parts';

/** Makes an own style from the user's scripts: a name, and which scripts show it. */
export const StyleMake: React.FC<{
  language: string;
  projects: BatchJob[];
  common: OwnStyles['common'] | null;
  /** The open project, picked at first when it has a script. */
  openId?: string;
  busy: boolean;
  error: string | null;
  onMake: (name: string, picked: StyleSource[]) => void;
  onCancel: () => void;
}> = ({ language, projects, common, openId, busy, error, onMake, onCancel }) => {
  const sources = useMemo(() => styleSources(projects, language, projectName, common?.projects), [projects, language, common]);
  const [picked, setPicked] = useState<Record<string, boolean>>(() => (openId ? { [`project:${openId}`]: true } : {}));
  const [name, setName] = useState('');
  const chosen = sources.filter((s) => picked[s.key]);
  const ready = Boolean(name.trim()) && chosen.length > 0 && !busy;

  return (
    <form
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) onMake(name.trim(), chosen);
      }}
    >
      <div className={`${partBody} flex flex-col gap-4 py-4`}>
        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] font-semibold text-slate-200">Name</span>
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="For example, Sadhguru talks" className={`${field} h-9 rounded-[9px] px-3 text-[13px]`} />
        </label>
        <section className="flex flex-col gap-1.5">
          <h4 className="text-[13px] font-semibold text-slate-200">Scripts that are written your way</h4>
          <p className="text-[12.5px] leading-relaxed text-slate-400">Pick finished scripts of one kind. A talk and a narration are better as two styles.</p>
          {sources.length === 0 ? (
            <p className="py-2 text-[13px] text-slate-400">No project has a {language} script yet.</p>
          ) : (
            <ul className="divide-y divide-edge rounded-xl border border-edge">
              {sources.map((s) => {
                const on = Boolean(picked[s.key]);
                return (
                  <li key={s.key}>
                    <button type="button" role="checkbox" aria-checked={on} onClick={() => setPicked((now) => ({ ...now, [s.key]: !on }))} className="flex w-full cursor-default items-center gap-3 px-3.5 py-2.5 text-left hover:bg-slate-800/60">
                      <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${on ? 'border-indigo-400 bg-indigo-500' : 'border-slate-600 bg-slate-950'}`}>{on && <Check className="h-3 w-3 text-white" aria-hidden="true" />}</span>
                      <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-slate-100">{s.name}</span>
                      <span className="shrink-0 text-[12px] text-slate-400">
                        {s.job ? `${s.size.toLocaleString('en')} lines${s.corrected ? `, ${s.corrected.toLocaleString('en')} corrected` : ''}` : `${s.size.toLocaleString('en')} sentences learned before`}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
      <div className={partFoot}>
        <span role={error ? 'alert' : undefined} className={`min-w-0 flex-1 truncate ${error ? 'text-rose-200' : ''}`} title={error ?? undefined}>
          {error ?? 'The rules are read with your translation engine.'}
        </span>
        <button type="button" onClick={onCancel} disabled={busy} className={`${toolSecondaryButton} h-8!`}>Cancel</button>
        <button type="submit" disabled={!ready} className={`${toolPrimaryButton} h-8!`}>Make the style</button>
      </div>
    </form>
  );
};
