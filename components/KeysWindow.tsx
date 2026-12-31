import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Keyboard, RotateCcw, Search, X } from 'lucide-react';
import { COMMANDS, chordOf, cleanOwnKeys, commandAt, giveKey, keptFor, keyOf, KEY_SETS, keySetOf, onOwnKeys, ownHint, ownKeys, setOwnKeys, showChord, type Command, type OwnKeys } from '../services/ownKeys';
import { PageScrollLock } from './usePageScrollLock';
import { Select } from './Select';

/*
 * The Shortcuts window: the sheet of every key as it was, and beside it Your
 * keys, where each command takes the key the user likes (Resolve's Keyboard
 * Customization): a keyboard that shows what each key does with Shift, Ctrl
 * and Alt, and the list of commands under it.
 */

/** The user's keys, drawn again when they change. */
export const useOwnKeys = (): OwnKeys => useSyncExternalStore(onOwnKeys, ownKeys, ownKeys);

/** A hint's key as it is now, for tooltips and menus. */
export const KeyHint: React.FC<{ keys?: string; className: string }> = ({ keys, className }) => {
  useOwnKeys();
  const now = ownHint(keys);
  return now ? <kbd className={className}>{now}</kbd> : null;
};

/** Each row: what is on the key, and how wide it is when not one key wide. */
const ROWS: [string, number?][][] = [
  [['F1'], ['F2'], ['F3'], ['F4'], ['F5'], ['F6'], ['F7'], ['F8'], ['F9'], ['F10'], ['F11'], ['F12'], ['Home', 1.5], ['End', 1.5]],
  [['`'], ['1'], ['2'], ['3'], ['4'], ['5'], ['6'], ['7'], ['8'], ['9'], ['0'], ['-'], ['='], ['Backspace', 2]],
  [['Tab', 1.5], ['Q'], ['W'], ['E'], ['R'], ['T'], ['Y'], ['U'], ['I'], ['O'], ['P'], ['['], [']'], ['\\', 1.5]],
  [['', 1.75], ['A'], ['S'], ['D'], ['F'], ['G'], ['H'], ['J'], ['K'], ['L'], [';'], ["'"], ['Enter', 2.25]],
  [['Shift', 2.25], ['Z'], ['X'], ['C'], ['V'], ['B'], ['N'], ['M'], [','], ['.'], ['/'], ['Up'], ['Delete', 1.75]],
  [['Ctrl', 1.75], ['Alt', 1.75], ['Space', 7.5], ['Left'], ['Down'], ['Right'], ['', 1]],
];
const MODS = ['Ctrl', 'Alt', 'Shift'] as const;
type Mod = (typeof MODS)[number];
const short = (c: Command) => c.name.replace(/ \(.*\)$/, '');

const YourKeys: React.FC = () => {
  const own = useOwnKeys();
  const [mods, setMods] = useState<Mod[]>([]);
  const [find, setFind] = useState('');
  /** The command waiting for its key. */
  const [taking, setTaking] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [lit, setLit] = useState<string | null>(null);
  const rows = useRef<HTMLDivElement>(null);
  const set = keySetOf(own);
  const give = (id: string, chord: string | null) => {
    const { own: next, from } = giveKey(own, id, chord);
    setOwnKeys(next);
    const name = short(COMMANDS.find((c) => c.id === id)!);
    setNote(chord === null ? `${name} has no key now.` : from ? `${showChord(chord)} is ${name} now. ${short(from)} had it, and has no key.` : `${showChord(chord)} is ${name} now.`);
  };
  // The next press is the key; Esc leaves it as it was. Nothing else hears it.
  const latest = useRef(give);
  latest.current = give;
  useEffect(() => {
    if (!taking) return;
    const hear = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === 'Escape') return setTaking(null);
      const chord = chordOf(e);
      if (!chord) return;
      const kept = keptFor(chord);
      if (kept) return setNote(`${showChord(chord)} stays: it is for ${kept}. Press another key, or Esc.`);
      latest.current(taking, chord);
      setTaking(null);
    };
    window.addEventListener('keydown', hear, true);
    return () => window.removeEventListener('keydown', hear, true);
  }, [taking]);
  const words = find.trim().toLowerCase();
  const found = useMemo(
    () => COMMANDS.filter((c) => !words || c.name.toLowerCase().includes(words) || c.group.toLowerCase().includes(words) || (keyOf(c.id, own) !== null && showChord(keyOf(c.id, own)!).toLowerCase() === words)),
    [words, own]
  );
  const groups = [...new Set(found.map((c) => c.group))];
  const chordWith = (base: string) => [...MODS.filter((m) => mods.includes(m)), base].join('+');
  const show = (c: Command) => {
    setFind('');
    setLit(c.id);
    window.setTimeout(() => rows.current?.querySelector(`[data-command="${c.id}"]`)?.scrollIntoView({ block: 'center' }));
  };
  return (
    <>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className="text-[12px] text-slate-400">Keys of</span>
        <Select
          size="sm"
          ariaLabel="Keys of"
          className="w-44"
          value={set ?? 'own'}
          onChange={(id) => {
            const picked = KEY_SETS.find((s) => s.id === id);
            if (!picked) return;
            setOwnKeys(cleanOwnKeys(picked.own));
            setNote(id === 'resolve' ? 'The keys are as Dhvani has them: those of DaVinci Resolve.' : `The keys are ${picked.name}'s, as near as Dhvani has the same command.`);
          }}
          options={[...KEY_SETS.map((s) => ({ value: s.id, label: s.name })), ...(set ? [] : [{ value: 'own', label: 'Your own' }])]}
        />
        <span role="group" aria-label="With" className="ml-auto flex items-center gap-1">
          <span className="mr-1 text-[12px] text-slate-400">Held</span>
          {MODS.map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mods.includes(m)}
              onClick={() => setMods((was) => (was.includes(m) ? was.filter((x) => x !== m) : [...was, m]))}
              className={`h-7 px-3 rounded-md text-[12px] cursor-default ${mods.includes(m) ? 'bg-indigo-500 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}
            >
              {m}
            </button>
          ))}
        </span>
      </div>
      <div aria-label="Keyboard" className="mt-3 flex flex-col gap-1 select-none">
        {ROWS.map((row, n) => (
          <div key={n} className="flex gap-1">
            {row.map(([key, wide = 1], i) => {
              const mod = (MODS as readonly string[]).includes(key);
              const chord = key && !mod ? chordWith(key) : null;
              const c = chord ? commandAt(chord, own) : null;
              const kept = chord && !c ? keptFor(chord) : null;
              const changed = c && c.id in own;
              return (
                <button
                  key={i}
                  type="button"
                  tabIndex={-1}
                  disabled={!c && !mod}
                  onClick={() => (mod ? setMods((was) => (was.includes(key as Mod) ? was.filter((x) => x !== key) : [...was, key as Mod])) : c && show(c))}
                  title={c ? `${showChord(chord!)}: ${c.name}` : kept ? `${showChord(chord!)}: ${kept}, always` : undefined}
                  style={{ flex: `${wide} 1 0` }}
                  className={`h-[44px] min-w-0 rounded-[5px] px-1 py-[3px] flex flex-col items-start justify-between overflow-hidden text-left cursor-default ${
                    mod ? (mods.includes(key as Mod) ? 'bg-indigo-500 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700')
                      : changed ? 'bg-indigo-500/30 ring-1 ring-inset ring-indigo-400 text-white'
                        : c ? 'bg-slate-700/80 text-slate-100 hover:bg-slate-600' : 'bg-slate-800/45 text-slate-600'
                  } ${c && c.id === lit ? 'outline outline-2 outline-white' : ''}`}
                >
                  <span className="font-mono text-[11px] leading-[13px]">{key === '' ? '' : key.length > 1 && !mod ? showChord(key) : key}</span>
                  <span className={`w-full truncate text-[9.5px] leading-[12px] ${c ? '' : 'text-slate-500'}`}>{c ? short(c) : kept ?? ''}</span>
                </button>
              );
            })}
          </div>
        ))}
      </div>
      <div className="mt-3 flex items-center gap-3">
        <label className="relative w-64 shrink-0">
          <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500" />
          <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a command or a key" aria-label="Find a command or a key" className="w-full h-8 pl-7 pr-2 rounded-md bg-slate-950 border border-slate-700 text-[12px] text-white outline-none focus:border-indigo-400" />
        </label>
        <p role="status" className="min-w-0 truncate text-[12px] text-indigo-200" title={note}>{taking ? note || 'Press the key, alone or with Ctrl, Shift or Alt. Esc leaves it.' : note}</p>
      </div>
      <div ref={rows} className="mt-2 min-h-0 flex-1 overflow-y-auto custom-scrollbar pr-1">
        {groups.length === 0 && <p className="py-4 text-[12.5px] text-slate-400">No command like that.</p>}
        <div className="columns-2 gap-x-8">
          {groups.map((group) => (
            <section key={group} className="mb-3 break-inside-avoid-column">
              <h5 className="mb-0.5 text-[11.5px] font-semibold text-slate-400">{group}</h5>
              {found.filter((c) => c.group === group).map((c) => {
                const key = keyOf(c.id, own);
                const changed = c.id in own;
                return (
                  <div key={c.id} data-command={c.id} className={`group flex h-8 items-center gap-1.5 border-b border-edge/80 break-inside-avoid ${c.id === lit ? 'bg-indigo-500/15' : ''}`}>
                    <span className="min-w-0 flex-1 truncate text-[12.5px] text-slate-200" title={c.name}>{c.name}</span>
                    {changed && (
                      <button type="button" onClick={() => give(c.id, c.key)} title={`Back to ${showChord(c.key)}`} aria-label={`${short(c)}: back to ${showChord(c.key)}`} className="shrink-0 w-6 h-6 grid place-items-center rounded text-slate-500 hover:text-white cursor-default">
                        <RotateCcw className="w-3 h-3" />
                      </button>
                    )}
                    {key && (
                      <button type="button" onClick={() => give(c.id, null)} title="No key" aria-label={`${short(c)}: no key`} className="shrink-0 w-6 h-6 grid place-items-center rounded text-slate-500 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:text-white cursor-default">
                        <X className="w-3 h-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={`Key of ${short(c)}: ${key ? showChord(key) : 'none'}. Change it`}
                      onClick={() => {
                        setNote('');
                        setLit(c.id);
                        setTaking(taking === c.id ? null : c.id);
                      }}
                      className={`shrink-0 h-6 min-w-[92px] px-2 rounded border font-mono text-[11.5px] whitespace-nowrap cursor-default ${
                        taking === c.id ? 'border-indigo-300 bg-indigo-500 text-white' : changed ? 'border-indigo-400/70 text-indigo-100 hover:bg-slate-800' : 'border-slate-700 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      {taking === c.id ? 'Press a key' : key ? showChord(key) : 'None'}
                    </button>
                  </div>
                );
              })}
            </section>
          ))}
        </div>
      </div>
    </>
  );
};

/** `children`: the sheet of every key. */
export const KeysWindow: React.FC<{ onClose: () => void; children: React.ReactNode }> = ({ onClose, children }) => {
  const [page, setPage] = useState<'sheet' | 'own'>('sheet');
  const own = useOwnKeys();
  const moved = Object.keys(own).length > 0;
  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <PageScrollLock />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Shortcuts"
        className={`w-full max-h-[90vh] flex flex-col rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl shadow-black/60 ${page === 'own' ? 'max-w-[980px] h-[860px]' : 'max-w-3xl'}`}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') onClose();
        }}
      >
        <div className="flex items-center gap-4">
          <h4 className="flex items-center gap-2 text-[15px] font-semibold text-slate-100">
            <Keyboard className="w-4 h-4 text-slate-400" /> Shortcuts
          </h4>
          <div role="tablist" className="flex items-center gap-4">
            {([['sheet', 'All of them'], ['own', 'Your keys']] as const).map(([id, name]) => (
              <button key={id} type="button" role="tab" aria-selected={page === id} onClick={() => setPage(id)} className={`h-8 text-[12.5px] border-b-2 whitespace-nowrap cursor-default ${page === id ? 'border-indigo-400 text-white' : 'border-transparent text-slate-400 hover:text-slate-200'}`}>
                {name}
              </button>
            ))}
          </div>
          <button type="button" autoFocus onClick={onClose} className="ml-auto h-8 px-3 rounded-lg border border-slate-700 text-xs text-slate-300 hover:text-white hover:bg-slate-800 cursor-default">
            Close
          </button>
        </div>
        {page === 'own' ? (
          <YourKeys />
        ) : (
          <div className="min-h-0 overflow-y-auto custom-scrollbar">
            {moved && (
              <p className="mt-2 text-[12.5px] text-indigo-200">
                Some keys are your own now: this sheet has the usual ones.{' '}
                <button type="button" onClick={() => setPage('own')} className="underline cursor-default">See yours</button>
              </p>
            )}
            {children}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};
