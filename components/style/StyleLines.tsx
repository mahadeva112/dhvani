import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, GraduationCap, Loader2, Plus, Search, Trash2, X } from 'lucide-react';
import { toolPrimaryButton, toolSecondaryButton } from '../ToolWindow';
import { diffWords } from '../../services/wordDiff';
import { checkScript, forgetLine, learnScript, restoreLine, setLearnedUse, settleWord, type LearnedPair, type LearnedWord, type scriptToTeach } from '../../services/learnedLines';
import { Switch, field, iconButton, partBody, partFoot, useLearnedBook, type LearnedBook } from './parts';

/**
 * The sentences and the words of a style: the user's own corrections, used
 * the next time Dhvani translates. Nothing is learned without the button and
 * no word is settled without a yes.
 */

/** Sentences drawn at first; the rest come with "Show more". */
const PAGE = 60;
const smallButton = (look: string) => `${look} h-7! px-2.5! text-[12px]!`;
const sentences = (n: number) => `${n.toLocaleString('en')} ${n === 1 ? 'sentence' : 'sentences'}`;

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

const Waiting: React.FC<{ book: LearnedBook }> = ({ book }) =>
  book.learned ? null : (
    <p role={book.error ? 'alert' : 'status'} className={`flex items-center gap-2 py-4 text-[13px] ${book.error ? 'text-rose-200' : 'text-slate-400'}`}>
      {book.error ?? (
        <>
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading…
        </>
      )}
    </p>
  );

export const StyleLines: React.FC<{
  language: string;
  book: string;
  /** The style's name, for what is told. */
  styleName: string;
  /** The open project's script, or null when there is none to learn from. */
  script: ReturnType<typeof scriptToTeach> | null;
  projectName: string;
}> = ({ language, book, styleName, script, projectName }) => {
  const state = useLearnedBook(language, book);
  const { learned, busy, run, error } = state;
  const [offer, setOffer] = useState<{ ready: number; fresh: number; corrected: number } | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [removed, setRemoved] = useState<LearnedPair | null>(null);
  const [find, setFind] = useState('');
  const [shownCount, setShownCount] = useState(PAGE);
  const teaches = script;

  const check = (signal?: AbortSignal) => teaches && checkScript(language, teaches, { book, signal }).then(setOffer).catch(() => {});
  useEffect(() => {
    const controller = new AbortController();
    setOffer(null);
    setDone(null);
    setRemoved(null);
    void check(controller.signal);
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [language, book, teaches]);

  const tell = (words: string | null, pair: LearnedPair | null = null) => {
    setDone(words);
    setRemoved(pair);
  };
  const learn = () =>
    teaches &&
    run(
      () => learnScript(language, teaches, projectName, book),
      ({ added }) => {
        setOffer((o) => o && { ...o, fresh: 0, corrected: 0 });
        tell(`${sentences(added)} added. The next ${language} translation in this style uses them.`);
      }
    );

  const pairs = learned?.pairs ?? [];
  const found = useMemo(() => {
    const words = find.trim().toLowerCase();
    return words ? pairs.filter((p) => `${p.english}\n${p.line}\n${p.was ?? ''}`.toLowerCase().includes(words)) : pairs;
  }, [pairs, find]);

  return (
    <>
      <div className={partBody}>
        <Waiting book={state} />
        {learned && offer && (
          <section className="my-4 flex flex-wrap items-center gap-3 rounded-xl border border-edge bg-slate-950/60 p-3">
            <span className="min-w-[14rem] flex-1">
              <span className="block text-[14px] font-semibold text-slate-100">
                {offer.fresh === 0 ? (offer.ready > 0 ? 'This script is learned' : 'Nothing to learn from this script yet') : offer.corrected > 0 ? `${sentences(offer.corrected)} you corrected in this script` : `${sentences(offer.fresh)} in your own script`}
              </span>
              <span className="mt-0.5 block text-[12.5px] text-slate-400">{offer.fresh > 0 ? 'Press this once the script is right. It uses no credits.' : offer.ready > 0 ? 'Correct more lines and you can teach it again.' : 'Correct the lines that sound wrong in Review, then come back here.'}</span>
            </span>
            {offer.fresh > 0 && (
              <button type="button" onClick={learn} disabled={busy} className={toolPrimaryButton}>
                <GraduationCap className="h-4 w-4" aria-hidden="true" /> Learn from this script
              </button>
            )}
          </section>
        )}
        {learned && pairs.length > 5 && (
          <label className="sticky top-0 z-10 -mx-5 flex items-center gap-2 border-b border-edge bg-slate-900 px-5 py-2.5 text-slate-500">
            <Search className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <input value={find} onChange={(e) => setFind(e.target.value)} placeholder={`Find in ${sentences(pairs.length)}`} aria-label="Find a sentence" className="h-6 min-w-0 flex-1 bg-transparent text-[13px] text-slate-100 placeholder:text-slate-500 focus:outline-none" />
          </label>
        )}
        {learned && pairs.length === 0 && !offer && <p className="py-4 text-[13px] text-slate-400">No sentences yet.</p>}
        {learned && pairs.length > 0 && found.length === 0 && <p className="py-4 text-[13px] text-slate-400">No sentence has “{find.trim()}”.</p>}
        <ul className="divide-y divide-edge">
          {found.slice(0, shownCount).map((pair) => (
            <li key={pair.id} className="flex items-start gap-2 py-2.5">
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="text-[12.5px] text-slate-400">{pair.english}</p>
                <p className="text-[14.5px] leading-relaxed text-slate-100"><Approved pair={pair} /></p>
                {pair.was && <p className="text-[12.5px] leading-relaxed text-slate-500">Before: {pair.was}</p>}
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  run(() => forgetLine(language, pair.id, book), () => {
                    tell(null, pair);
                    void check();
                  })
                }
                aria-label={`Take out: ${pair.line}`}
                title="Take this sentence out"
                className={iconButton}
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
        {found.length > shownCount && (
          <button type="button" onClick={() => setShownCount((n) => n + PAGE)} className={`${toolSecondaryButton} mx-auto my-3 flex!`}>
            Show {Math.min(PAGE, found.length - shownCount)} more
          </button>
        )}
      </div>
      <div className={partFoot}>
        <Switch on={learned?.on ?? true} label={`Use these sentences in ${styleName}`} disabled={!learned || busy} onChange={() => learned && void run(() => setLearnedUse(language, !learned.on, book), () => tell(null))} />
        {error && learned ? (
          <span role="alert" className="min-w-0 flex-1 truncate text-rose-200">{error}</span>
        ) : done ? (
          <span role="status" className="min-w-0 flex-1 truncate text-emerald-200">{done}</span>
        ) : removed ? (
          <span role="status" className="flex min-w-0 flex-1 items-center gap-2 text-slate-300">
            <span className="min-w-0 truncate">Taken out: {removed.line}</span>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                run(() => restoreLine(language, removed, book), () => {
                  tell(null);
                  void check();
                })
              }
              className="cursor-default whitespace-nowrap font-medium text-indigo-300 hover:text-indigo-200"
            >
              Put back
            </button>
          </span>
        ) : (
          <span className="min-w-0 flex-1 truncate">
            <span className="text-slate-200">Use these sentences.</span> 3-Step Script uses the words only.
          </span>
        )}
      </div>
    </>
  );
};

export const StyleWords: React.FC<{ language: string; book: string; styleName: string; own: boolean }> = ({ language, book, styleName, own }) => {
  const state = useLearnedBook(language, book);
  const { learned, busy, run, error } = state;
  const [word, setWord] = useState('');
  const [say, setSay] = useState('');
  const settle = (one: LearnedWord, accept: boolean) => run(() => settleWord(language, one, accept, book));
  const oneWord = word.trim() !== '' && !/\s/.test(word.trim());
  const ready = oneWord && say.trim() !== '' && say.trim() !== word.trim() && !busy && Boolean(learned);
  const add = () =>
    run(() => settleWord(language, { word: word.trim(), say: say.trim() }, true, book), () => {
      setWord('');
      setSay('');
    });

  return (
    <>
      <div className={`${partBody} flex flex-col gap-5 py-4`}>
        <Waiting book={state} />
        {learned && learned.proposals.length > 0 && (
          <section className="flex flex-col gap-2">
            <h4 className="text-[13px] font-semibold text-slate-200">Words you keep changing</h4>
            <ul className="divide-y divide-edge rounded-xl border border-edge">
              {learned.proposals.map((one) => (
                <li key={one.word} className="flex flex-wrap items-center gap-2 px-3 py-2">
                  <span className="flex min-w-[12rem] flex-1 flex-wrap items-center gap-2 text-[14px]">
                    <span className="text-slate-400">{one.word}</span>
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-label="to" />
                    <span className="font-medium text-slate-100">{one.say}</span>
                    <span className="text-[12px] text-slate-500">{one.times} times</span>
                  </span>
                  <button type="button" disabled={busy} onClick={() => settle(one, false)} className={smallButton(toolSecondaryButton)}>No</button>
                  <button type="button" disabled={busy} onClick={() => settle(one, true)} className={smallButton(toolPrimaryButton)}>Always say it</button>
                </li>
              ))}
            </ul>
          </section>
        )}
        {learned && (
          <section className="flex flex-col gap-2">
            <h4 className="text-[13px] font-semibold text-slate-200">Always said this way</h4>
            {learned.words.length === 0 && <p className="text-[13px] text-slate-400">No words yet.</p>}
            <ul className="flex flex-wrap gap-1.5">
              {learned.words.map((one) => (
                <li key={one.word} className="flex h-8 items-center gap-1.5 rounded-lg border border-edge bg-slate-950/60 pl-2.5 pr-1 text-[14px]">
                  <span className="text-slate-400">{one.word}</span>
                  <ArrowRight className="h-3 w-3 text-slate-500" aria-label="to" />
                  <span className="text-slate-100">{one.say}</span>
                  <button type="button" disabled={busy} onClick={() => settle(one, false)} aria-label={`Stop always saying ${one.say}`} title="Stop always saying it this way" className="flex h-5 w-5 cursor-default items-center justify-center rounded text-slate-500 hover:bg-slate-800 hover:text-slate-100">
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
            <form
              className="mt-1 flex flex-wrap items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (ready) void add();
              }}
            >
              <input value={word} onChange={(e) => setWord(e.target.value)} maxLength={60} placeholder="Instead of this word" aria-label="Instead of this word" className={`${field} h-9 w-44! rounded-[9px] px-3 text-[14px]`} />
              <ArrowRight className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
              <input value={say} onChange={(e) => setSay(e.target.value)} maxLength={120} placeholder="Say this" aria-label="Say this" className={`${field} h-9 w-44! rounded-[9px] px-3 text-[14px]`} />
              <button type="submit" disabled={!ready} className={toolSecondaryButton}>
                <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add
              </button>
            </form>
          </section>
        )}
      </div>
      <div className={partFoot}>
        <span role={error ? 'alert' : undefined} className={`min-w-0 flex-1 truncate ${error && learned ? 'text-rose-200' : ''}`}>
          {error && learned ? error : word.trim() && !oneWord ? 'The first box takes one word.' : own ? `Only in ${styleName}. Words for every ${language} project are in Memory.` : `In every ${language} style that comes with Dhvani. Words for every project are in Memory.`}
        </span>
      </div>
    </>
  );
};
