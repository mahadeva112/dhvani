import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FileText, FolderOpen, Loader2, Plus } from 'lucide-react';
import type { BatchJob } from '../../types';
import { toolPrimaryButton, toolSecondaryButton } from '../ToolWindow';
import { Select } from '../Select';
import { StableLabel } from '../StableLabel';
import { projectName, projectWhen } from '../../services/projects';
import { addSample, chooseSample, fetchSamples, projectScripts, removeSample, sampleState, scriptIn, wordCount, type Samples } from '../../services/sampleScripts';
import { fetchStyles } from '../../services/ownStyles';
import { field, partBody, partFoot, said, useUnkept } from './parts';

/**
 * The sample of a style: the script new ones are written like. A new one is
 * pasted, opened from a file or taken from a project. One is in use, or none.
 */
const NONE = 'none';

export const StyleSample: React.FC<{
  language: string;
  book: string;
  projects: BatchJob[];
  /** Told while a new sample is being written, so a click beside the window does not lose it. */
  onUnkept: (unkept: boolean) => void;
}> = ({ language, book, projects, onUnkept }) => {
  const [samples, setSamples] = useState<Samples | null>(null);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState('');
  const [name, setName] = useState('');
  const [fromProject, setFromProject] = useState(false);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setSamples(null);
    setAdding(false);
    setError(null);
    fetchSamples(language, { book, signal: controller.signal })
      .then(setSamples)
      .catch((err) => !controller.signal.aborted && setError(said(err)));
    return () => controller.abort();
  }, [language, book]);

  const kept = samples?.samples ?? [];
  const used = kept.find((s) => s.id === samples?.chosen) ?? null;
  const state = useMemo(() => sampleState(draft, language), [draft, language]);
  const scripts = useMemo(() => (fromProject ? projectScripts(projects, language) : []), [fromProject, projects, language]);
  const unkept = adding && Boolean(draft.trim());
  useUnkept(unkept, onUnkept);

  const run = async (call: () => Promise<Samples>, after?: () => void) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      setSamples(await call());
      setDeleting(false);
      after?.();
      // The line beside the style.
      void fetchStyles(language).catch(() => {});
    } catch (err) {
      setError(said(err));
    } finally {
      setBusy(false);
    }
  };
  const stopAdding = () => {
    setAdding(false);
    setDraft('');
    setName('');
    setFromProject(false);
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

  if (adding)
    return (
      <>
        <div className="flex min-h-0 flex-1 flex-col gap-2.5 px-5 py-4">
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => fileRef.current?.click()} disabled={busy} className={toolSecondaryButton}>
              <FolderOpen className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" /> Open file
            </button>
            <button type="button" onClick={() => setFromProject((on) => !on)} disabled={busy} className={toolSecondaryButton}>
              <FileText className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              <StableLabel at={fromProject ? 1 : 0} align="start">{['From a project', 'Paste instead']}</StableLabel>
            </button>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Name, e.g. Ep 8 final" aria-label="Name of the sample" className={`${field} h-9 min-w-[10rem] flex-1 rounded-[9px] px-3 text-[13px]`} />
          </div>
          {fromProject ? (
            <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-width:thin]">
              {scripts.length === 0 ? (
                <p className="text-[12.5px] text-slate-400">No project has a {language} script yet.</p>
              ) : (
                <ul className="divide-y divide-edge rounded-xl border border-edge">
                  {scripts.map(({ job, lines, text }) => (
                    <li key={job.id}>
                      <button type="button" onClick={() => put(text, projectName(job))} className="flex w-full cursor-default items-center gap-3 px-3.5 py-2.5 text-left hover:bg-slate-800">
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
        </div>
        <div className={partFoot}>
          <span role={error ? 'alert' : 'status'} className={`min-w-0 flex-1 truncate ${error ? 'text-rose-200' : state.warn ? 'text-amber-300' : ''}`} title={error ?? state.text}>{error ?? state.text}</span>
          <button type="button" onClick={stopAdding} disabled={busy} className={`${toolSecondaryButton} h-8!`}>Cancel</button>
          <button type="button" onClick={() => void run(() => addSample(language, { name, text: draft }, book), stopAdding)} disabled={!state.ok || busy || fromProject} className={`${toolPrimaryButton} h-8!`}>
            <StableLabel at={busy ? 1 : 0}>{['Keep and use', <Loader2 key="busy" className="h-4 w-4 animate-spin" aria-label="Keep and use" />]}</StableLabel>
          </button>
        </div>
      </>
    );

  return (
    <>
      <div className={`${partBody} flex flex-col gap-3 py-4`}>
        {!samples ? (
          <p role={error ? 'alert' : 'status'} className={`flex items-center gap-2 text-[13px] ${error ? 'text-rose-200' : 'text-slate-400'}`}>
            {error ?? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading…
              </>
            )}
          </p>
        ) : (
          <>
            <div className="flex shrink-0 items-center gap-2">
              <Select
                value={samples.chosen ?? NONE}
                onChange={(id) => void run(() => chooseSample(language, id === NONE ? null : id, book))}
                options={[{ value: NONE, label: 'No sample' }, ...kept.map((s) => ({ value: s.id, label: s.name, hint: wordCount(s.text) }))]}
                ariaLabel="The sample in use"
                disabled={busy}
                className="min-w-0 flex-1"
              />
              <button type="button" onClick={() => setAdding(true)} disabled={busy} className={toolSecondaryButton}>
                <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add a sample
              </button>
            </div>
            {used ? (
              <div tabIndex={0} aria-label={`The text of ${used.name}`} className="min-h-0 flex-1 overflow-y-auto whitespace-pre-wrap rounded-xl border border-edge bg-slate-950/60 px-4 py-3 text-[15px] leading-[1.75] text-slate-100 [scrollbar-width:thin]">
                {used.text}
              </div>
            ) : (
              <p className="text-[13px] leading-relaxed text-slate-400">Pick or add a {language} script you like, and new ones are written like it: its words, the shape of its sentences and its punctuation.</p>
            )}
          </>
        )}
      </div>
      <div className={partFoot}>
        <span role={error && samples ? 'alert' : undefined} className={`min-w-0 flex-1 truncate ${error && samples ? 'text-rose-200' : ''}`}>
          {error && samples ? error : 'Its sentences and facts are never copied. The meaning and the pauses come from your video.'}
        </span>
        {used && (
          <button
            type="button"
            onClick={() => (deleting ? void run(() => removeSample(language, used.id, book)) : setDeleting(true))}
            onBlur={() => setDeleting(false)}
            disabled={busy}
            aria-label={deleting ? `Click again to delete ${used.name}` : `Delete ${used.name}`}
            className={`${toolSecondaryButton} h-8! ${deleting ? 'border-red-500/40! text-red-300!' : ''}`}
          >
            <StableLabel at={deleting ? 1 : 0}>{['Delete', 'Delete?']}</StableLabel>
          </button>
        )}
      </div>
    </>
  );
};
