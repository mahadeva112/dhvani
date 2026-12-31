import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FileText, FolderOpen, Loader2, Plus } from 'lucide-react';
import type { BatchJob } from '../types';
import { ToolWindow, toolPrimaryButton, toolSecondaryButton } from './ToolWindow';
import { StableLabel } from './StableLabel';
import { projectName, projectWhen } from '../services/projects';
import { addSample, chooseSample, projectScripts, removeSample, sampleState, scriptIn, wordCount, type Samples } from '../services/sampleScripts';

/**
 * Sample script (2026-12-30, Mock A of docs/sample-script-mocks.html): the
 * script translations into the dub language are written like. The kept ones
 * are on the left, what one says on the right; a new one is pasted, opened
 * from a file or taken from a project. One is in use for a language, or none.
 */

const field =
  'w-full border border-slate-700 bg-slate-950/60 text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none focus:ring-4 focus:ring-indigo-500/15';
const miniButton = 'h-6 shrink-0 rounded-md border border-edge px-2 text-[11.5px] font-medium cursor-default disabled:opacity-40';

const Pick: React.FC<{ on: boolean; title: string; note: string; disabled?: boolean; onClick: () => void }> = ({ on, title, note, disabled, onClick }) => (
  <button
    type="button"
    role="radio"
    aria-checked={on}
    disabled={disabled}
    onClick={onClick}
    className={`flex w-full items-start gap-2.5 rounded-[11px] border p-2.5 text-left transition-colors cursor-default ${
      on ? 'border-indigo-500 bg-slate-900 ring-4 ring-indigo-500/10' : 'border-edge bg-slate-900 hover:bg-slate-800/60'
    }`}
  >
    <span className={`mt-0.5 flex h-[15px] w-[15px] shrink-0 items-center justify-center rounded-full border-[1.5px] ${on ? 'border-indigo-400' : 'border-slate-600'}`}>
      {on && <span className="h-[7px] w-[7px] rounded-full bg-indigo-400" />}
    </span>
    <span className="min-w-0">
      <span className="block break-words text-[13px] font-semibold text-slate-100">{title}</span>
      <span className="mt-0.5 block text-[11.5px] leading-snug text-slate-400">{note}</span>
    </span>
  </button>
);

export const SampleScriptWindow: React.FC<{
  onClose: () => void;
  language: string;
  samples: Samples | null;
  /** Why the samples could not be read, when they could not. */
  readError?: string | null;
  /** What the backend answered after a change. */
  onChanged: (samples: Samples) => void;
  projects: BatchJob[];
}> = ({ onClose, language, samples, readError, onChanged, projects }) => {
  const kept = samples?.samples ?? [];
  // The one looked at; undefined until the user picks: the one in use.
  const [picked, setPicked] = useState<string | null | undefined>(undefined);
  const viewed = kept.find((s) => s.id === (picked === undefined ? samples?.chosen : picked)) ?? null;
  // With none kept yet, the window opens on adding one.
  const [wantsToAdd, setWantsToAdd] = useState(false);
  const adding = Boolean(samples) && (wantsToAdd || kept.length === 0);
  const [draft, setDraft] = useState('');
  const [name, setName] = useState('');
  const [fromProject, setFromProject] = useState(false);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const state = useMemo(() => sampleState(draft, language), [draft, language]);
  const scripts = useMemo(() => (fromProject ? projectScripts(projects, language) : []), [fromProject, projects, language]);

  // Text not kept yet is only left by the close button or Cancel.
  const unkept = adding && Boolean(draft.trim());
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.stopPropagation();
      if (!unkept) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, unkept]);

  const run = async (call: () => Promise<Samples>, after: () => void) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      onChanged(await call());
      after();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That did not work. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const look = (id: string | null) => {
    setPicked(id);
    setWantsToAdd(false);
    setDeleting(false);
    setError(null);
  };
  const startAdding = () => {
    setWantsToAdd(true);
    setFromProject(false);
    setDeleting(false);
    setError(null);
  };
  const put = (text: string, called: string) => {
    setDraft(text);
    setName((now) => now.trim() || called.slice(0, 60));
    setFromProject(false);
    setError(null);
  };
  const openFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = /\.(txt|srt|vtt|json)$/i.test(file.name) ? scriptIn(await file.text()) : null;
      if (text === null) setError(`${file.name} is not a script Dhvani can read. Open a .txt, .srt or .vtt file, or paste the text.`);
      else put(text, file.name.replace(/\.[^.]+$/, ''));
    } catch {
      setError(`${file.name} could not be read.`);
    }
  };

  const keep = () => run(() => addSample(language, { name, text: draft }), onClose);
  const use = () => {
    const id = viewed?.id ?? null;
    if (id === (samples?.chosen ?? null)) return onClose();
    return run(() => chooseSample(language, id), onClose);
  };
  const remove = () => {
    if (!viewed) return;
    if (!deleting) return setDeleting(true);
    void run(() => removeSample(language, viewed.id), () => look(null));
  };

  const heading = 'min-w-0 flex-1 truncate text-[13.5px] font-semibold text-slate-100';

  return (
    <ToolWindow
      onClose={onClose}
      title="Sample script"
      subtitle={`A ${language} script to write like`}
      icon={FileText}
      tone="emerald"
      widthClassName="max-w-[60rem]"
      heightClassName="h-[39rem]"
      bodyScrolls={false}
      closeOnBackdrop={!unkept}
      footer={
        adding ? (
          <>
            <span className="flex-1" />
            {kept.length > 0 && (
              <button key="cancel" type="button" onClick={() => look(viewed?.id ?? null)} disabled={busy} className={toolSecondaryButton}>
                Cancel
              </button>
            )}
            <button key="keep" type="button" onClick={() => void keep()} disabled={!state.ok || busy || fromProject} className={toolPrimaryButton}>
              <StableLabel at={busy ? 1 : 0}>
                {['Keep and use', <React.Fragment key="busy"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /><span className="sr-only">Keep and use</span></React.Fragment>]}
              </StableLabel>
            </button>
          </>
        ) : (
          <>
            <span className="min-w-0 flex-1 text-[12.5px] text-slate-400">Kept on this computer. Every {language} translation Dhvani writes uses it, Dub many too.</span>
            <button key="use" type="button" onClick={() => void use()} disabled={!samples || busy} className={toolPrimaryButton}>
              {viewed ? 'Use this sample' : 'Use no sample'}
            </button>
          </>
        )
      }
    >
      <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto md:grid-cols-[18rem_minmax(0,1fr)] md:overflow-hidden">
        <div className="flex min-h-0 flex-col gap-1.5 border-b border-edge bg-slate-950/40 p-3.5 [scrollbar-width:thin] md:overflow-y-auto md:border-b-0 md:border-r">
          <div role="radiogroup" aria-label="Sample" className="flex flex-col gap-1.5">
            <Pick on={!adding && !viewed} title="No sample" note="The style alone decides" disabled={busy || !samples} onClick={() => look(null)} />
            {kept.map((s) => (
              <Pick
                key={s.id}
                on={!adding && s.id === viewed?.id}
                title={s.name}
                note={`${wordCount(s.text)}${s.id === samples?.chosen ? ' · in use' : ''}`}
                disabled={busy}
                onClick={() => look(s.id)}
              />
            ))}
          </div>
          {!adding && samples && (
            <button
              type="button"
              onClick={startAdding}
              disabled={busy}
              className="mt-1.5 flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-[9px] border border-dashed border-slate-600 text-[13px] font-medium text-slate-200 hover:bg-slate-800 cursor-default"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add a sample
            </button>
          )}
        </div>

        <div className="flex min-h-[22rem] min-w-0 flex-col gap-2.5 px-5 py-4 md:min-h-0">
          {!samples ? (
            <p role="status" className="flex items-center gap-2 text-[13px] text-slate-400">
              {readError ?? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading…
                </>
              )}
            </p>
          ) : adding ? (
            <>
              <h3 className={`${heading} flex-none!`}>{fromProject ? `Take the ${language} script of a project` : `New ${language} sample`}</h3>
              {fromProject ? (
                <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-width:thin]">
                  {scripts.length === 0 ? (
                    <p className="text-[12.5px] text-slate-400">No project has a {language} script yet.</p>
                  ) : (
                    <ul className="divide-y divide-edge rounded-xl border border-edge">
                      {scripts.map(({ job, lines, text }) => (
                        <li key={job.id}>
                          <button type="button" onClick={() => put(text, projectName(job))} className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left hover:bg-slate-800 cursor-default">
                            <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-slate-100">{projectName(job)}</span>
                            <span className="shrink-0 text-[12px] text-slate-400">{[`${lines} ${lines === 1 ? 'line' : 'lines'}`, projectWhen(job)].filter(Boolean).join(' · ')}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ) : (
                <textarea
                  autoFocus
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onPaste={(e) => {
                    // A whole subtitle file pasted into an empty box goes in without its timings.
                    const text = e.clipboardData.getData('text/plain');
                    const script = draft.trim() || !text.includes('-->') ? null : scriptIn(text);
                    if (script === null) return;
                    e.preventDefault();
                    setDraft(script);
                  }}
                  onDragOver={(e) => {
                    if (!e.dataTransfer.types.includes('Files')) return;
                    e.preventDefault();
                    setOver(true);
                  }}
                  onDragLeave={() => setOver(false)}
                  onDrop={(e) => {
                    setOver(false);
                    if (!e.dataTransfer.files.length) return;
                    e.preventDefault();
                    void openFile(e.dataTransfer.files[0]);
                  }}
                  placeholder={`Paste a ${language} script you like, or drop a file here`}
                  aria-label={`${language} sample script`}
                  className={`${field} min-h-0 flex-1 resize-none rounded-xl px-3.5 py-3 text-[15px] leading-[1.75] [scrollbar-width:thin] ${over ? 'border-indigo-400! bg-indigo-500/10!' : ''}`}
                />
              )}
              <input
                ref={fileRef}
                type="file"
                accept=".txt,.srt,.vtt,.json,text/plain"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  void openFile(file);
                }}
              />
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => fileRef.current?.click()} disabled={busy} className={toolSecondaryButton}>
                  <FolderOpen className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" /> Open file
                </button>
                <button type="button" onClick={() => setFromProject((on) => !on)} disabled={busy} className={toolSecondaryButton}>
                  <FileText className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" /> {fromProject ? 'Paste instead' : 'From a project'}
                </button>
              </div>
              {!fromProject && (
                <>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    maxLength={60}
                    placeholder="Name, e.g. Ep 8 final"
                    aria-label="Name of the sample"
                    className={`${field} h-9 shrink-0 rounded-[9px] px-3 text-[13px]`}
                  />
                  <p role={error ? 'alert' : 'status'} className={`text-[12px] ${error ? 'text-rose-200' : state.warn ? 'text-amber-300' : 'text-slate-400'}`}>{error ?? state.text}</p>
                </>
              )}
            </>
          ) : viewed ? (
            <>
              <div className="flex items-center gap-2.5">
                <h3 className={heading}>{viewed.name}</h3>
                <span className="shrink-0 text-[12px] text-slate-400">{wordCount(viewed.text)}</span>
                <button
                  type="button"
                  onClick={remove}
                  onBlur={() => setDeleting(false)}
                  disabled={busy}
                  aria-label={deleting ? `Click again to delete ${viewed.name}` : `Delete ${viewed.name}`}
                  className={`${miniButton} ${deleting ? 'border-red-500/40 bg-red-500/15 text-red-300' : 'text-slate-200 hover:bg-slate-800'}`}
                >
                  {deleting ? 'Delete?' : 'Delete'}
                </button>
              </div>
              <div tabIndex={0} aria-label={`The text of ${viewed.name}`} className="min-h-0 flex-1 overflow-y-auto whitespace-pre-wrap rounded-xl border border-edge bg-slate-950/60 px-4 py-3 text-[15px] leading-[1.75] text-slate-100 [scrollbar-width:thin]">
                {viewed.text}
              </div>
              <p className="text-[12.5px] leading-normal text-slate-400">
                <span className="font-medium text-slate-200">Followed:</span> its words, sentence shape and punctuation. <span className="font-medium text-slate-200">Never taken:</span> its sentences or facts. The meaning and the pauses come from your video.
              </p>
            </>
          ) : (
            <>
              <h3 className={`${heading} flex-none!`}>No sample</h3>
              <p className="text-[12.5px] leading-normal text-slate-400">Dhvani writes {language} from the style alone. Pick or add a {language} script you like, and it writes that way.</p>
            </>
          )}
          {error && !(samples && adding && !fromProject) && <p role="alert" className="rounded-lg bg-rose-500/10 px-3 py-2 text-[12.5px] text-rose-200">{error}</p>}
        </div>
      </div>
    </ToolWindow>
  );
};
