import React, { useState } from 'react';
import { BookmarkPlus, Check, Languages, Mic, Plus, RefreshCw, Zap } from 'lucide-react';
import { QUICK_PROMPT_TAGS } from '../../services/translationPromptPresets';
import { FastTranslationPreview } from '../FastTranslationPreview';
import { field } from './parts';

/** The instructions of a style that comes with the app, or of a prompt the user saved: one text, rules to add to it, and its re-runs. */

const applyCard =
  'text-left p-3 rounded-[11px] border border-edge hover:bg-slate-800/50 hover:border-slate-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-default';
const heading = 'text-[12px] font-semibold text-slate-400';

export const StyleInstructions: React.FC<{
  text: string;
  onText: (text: string) => void;
  baseName: string;
  edited: boolean;
  /** The names saved already, to say that a name is written again. */
  savedNames: string[];
  onSaveAs: (name: string) => void;
  targetLanguage: string;
  busy: boolean;
  isTranslating: boolean;
  fastRunning: boolean;
  isTranscribing: boolean;
  cueText: string;
  lengthText: string | null;
  onRetranslate?: (fast: boolean) => void;
  onRetranscribe?: () => void;
  preview?: string;
}> = ({ text, onText, baseName, edited, savedNames, onSaveAs, targetLanguage, busy, isTranslating, fastRunning, isTranscribing, cueText, lengthText, onRetranslate, onRetranscribe, preview }) => {
  const [saveName, setSaveName] = useState('');
  const save = () => {
    if (!saveName.trim() || !text.trim() || busy) return;
    onSaveAs(saveName.trim());
    setSaveName('');
  };
  const add = (tag: string) => onText(text.trim() ? `${text.trim()}\n${tag}` : tag);
  const again = savedNames.some((name) => name.trim().toLocaleLowerCase() === saveName.trim().toLocaleLowerCase());
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 py-4 [scrollbar-width:thin]">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor="prompt-text" className={heading}>Instructions</label>
        <span className="text-[12px] text-slate-400">{baseName}, {edited ? 'edited' : 'unchanged'}</span>
      </div>
      <textarea
        id="prompt-text"
        value={text}
        onChange={(e) => onText(e.target.value)}
        rows={9}
        placeholder="Tone, words to use or avoid, names to keep, how long lines should be…"
        className={`${field} min-h-[13rem] shrink-0 resize-y rounded-xl px-3.5 py-3 text-[13px] leading-relaxed`}
      />

      <div className="flex items-center justify-between gap-2">
        <span className={heading}>Add a rule</span>
        <span className="text-[12px] text-slate-400">Click to add it to the end</span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {QUICK_PROMPT_TAGS.map((item) => {
          const added = text.includes(item.tag.trim());
          return (
            <button
              key={item.label}
              type="button"
              onClick={() => !added && add(item.tag)}
              disabled={added}
              className={`inline-flex cursor-default items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                added ? 'border-indigo-500/50 bg-indigo-500/15 text-indigo-300' : 'border-edge text-slate-400 hover:border-slate-700 hover:text-slate-200'
              }`}
            >
              {added ? <Check className="h-3 w-3 shrink-0" /> : <Plus className="h-3 w-3 shrink-0" />}
              {item.label}
            </button>
          );
        })}
      </div>

      <div className="mt-1 flex items-center justify-between gap-2">
        <label htmlFor="prompt-save-name" className={heading}>Save as your own prompt</label>
        <span className="text-[12px] text-slate-400">Kept on this computer; updates never change it</span>
      </div>
      <div className="flex gap-2">
        <input
          id="prompt-save-name"
          value={saveName}
          onChange={(e) => setSaveName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && save()}
          placeholder="Name, e.g. Bengali talks"
          maxLength={60}
          className={`${field} h-[34px] min-w-0 flex-1 rounded-[10px] px-3 text-[13px]`}
        />
        <button type="button" onClick={save} disabled={!saveName.trim() || !text.trim() || busy} className="inline-flex h-[34px] cursor-default items-center gap-1.5 rounded-[10px] border border-slate-700 px-3.5 text-[12.5px] font-semibold text-slate-100 hover:bg-slate-800 disabled:opacity-40">
          <BookmarkPlus className="h-3.5 w-3.5" />
          {again ? 'Update' : 'Save as'}
        </button>
      </div>

      {(onRetranslate || onRetranscribe) && (
        <>
          <span className={`mt-1 ${heading}`}>Save and apply</span>
          <div className="grid gap-2 sm:grid-cols-2">
            {onRetranslate && (
              <button type="button" onClick={() => onRetranslate(false)} disabled={busy} className={applyCard}>
                <span className="flex items-center gap-2 text-[13px] font-semibold text-slate-100">
                  {isTranslating && !fastRunning ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Languages className="h-3.5 w-3.5 text-slate-400" />}
                  {isTranslating && !fastRunning ? 'Re-translating…' : `Re-translate the ${cueText}`}
                </span>
                <span className="mt-1 block text-[12px] leading-snug text-slate-400">Keeps the English and its timing; only the {targetLanguage} is written again.</span>
                <span className="mt-1.5 block text-[12px] text-amber-300">Uses your translation engine</span>
              </button>
            )}
            {onRetranslate && (
              <button type="button" onClick={() => onRetranslate(true)} disabled={busy} className={applyCard}>
                <span className="flex items-center gap-2 text-[13px] font-semibold text-slate-100">
                  {isTranslating && fastRunning ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Zap className="h-3.5 w-3.5 text-slate-400" />}
                  {isTranslating && fastRunning ? 'Fast re-translating…' : `Fast re-translate the ${cueText}`}
                </span>
                <span className="mt-1 block text-[12px] leading-snug text-slate-400">Uses your prompt and the full transcript to translate whole sentences naturally.</span>
                <span className="mt-1.5 block text-[12px] text-amber-300">Uses your translation engine</span>
              </button>
            )}
            {onRetranscribe && (
              <button type="button" onClick={onRetranscribe} disabled={busy} className={applyCard}>
                <span className="flex items-center gap-2 text-[13px] font-semibold text-slate-100">
                  {isTranscribing ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Mic className="h-3.5 w-3.5 text-slate-400" />}
                  {isTranscribing ? 'Transcribing…' : 'Transcribe again from the audio'}
                </span>
                <span className="mt-1 block text-[12px] leading-snug text-slate-400">Starts over from the original speech. You then choose translate or your own script.</span>
                <span className="mt-1.5 block text-[12px] text-amber-300">Uses ElevenLabs credits{lengthText ? ` for ${lengthText} of audio` : ''}</span>
              </button>
            )}
          </div>
          <FastTranslationPreview text={preview} />
        </>
      )}
    </div>
  );
};
