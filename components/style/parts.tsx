import React, { useEffect, useRef, useState } from 'react';
import { fetchStyles, STYLES_CHANGED_EVENT, type OwnStyles } from '../../services/ownStyles';
import { fetchLearned, type Learned } from '../../services/learnedLines';

/** What the parts of the Translation style window share: small controls, and what the backend keeps. */

export const field =
  'w-full border border-slate-700 bg-slate-950/60 text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none focus:ring-4 focus:ring-indigo-500/15';
/** The part's own scrolling body, and the row under it that stays in place. */
export const partBody = 'min-h-0 flex-1 overflow-y-auto px-5 [scrollbar-width:thin]';
export const partFoot = 'flex h-12 shrink-0 items-center gap-2.5 border-t border-edge px-5 text-[12.5px] text-slate-400';
export const iconButton = 'flex h-7 w-7 shrink-0 cursor-default items-center justify-center rounded-lg text-slate-500 hover:bg-slate-800 hover:text-slate-100 disabled:opacity-40';

export const Switch: React.FC<{ on: boolean; label: string; disabled?: boolean; onChange: () => void; className?: string }> = ({ on, label, disabled, onChange, className = '' }) => (
  <button
    type="button"
    role="switch"
    aria-checked={on}
    aria-label={label}
    disabled={disabled}
    onClick={onChange}
    className={`relative h-5 w-[34px] shrink-0 cursor-default rounded-full transition-colors disabled:opacity-50 ${on ? 'bg-indigo-500' : 'bg-slate-700'} ${className}`}
  >
    <span className={`absolute top-[3px] h-3.5 w-3.5 rounded-full bg-white transition-all ${on ? 'left-[17px]' : 'left-[3px]'}`} />
  </button>
);

/** Says while something is being written and not kept yet, so nothing throws it away unasked. */
export const useUnkept = (unkept: boolean, tell: (unkept: boolean) => void) => {
  useEffect(() => tell(unkept), [unkept]);
  useEffect(() => () => tell(false), []);
};

export const said = (err: unknown) => (err instanceof Error ? err.message : 'That did not work. Try again.');

/** The own styles of a language, kept up with every change made anywhere in the app; `error` when they could not be read. */
export const useStyles = (language: string) => {
  const [styles, setStyles] = useState<OwnStyles | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const read = () =>
      fetchStyles(language, { signal: controller.signal }).then(
        () => setError(null),
        (err) => !controller.signal.aborted && setError(said(err))
      );
    const changed = (e: Event) => {
      const answer = (e as CustomEvent<OwnStyles>).detail;
      if (answer.language === language) setStyles(answer);
    };
    window.addEventListener(STYLES_CHANGED_EVENT, changed);
    // Another window of Dhvani may have changed them.
    window.addEventListener('focus', read);
    void read();
    return () => {
      controller.abort();
      window.removeEventListener(STYLES_CHANGED_EVENT, changed);
      window.removeEventListener('focus', read);
    };
  }, [language]);
  return { styles: styles?.language === language ? styles : null, error };
};

export interface LearnedBook {
  learned: Learned | null;
  error: string | null;
  busy: boolean;
  /** One change at a time; what the backend answered is then shown, and `after` hears it. */
  run: <T extends Learned>(call: () => Promise<T>, after?: (answer: T) => void) => Promise<void>;
}
/** The sentences and words of a language or of an own style (`book`). */
export const useLearnedBook = (language: string, book: string): LearnedBook => {
  const [learned, setLearned] = useState<Learned | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // An answer for a book no longer on screen is dropped.
  const onScreen = useRef(book);
  onScreen.current = book;
  const working = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    setLearned(null);
    setError(null);
    fetchLearned(language, { book, signal: controller.signal })
      .then(setLearned)
      .catch((err) => !controller.signal.aborted && setError(said(err)));
    return () => controller.abort();
  }, [language, book]);
  const run: LearnedBook['run'] = async (call, after) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError(null);
    try {
      const answer = await call();
      if (onScreen.current === book) {
        setLearned(answer);
        after?.(answer);
      }
      // The counts beside the style.
      void fetchStyles(language).catch(() => {});
    } catch (err) {
      if (onScreen.current === book) setError(said(err));
    } finally {
      working.current = false;
      setBusy(false);
    }
  };
  return { learned: learned && (learned.book ?? learned.language) === book ? learned : null, error, busy, run };
};
