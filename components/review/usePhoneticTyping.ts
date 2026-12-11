import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  bestPhoneticSpelling,
  findIndicLanguageConfig,
  getPhoneticSuggestions,
  swapPlacedWord,
  transliterateWordOffline,
} from '../../services/indicTransliteration';

const PHONETIC_KEY = 'dhvani_script_phonetic';
/** Keys that end a Roman word and turn it into the script. */
const ENDS_WORD = [' ', 'Enter', ',', '.', '?', '!', '।', '|'];
/** The Roman word just before the caret; digits alone are left as they are. */
const romanAt = (text: string, pos: number) => {
  const word = text.substring(0, pos).match(/([a-zA-Z0-9]+)$/)?.[1] ?? '';
  return /[a-zA-Z]/.test(word) ? word : '';
};

// One switch for every box that types phonetically: Ctrl+G in one turns them all on or off.
let phoneticOn = (() => {
  try {
    return localStorage.getItem(PHONETIC_KEY) !== 'false';
  } catch {
    return true;
  }
})();
const switchListeners = new Set<() => void>();
const subscribeSwitch = (l: () => void) => {
  switchListeners.add(l);
  return () => switchListeners.delete(l);
};
export const togglePhonetic = () => {
  phoneticOn = !phoneticOn;
  try {
    localStorage.setItem(PHONETIC_KEY, String(phoneticOn));
  } catch {
    /* the switch still works for this session */
  }
  switchListeners.forEach((l) => l());
};
export const usePhoneticSwitch = () => useSyncExternalStore(subscribeSwitch, () => phoneticOn);

/**
 * The language's own mark for a typed `.` or `|`, given the text before the
 * caret: `cut` letters before the caret make way for `put`. Null leaves the
 * key as typed: a language that writes `.`, a decimal point after a digit.
 * `..` after a full stop gives `...`, and `||` gives `॥`.
 */
export const nativeMark = (key: string, language: string, before: string): { cut: number; put: string } | null => {
  const stop = findIndicLanguageConfig(language)?.purnaViram;
  if (!stop || stop === '.') return null;
  if (key === '.') {
    if (/[0-9.]$/.test(before)) return null;
    if (before.endsWith(stop)) return { cut: stop.length, put: '..' };
    return { cut: 0, put: stop };
  }
  if (key === '|') return before.endsWith(stop) ? { cut: stop.length, put: '॥' } : { cut: 0, put: stop };
  return null;
};

export interface PhoneticPopup {
  word: string;
  suggestions: string[];
  selected: number;
  /** Where the caret sits in the window, for placing the list under it. */
  x: number;
  y: number;
}

/**
 * What phonetic typing needs of the box being typed in: a textarea, or a line
 * of text typed in place (see inlineField), which brings its own caret point.
 */
export interface PhoneticField {
  readonly value: string;
  readonly selectionStart: number;
  readonly selectionEnd: number;
  setSelectionRange(start: number, end: number): void;
  focus(): void;
  /** The element that holds focus while typing. */
  element?: Element;
  /** Window position just below the caret. */
  caretPoint?(): { x: number; y: number };
}

const elementOf = (field: PhoneticField) => field.element ?? (field as unknown as Element);

/** Window position just below the caret of a textarea, measured on an invisible copy of it. */
const textareaCaretPoint = (ta: HTMLTextAreaElement) => {
  const cs = getComputedStyle(ta);
  const copy = document.createElement('div');
  for (const p of ['font', 'letterSpacing', 'padding', 'border', 'boxSizing', 'lineHeight', 'overflowWrap', 'wordBreak'] as const) {
    copy.style[p] = cs[p];
  }
  copy.style.width = `${ta.clientWidth}px`;
  copy.style.position = 'absolute';
  copy.style.visibility = 'hidden';
  copy.style.whiteSpace = 'pre-wrap';
  copy.textContent = ta.value.substring(0, ta.selectionStart);
  const mark = document.createElement('span');
  mark.textContent = '​';
  copy.appendChild(mark);
  document.body.appendChild(copy);
  const box = ta.getBoundingClientRect();
  const x = box.left + mark.offsetLeft - ta.scrollLeft;
  const y = box.top + mark.offsetTop + mark.offsetHeight - ta.scrollTop;
  copy.remove();
  return { x, y };
};

const caretPoint = (field: PhoneticField) => (field.caretPoint ? field.caretPoint() : textareaCaretPoint(field as HTMLTextAreaElement));

/**
 * Phonetic typing for any number of plain textareas, or lines typed in place: Roman letters become the
 * script when a word ends, with the same suggestions and saved words as the
 * cue cards. The text lives with the caller, so each handler is handed the
 * textarea's value and the setter that writes it.
 */
export function usePhoneticTyping(language: string) {
  const switchedOn = usePhoneticSwitch();
  // A language with no script of its own to type (an English dub) leaves the keys alone.
  const enabled = switchedOn && !!findIndicLanguageConfig(language);
  const [popup, setPopup] = useState<PhoneticPopup | null>(null);
  const latestLookup = useRef('');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // Keys pressed so far: a caret move put off until after a re-render is skipped when a key
  // came in between (fast typing), which has already put the caret where it belongs.
  const keyCount = useRef(0);
  // A word once in the script stays there, as with Google Input Tools: Backspace takes off one
  // letter (first the space after it), never the whole word back to Roman letters.

  useEffect(() => () => clearTimeout(timer.current), []);

  // The list is placed once, at the caret: when anything scrolls it would be left behind, so it closes.
  useEffect(() => {
    if (!popup) return;
    const close = () => setPopup(null);
    window.addEventListener('scroll', close, true);
    return () => window.removeEventListener('scroll', close, true);
  }, [popup]);

  const toggle = useCallback(() => {
    togglePhonetic();
    setPopup(null);
  }, []);

  const dismiss = useCallback(() => {
    latestLookup.current = '';
    setPopup(null);
  }, []);

  const lookUp = (ta: PhoneticField, word: string) => {
    clearTimeout(timer.current);
    latestLookup.current = word;
    timer.current = setTimeout(async () => {
      let list: string[];
      try {
        list = await getPhoneticSuggestions(word, language, 5);
      } catch {
        list = [transliterateWordOffline(word, language), word].filter(Boolean);
      }
      // A slower lookup for an earlier prefix must not replace the current word's list.
      if (latestLookup.current !== word || document.activeElement !== elementOf(ta)) return;
      setPopup({ word, suggestions: list, selected: 0, ...caretPoint(ta) });
    }, 90);
  };

  /** Puts `converted` in place of the Roman word before the caret. */
  const replaceWord = (ta: PhoneticField, setValue: (text: string) => void, converted: string, sep: string) => {
    const value = ta.value;
    const pos = ta.selectionStart;
    const roman = romanAt(value, pos);
    if (!roman) return;
    const start = pos - roman.length;
    const before = value.substring(0, start) + converted + sep;
    setValue(before + value.substring(pos));
    dismiss();
    const keys = keyCount.current;
    setTimeout(() => {
      if (keyCount.current !== keys) return;
      ta.focus();
      ta.setSelectionRange(before.length, before.length);
    }, 0);
  };

  /**
   * A word ended before its suggestions landed went in with the offline spelling; when they
   * land it becomes their first choice, if it is still there as it was put in.
   */
  const upgradeLater = (ta: PhoneticField, setValue: (text: string) => void, roman: string, placed: string, start: number) => {
    void bestPhoneticSpelling(roman, language)
      .then((best) => {
        const swapped = swapPlacedWord(ta.value, start, placed, best);
        if (swapped === null) return;
        const focused = document.activeElement === elementOf(ta);
        const caret = ta.selectionStart;
        const shift = caret > start ? best.length - placed.length : 0;
        setValue(swapped);
        const keys = keyCount.current;
        if (focused) setTimeout(() => keyCount.current === keys && ta.setSelectionRange(caret + shift, caret + shift), 0);
      })
      .catch(() => {
        /* offline: the offline spelling stays */
      });
  };

  const pick = (ta: PhoneticField, setValue: (text: string) => void, index: number) => {
    const choice = popup?.suggestions[index];
    if (choice) replaceWord(ta, setValue, choice, ' ');
  };

  /** True when the key was used for phonetic typing, so the caller leaves it alone. */
  const onKeyDown = (
    e: React.KeyboardEvent<HTMLElement>,
    setValue: (text: string) => void,
    ta: PhoneticField = e.currentTarget as HTMLTextAreaElement
  ): boolean => {
    keyCount.current += 1;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'g') {
      e.preventDefault();
      toggle();
      return true;
    }
    if (!enabled) return false;

    const roman = romanAt(ta.value, ta.selectionStart);
    const current = popup && popup.word === roman ? popup : null;
    if (current) {
      if (/^[1-5]$/.test(e.key) && Number(e.key) <= current.suggestions.length) {
        e.preventDefault();
        replaceWord(ta, setValue, current.suggestions[Number(e.key) - 1], ' ');
        return true;
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const step = e.key === 'ArrowDown' ? 1 : current.suggestions.length - 1;
        setPopup({ ...current, selected: (current.selected + step) % current.suggestions.length });
        return true;
      }
      if (e.key === 'Tab') {
        e.preventDefault();
        replaceWord(ta, setValue, current.suggestions[current.selected], ' ');
        return true;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        dismiss();
        return true;
      }
    }

    if (ENDS_WORD.includes(e.key) && roman) {
      e.preventDefault();
      const sep = e.key === 'Enter' ? '\n' : (nativeMark(e.key, language, ta.value.substring(0, ta.selectionStart))?.put ?? e.key);
      // Before the suggestions land, the offline spelling stands in until they do.
      const converted = current ? current.suggestions[current.selected] : transliterateWordOffline(roman, language) || roman;
      const start = ta.selectionStart - roman.length;
      replaceWord(ta, setValue, converted, sep);
      if (!current) upgradeLater(ta, setValue, roman, converted, start);
      return true;
    }

    const mark = !e.ctrlKey && !e.metaKey && !e.altKey ? nativeMark(e.key, language, ta.value.substring(0, ta.selectionStart)) : null;
    if (mark) {
      e.preventDefault();
      dismiss();
      const before = ta.value.substring(0, ta.selectionStart - mark.cut) + mark.put;
      setValue(before + ta.value.substring(ta.selectionEnd));
      setTimeout(() => {
        ta.focus();
        ta.setSelectionRange(before.length, before.length);
      }, 0);
      return true;
    }
    return false;
  };

  const onKeyUp = (e: React.KeyboardEvent<HTMLElement>, ta: PhoneticField = e.currentTarget as HTMLTextAreaElement) => {
    if (!enabled || ['ArrowDown', 'ArrowUp', 'Tab', 'Escape', 'Enter'].includes(e.key)) return;
    const roman = romanAt(ta.value, ta.selectionStart);
    if (roman) lookUp(ta, roman);
    else dismiss();
  };

  /**
   * The text with the Roman word before the caret already in the script, for a
   * key the box uses itself (Enter splits a subtitle): null when there is none.
   */
  const finishWord = (ta: PhoneticField): { value: string; caret: number } | null => {
    if (!enabled) return null;
    const pos = ta.selectionStart;
    const roman = romanAt(ta.value, pos);
    if (!roman) return null;
    const current = popup && popup.word === roman ? popup : null;
    const converted = current ? current.suggestions[current.selected] : transliterateWordOffline(roman, language) || roman;
    const start = pos - roman.length;
    dismiss();
    return { value: ta.value.substring(0, start) + converted + ta.value.substring(pos), caret: start + converted.length };
  };

  return { enabled, toggle, popup, pick, dismiss, onKeyDown, onKeyUp, finishWord };
}
