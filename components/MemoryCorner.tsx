import React from 'react';
import { NotebookPen, X } from 'lucide-react';
import { scopeLabel } from '../services/memory';
import { HereList, openMemory } from './MemoryWindow';
import type { AppMemory } from './useAppMemory';

/*
 * The memory's corner: one small card at the bottom right, never in the way
 * of the work. It asks whether to remember what was done the same way again
 * and again, or says what a project that just started has from the memory.
 */

const card = 'fixed right-4 bottom-10 z-[48] w-[23rem] max-w-[calc(100vw-2rem)] rounded-xl border bg-[#1a1c22] p-3.5 shadow-2xl shadow-black/60 flex flex-col gap-2.5 motion-safe:animate-[tools-hub-zoom-in_180ms_ease-out]';
const quiet = 'h-7 px-2.5 rounded-md border border-slate-700 text-[12px] text-slate-200 hover:bg-slate-800 cursor-default';
const Head: React.FC<{ title: string; onClose: () => void; close: string }> = ({ title, onClose, close }) => (
  <div className="flex items-center gap-2">
    <NotebookPen className="w-4 h-4 text-indigo-300" aria-hidden="true" />
    <span className="flex-1 text-[13px] font-semibold text-slate-100">{title}</span>
    <button type="button" onClick={onClose} title={close} aria-label={close} className="w-6 h-6 -mr-1 rounded grid place-items-center text-slate-500 hover:bg-slate-800 hover:text-slate-100 cursor-default">
      <X className="w-3.5 h-3.5" aria-hidden="true" />
    </button>
  </div>
);

export const MemoryCorner: React.FC<{ memory: AppMemory }> = ({ memory: m }) => {
  if (m.asked) {
    const { set, title } = m.asked;
    // A word is always of one language; anything else is for every project, or this person's alone.
    const wide = set.kind === 'word' ? `lang:${set.language}` : 'all';
    const person = m.about.people.includes('Sadhguru') && set.kind !== 'voice' ? 'person:Sadhguru' : null;
    return (
      <div role="dialog" aria-label="Remember this?" className={`${card} border-indigo-400/60`}>
        <Head title="Remember this?" onClose={() => m.answer(null)} close="No, and do not ask this again" />
        <p className="text-[12.5px] leading-relaxed text-slate-300 [overflow-wrap:anywhere]">{title}</p>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" onClick={() => m.answer(wide)} className="h-7 px-3 rounded-md bg-indigo-500 hover:bg-indigo-400 text-[12px] font-semibold text-white cursor-default">
            {set.kind === 'word' ? `Always in ${set.language}` : 'Always'}
          </button>
          {person && (
            <button type="button" onClick={() => m.answer(person)} className={quiet}>
              Only {scopeLabel(person)}
            </button>
          )}
          <button type="button" onClick={() => m.answer(null)} title="It will not ask this again" className={quiet}>
            No
          </button>
        </div>
      </div>
    );
  }
  if (m.started && m.here.length) {
    return (
      <div role="status" aria-label="From memory" className={`${card} border-slate-700`}>
        <Head title={`From memory · ${m.here.length}`} onClose={m.seenStart} close="Close" />
        <div className="max-h-[42vh] overflow-y-auto pr-1 [scrollbar-width:thin]">
          <HereList memory={m} tight />
        </div>
        <div className="flex items-center gap-2 text-[11.5px] text-slate-500">
          <span className="flex-1">Used in this project when you work on it</span>
          <button type="button" onClick={openMemory} className={quiet}>
            Open Memory
          </button>
        </div>
      </div>
    );
  }
  return null;
};
