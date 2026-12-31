import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, GraduationCap, Loader2, Search, Trash2, X } from 'lucide-react';
import { ToolWindow, toolPrimaryButton, toolSecondaryButton } from './ToolWindow';
import { Select, languageOptions } from './Select';
import { diffWords } from '../services/wordDiff';
import {
  checkScript,
  fetchLearned,
  forgetLine,
  learnScript,
  restoreLine,
  setLearnedUse,
  settleWord,
  type Learned,
  type LearnedPair,
  type LearnedWord,
  type scriptToTeach,
} from '../services/learnedLines';

/**
 * What Dhvani learned from the user's corrected scripts (2026-12-24), one dub
 * language at a time: teach it this script, answer the words it noticed, and
 * see or take out any sentence it keeps. Nothing is learned without the button
 * and no word is settled without a yes.
 */

/** Sentences drawn at first; the rest come with "Show more". */
const PAGE = 60;

const smallButton = (look: string) => `${look} h-7! px-2.5! text-[12px]!`;

/** The approved line, with the words that came in marked. */
const Approved: React.FC<{ pair: LearnedPair }> = ({ pair }) => (
  <>
    {diffWords(pair.was ?? pair.line, pair.line)
      .filter((part) => part.type !== 'del')
      .map((part, i) => (
        <span key={i} className={part.type === 'ins' ? 'rounded-sm bg-emerald-500/15 text-emerald-200' : undefined}>{part.text}</span>
      ))}
  </>
);

const Heading: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <h3 className="text-[13px] font-semibold text-slate-200">{children}</h3>
);

export const LearnedWindow: React.FC<{
  onClose: () => void;
  /** The open project's dub language; the window starts on it. */
  targetLanguage: string;
  languages: Parameters<typeof languageOptions>[0];
  /** The open project's script, or null when there is none to learn from. */
  script: ReturnType<typeof scriptToTeach> | null;
  projectName: string;
}> = ({ onClose, targetLanguage, languages, script, projectName }) => {
  const [language, setLanguage] = useState(targetLanguage);
  const [learned, setLearned] = useState<Learned | null>(null);
  const [offer, setOffer] = useState<{ ready: number; fresh: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'done' | 'error'; text: string } | null>(null);
  const [removed, setRemoved] = useState<LearnedPair | null>(null);
  const [find, setFind] = useState('');
  const [shownCount, setShownCount] = useState(PAGE);
  // An answer for a language no longer on screen is dropped.
  const onScreen = useRef(language);
  onScreen.current = language;

  // As it was when the window opened: nothing behind the window can change it.
  const [ownScript] = useState(script);
  const teaches = ownScript && language === targetLanguage ? ownScript : null;

  const fail = (err: unknown) => setMessage({ kind: 'error', text: err instanceof Error ? err.message : 'That did not work. Try again.' });

  useEffect(() => {
    const controller = new AbortController();
    setLearned(null);
    setOffer(null);
    setMessage(null);
    setRemoved(null);
    setFind('');
    setShownCount(PAGE);
    Promise.all([
      fetchLearned(language, { signal: controller.signal }),
      teaches ? checkScript(language, teaches, { signal: controller.signal }) : null,
    ])
      .then(([kept, ready]) => {
        if (controller.signal.aborted) return;
        setLearned(kept);
        setOffer(ready);
      })
      .catch((err) => !controller.signal.aborted && fail(err));
    return () => controller.abort();
  }, [language, teaches]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  /** One change at a time; the window then shows what the backend answered. */
  const run = async <T extends Learned>(call: () => Promise<T>, after?: (answer: T) => void) => {
    if (busy) return;
    const asked = language;
    setBusy(true);
    setMessage(null);
    try {
      const answer = await call();
      if (onScreen.current !== asked) return;
      setLearned(answer);
      setRemoved(null);
      after?.(answer);
    } catch (err) {
      if (onScreen.current === asked) fail(err);
    } finally {
      setBusy(false);
    }
  };

  const recheck = () => {
    if (teaches) void checkScript(language, teaches).then((next) => onScreen.current === language && setOffer(next)).catch(() => {});
  };

  const learn = () =>
    teaches &&
    run(() => learnScript(language, teaches, projectName), ({ added }) => {
      setOffer((o) => o && { ...o, fresh: 0 });
      setMessage({ kind: 'done', text: `${added} ${added === 1 ? 'sentence' : 'sentences'} learned. The next ${language} translation uses them.` });
    });
  const settle = (word: LearnedWord, accept: boolean) => run(() => settleWord(language, word, accept));
  const forget = (pair: LearnedPair) =>
    run(() => forgetLine(language, pair.id), () => {
      setRemoved(pair);
      recheck();
    });
  const putBack = (pair: LearnedPair) => run(() => restoreLine(language, pair), recheck);

  const pairs = learned?.pairs ?? [];
  const found = useMemo(() => {
    const words = find.trim().toLowerCase();
    return words ? pairs.filter((p) => `${p.english}\n${p.line}\n${p.was ?? ''}`.toLowerCase().includes(words)) : pairs;
  }, [pairs, find]);
  const sentences = (n: number) => `${n} ${n === 1 ? 'sentence' : 'sentences'}`;

  return (
    <ToolWindow
      onClose={onClose}
      title="Learned from your scripts"
      subtitle="Your corrections, used the next time Dhvani translates"
      icon={GraduationCap}
      tone="emerald"
      widthClassName="max-w-[46rem]"
      heightClassName="h-[44rem]"
      headerExtra={
        <Select value={language} onChange={setLanguage} options={languageOptions(languages)} aria-label="Dub language" className="w-40" />
      }
      footer={
        <>
          <button
            type="button"
            role="switch"
            aria-checked={learned?.on ?? true}
            aria-label={`Use what was learned in ${language} translations`}
            disabled={!learned || busy}
            onClick={() => learned && void run(() => setLearnedUse(language, !learned.on))}
            className={`relative w-[34px] h-5 rounded-full shrink-0 transition-colors cursor-default disabled:opacity-50 ${learned?.on ?? true ? 'bg-indigo-500' : 'bg-slate-700'}`}
          >
            <span className={`absolute top-[3px] w-3.5 h-3.5 rounded-full bg-white transition-all ${learned?.on ?? true ? 'left-[17px]' : 'left-[3px]'}`} />
          </button>
          {/* The answer to what was just pressed takes this text's place, so the list under the pointer never moves. */}
          {message && learned ? (
            <span role="status" className={`min-w-0 flex-1 text-[12.5px] ${message.kind === 'error' ? 'text-rose-200' : 'text-emerald-200'}`}>{message.text}</span>
          ) : removed ? (
            <span role="status" className="min-w-0 flex-1 flex items-center gap-2 text-[12.5px] text-slate-300">
              <span className="min-w-0 truncate">Taken out: {removed.line}</span>
              <button type="button" disabled={busy} onClick={() => putBack(removed)} className="cursor-default whitespace-nowrap font-medium text-indigo-300 hover:text-indigo-200">Put back</button>
            </span>
          ) : (
            <span className="min-w-0 flex-1 text-[12.5px] text-slate-400">
              <span className="text-slate-200">Use in {language} translations.</span> Kept on this computer. 3-Step Script uses the words only.
            </span>
          )}
          <button type="button" onClick={onClose} className={toolPrimaryButton}>Done</button>
        </>
      }
      bodyClassName="px-5 py-4"
    >
      <div className="flex flex-col gap-5">
        {/* What was done is told in the foot; here only with nothing else to show. */}
        {message && !learned && (
          <p role="status" className={`rounded-lg px-3 py-2 text-[12.5px] ${message.kind === 'error' ? 'bg-rose-500/10 text-rose-200' : 'bg-emerald-500/10 text-emerald-200'}`}>
            {message.text}
          </p>
        )}
        {!learned && !message && (
          <p className="flex items-center gap-2 text-[13px] text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading…
          </p>
        )}

        {offer && (
          <section className="flex flex-wrap items-center gap-3 rounded-xl border border-edge bg-slate-950/60 p-3">
            <span className="min-w-[14rem] flex-1">
              <span className="block text-[14px] font-semibold text-slate-100">
                {offer.fresh > 0
                  ? teaches?.all
                    ? `${sentences(offer.fresh)} in your own script`
                    : `${sentences(offer.fresh)} you corrected in this script`
                  : offer.ready > 0
                    ? 'This script is learned'
                    : 'Nothing to learn from this script yet'}
              </span>
              <span className="mt-0.5 block text-[12.5px] text-slate-400">
                {offer.fresh > 0
                  ? 'Press this once the script is right. It uses no credits.'
                  : offer.ready > 0
                    ? 'Correct more lines and you can teach it again.'
                    : 'Correct the lines that sound wrong in Review, then come back here.'}
              </span>
            </span>
            {offer.fresh > 0 && (
              <button type="button" onClick={learn} disabled={busy} className={toolPrimaryButton}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <GraduationCap className="h-4 w-4" aria-hidden="true" />}
                Learn from this script
              </button>
            )}
          </section>
        )}

        {learned && learned.proposals.length > 0 && (
          <section className="flex flex-col gap-2">
            <Heading>Words you keep changing</Heading>
            <ul className="divide-y divide-edge rounded-xl border border-edge">
              {learned.proposals.map((word) => (
                <li key={word.word} className="flex flex-wrap items-center gap-2 px-3 py-2">
                  <span className="flex min-w-[12rem] flex-1 flex-wrap items-center gap-2 text-[14px]">
                    <span className="text-slate-400">{word.word}</span>
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-label="to" />
                    <span className="font-medium text-slate-100">{word.say}</span>
                    <span className="text-[12px] text-slate-500">{word.times} times</span>
                  </span>
                  <button type="button" disabled={busy} onClick={() => settle(word, false)} className={smallButton(toolSecondaryButton)}>No</button>
                  <button type="button" disabled={busy} onClick={() => settle(word, true)} className={smallButton(toolPrimaryButton)}>Always say it</button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {learned && learned.words.length > 0 && (
          <section className="flex flex-col gap-2">
            <Heading>Always said this way</Heading>
            <ul className="flex flex-wrap gap-1.5">
              {learned.words.map((word) => (
                <li key={word.word} className="flex h-7 items-center gap-1.5 rounded-lg border border-edge bg-slate-950/60 pl-2.5 pr-1 text-[13px]">
                  <span className="text-slate-400">{word.word}</span>
                  <ArrowRight className="h-3 w-3 text-slate-500" aria-label="to" />
                  <span className="text-slate-100">{word.say}</span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => settle(word, false)}
                    aria-label={`Stop always saying ${word.say}`}
                    title="Stop always saying it this way"
                    className="flex h-5 w-5 cursor-default items-center justify-center rounded text-slate-500 hover:bg-slate-800 hover:text-slate-100"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {learned && (
          <section className="flex flex-col gap-2">
            <div className="flex h-8 items-center gap-3">
              <Heading>
                Sentences <span className="font-normal tabular-nums text-slate-500">{pairs.length}</span>
              </Heading>
              {pairs.length > 5 && (
                <label className="ml-auto flex h-8 w-56 items-center gap-2 rounded-lg border border-edge bg-slate-950 px-2.5 text-slate-500 focus-within:border-indigo-500">
                  <Search className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <input
                    value={find}
                    onChange={(e) => setFind(e.target.value)}
                    placeholder="Find a sentence"
                    aria-label="Find a sentence"
                    className="min-w-0 flex-1 bg-transparent text-[13px] text-slate-100 placeholder:text-slate-500 focus:outline-none"
                  />
                </label>
              )}
            </div>
            {pairs.length === 0 ? (
              <p className="text-[13px] text-slate-400">No {language} sentences yet.</p>
            ) : found.length === 0 ? (
              <p className="text-[13px] text-slate-400">No sentence has “{find.trim()}”.</p>
            ) : (
              <ul className="divide-y divide-edge rounded-xl border border-edge">
                {found.slice(0, shownCount).map((pair) => (
                  <li key={pair.id} className="flex items-start gap-2 px-3 py-2.5">
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="text-[12.5px] text-slate-400">{pair.english}</p>
                      <p className="text-[14.5px] leading-relaxed text-slate-100"><Approved pair={pair} /></p>
                      {pair.was && <p className="text-[12.5px] leading-relaxed text-slate-500">Before: {pair.was}</p>}
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => forget(pair)}
                      aria-label={`Take out: ${pair.line}`}
                      title="Take this sentence out"
                      className="flex h-7 w-7 shrink-0 cursor-default items-center justify-center rounded-lg text-slate-500 hover:bg-slate-800 hover:text-slate-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {found.length > shownCount && (
              <button type="button" onClick={() => setShownCount((n) => n + PAGE)} className={`${toolSecondaryButton} self-center`}>
                Show {Math.min(PAGE, found.length - shownCount)} more
              </button>
            )}
          </section>
        )}
      </div>
    </ToolWindow>
  );
};
