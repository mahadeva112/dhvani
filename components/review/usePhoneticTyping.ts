import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import {
  bestPhoneticSpelling,
  findIndicLanguageConfig,
  getPhoneticSuggestions,
  knownPhoneticSpelling,
  rememberSpelling,
  swapPlacedWord,
  transliterateWordOffline,
} from '../../services/indicTransliteration';

const PHONETIC_KEY = 'dhvani_script_phonetic';
/** How long Enter waits for a word's spelling to land before the offline one is used. */
const ENTER_WAIT_MS = 700;
/** Keys that end a Roman word and turn it into the script. */
const ENDS_WORD = [' ', 'Enter', ',', '.', '?', '!', '।', '|'];
/** The Roman word just before the caret; digits alone are left as they are. */
const romanAt = (text: string, pos: number) => {
  const word = text.substring(0, pos).match(/([a-zA-Z0-9]+)$/)?.[1] ?? '';
  return /[a-zA-Z]/.test(word) ? word : '';
};

/** The whole Roman word that begins at `start`; empty inside an expression tag ("[calm"), which stays English. */
const romanFrom = (text: string, start: number) => {
  if (/[a-zA-Z0-9]$/.test(text.substring(0, start)) || /\[[^\]]*$/.test(text.substring(0, start))) return '';
  const word = text.substring(start).match(/^[a-zA-Z0-9]+/)?.[0] ?? '';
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
 * of text typed in place (see scriptDoc), which brings its own caret point.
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
  /** True while the caret is in it, for a field that shares its element with others (a line of the Script view). */
  holdsCaret?(): boolean;
}

const elementOf = (field: PhoneticField) => field.element ?? (field as unknown as Element);
const holdsCaret = (field: PhoneticField) => (field.holdsCaret ? field.holdsCaret() : document.activeElement === elementOf(field));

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
  // The word Esc was pressed on: it stays in English when it ends.
  const keptEnglish = useRef('');
  // All of those: coming back to one later and adding a space or a comma leaves it in English too.
  const keptWords = useRef(new Set<string>());
  // The Roman word being typed, from its first typed letter until it is in the script: leaving it
  // with a click ends it too. One that was only clicked into is not here, so it stays as it is.
  const typing = useRef<{ ta: PhoneticField; setValue: (text: string) => void; start: number; word: string } | null>(null);
  // An Enter waiting for its word's spelling: a second one is not taken as another split.
  const finishing = useRef(false);
  // A word once in the script stays there, as with Google Input Tools: Backspace takes off one
  // letter (first the space after it), never the whole word back to Roman letters.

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
    if (word === keptEnglish.current) return;
    keptEnglish.current = '';
    if (latestLookup.current === word) return;
    latestLookup.current = word;
    void getPhoneticSuggestions(word, language).then((suggestions) => {
      // A slower lookup for an earlier prefix must not replace the current word's list.
      if (latestLookup.current !== word || !holdsCaret(ta)) return;
      setPopup({ word, suggestions, selected: 0, ...caretPoint(ta) });
    });
  };

  /**
   * Writes the text and puts the caret in it at once. Left for later, the caret would wait at
   * the end of the text, where a fast typist's next letter then lands.
   */
  const write = (ta: PhoneticField, setValue: (text: string) => void, text: string, caret: number) => {
    const was = ta.value;
    flushSync(() => setValue(text));
    const place = () => {
      ta.focus();
      ta.setSelectionRange(caret, caret);
    };
    if (ta.value !== was) place();
    // The box's owner writes it a little later: the caret goes in after it.
    else setTimeout(place, 0);
  };

  /** The spelling a word gets now: the one picked in the list, Google's when it is here, else the offline one until it is. */
  const spell = (roman: string): { text: string; final: boolean } => {
    if (roman === keptEnglish.current) return { text: roman, final: true };
    if (popup?.word === roman) return { text: popup.suggestions[popup.selected], final: true };
    const known = knownPhoneticSpelling(roman, language);
    if (known) return { text: known, final: true };
    return { text: transliterateWordOffline(roman, language) || roman, final: false };
  };

  const keepIfKept = (roman: string) => {
    if (!typing.current && keptWords.current.has(roman)) keptEnglish.current = roman;
  };

  /** Puts `converted` in place of the Roman word before the caret. */
  const replaceWord = (ta: PhoneticField, setValue: (text: string) => void, converted: string, sep: string) => {
    const value = ta.value;
    const pos = ta.selectionStart;
    const roman = romanAt(value, pos);
    if (!roman) return;
    const before = value.substring(0, pos - roman.length) + converted + sep;
    typing.current = null;
    rememberSpelling(roman, language, converted);
    dismiss();
    write(ta, setValue, before + value.substring(pos), before.length);
  };

  /**
   * A word ended before its suggestions landed went in with the offline spelling; when they
   * land it becomes their first choice, if it is still there as it was put in.
   */
  const upgradeLater = (ta: PhoneticField, setValue: (text: string) => void, roman: string, placed: string, start: number) => {
    void bestPhoneticSpelling(roman, language)
      .then((best) => {
        rememberSpelling(roman, language, best);
        const swapped = swapPlacedWord(ta.value, start, placed, best);
        if (swapped === null) return;
        const focused = holdsCaret(ta);
        const caret = ta.selectionStart;
        const shift = caret > start ? best.length - placed.length : 0;
        if (focused) write(ta, setValue, swapped, caret + shift);
        else setValue(swapped);
      })
      .catch(() => {
        /* offline: the offline spelling stays */
      });
  };

  /**
   * Ends the word being typed when the caret went elsewhere without a Space: `put` gets the text with
   * it in the script. `setValue` writes a better spelling that lands later, as after a Space.
   */
  const endTyping = (put: (text: string, grown: number, start: number) => void) => {
    const word = typing.current;
    typing.current = null;
    if (!word || !enabled) return;
    const value = word.ta.value;
    const roman = romanFrom(value, word.start);
    if (roman !== word.word || roman === keptEnglish.current) return;
    const { text: converted, final } = spell(roman);
    rememberSpelling(roman, language, converted);
    put(value.substring(0, word.start) + converted + value.substring(word.start + roman.length), converted.length - roman.length, word.start);
    if (!final) upgradeLater(word.ta, word.setValue, roman, converted, word.start);
  };

  /**
   * For the box's onBlur: the word still being typed goes into the script, as a Space would put it.
   * `put` writes the text where the box saves it some other way than its typing does.
   */
  const leave = (put?: (text: string) => void) => {
    // Another window came to the front: the box still holds the typing, so the word goes on after it.
    if (typing.current && holdsCaret(typing.current.ta)) return;
    const setValue = typing.current?.setValue;
    // Written at once, so a box that saves itself on leaving finds the finished word in it.
    endTyping((text) => (put ? put(text) : flushSync(() => setValue?.(text))));
    dismiss();
  };

  // A click elsewhere in the same box ends the word too; the caret stays where the click put it.
  useEffect(() => {
    const clicked = () => {
      const word = typing.current;
      if (!word || !holdsCaret(word.ta)) return;
      const { selectionStart: from, selectionEnd: to } = word.ta;
      if (from !== to || (from >= word.start && from <= word.start + word.word.length)) return;
      endTyping((text, grown, start) => {
        dismiss();
        write(word.ta, word.setValue, text, from > start ? from + grown : from);
      });
    };
    document.addEventListener('click', clicked);
    return () => document.removeEventListener('click', clicked);
  });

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
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'g') {
      e.preventDefault();
      toggle();
      return true;
    }
    if (!enabled) return false;
    const roman = romanAt(ta.value, ta.selectionStart);
    // The word this letter makes is asked for as the key goes down, so its spelling is mostly here when the word ends.
    if (/^[a-zA-Z]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
      void getPhoneticSuggestions(roman + e.key, language);
      const start = ta.selectionStart - roman.length;
      const next = ta.value.substring(0, ta.selectionStart) + e.key + ta.value.substring(ta.selectionEnd);
      typing.current = { ta, setValue, start, word: romanFrom(next, start) };
    }
    const current = popup && popup.word === roman ? popup : null;
    if (e.key === 'Escape') {
      // Esc keeps the word as typed, its list open yet or still on its way. With no word being
      // typed the key is the box's own, and leaving the box then changes nothing.
      const keeps = roman && (current || typing.current);
      typing.current = null;
      if (keeps) {
        e.preventDefault();
        dismiss();
        keptEnglish.current = roman;
        keptWords.current.add(roman);
        return true;
      }
    }
    if (current) {
      if (/^[1-9]$/.test(e.key) && Number(e.key) <= current.suggestions.length) {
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
    }

    if (ENDS_WORD.includes(e.key) && roman) {
      e.preventDefault();
      const sep = e.key === 'Enter' ? '\n' : (nativeMark(e.key, language, ta.value.substring(0, ta.selectionStart))?.put ?? e.key);
      keepIfKept(roman);
      const { text: converted, final } = spell(roman);
      const start = ta.selectionStart - roman.length;
      replaceWord(ta, setValue, converted, sep);
      if (!final) upgradeLater(ta, setValue, roman, converted, start);
      return true;
    }

    const mark = !e.ctrlKey && !e.metaKey && !e.altKey ? nativeMark(e.key, language, ta.value.substring(0, ta.selectionStart)) : null;
    if (mark) {
      e.preventDefault();
      dismiss();
      const before = ta.value.substring(0, ta.selectionStart - mark.cut) + mark.put;
      write(ta, setValue, before + ta.value.substring(ta.selectionEnd), before.length);
      return true;
    }
    return false;
  };

  const onKeyUp = (e: React.KeyboardEvent<HTMLElement>, ta: PhoneticField = e.currentTarget as HTMLTextAreaElement) => {
    if (!enabled || ['ArrowDown', 'ArrowUp', 'Tab', 'Escape', 'Enter'].includes(e.key)) return;
    const roman = romanAt(ta.value, ta.selectionStart);
    // A letter taken off or put in changes the word that is being typed.
    if (typing.current && roman && ta.selectionStart - roman.length === typing.current.start) {
      typing.current.word = romanFrom(ta.value, typing.current.start);
    }
    if (roman) lookUp(ta, roman);
    else {
      keptEnglish.current = '';
      dismiss();
    }
  };

  /**
   * For a key the box uses itself (Enter splits a subtitle): gives `then` the text with the Roman
   * word before the caret already in the script, and where the caret is in it. The words go on to
   * another place, where a later spelling cannot follow them, so one still on its way is waited for.
   */
  const finishWord = (ta: PhoneticField, then: (value: string, caret: number) => void) => {
    if (finishing.current) return;
    const pos = ta.selectionStart;
    const roman = enabled ? romanAt(ta.value, pos) : '';
    if (!roman) {
      then(ta.value, pos);
      return;
    }
    const start = pos - roman.length;
    const finish = (converted: string) => {
      // Letters typed while it waited are after the caret, so they go with what follows it.
      const now = ta.value;
      if (now.substring(start, pos) === roman) then(now.substring(0, start) + converted + now.substring(pos), start + converted.length);
      else then(now, ta.selectionStart);
    };
    keepIfKept(roman);
    const { text, final } = spell(roman);
    typing.current = null;
    dismiss();
    if (final) {
      rememberSpelling(roman, language, text);
      finish(text);
      return;
    }
    finishing.current = true;
    const waited = new Promise<string>((resolve) => setTimeout(() => resolve(text), ENTER_WAIT_MS));
    void Promise.race([bestPhoneticSpelling(roman, language), waited]).then((best) => {
      finishing.current = false;
      rememberSpelling(roman, language, best);
      finish(best || text);
    });
  };

  return { enabled, toggle, popup, pick, dismiss, leave, onKeyDown, onKeyUp, finishWord };
}
