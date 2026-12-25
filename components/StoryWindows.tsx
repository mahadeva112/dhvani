import React, { useEffect, useState } from 'react';
import { NotebookPen, Trash2 } from 'lucide-react';
import { TRAIT_GROUPS, withTrait, type Habit, type KeyLook, type Learned, type Trait } from '../services/myStyle';
import { openPresetShare } from './PresetShareWindow';
import { ToolWindow, toolPrimaryButton, toolSecondaryButton } from './ToolWindow';

/*
 * Story's two windows: what a kept film taught ("Learned from this video"),
 * and everything learned so far ("My style"). Nothing is remembered without
 * the user's word, and all of it can be turned off or forgotten.
 */

const useEscape = (close: () => void) => {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      close();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [close]);
};

/** The colour a trait is about, shown beside its name. */
const Dot: React.FC<{ of: Pick<Habit, 'key' | 'value'> }> = ({ of }) => {
  const colour = of.key === 'color' ? of.value : of.key === 'key' ? (of.value as KeyLook | null)?.look?.color : null;
  return typeof colour === 'string' ? <span aria-hidden="true" className="inline-block w-2.5 h-2.5 mr-1.5 rounded-full ring-1 ring-black/50" style={{ background: colour }} /> : null;
};
const row = 'rounded-lg border border-slate-800 bg-slate-950/50 px-3 py-2.5 grid items-center gap-3 text-[12.5px]';

export const LearnedFromVideo: React.FC<{ learned: Learned; onClose: () => void; onRemember: (habits: Habit[]) => void }> = ({ learned, onClose, onRemember }) => {
  const { habits, once } = learned;
  const [left, setLeft] = useState<Set<string>>(new Set());
  const taken = habits.filter((h) => !left.has(h.key));
  useEscape(onClose);
  return (
    <ToolWindow
      onClose={onClose}
      title={habits.length ? 'Learned from this video' : 'The story is one of your timelines'}
      subtitle={habits.length ? 'You changed these the same way again and again. Remember them for the next story?' : 'Nothing was changed often enough to learn from'}
      icon={NotebookPen}
      tone="indigo"
      widthClassName="max-w-[42rem]"
      bodyClassName="px-5 py-4"
      footer={
        <>
          <span className="flex-1 text-[12.5px] text-slate-400">Kept on this computer</span>
          {habits.length > 0 && (
            <button type="button" onClick={onClose} className={toolSecondaryButton}>
              Not this time
            </button>
          )}
          <button
            type="button"
            disabled={habits.length > 0 && taken.length === 0}
            onClick={() => {
              if (taken.length) onRemember(taken);
              onClose();
            }}
            className={toolPrimaryButton}
          >
            {habits.length ? `Remember ${taken.length}` : 'Done'}
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-1.5">
        {habits.map((h) => (
          <label key={h.key} className={`${row} grid-cols-[18px_9.5rem_minmax(0,1fr)_auto] cursor-default`}>
            <input
              type="checkbox"
              checked={!left.has(h.key)}
              onChange={(e) =>
                setLeft((was) => {
                  const next = new Set(was);
                  if (e.target.checked) next.delete(h.key);
                  else next.add(h.key);
                  return next;
                })
              }
              className="w-4 h-4 accent-indigo-500"
            />
            <span className="text-slate-300">{h.label}</span>
            <span className="min-w-0">
              <Dot of={h} />
              <span className="font-semibold text-slate-100">{h.show}</span>
              <span className="text-slate-500"> was {h.was}</span>
            </span>
            <span className="text-[11.5px] text-slate-500 tabular-nums">{h.seen}</span>
          </label>
        ))}
        {once.length > 0 && (
          <>
            <span className="mt-2 text-[12px] font-semibold text-slate-300">Too few times to learn</span>
            {once.map((o, i) => (
              <div key={i} className="grid grid-cols-[9.5rem_minmax(0,1fr)_auto] gap-3 pl-3 pr-3 text-[12px] text-slate-400">
                <span>{o.label}</span>
                <span className="min-w-0 truncate">
                  {o.show} <span className="text-slate-600">was {o.was}</span>
                </span>
                <span className="text-[11.5px] text-slate-500 tabular-nums">{o.seen}</span>
              </div>
            ))}
          </>
        )}
      </div>
    </ToolWindow>
  );
};

const Toggle: React.FC<{ on: boolean; onChange: (on: boolean) => void; label: string }> = ({ on, onChange, label }) => (
  <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} className={`relative w-[34px] h-5 rounded-full shrink-0 transition-colors cursor-default ${on ? 'bg-indigo-500' : 'bg-slate-700'}`}>
    <span className={`absolute top-[3px] w-3.5 h-3.5 rounded-full bg-white transition-all ${on ? 'left-[17px]' : 'left-[3px]'}`} />
  </button>
);

export const MyStyleWindow: React.FC<{ traits: Trait[]; onChange: (traits: Trait[]) => void; use: boolean; onUse: (on: boolean) => void; onClose: () => void }> = ({ traits, onChange, use, onUse, onClose }) => {
  useEscape(onClose);
  return (
    <ToolWindow
      onClose={onClose}
      title="My style"
      subtitle="What the app learned from your edits, used in every new story"
      icon={NotebookPen}
      tone="indigo"
      widthClassName="max-w-[42rem]"
      bodyClassName="px-5 py-4"
      footer={
        <>
          <Toggle on={use} onChange={onUse} label="Use my style in new stories" />
          <span className="flex-1 min-w-0 text-[12.5px] text-slate-400">
            <span className="text-slate-200">Use in new stories.</span> Kept on this computer.
          </span>
          <button type="button" onClick={() => openPresetShare({ kind: 'myStyle', tab: 'import' })} className={toolSecondaryButton}>
            Open a file
          </button>
          <button type="button" disabled={!traits.length} onClick={() => openPresetShare({ kind: 'myStyle', tab: 'export' })} className={toolSecondaryButton}>
            Save as a file
          </button>
          <button type="button" onClick={onClose} className={toolPrimaryButton}>
            Done
          </button>
        </>
      }
    >
      <div className={`flex flex-col gap-1.5 ${use ? '' : 'opacity-60'}`}>
        {!traits.length && (
          <p className="py-10 text-center text-[13px] leading-relaxed text-slate-400">
            Nothing yet. Make a story, change it your way and press Keep:
            <br />
            what you changed again and again is offered here.
          </p>
        )}
        {TRAIT_GROUPS.map((g) => {
          const mine = traits.filter((t) => g.keys.includes(t.key)).sort((a, b) => g.keys.indexOf(a.key) - g.keys.indexOf(b.key));
          return mine.length ? (
            <React.Fragment key={g.label}>
              <span className="mt-2 first:mt-0 text-[12px] font-semibold text-slate-300">{g.label}</span>
              {mine.map((t) => (
                <div key={t.id} className={`${row} grid-cols-[34px_9.5rem_minmax(0,1fr)_auto_28px] ${t.on ? '' : 'opacity-60'}`}>
                  <Toggle on={t.on} onChange={(on) => onChange(withTrait(traits, t.id, on))} label={`${t.label}: ${t.show}`} />
                  <span className="text-slate-300">{t.label}</span>
                  <span className="min-w-0 font-semibold text-slate-100">
                    <Dot of={t} />
                    {t.show}
                  </span>
                  <span className="max-w-[9rem] truncate text-[11.5px] text-slate-500" title={t.from}>
                    {t.from && `from ${t.from}`}
                  </span>
                  <button type="button" onClick={() => onChange(traits.filter((x) => x.id !== t.id))} title="Forget this" aria-label={`Forget ${t.label}: ${t.show}`} className="w-7 h-7 rounded-lg grid place-items-center text-slate-500 hover:bg-slate-800 hover:text-slate-100 cursor-default">
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </React.Fragment>
          ) : null;
        })}
      </div>
    </ToolWindow>
  );
};
