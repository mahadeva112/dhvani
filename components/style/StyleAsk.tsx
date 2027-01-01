import React, { useEffect, useState } from 'react';
import { GraduationCap } from 'lucide-react';
import type { BatchJob } from '../../types';
import { checkScript, learnScript, scriptToTeach, unlearnScript } from '../../services/learnedLines';
import { fetchStyles } from '../../services/ownStyles';
import { askedBefore, keepAsked, worthAsking } from '../../services/styleAsk';
import { reportError } from '../../services/errorPopup';

/**
 * Asked once when an export is done, under its files: the script is finished,
 * so what the user corrected in it can go into the style the next one is
 * written in. Nothing is learned without Add.
 */
export const StyleAsk: React.FC<{
  projectId: string;
  projectName: string;
  language: string;
  /** Where the lines go: the project's own style, or the language. */
  book: string;
  /** The own style's name, or null. */
  styleName: string | null;
  job: BatchJob;
}> = ({ projectId, projectName, language, book, styleName, job }) => {
  // The script as it was exported.
  const [script] = useState(() => scriptToTeach(job.segments ?? [], job));
  const [found, setFound] = useState<{ fresh: number; corrected: number } | null>(null);
  const [state, setState] = useState<'ask' | 'busy' | 'added' | 'no'>('ask');
  const [undo, setUndo] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    checkScript(language, script, { book, signal: controller.signal })
      .then((answer) => !controller.signal.aborted && worthAsking(answer, askedBefore(projectId, book)) && setFound(answer))
      .catch(() => {});
    return () => controller.abort();
  }, [language, book, script, projectId]);
  if (!found) return null;

  const lines = (n: number) => `${n.toLocaleString('en')} ${n === 1 ? 'sentence' : 'sentences'}`;
  const where = styleName ? `“${styleName}”` : `what Dhvani learned in ${language}`;
  const add = async () => {
    setState('busy');
    try {
      const answer = await learnScript(language, script, projectName, book);
      setUndo(answer.undo ?? null);
      setState('added');
      void fetchStyles(language).catch(() => {});
    } catch (err) {
      setState('ask');
      reportError(err, { title: 'The sentences were not added', safe: 'Your files are saved and the script is unchanged.' });
    }
  };
  const takeBack = async () => {
    if (!undo) return setState('ask');
    setState('busy');
    try {
      await unlearnScript(language, undo);
      setUndo(null);
      setState('ask');
      void fetchStyles(language).catch(() => {});
    } catch (err) {
      setState('added');
      reportError(err, { title: 'They could not be taken back', safe: 'The sentences are still in the style.' });
    }
  };
  const asking = state === 'ask' || state === 'busy';
  return (
    <section className="xw-group" aria-label="Your corrections">
      <div className="xw-box">
        <div className="flex items-center gap-3 px-3 py-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-500/15 text-indigo-300">
            <GraduationCap className="h-4 w-4" aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] font-semibold text-slate-100">{found.corrected ? `You corrected ${lines(found.corrected)} in this script` : `${lines(found.fresh)} in your own script`}</span>
            <span className="block text-[12px] leading-snug text-slate-400">Add them to {where}, so the next script comes this way</span>
          </span>
          {/* Both answers in one place, so the question never moves. */}
          <span className="grid shrink-0 items-center">
            <span className={`flex justify-end gap-2 [grid-area:1/1] ${asking ? '' : 'invisible'}`}>
              <button
                type="button"
                className="xw-b"
                disabled={state !== 'ask'}
                onClick={() => {
                  keepAsked(projectId, book, found.fresh);
                  setState('no');
                }}
              >
                Not now
              </button>
              <button type="button" className="xw-b main" disabled={state !== 'ask'} onClick={() => void add()}>Add</button>
            </span>
            <span className={`flex items-center justify-end gap-2 [grid-area:1/1] ${asking ? 'invisible' : ''}`}>
              <span role="status" className={`text-[12.5px] ${state === 'added' ? 'text-emerald-300' : 'text-slate-400'}`}>{state === 'added' ? 'Added' : state === 'no' ? 'Not added' : ''}</span>
              <button type="button" className="xw-b" disabled={asking} onClick={() => void takeBack()}>Undo</button>
            </span>
          </span>
        </div>
      </div>
    </section>
  );
};
