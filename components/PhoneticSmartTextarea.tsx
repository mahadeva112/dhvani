import React, { useState, useRef, useEffect, useCallback, useLayoutEffect } from 'react';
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
  getPhoneticSuggestions,
  bestPhoneticSpelling,
  swapPlacedWord,
  transliterateWordOffline,
  transliterateTextSmart,
  SCRIPT_PALETTES,
  INDIC_LANGUAGES,
  saveUserCustomWord,
} from '../services/indicTransliteration';
import { polishIndicDialogueWithAI } from '../services/geminiService';
import { nativeMark, togglePhonetic, usePhoneticSwitch } from './review/usePhoneticTyping';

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
   * along. 'open' keeps the old quiet frame. The words never move.
   */
  quiet?: 'line' | 'open';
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
  onEnter,
}) => {
  // Enabled state for phonetic auto-transliteration (persisted or on by default)
  const isPhoneticOn = usePhoneticSwitch();
  const [currentWord, setCurrentWord] = useState<string>('');
  const [suggestions, setSuggestions] = useState<string[]>([]);
  // The Roman word the current suggestions were fetched for. Typing outruns the
  // lookup, so without this a space could commit the spelling of a prefix.
  const [suggestionsWord, setSuggestionsWord] = useState<string>('');
  const latestLookupRef = useRef<string>('');
  const [selectedCandidateIdx, setSelectedCandidateIdx] = useState<number>(0);
  const [isLoadingSuggestions, setIsLoadingSuggestions] = useState<boolean>(false);

  // AI Polish states — opt-in per cue, so it stays off until the reviewer asks
  const [isAiPolishOn, setIsAiPolishOn] = useState<boolean>(defaultAiPolish);
  const [isPolishingAI, setIsPolishingAI] = useState<boolean>(false);
  const [aiNote, setAiNote] = useState<string | null>(null);

  // Quick Symbols Drawer / Popover
  const [showSymbols, setShowSymbols] = useState<boolean>(false);

  // Debounce ref
  const debounceTimeoutRef = useRef<any>(null);
  // The latest onChange, for a word swapped once its suggestions land after a re-render.
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  // Keys pressed so far: a caret move put off until after a re-render is skipped when a key
  // came in between (fast typing), which has already put the caret where it belongs.
  const keyCountRef = useRef(0);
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

  const langConfig = getIndicLanguageConfig(language);
  const scriptPalette = SCRIPT_PALETTES[langConfig.script] || SCRIPT_PALETTES.Devanagari;

  // Global Ctrl+G / Cmd+G shortcut to toggle phonetic
  const handleTogglePhonetic = () => {
    togglePhonetic();
    setSuggestions([]);
    setCurrentWord('');
  };

  // Fetch suggestions when current word changes (debounced 100ms)
  const fetchSuggestionsForWord = useCallback(
    (word: string) => {
      if (!isPhoneticOn || !word || !/[a-zA-Z]/.test(word)) {
        setSuggestions([]);
        return;
      }

      if (debounceTimeoutRef.current) {
        clearTimeout(debounceTimeoutRef.current);
      }

      latestLookupRef.current = word;
      debounceTimeoutRef.current = setTimeout(async () => {
        setIsLoadingSuggestions(true);
        let list: string[];
        try {
          list = await getPhoneticSuggestions(word, language, 5);
        } catch {
          list = [transliterateWordOffline(word, language), word].filter(Boolean);
        }
        try {
          // A slower lookup for an earlier prefix must not replace the current word's list.
          if (latestLookupRef.current !== word) return;
          setSuggestions(list);
          setSuggestionsWord(word);
          setSelectedCandidateIdx(0);
        } finally {
          setIsLoadingSuggestions(false);
        }
      }, 90);
    },
    [isPhoneticOn, language]
  );

  // Commit chosen suggestion or word
  const commitSuggestion = (suggested: string, separator: string = ' ') => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const pos = textarea.selectionStart;
    const textBefore = value.substring(0, pos);
    const textAfter = value.substring(pos);

    const match = textBefore.match(/([a-zA-Z0-9]+)$/);
    if (match && match[1]) {
      const romanWord = match[1];
      const wordStart = textBefore.length - romanWord.length;
      const replacedBefore = textBefore.substring(0, wordStart) + suggested + separator;
      const newFullText = replacedBefore + textAfter;

      onChange(newFullText);
      latestLookupRef.current = ''; // an in-flight lookup must not reopen the popup
      setSuggestions([]);
      setCurrentWord('');

      const keys = keyCountRef.current;
      setTimeout(() => {
        if (textareaRef.current && keyCountRef.current === keys) {
          const newPos = replacedBefore.length;
          textareaRef.current.focus();
          textareaRef.current.setSelectionRange(newPos, newPos);
        }
      }, 0);
    }
  };

  // Handle Key Down
  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    keyCountRef.current += 1;
    // 1. Keyboard shortcut Ctrl+G or Cmd+G to toggle Indic Phonetic
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'g') {
      e.preventDefault();
      handleTogglePhonetic();
      return;
    }

    if (onEnter && e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      let caret = e.currentTarget.selectionStart;
      let text = value;
      const roman = isPhoneticOn ? value.substring(0, caret).match(/([a-zA-Z0-9]+)$/)?.[1] : undefined;
      if (roman) {
        const current = suggestions.length > 0 && suggestionsWord === roman;
        const converted = current ? suggestions[selectedCandidateIdx] || suggestions[0] : transliterateWordOffline(roman, language) || roman;
        text = value.substring(0, caret - roman.length) + converted + value.substring(caret);
        caret += converted.length - roman.length;
        latestLookupRef.current = '';
        setSuggestions([]);
        setCurrentWord('');
      }
      onEnter(text, caret);
      return;
    }

    if (!isPhoneticOn) return;

    // A word once in the script stays there, as with Google Input Tools: Backspace takes off
    // one letter (first the space after it), never the whole word back to Roman letters.

    // 3. When Suggestion Popup is Active (and still describes the word at the cursor)
    const wordAtCursor = (() => {
      const ta = textareaRef.current;
      const m = ta ? value.substring(0, ta.selectionStart).match(/([a-zA-Z0-9]+)$/) : null;
      return m ? m[1] : '';
    })();
    const suggestionsAreCurrent = suggestions.length > 0 && suggestionsWord === wordAtCursor;
    if (suggestionsAreCurrent) {
      // Number keys 1-5 select that candidate immediately
      if (['1', '2', '3', '4', '5'].includes(e.key)) {
        const idx = parseInt(e.key, 10) - 1;
        if (idx < suggestions.length) {
          e.preventDefault();
          commitSuggestion(suggestions[idx], ' ');
          return;
        }
      }

      // Arrow Down
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedCandidateIdx((prev) => (prev + 1) % suggestions.length);
        return;
      }

      // Arrow Up
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedCandidateIdx((prev) => (prev - 1 + suggestions.length) % suggestions.length);
        return;
      }

      // Tab selects current active candidate
      if (e.key === 'Tab') {
        e.preventDefault();
        commitSuggestion(suggestions[selectedCandidateIdx] || suggestions[0], ' ');
        return;
      }

      // Escape dismisses suggestions (keeps current Roman word)
      if (e.key === 'Escape') {
        e.preventDefault();
        setSuggestions([]);
        setCurrentWord('');
        return;
      }
    }

    // 4. Space, Enter, or Punctuation commits transliteration
    if (
      e.key === ' ' ||
      e.key === 'Enter' ||
      e.key === ',' ||
      e.key === '.' ||
      e.key === '?' ||
      e.key === '!' ||
      e.key === '।' ||
      e.key === '|'
    ) {
      const textarea = textareaRef.current;
      if (!textarea) return;

      const pos = textarea.selectionStart;
      const textBefore = value.substring(0, pos);
      const match = textBefore.match(/([a-zA-Z0-9]+)$/);

      if (match && match[1]) {
        e.preventDefault();
        const sep = e.key === 'Enter' ? '\n' : (nativeMark(e.key, language, textBefore)?.put ?? e.key);

        if (suggestionsAreCurrent) {
          const chosen = suggestions[selectedCandidateIdx] || suggestions[0];
          commitSuggestion(chosen, sep);
        } else {
          // Fallback to offline rule if suggestions haven't landed yet; their first choice
          // takes its place when they do, if the word is still there as it was put in.
          const roman = match[1];
          const placed = transliterateWordOffline(roman, language) || roman;
          const start = pos - roman.length;
          commitSuggestion(placed, sep);
          void bestPhoneticSpelling(roman, language)
            .then((best) => {
              const ta = textareaRef.current;
              if (!ta) return;
              const swapped = swapPlacedWord(ta.value, start, placed, best);
              if (swapped === null) return;
              const focused = document.activeElement === ta;
              const caret = ta.selectionStart;
              const shift = caret > start ? best.length - placed.length : 0;
              onChangeRef.current(swapped);
              const keys = keyCountRef.current;
              if (focused) {
                setTimeout(() => {
                  if (keyCountRef.current === keys) textareaRef.current?.setSelectionRange(caret + shift, caret + shift);
                }, 0);
              }
            })
            .catch(() => {
              /* offline: the offline spelling stays */
            });
        }
        return;
      }
    }

    // 5. A full stop or | typed on its own: the language's own mark
    const mark = !e.ctrlKey && !e.metaKey && !e.altKey ? nativeMark(e.key, language, value.substring(0, e.currentTarget.selectionStart)) : null;
    if (mark) {
      e.preventDefault();
      const textarea = e.currentTarget;
      const before = value.substring(0, textarea.selectionStart - mark.cut) + mark.put;
      onChange(before + value.substring(textarea.selectionEnd));
      setTimeout(() => {
        textarea.focus();
        textarea.setSelectionRange(before.length, before.length);
      }, 0);
    }
  };

  // Handle Key Up / Typing to discover active Roman word
  const handleKeyUp = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (!isPhoneticOn) return;

    // Ignore navigation keys handled in keydown
    if (['ArrowDown', 'ArrowUp', 'Tab', 'Escape', 'Enter'].includes(e.key)) return;

    const textarea = textareaRef.current;
    if (!textarea) return;

    const pos = textarea.selectionStart;
    const textBefore = value.substring(0, pos);
    const match = textBefore.match(/([a-zA-Z0-9]+)$/);

    if (match && match[1] && match[1].length >= 1) {
      const word = match[1];
      setCurrentWord(word);
      fetchSuggestionsForWord(word);
    } else {
      setSuggestions([]);
      setCurrentWord('');
    }
  };

  // Convert entire cue text (all Roman words)
  const handleConvertEntireText = async () => {
    if (!value) return;
    setIsLoadingSuggestions(true);
    // Expression tags ([pause], [calm]) are English on purpose: only the words between them are converted.
    const parts = value.split(TAG_SPLIT);
    try {
      const converted = await Promise.all(parts.map((part, i) => (i % 2 === 1 || !/[a-zA-Z]/.test(part) ? part : transliterateTextSmart(part, language))));
      onChange(converted.join(''));
    } catch {
      onChange(parts.map((part, i) => (i % 2 === 1 || !/[a-zA-Z]/.test(part) ? part : transliterateWordOffline(part, language))).join(''));
    } finally {
      setIsLoadingSuggestions(false);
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
      {bare && isPhoneticOn && hasEnglishWords(value) && (
        <div className="flex justify-end text-[11px]">
          <button
            type="button"
            onClick={handleConvertEntireText}
            disabled={isLoadingSuggestions}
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
            onClick={handleTogglePhonetic}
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
              {isPolishingAI ? (
                <>
                  <Loader2 className="w-3 h-3 animate-spin" /> Polishing…
                </>
              ) : (
                'Polish this line'
              )}
            </button>
          )}

          {isPhoneticOn && hasEnglishWords(value) && (
            <button
              type="button"
              onClick={handleConvertEntireText}
              disabled={isLoadingSuggestions}
              className="h-6 px-2 rounded-md border border-edge flex items-center gap-1 font-medium text-slate-300 hover:text-slate-100 hover:bg-slate-800 transition-colors cursor-default"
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
        <textarea
          id={id}
          ref={textareaRef}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          onKeyUp={handleKeyUp}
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
              ? `block w-[calc(100%+1.25rem)] -mx-2.5 px-2.5 py-0.5 overflow-hidden rounded-lg border text-xs font-serif text-slate-900 dark:text-white focus:outline-none resize-none leading-relaxed transition-[border-color,background-color,box-shadow] ${
                  quiet === 'open'
                    ? 'border-slate-700 bg-slate-950 focus:border-indigo-500 focus:bg-slate-950 focus:ring-2 focus:ring-indigo-500/20'
                    : 'border-transparent bg-transparent hover:bg-slate-800/40 focus:border-indigo-400/70 focus:bg-transparent'
                } ${className}`
              : `w-full ${autoGrow ? 'px-2.5 py-1.5 overflow-hidden' : 'p-2.5'} rounded-xl bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 text-xs font-serif text-slate-900 dark:text-white focus:outline-none resize-none leading-relaxed transition-[border-color,box-shadow] shadow-inner ${className}`
          }
        />

        {/* Live Word Suggestions Popup (Candidate List with Number Keys 1-5) */}
        {isPhoneticOn && suggestions.length > 0 && (
          <div className="absolute left-1 -bottom-9 z-30 flex items-center gap-1 bg-white dark:bg-slate-900 border border-indigo-500 rounded-lg p-1 shadow-2xl shadow-indigo-950/40 animate-in fade-in zoom-in-95 duration-100 max-w-[95%] overflow-x-auto">
            <span className="text-[10px] font-mono font-bold text-indigo-600 dark:text-indigo-400 px-1 shrink-0 flex items-center gap-1">
              <Languages className="w-3 h-3" />
              <span>Select:</span>
            </span>

            {suggestions.map((sugg, i) => {
              const isSelected = i === selectedCandidateIdx;
              return (
                <button
                  key={i}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    commitSuggestion(sugg, ' ');
                  }}
                  className={`px-2 py-0.5 rounded text-xs font-serif transition-all flex items-center gap-1 shrink-0 ${
                    isSelected
                      ? 'bg-indigo-600 text-white font-bold shadow-xs scale-105'
                      : 'bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700'
                  }`}
                  title={`Press ${i + 1} or Click to select "${sugg}"`}
                >
                  <span className="font-mono text-[9px] opacity-75 font-semibold">[{i + 1}]</span>
                  <span className="text-xs">{sugg}</span>
                </button>
              );
            })}

            <span className="text-[9px] text-slate-400 px-1 hidden md:inline shrink-0">
              (Press 1-5, Tab, or Space)
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
