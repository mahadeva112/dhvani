import React, { useState, useRef, useLayoutEffect } from 'react';
import {
  Keyboard,
  Languages,
  Check,
  CheckCheck,
  Loader2,
  Undo2,
  ChevronDown,
  Info,
  X,
  Plus
} from 'lucide-react';
import {
  getIndicLanguageConfig,
  transliterateWordOffline,
  transliterateTextSmart,
  SCRIPT_PALETTES,
  INDIC_LANGUAGES,
  saveUserCustomWord,
} from '../services/indicTransliteration';
import { polishIndicDialogueWithAI } from '../services/geminiService';
import { PhoneticSpellings } from './review/PhoneticTextarea';
import { StableLabel } from './StableLabel';
import { usePhoneticTyping } from './review/usePhoneticTyping';

export interface PhoneticSmartTextareaProps {
  value: string;
  onChange: (value: string) => void;
  language: string;
  placeholder?: string;
  rows?: number;
  className?: string;
  onOpenKeyboardModal?: () => void;
  id?: string;
  /** Show the Quick Symbols & Matras toggle + drawer (hidden on the Review screen) */
  showQuickSymbols?: boolean;
  /** Show the helper toolbar only while the cue is being edited, for dense lists. */
  compactToolbar?: boolean;
  /**
   * No helper toolbar (Review, Mock A 2026-11-27): Ctrl+G still turns phonetic
   * typing on and off, and Convert all shows only when the line has English words.
   */
  bare?: boolean;
  /**
   * Whether AI Polish starts enabled for this cue. Off by default: polish is an
   * opt-in per quote, so nothing is rewritten unless the reviewer asks for it.
   */
  defaultAiPolish?: boolean;
  /** Text size in px, for screens that let the reviewer scale the script. */
  fontSize?: number;
  /** As tall as its text: one line of words is one row, never a scrollbar. `rows` is the least it shows. */
  autoGrow?: boolean;
  /**
   * No box around the words (Review rows, Mock A 2026-11-27): 'line' shows a
   * faint shade on hover; a click starts editing in place, with only a thin
   * blue line on all four sides of the words, and a click outside ends it
   * (2026-12-06). The frame takes no room: its border is there, unseen, all
   * along. 'open' keeps the old quiet frame. 'plain' never draws a box, hovered
   * or typed in: a click only puts the caret in the words (Review's rows,
   * 2026-12-25). The words never move.
   */
  quiet?: 'line' | 'open' | 'plain';
  /** A small dot after the last word, in this background class, with `quiet`: how the line fits its time. It takes no room, so the words never move. */
  dot?: string;
  /**
   * Takes plain Enter for the list's own use (Review splits the line there):
   * the Roman word before the caret is put in the script first. Gets the text
   * and where the caret is in it. Shift+Enter still starts a new row.
   */
  onEnter?: (value: string, caret: number) => void;
}

/** An expression tag such as [pause 0.4s], kept apart when the line is split. */
const TAG_SPLIT = /(\[[^\]]*\])/;
/** English-letter words in the line, its tags left out: what Convert all would turn into the script. */
const hasEnglishWords = (value: string) => Boolean(value) && /[a-zA-Z]{2,}/.test(value.replace(/\[[^\]]*\]/g, ' '));

export const PhoneticSmartTextarea: React.FC<PhoneticSmartTextareaProps> = ({
  value,
  onChange,
  language,
  placeholder,
  rows = 2,
  className = '',
  onOpenKeyboardModal,
  id,
  showQuickSymbols = true,
  defaultAiPolish = false,
  compactToolbar = false,
  bare = false,
  fontSize,
  autoGrow = false,
  quiet,
  dot,
  onEnter,
}) => {
  const phonetic = usePhoneticTyping(language);
  const isPhoneticOn = phonetic.enabled;
  const [isConverting, setIsConverting] = useState<boolean>(false);

  // AI Polish states — opt-in per cue, so it stays off until the reviewer asks
  const [isAiPolishOn, setIsAiPolishOn] = useState<boolean>(defaultAiPolish);
  const [isPolishingAI, setIsPolishingAI] = useState<boolean>(false);
  const [aiNote, setAiNote] = useState<string | null>(null);

  // Quick Symbols Drawer / Popover
  const [showSymbols, setShowSymbols] = useState<boolean>(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  // Grown to its text: measured on every change of words, size or width (a wrap can add a row).
  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!autoGrow || !el) return;
    const fit = () => {
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight + (el.offsetHeight - el.clientHeight)}px`;
    };
    fit();
    const watch = new ResizeObserver(() => fit());
    watch.observe(el);
    return () => watch.disconnect();
  }, [autoGrow, value, fontSize]);

  // Convert all is for words left in English: not the one still being typed, whose letters turn at its end.
  const [, look] = useState(0);
  const typedAt = textareaRef.current && document.activeElement === textareaRef.current ? textareaRef.current.selectionStart : null;
  const leftInEnglish = hasEnglishWords(typedAt === null ? value : value.slice(0, typedAt).replace(/[a-zA-Z]+$/, '') + value.slice(typedAt).replace(/^[a-zA-Z]+/, ''));

  const langConfig = getIndicLanguageConfig(language);
  const scriptPalette = SCRIPT_PALETTES[langConfig.script] || SCRIPT_PALETTES.Devanagari;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (onEnter && e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      phonetic.finishWord(e.currentTarget, onEnter);
      return;
    }
    phonetic.onKeyDown(e, onChange);
  };

  // Convert entire cue text (all Roman words)
  const handleConvertEntireText = async () => {
    if (!value) return;
    setIsConverting(true);
    // Expression tags ([pause], [calm]) are English on purpose: only the words between them are converted.
    const parts = value.split(TAG_SPLIT);
    try {
      const converted = await Promise.all(parts.map((part, i) => (i % 2 === 1 || !/[a-zA-Z]/.test(part) ? part : transliterateTextSmart(part, language))));
      onChange(converted.join(''));
    } catch {
      onChange(parts.map((part, i) => (i % 2 === 1 || !/[a-zA-Z]/.test(part) ? part : transliterateWordOffline(part, language))).join(''));
    } finally {
      setIsConverting(false);
    }
  };

  // AI Polish with Gemini
  const handlePolishWithAI = async () => {
    if (!isAiPolishOn) return;
    if (!value || !value.trim()) return;
    setIsPolishingAI(true);
    setAiNote(null);
    try {
      const res = await polishIndicDialogueWithAI(
        value,
        langConfig.name,
        `Dialogue cue for Indic dubbing in ${langConfig.nativeName}`
      );
      if (res.correctedText) {
        onChange(res.correctedText);
        setAiNote(res.notes || `Polished ${langConfig.nativeName} spelling and nuances`);
        setTimeout(() => setAiNote(null), 4000);
      }
    } catch (err: any) {
      setAiNote('AI Polish unavailable. Check internet or API key.');
      setTimeout(() => setAiNote(null), 4000);
    } finally {
      setIsPolishingAI(false);
    }
  };

  // Insert a quick character from character palette
  const handleInsertChar = (char: string) => {
    const textarea = textareaRef.current;
    if (!textarea) {
      onChange(value + char);
      return;
    }

    const pos = textarea.selectionStart;
    const textBefore = value.substring(0, pos);
    const textAfter = value.substring(pos);
    const newText = textBefore + char + textAfter;

    onChange(newText);

    setTimeout(() => {
      if (textareaRef.current) {
        textareaRef.current.focus();
        textareaRef.current.setSelectionRange(pos + char.length, pos + char.length);
      }
    }, 0);
  };

  // Quick symbols to display in drawer (Virama/Halant, Anusvara, Chandrabindu, Nukta, Purna Viram, Om, Rupee)
  const quickChars = [
    { label: 'Halant (्)', char: scriptPalette.matras.find((m) => m === '्' || m === '্' || m === '்' || m === '్') || '्' },
    { label: 'Anusvara (ं)', char: scriptPalette.matras.find((m) => m === 'ं' || m === 'ং' || m === 'ం') || 'ं' },
    { label: 'Chandrabindu (ँ)', char: scriptPalette.matras.find((m) => m === 'ँ' || m === 'ঁ') || 'ँ' },
    { label: 'Nukta (़)', char: scriptPalette.matras.find((m) => m === '़' || m === '়') || '़' },
    { label: 'Purna Viram (।)', char: langConfig.purnaViram || '।' },
    { label: 'Om', char: langConfig.om || 'ॐ' },
    { label: '₹', char: '₹' },
  ].filter(Boolean);

  return (
    <div className="relative group/phonetic flex flex-col gap-1">
      {/* Over the line's foot, taking no room: it comes and goes while typing, and the lines stay where they are. */}
      {bare && isPhoneticOn && leftInEnglish && (
        <div className="hidden group-focus-within/phonetic:block absolute right-0 top-full z-20 mt-0.5 rounded-md bg-slate-900 text-[11px] shadow-md shadow-black/40">
          <button
            type="button"
            onClick={handleConvertEntireText}
            disabled={isConverting}
            className="h-6 px-2 rounded-md border border-edge flex items-center gap-1 font-medium text-slate-300 hover:text-slate-100 hover:bg-slate-800 transition-colors cursor-default"
            title="Turn every English-letter word in this cue into the script"
          >
            <Languages className="w-3 h-3" />
            Convert all
          </button>
        </div>
      )}
      {/* Helper toolbar: quiet chips, so the line itself stays the focus */}
      <div
        className={`items-center justify-between gap-2 text-[11px] text-slate-400 select-none ${
          bare ? 'hidden' : compactToolbar ? 'hidden group-focus-within/phonetic:flex' : 'flex'
        }`}
      >
        <div className="flex items-center gap-1 flex-wrap">
          <span className="px-1.5 py-0.5 text-[11px] text-slate-400" title={`Typing in ${langConfig.name}`}>
            {langConfig.nativeName}
          </span>

          <button
            type="button"
            onClick={phonetic.toggle}
            aria-pressed={isPhoneticOn}
            className={`h-6 px-2 rounded-md border flex items-center gap-1 font-medium transition-colors cursor-default ${
              isPhoneticOn ? 'bg-indigo-500/15 border-indigo-500/40 text-indigo-300' : 'border-edge text-slate-400 hover:text-slate-200'
            }`}
            title="Type Roman letters and get the script as you go (Ctrl+G)"
          >
            <Keyboard className="w-3 h-3" />
            Phonetic {isPhoneticOn ? 'on' : 'off'}
          </button>

          {/* AI Polish is opt-in per cue */}
          <button
            type="button"
            onClick={() => setIsAiPolishOn((on) => !on)}
            aria-pressed={isAiPolishOn}
            className={`h-6 px-2 rounded-md border flex items-center gap-1 font-medium transition-colors cursor-default ${
              isAiPolishOn ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300' : 'border-edge text-slate-400 hover:text-slate-200'
            }`}
            title="Let the translation engine fix vowel signs, joined letters and wording in this cue"
          >
            <CheckCheck className="w-3 h-3" />
            AI polish {isAiPolishOn ? 'on' : 'off'}
          </button>

          {isAiPolishOn && (
            <button
              type="button"
              onClick={handlePolishWithAI}
              disabled={isPolishingAI || !value}
              className="h-6 px-2 rounded-md flex items-center gap-1 font-semibold bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50 transition-colors cursor-default"
            >
              <StableLabel at={isPolishingAI ? 1 : 0} className="gap-1">
                {['Polish this line', <React.Fragment key="busy"><Loader2 className="w-3 h-3 animate-spin" /> Polishing…</React.Fragment>]}
              </StableLabel>
            </button>
          )}

          {isPhoneticOn && (
            <button
              type="button"
              onClick={handleConvertEntireText}
              disabled={isConverting || !leftInEnglish}
              className="disabled:opacity-40 h-6 px-2 rounded-md border border-edge flex items-center gap-1 font-medium text-slate-300 hover:text-slate-100 hover:bg-slate-800 transition-colors cursor-default"
              title="Turn every English-letter word in this cue into the script"
            >
              <Languages className="w-3 h-3" />
              Convert all
            </button>
          )}

          {showQuickSymbols && (
            <button
              type="button"
              onClick={() => setShowSymbols(!showSymbols)}
              aria-expanded={showSymbols}
              className={`h-6 px-2 rounded-md border flex items-center gap-0.5 transition-colors cursor-default ${
                showSymbols ? 'bg-indigo-500/15 border-indigo-500/40 text-indigo-300' : 'border-edge text-slate-400 hover:text-slate-200'
              }`}
              title="Vowel signs and marks"
            >
              <span>् । ॐ</span>
              <ChevronDown className={`w-2.5 h-2.5 transition-transform ${showSymbols ? 'rotate-180' : ''}`} />
            </button>
          )}
        </div>

        {onOpenKeyboardModal && (
          <button
            type="button"
            onClick={onOpenKeyboardModal}
            className="h-6 px-2 rounded-md flex items-center gap-1 text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors cursor-default"
            title="Open the on-screen keyboard"
          >
            <Keyboard className="w-3 h-3" />
            <span className="hidden sm:inline">Keyboard</span>
          </button>
        )}
      </div>

      {/* Quick Symbols Mini Drawer */}
      {showQuickSymbols && showSymbols && (
        <div className="p-1.5 bg-slate-100 dark:bg-slate-900 border border-indigo-500/40 rounded-lg flex items-center gap-1.5 flex-wrap animate-in fade-in zoom-in-95 duration-100 text-xs">
          <span className="text-[9px] font-mono text-slate-500 dark:text-slate-400 uppercase font-bold px-1">
            Insert:
          </span>
          {quickChars.map((item, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => handleInsertChar(item.char)}
              className="px-2 py-0.5 rounded bg-white dark:bg-slate-800 hover:bg-indigo-600 hover:text-white text-slate-800 dark:text-slate-200 font-serif font-bold text-sm shadow-2xs border border-slate-200 dark:border-slate-700 transition-colors"
              title={`Insert ${item.label}`}
            >
              {item.char}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setShowSymbols(false)}
            className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 ml-auto"
            title="Close symbols drawer"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* AI Polish Note Banner */}
      {aiNote && (
        <div className="p-1.5 bg-emerald-50 dark:bg-emerald-950/70 border border-emerald-500/50 rounded-lg text-emerald-800 dark:text-emerald-300 text-xs flex items-center gap-1.5 animate-in fade-in duration-150">
          <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
          <span className="font-medium text-[11px]">{aiNote}</span>
        </div>
      )}

      {/* Main Textarea Container */}
      <div className="relative">
        {/* The same words, unseen, laid out as in the field: a field can't say where its last word ends. */}
        {dot && quiet && value.trim() && (
          <div
            aria-hidden="true"
            style={fontSize ? { fontSize: `${fontSize}px` } : undefined}
            className="absolute left-0 top-0 w-[calc(100%+1.25rem)] -mx-2.5 px-2.5 py-0.5 border border-transparent text-xs font-serif leading-relaxed whitespace-pre-wrap break-words text-transparent select-none pointer-events-none"
          >
            {value.trimEnd()}
            <span className="relative">
              <span data-fit-dot className={`absolute left-[7px] top-1/2 -mt-[3px] h-[7px] w-[7px] rounded-full ${dot}`} />
            </span>
          </div>
        )}
        <textarea
          id={id}
          ref={textareaRef}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          onKeyUp={(e) => phonetic.onKeyUp(e)}
          onBlur={() => {
            phonetic.leave();
            look((n) => n + 1);
          }}
          rows={rows}
          style={fontSize ? { fontSize: `${fontSize}px` } : undefined}
          placeholder={
            placeholder ||
            (isPhoneticOn
              ? `Dialogue translation in ${langConfig.nativeName} (${langConfig.name})... Type in English phonetically (e.g. "namaste").`
              : `Dialogue translation...`)
          }
          className={
            quiet
              ? `relative block w-[calc(100%+1.25rem)] -mx-2.5 px-2.5 py-0.5 overflow-hidden rounded-lg border text-xs font-serif text-slate-900 dark:text-white focus:outline-none resize-none leading-relaxed transition-[border-color,background-color,box-shadow] ${
                  quiet === 'open'
                    ? 'border-slate-700 bg-slate-950 focus:border-indigo-500 focus:bg-slate-950 focus:ring-2 focus:ring-indigo-500/20'
                    : quiet === 'plain'
                      ? 'border-transparent bg-transparent'
                      : 'border-transparent bg-transparent hover:bg-slate-800/40 focus:border-indigo-400/70 focus:bg-transparent'
                } ${className}`
              : `w-full ${autoGrow ? 'px-2.5 py-1.5 overflow-hidden' : 'p-2.5'} rounded-xl bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 text-xs font-serif text-slate-900 dark:text-white focus:outline-none resize-none leading-relaxed transition-[border-color,box-shadow] shadow-inner ${className}`
          }
        />

        <PhoneticSpellings phonetic={phonetic} area={textareaRef} onChange={onChange} lang={langConfig.code} />
      </div>
    </div>
  );
};
