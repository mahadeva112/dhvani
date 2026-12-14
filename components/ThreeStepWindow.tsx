import React, { useEffect, useMemo, useState } from 'react';
import { ListOrdered, Loader2, Pencil } from 'lucide-react';
import { ToolWindow, toolPrimaryButton, toolSecondaryButton, toolTextButton } from './ToolWindow';
import { Select, languageOptions } from './Select';
import { diffWords } from '../services/wordDiff';
import {
  NOTE_KINDS,
  STEP_MODEL_ROWS,
  continueThreeStep,
  fetchStepModelChoices,
  loadStepModels,
  saveStepModels,
  shortModel,
  loadNotes,
  noteCount,
  partRange,
  saveNotes,
  stepText,
  withScriptPart,
  type StepModels,
  type ThreeStepNotes,
} from '../services/threeStep';
import type { AudioSegment, ThreeStepPart, ThreeStepRun } from '../types';

/**
 * 3-Step Script window (2026-12-14). Steps: the team's three prompts side by
 * side for one part of the script, each step's changes from the one before
 * marked, any step's text editable and run again from there (the lines of
 * that part change as one Undo step in Review). Language notes: the team's
 * settled words per language, written into the prompts' LANGUAGE NOTES.
 * Models: the model each step runs on (the app's own unless one is picked).
 */

export type ThreeStepTab = 'steps' | 'notes' | 'models';

const STEP_NAMES: Record<1 | 2 | 3, string> = { 1: 'Step 1 · Translate', 2: 'Step 2 · Review', 3: 'Step 3 · Proof & shorten' };
const RUN_LABEL: Record<1 | 2 | 3, string> = { 1: 'Run Steps 2–3 from here', 2: 'Run Step 3 from here', 3: 'Place on the lines' };

const Changes: React.FC<{ before: string; after: string }> = ({ before, after }) => (
  <>
    {diffWords(before, after).map((part, i) =>
      part.type === 'same' ? (
        <span key={i}>{part.text}</span>
      ) : part.type === 'ins' ? (
        <span key={i} className="rounded-sm bg-emerald-500/15 text-emerald-200">{part.text}</span>
      ) : (
        <span key={i} className="rounded-sm text-rose-300/70 line-through decoration-rose-400/60">{part.text}</span>
      )
    )}
  </>
);

/** Words added or taken out between two steps. */
const changedWords = (before: string, after: string) =>
  diffWords(before, after)
    .filter((p) => p.type !== 'same')
    .reduce((n, p) => n + p.text.split(/\s+/).filter(Boolean).length, 0);

/** Step 3's script has no English speaker headings ("Sadhguru:"); they are left out of its comparison too. */
const withoutHeadings = (text: string) => text.replace(/^[ \t]*[A-Za-z][A-Za-z0-9 .'-]{0,30}:[ \t]*/gm, '');

export const ThreeStepWindow: React.FC<{
  onClose: () => void;
  initialTab?: ThreeStepTab;
  run: ThreeStepRun | null;
  segments: AudioSegment[];
  targetLanguage: string;
  languages: Parameters<typeof languageOptions>[0];
  /** Puts a part's new lines in (one Undo step) and keeps its new steps. */
  onApply: (lines: { id: string; text: string }[], run: ThreeStepRun) => void;
}> = ({ onClose, initialTab = 'steps', run, segments, targetLanguage, languages, onApply }) => {
  const [tab, setTab] = useState<ThreeStepTab>(initialTab);
  const parts = run?.parts ?? [];
  const [partIndex, setPartIndex] = useState(0);
  const part: ThreeStepPart | undefined = parts[partIndex];
  const [showChanges, setShowChanges] = useState(true);
  const [editing, setEditing] = useState<1 | 2 | 3 | null>(null);
  const [draft, setDraft] = useState('');
  const [running, setRunning] = useState<1 | 2 | 3 | null>(null);
  const [message, setMessage] = useState<{ kind: 'done' | 'error'; text: string } | null>(null);
  const [abort, setAbort] = useState<AbortController | null>(null);

  // Language notes: the window's language first, any other one on request.
  const [notesLanguage, setNotesLanguage] = useState(targetLanguage);
  const [notes, setNotes] = useState<ThreeStepNotes>(() => loadNotes(targetLanguage));
  const [savedNotes, setSavedNotes] = useState<ThreeStepNotes>(() => loadNotes(targetLanguage));
  const notesDirty = NOTE_KINDS.some(({ key }) => notes[key] !== savedNotes[key]);
  useEffect(() => {
    const kept = loadNotes(notesLanguage);
    setNotes(kept);
    setSavedNotes(kept);
  }, [notesLanguage]);

  useEffect(() => () => abort?.abort(), [abort]);

  // Models: saved the moment one is picked; the list is what the gateway offers.
  const [stepModels, setStepModels] = useState<StepModels>(loadStepModels);
  const [choices, setChoices] = useState<{ defaults: string[]; available: string[] } | null>(null);
  const [choicesError, setChoicesError] = useState('');
  useEffect(() => {
    if (tab !== 'models' || choices) return;
    const controller = new AbortController();
    fetchStepModelChoices({ signal: controller.signal })
      .then((c) => setChoices({ defaults: c.defaults || [], available: c.available || [] }))
      .catch((err) => !controller.signal.aborted && setChoicesError(err instanceof Error ? err.message : 'The model list did not load.'));
    return () => controller.abort();
  }, [tab, choices]);
  const pickModel = (key: keyof StepModels, value: string) => {
    const next = { ...stepModels, [key]: value };
    setStepModels(next);
    saveStepModels(next);
  };
  const pickedCount = Object.values(stepModels).filter(Boolean).length;

  const texts = useMemo(() => (part ? { 1: stepText(part, 1), 2: stepText(part, 2), 3: stepText(part, 3) } : null), [part]);
  const range = part ? partRange(part, segments) : null;
  const sameLanguage = !run || run.targetLanguage === targetLanguage;
  const draftChanged = editing !== null && texts !== null && draft.trim() !== texts[editing].trim();

  const startEdit = (step: 1 | 2 | 3) => {
    if (!texts) return;
    setEditing(step);
    setDraft(texts[step]);
    setMessage(null);
  };

  const runFrom = async (step: 1 | 2 | 3) => {
    if (!run || !part || !texts) return;
    const edited = editing === step ? draft : texts[step];
    const given = {
      step1: step === 1 ? withScriptPart(part.step1, 1, edited) : part.step1,
      step2: step === 2 ? withScriptPart(part.step2, 2, edited) : part.step2,
      step3: step === 3 ? edited.trim() : part.step3,
    };
    const controller = new AbortController();
    setAbort(controller);
    setRunning(step);
    setMessage(null);
    try {
      const out = await continueThreeStep(segments, part, { targetLanguage: run.targetLanguage, from: (step + 1) as 2 | 3 | 4, texts: given, talkRate: run.talkRate, signal: controller.signal });
      if (controller.signal.aborted) return;
      const lines = Object.entries(out.translations).map(([id, text]) => ({ id, text }));
      const nextParts = parts.map((p, i) => (i === partIndex ? { ...out.steps, cueIds: p.cueIds, gapAfter: p.gapAfter } : p));
      onApply(lines, { ...run, parts: nextParts, at: Date.now() });
      setEditing(null);
      setMessage({ kind: 'done', text: `${lines.length} line${lines.length === 1 ? '' : 's'}${range ? ` (${range.first}–${range.last})` : ''} updated. Ctrl+Z in Review puts them back.` });
    } catch (err) {
      if (!controller.signal.aborted) setMessage({ kind: 'error', text: err instanceof Error ? err.message : 'That did not run. Nothing was changed.' });
    } finally {
      setRunning(null);
      setAbort(null);
    }
  };

  const tabButton = (value: ThreeStepTab, label: React.ReactNode) => (
    <button
      type="button"
      onClick={() => setTab(value)}
      className={`h-7 px-3 rounded-md text-[12.5px] font-medium transition-colors cursor-default ${tab === value ? 'bg-slate-700 text-slate-100' : 'text-slate-400 hover:text-slate-100'}`}
    >
      {label}
    </button>
  );
  const count = noteCount(loadNotes(targetLanguage));

  const stepsBody = !run || !part || !texts ? (
    <div className="flex flex-1 items-center justify-center p-8 text-center text-[13px] text-slate-400">
      Translate with the <span className="mx-1 text-slate-200">3-Step Script</span> mode, and each step of the team's prompts shows here.
    </div>
  ) : (
    <div className="flex min-h-0 flex-1 flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center gap-3">
        {parts.length > 1 && (
          <Select
            ariaLabel="Part of the script"
            value={String(partIndex)}
            onChange={(v) => {
              setPartIndex(Number(v));
              setEditing(null);
              setMessage(null);
            }}
            options={parts.map((p, i) => {
              const r = partRange(p, segments);
              return { value: String(i), label: `Part ${i + 1}`, hint: r ? `lines ${r.first}–${r.last}` : `${p.cueIds.length} lines` };
            })}
            size="sm"
            className="w-48"
            disabled={running !== null}
          />
        )}
        {parts.length === 1 && range && <span className="text-[12.5px] text-slate-400">Lines {range.first}–{range.last}</span>}
        <label className="inline-flex items-center gap-2 text-[12.5px] text-slate-300">
          <input type="checkbox" checked={showChanges} onChange={(e) => setShowChanges(e.target.checked)} className="accent-indigo-500" />
          Mark each step's changes
        </label>
        {!sameLanguage && <span className="text-[12px] text-amber-300">These steps are for {run.targetLanguage}; the project is now {targetLanguage}.</span>}
        {part.placedByTime && <span className="text-[12px] text-amber-300">The lines were cut by time share: check where each line breaks.</span>}
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-3 gap-3">
        {([1, 2, 3] as const).map((step) => {
          const before = step === 1 ? null : step === 3 ? withoutHeadings(texts[2]) : texts[1];
          const isEditing = editing === step;
          return (
            <section key={step} className="flex min-h-0 flex-col rounded-xl border border-slate-700/70 bg-slate-950/50">
              <header className="flex items-start gap-2 border-b border-slate-700/60 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <div className="text-[12.5px] font-semibold text-slate-100">{STEP_NAMES[step]}</div>
                  <div className="truncate text-[11.5px] text-slate-500">
                    {[
                      before !== null ? `${changedWords(before, texts[step])} words changed` : null,
                      part.models?.[`step${step}` as 'step1'] ? shortModel(part.models[`step${step}` as 'step1']) : null,
                    ]
                      .filter(Boolean)
                      .join(' · ') || '\u00a0'}
                  </div>
                </div>
                {!isEditing && (
                  <button type="button" onClick={() => startEdit(step)} disabled={running !== null || !sameLanguage} className={toolTextButton} title="Edit this step's text, then run the steps after it">
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Edit
                  </button>
                )}
              </header>
              {isEditing ? (
                <textarea
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  disabled={running !== null}
                  spellCheck={false}
                  aria-label={`${STEP_NAMES[step]} text`}
                  className="min-h-0 flex-1 resize-none bg-transparent px-3 py-2 text-[14px] leading-7 text-slate-100 outline-none"
                />
              ) : (
                <div className="min-h-0 flex-1 overflow-y-auto whitespace-pre-wrap px-3 py-2 text-[14px] leading-7 text-slate-200">
                  {showChanges && before !== null ? <Changes before={before} after={texts[step]} /> : texts[step]}
                </div>
              )}
              {isEditing && (
                <footer className="flex items-center gap-2 border-t border-slate-700/60 px-3 py-2">
                  <button type="button" onClick={() => void runFrom(step)} disabled={running !== null || (!draftChanged && step !== 3)} className={toolPrimaryButton}>
                    {running === step && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                    {running === step ? (step === 3 ? 'Placing…' : `Running Step ${step + 1}…`) : RUN_LABEL[step]}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (running !== null) abort?.abort();
                      setEditing(null);
                    }}
                    className={toolSecondaryButton}
                  >
                    {running !== null ? 'Stop' : 'Cancel'}
                  </button>
                </footer>
              )}
            </section>
          );
        })}
      </div>
      {message && <p className={`text-[12.5px] ${message.kind === 'error' ? 'text-rose-300' : 'text-emerald-300'}`}>{message.text}</p>}
    </div>
  );

  const notesBody = (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
      <div className="flex flex-wrap items-center gap-3">
        <Select ariaLabel="Language of these notes" value={notesLanguage} onChange={setNotesLanguage} options={languageOptions(languages)} size="sm" className="w-48" searchable />
        <p className="text-[12.5px] text-slate-400">One entry a line. They go into the LANGUAGE NOTES of the team's prompts whenever this language is translated with 3-Step Script. Kept on this computer; updates never change them.</p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        {NOTE_KINDS.map((kind) => (
          <label key={kind.key} className="flex flex-col gap-1.5">
            <span className="flex items-baseline gap-2">
              <span className="text-[12.5px] font-semibold text-slate-100">{kind.label}</span>
              <span className="text-[11.5px] text-slate-500">{kind.hint} · {kind.steps}</span>
            </span>
            <textarea
              value={notes[kind.key]}
              onChange={(e) => setNotes((n) => ({ ...n, [kind.key]: e.target.value }))}
              placeholder={kind.example}
              spellCheck={false}
              rows={7}
              className="resize-none rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-2 text-[13.5px] leading-6 text-slate-100 outline-none placeholder:text-slate-600 focus:border-indigo-500"
            />
          </label>
        ))}
      </div>
    </div>
  );

  const modelOptions = (() => {
    const fallback = choices?.defaults[0] ? shortModel(choices.defaults[0]) : 'the app\'s translation model';
    const names = [...new Set([...(choices?.available ?? []), ...(choices?.defaults ?? []), ...Object.values(stepModels).filter(Boolean)])];
    return [
      { value: '', label: 'App default', hint: fallback },
      // Two names that read the same once shortened (gemini-2.5-pro and vertex_ai/gemini-2.5-pro) keep their full name.
      ...names.map((name) => ({ value: name, label: names.filter((n) => shortModel(n) === shortModel(name)).length > 1 ? name : shortModel(name), hint: /pro\b|pro-/i.test(name) ? 'Pro' : undefined, group: /claude/i.test(name) ? 'Claude' : /gemini/i.test(name) ? 'Gemini' : 'Other' })),
    ];
  })();

  const modelsBody = (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
      <p className="text-[12.5px] text-slate-400">
        Each step can run on its own model. A Pro model usually writes better spoken language but costs more and takes longer. Kept on this computer for every language; a step left on App default uses the app's translation model.
      </p>
      {choicesError && <p className="text-[12.5px] text-rose-300">{choicesError}</p>}
      <div className="flex flex-col divide-y divide-slate-800 rounded-xl border border-slate-700/70 bg-slate-950/50">
        {STEP_MODEL_ROWS.map((row) => (
          <div key={row.key} className="flex items-center gap-4 px-4 py-3">
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-semibold text-slate-100">{row.label}</div>
              <div className="text-[12px] text-slate-500">{row.note}</div>
            </div>
            <Select
              ariaLabel={`Model for ${row.label}`}
              value={stepModels[row.key]}
              onChange={(value) => pickModel(row.key, value)}
              options={modelOptions}
              searchable
              size="sm"
              className="w-72"
              menuWidth={320}
              disabled={!choices && !choicesError}
              placeholder="Loading models…"
            />
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <ToolWindow
      onClose={() => {
        abort?.abort();
        onClose();
      }}
      title="3-Step Script"
      subtitle={run ? `${run.targetLanguage} · ${parts.length} part${parts.length === 1 ? '' : 's'} · the team's three prompts` : "The team's three prompts: translate, review, proof and shorten"}
      icon={ListOrdered}
      tone="indigo"
      widthClassName="max-w-[78rem]"
      heightClassName="h-[min(46rem,88vh)]"
      bodyScrolls={false}
      closeOnBackdrop={!notesDirty && editing === null}
      headerExtra={
        <div className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950/60 p-0.5" role="tablist">
          {tabButton('steps', 'Steps')}
          {tabButton('notes', <>Language notes{count ? <span className="ml-1.5 text-slate-400">{count}</span> : null}</>)}
          {tabButton('models', <>Models{pickedCount ? <span className="ml-1.5 text-slate-400">{pickedCount}</span> : null}</>)}
        </div>
      }
      footer={
        <>
          <span className="mr-auto text-[12px] text-slate-500">
            {tab === 'steps' ? 'Running a step again uses translation credits for that part only.' : tab === 'models' ? 'Saved as you pick. The next 3-Step translation, and any step run again, uses them.' : notesDirty ? 'Not saved yet.' : ''}
          </span>
          {tab === 'notes' && (
            <button
              type="button"
              onClick={() => {
                saveNotes(notesLanguage, notes);
                setSavedNotes(notes);
              }}
              disabled={!notesDirty}
              className={toolSecondaryButton}
            >
              Save notes
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (notesDirty) saveNotes(notesLanguage, notes);
              onClose();
            }}
            disabled={running !== null}
            className={toolPrimaryButton}
          >
            Done
          </button>
        </>
      }
    >
      {tab === 'steps' ? stepsBody : tab === 'notes' ? notesBody : modelsBody}
    </ToolWindow>
  );
};
