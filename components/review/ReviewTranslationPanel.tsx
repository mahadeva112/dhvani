import React, { useEffect, useId, useState } from 'react';
import { ClipboardPaste, FileText, GraduationCap, RefreshCw, SlidersHorizontal, X } from 'lucide-react';
import { CenteredPanel } from '../CenteredPanel';
import { Select, languageOptions } from '../Select';
import { StableLabel } from '../StableLabel';
import { toolPrimaryButton, toolSecondaryButton } from '../ToolWindow';
import { fetchLearned, type Learned } from '../../services/learnedLines';
import { TranslationModeSelect, type TranslationMode } from '../TranslationModeSelect';
import { FitToVoiceSwitch, type FitToVoiceProps } from '../FitToVoiceSwitch';

interface ReviewTranslationPanelProps {
  open: boolean;
  onClose: () => void;
  scriptIsCustom: boolean;
  translationStyleName: string;
  onChangeStyle: () => void;
  targetLanguage: string;
  languages: Parameters<typeof languageOptions>[0];
  onTargetLanguageChange: (language: string) => void;
  hasSegments: boolean;
  isTranslating: boolean;
  onCancelTranslation?: () => void;
  onRetranslate?: (mode: TranslationMode) => void;
  onPasteScript: () => void;
  /** Opens the 3-Step Script window (its steps, or the language notes). */
  onOpenThreeStep?: (tab: 'steps' | 'notes' | 'models' | 'prompts') => void;
  /** The project's last translation was 3-Step Script: its steps can be seen. */
  hasThreeStepRun?: boolean;
  /** Opens what Dhvani learned from the user's corrections, and teaches it this script. */
  onOpenLearned: () => void;
  /** The script translations into this language are written like, by name; null for none. */
  sampleName?: string | null;
  /** Opens the Sample script window; omitted hides its row. */
  onOpenSamples?: () => void;
  /** The Translate card's "Fit to the voice's speed", the same setting here. */
  fit?: FitToVoiceProps;
}

export function ReviewTranslationPanel({
  open,
  onClose,
  scriptIsCustom,
  translationStyleName,
  onChangeStyle,
  targetLanguage,
  languages,
  onTargetLanguageChange,
  hasSegments,
  isTranslating,
  onCancelTranslation,
  onRetranslate,
  onPasteScript,
  onOpenThreeStep,
  hasThreeStepRun = false,
  onOpenLearned,
  sampleName = null,
  onOpenSamples,
  fit,
}: ReviewTranslationPanelProps) {
  const languageId = useId();
  const modeId = useId();
  const [mode, setMode] = useState<TranslationMode>('natural');
  // What was learned in this language, read each time the panel opens.
  const [learned, setLearned] = useState<Learned | null>(null);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setLearned(null);
    fetchLearned(targetLanguage, { signal: controller.signal })
      .then((answer) => !controller.signal.aborted && setLearned(answer))
      .catch(() => {});
    return () => controller.abort();
  }, [open, targetLanguage]);
  const learnedLine = !learned
    ? 'Your corrections, used in the next translation'
    : learned.proposals.length
      ? `${learned.proposals.length} ${learned.proposals.length === 1 ? 'word' : 'words'} to answer · ${learned.pairs.length} sentences`
      : learned.pairs.length
        ? `${learned.pairs.length} ${targetLanguage} ${learned.pairs.length === 1 ? 'sentence' : 'sentences'}${learned.on ? '' : ' · off'}`
        : 'Teach it the lines you corrected here';

  return (
    <CenteredPanel open={open} onClose={onClose} label="Script and translation" className="max-w-[28rem] gap-3.5 p-4 sm:p-5">
      <div className="flex items-center gap-2">
        <h2 className="flex-1 text-[16px] font-semibold text-slate-100">Script &amp; translation</h2>
        <span
          className={`shrink-0 rounded-full px-2 py-0.5 text-[12px] font-medium ${scriptIsCustom ? 'bg-emerald-500/15 text-emerald-300' : 'bg-slate-800 text-slate-300'}`}
          title={scriptIsCustom ? 'Your pasted script, aligned to the transcript.' : 'The automatic translation of the transcript.'}
        >
          {scriptIsCustom ? 'Custom script' : 'Automatic'}
        </span>
        <button type="button" onClick={onClose} className="flex h-8 w-8 shrink-0 cursor-default items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-slate-100" aria-label="Close">
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="flex items-center gap-2.5 rounded-xl border border-edge bg-slate-950/60 p-2.5">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-500/15 text-indigo-300">
          <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14px] font-semibold text-slate-100">{translationStyleName}</span>
          <span className="block text-[12.5px] text-slate-400">Translation style</span>
        </span>
        <button type="button" onClick={onChangeStyle} disabled={isTranslating} className={`${toolSecondaryButton} h-7! px-2.5! text-[12px]!`}>
          Change
        </button>
      </div>

      {onOpenSamples && (
        <div className="flex items-center gap-2.5 rounded-xl border border-edge bg-slate-950/60 p-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-300">
            <FileText className="h-4 w-4" aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[14px] font-semibold text-slate-100">Sample script</span>
            <span className="block truncate text-[12.5px] text-slate-400">{sampleName ? `Written like ${sampleName}` : `None · a ${targetLanguage} script to write like`}</span>
          </span>
          <button type="button" onClick={onOpenSamples} disabled={isTranslating} className={`${toolSecondaryButton} h-7! px-2.5! text-[12px]!`} aria-label="Open the sample script window">
            Open
          </button>
        </div>
      )}

      <div className="flex items-center gap-2.5 rounded-xl border border-edge bg-slate-950/60 p-2.5">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-300">
          <GraduationCap className="h-4 w-4" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14px] font-semibold text-slate-100">Learned from your scripts</span>
          <span className="block truncate text-[12.5px] text-slate-400">{learnedLine}</span>
        </span>
        <button type="button" onClick={onOpenLearned} className={`${toolSecondaryButton} h-7! px-2.5! text-[12px]!`}>
          Open
        </button>
      </div>

      <div className={`grid gap-2.5 ${onRetranslate ? 'grid-cols-[minmax(0,7fr)_minmax(0,5fr)]' : ''}`}>
        <div className="flex min-w-0 flex-col gap-1">
          <label htmlFor={languageId} className="text-xs text-slate-400">Dub into</label>
          <Select
            id={languageId}
            value={targetLanguage}
            onChange={onTargetLanguageChange}
            options={languageOptions(languages)}
            disabled={isTranslating}
            rememberAs="dub-language"
            className="w-full"
          />
        </div>
        {onRetranslate && (
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor={modeId} className="text-xs text-slate-400">Mode</label>
            <TranslationModeSelect id={modeId} value={mode} onChange={setMode} disabled={isTranslating} className="w-full" />
          </div>
        )}
      </div>
      {onOpenThreeStep && (mode === 'threeStep' || hasThreeStepRun) && (
        <div className="-mt-1.5 flex items-center gap-3 text-[12px]">
          {hasThreeStepRun && (
            <button type="button" onClick={() => onOpenThreeStep('steps')} className="text-indigo-300 hover:text-indigo-200 cursor-default">
              See the 3 steps
            </button>
          )}
          <button type="button" onClick={() => onOpenThreeStep('notes')} className="text-indigo-300 hover:text-indigo-200 cursor-default">
            {targetLanguage} notes
          </button>
          <button type="button" onClick={() => onOpenThreeStep('models')} className="text-indigo-300 hover:text-indigo-200 cursor-default">
            Models
          </button>
          <button type="button" onClick={() => onOpenThreeStep('prompts')} className="text-indigo-300 hover:text-indigo-200 cursor-default">
            Prompts
          </button>
        </div>
      )}

      {onRetranslate && fit && <FitToVoiceSwitch {...fit} targetLanguage={targetLanguage} disabled={isTranslating} />}

      <div className={`grid gap-2 ${onRetranslate ? 'min-[380px]:grid-cols-[auto_minmax(0,1fr)]' : ''}`}>
        {/* One place for both: a paste waits for the translation anyway, and a row that came with it moved these buttons. */}
        <button
          type="button"
          onClick={isTranslating && onCancelTranslation ? onCancelTranslation : onPasteScript}
          disabled={isTranslating ? !onCancelTranslation : !hasSegments}
          className={toolSecondaryButton}
        >
          <StableLabel at={isTranslating && onCancelTranslation ? 1 : 0} className="gap-1.5">
            {[
              <React.Fragment key="paste"><ClipboardPaste className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> Paste script</React.Fragment>,
              <React.Fragment key="cancel"><X className="h-3.5 w-3.5" aria-hidden="true" /> Cancel translation</React.Fragment>,
            ]}
          </StableLabel>
        </button>
        {onRetranslate && (
          <button
            type="button"
            onClick={() => onRetranslate(mode)}
            disabled={!hasSegments || isTranslating}
            className={`${toolPrimaryButton} h-auto! min-h-9 py-1.5 text-center`}
          >
            <RefreshCw className={`h-3.5 w-3.5 shrink-0 ${isTranslating ? 'animate-spin' : ''}`} aria-hidden="true" />
            {isTranslating ? 'Re-translating…' : `Re-translate to ${targetLanguage}`}
          </button>
        )}
      </div>
    </CenteredPanel>
  );
}
