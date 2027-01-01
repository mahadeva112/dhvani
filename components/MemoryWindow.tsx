import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AudioLines, Captions, Check, Film, FolderOpen, Languages, Loader2, MessageSquare, Mic, NotebookPen, Pencil, Search, Trash2, Upload, X } from 'lucide-react';
import type { Voice } from '../services/elevenLabsService';
import { reportError } from '../services/errorPopup';
import { fetchLearned, settleWord, type LearnedWord } from '../services/learnedLines';
import { openStyleWindow } from '../services/ownStyles';
import {
  MEMORY_AREAS,
  addItems,
  changeMemory,
  memoryFile,
  readMemoryFile,
  scopeLabel,
  scopesFor,
  understand,
  type MemoryArea,
  type MemoryItem,
  type Told,
  type ToldEntry,
} from '../services/memory';
import { MY_STYLE_EVENT, loadMyStyle, storeMyStyle, withTrait, type KeyLook, type Trait } from '../services/myStyle';
import { TEXT_INS } from '../services/textOverlay';
import { Select } from './Select';
import { MyStyleWindow } from './StoryWindows';
import { ToolWindow, toolPrimaryButton, toolSecondaryButton } from './ToolWindow';
import { exportCatalog, type AppMemory } from './useAppMemory';
import { StableLabel } from './StableLabel';

/*
 * Tools and settings › Memory (Mock A, 2026-12-25, docs/app-memory-mock.html):
 * everything the app knows of how the user works, by the step it is used in.
 * Told in words here, or learned from the work with a yes; each can be
 * changed, turned off, kept for some projects only, or forgotten. The
 * corrected lines and My style have windows of their own, opened from here.
 */

export const OPEN_MEMORY_EVENT = 'dhvani:open-memory';
export const openMemory = () => window.dispatchEvent(new CustomEvent(OPEN_MEMORY_EVENT));

const ICONS: Record<MemoryArea, React.ComponentType<{ className?: string }>> = { src: Mic, tr: Languages, dub: AudioLines, subs: Captions, edit: Film, exp: Upload };
const EXAMPLES = ['Sadhguru-র ভিডিওতে "meditation"-কে সবসময় ध्यान লিখবে', 'श्रोता को हमेशा "आप" कहो, "तुम" कभी नहीं', 'Subtitle দুই লাইনের বেশি যেন না হয়', 'Always tick Reels and the subtitles when I export'];

/** One line of the list, wherever it is kept. */
interface Row {
  id: string;
  area: MemoryArea;
  text: string;
  /** Under it: how it came to be known. */
  note: string;
  told: boolean;
  on: boolean;
  scope: string;
  dot?: string;
  item?: MemoryItem;
  onToggle?: (on: boolean) => void;
  onForget: () => void;
}

const Switch: React.FC<{ on: boolean; onChange: (on: boolean) => void; label: string }> = ({ on, onChange, label }) => (
  <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} className={`relative w-[34px] h-5 rounded-full shrink-0 transition-colors cursor-default ${on ? 'bg-indigo-500' : 'bg-slate-700'}`}>
    <span className={`absolute top-[3px] w-3.5 h-3.5 rounded-full bg-white transition-all ${on ? 'left-[17px]' : 'left-[3px]'}`} />
  </button>
);
const icon = 'w-7 h-7 rounded-lg grid place-items-center text-slate-500 hover:bg-slate-800 hover:text-slate-100 cursor-default';
const chip = (on: boolean) => `h-6 px-2 rounded-md border text-[11.5px] cursor-default ${on ? 'border-indigo-500 bg-indigo-500 text-white' : 'border-slate-700 bg-slate-900 text-slate-300 hover:text-white'}`;

const dotOf = (set: MemoryItem['set'] | { kind: 'style'; key: string; value: unknown } | undefined): string | undefined => {
  if (set?.kind !== 'style') return undefined;
  const c = set.key === 'color' ? set.value : set.key === 'key' ? (set.value as KeyLook | null)?.look?.color : null;
  return typeof c === 'string' ? c : undefined;
};

const RowLine: React.FC<{ row: Row; about: AppMemory['about']; fresh: boolean; onChange: (item: MemoryItem) => void }> = ({ row, about, fresh, onChange }) => {
  const [editing, setEditing] = useState(false);
  const { item } = row;
  // A setting says what it does: only a wish in words can be put in other words.
  const wish = item && !item.set;
  const take = (text: string) => {
    setEditing(false);
    if (item && text.trim() && text.trim() !== item.text) onChange({ ...item, text: text.trim().slice(0, 300) });
  };
  return (
    <div data-fresh={fresh || undefined} className={`rounded-lg border bg-slate-950/50 pl-3 pr-2 py-2 grid grid-cols-[34px_minmax(0,1fr)_auto_28px_28px] items-center gap-2.5 ${fresh ? 'border-indigo-400' : 'border-slate-800'}`}>
      {row.onToggle ? <Switch on={row.on} onChange={row.onToggle} label={row.text} /> : <Check className="w-4 h-4 mx-auto text-emerald-400" aria-hidden="true" />}
      <div className={`min-w-0 ${row.on ? '' : 'opacity-50'}`}>
        {editing && item ? (
          <input
            autoFocus
            defaultValue={item.text}
            maxLength={300}
            aria-label="Change it"
            onFocus={(e) => e.currentTarget.select()}
            onBlur={(e) => take(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') take(e.currentTarget.value);
              if (e.key === 'Escape') {
                e.stopPropagation();
                setEditing(false);
              }
            }}
            className="w-full h-7 rounded-md border border-indigo-400 bg-slate-950 px-2 text-[13px] text-slate-100 focus:outline-none"
          />
        ) : (
          <p className="text-[13px] leading-snug font-medium text-slate-100 [overflow-wrap:anywhere]">
            {row.dot && <span aria-hidden="true" className="inline-block w-2.5 h-2.5 mr-1.5 rounded-full ring-1 ring-black/50" style={{ background: row.dot }} />}
            {row.text}
          </p>
        )}
        <p className="text-[11.5px] text-slate-500 truncate">{row.note}</p>
      </div>
      {item ? <Select size="sm" value={item.scope} onChange={(scope) => onChange({ ...item, scope })} options={scopesFor(about, item.scope)} ariaLabel={`Which projects: ${row.text}`} searchable={false} menuWidth={190} className="max-w-[10.5rem]" /> : <span className="px-2 text-[11.5px] text-slate-500">{scopeLabel(row.scope)}</span>}
      {wish ? (
        <button type="button" onClick={() => setEditing(true)} title="Change it" aria-label={`Change: ${row.text}`} className={icon}>
          <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      ) : (
        <span />
      )}
      <button type="button" onClick={row.onForget} title="Forget it" aria-label={`Forget: ${row.text}`} className={icon}>
        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
    </div>
  );
};

export const MemoryWindow: React.FC<{ memory: AppMemory; voices: Voice[]; onClose: () => void; startAt?: 'all' | 'here' }> = ({ memory: m, voices, onClose, startAt = 'all' }) => {
  const { memory, about } = m;
  const [page, setPage] = useState<'all' | 'told' | 'here' | MemoryArea>(startAt === 'here' && m.project ? 'here' : 'all');
  const [find, setFind] = useState('');
  const [say, setSay] = useState('');
  const [busy, setBusy] = useState(false);
  const [told, setTold] = useState<Told | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const asking = useRef<AbortController | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => () => asking.current?.abort(), []);

  const [traits, setTraits] = useState<Trait[]>(loadMyStyle);
  const [styleOpen, setStyleOpen] = useState(false);
  useEffect(() => {
    const again = () => setTraits(loadMyStyle());
    window.addEventListener(MY_STYLE_EVENT, again);
    return () => window.removeEventListener(MY_STYLE_EVENT, again);
  }, []);
  const [words, setWords] = useState<LearnedWord[]>([]);
  useEffect(() => {
    let gone = false;
    void fetchLearned(about.language)
      .then((l) => !gone && setWords(l.on ? l.words : []))
      .catch(() => {});
    return () => {
      gone = true;
    };
  }, [about.language]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || styleOpen) return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, styleOpen]);

  const fail = (err: unknown) => reportError(err, { title: 'The memory could not be saved', safe: 'What it knew before is unchanged.' });
  const save = (change: Parameters<typeof changeMemory>[0]) => void changeMemory(change).catch(fail);
  const put = (item: MemoryItem) => save((now) => ({ ...now, items: now.items.map((it) => (it.id === item.id ? item : it)) }));

  const rows = useMemo<Row[]>(
    () => [
      ...memory.items.map((item): Row => ({
        id: item.id,
        area: item.area,
        text: item.text,
        note: item.how === 'told' ? 'You told it' : item.seen,
        told: item.how === 'told',
        on: item.on,
        scope: item.scope,
        dot: dotOf(item.set),
        item,
        onToggle: (on) => put({ ...item, on }),
        onForget: () => save((now) => ({ ...now, items: now.items.filter((it) => it.id !== item.id) })),
      })),
      ...words.map((w): Row => ({
        id: `word:${w.word}`,
        area: 'tr',
        text: `Say ${w.say}, not ${w.word}`,
        note: 'Learned from your scripts',
        told: false,
        on: true,
        scope: `lang:${about.language}`,
        onForget: () => void settleWord(about.language, w, false).then((l) => setWords(l.words)).catch(fail),
      })),
      ...traits.map((t): Row => ({
        id: `style:${t.id}`,
        area: 'edit',
        text: `${t.label}: ${t.show}`,
        note: `My style${t.from ? ` · from ${t.from}` : ''}`,
        told: false,
        on: t.on,
        scope: 'all',
        dot: dotOf({ kind: 'style', key: t.key, value: t.value }),
        onToggle: (on) => storeMyStyle(withTrait(traits, t.id, on)),
        onForget: () => storeMyStyle(traits.filter((x) => x.id !== t.id)),
      })),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [memory.items, words, traits, about.language]
  );
  const q = find.trim().toLowerCase();
  const shown = (what: 'all' | 'told' | MemoryArea) => rows.filter((r) => (what === 'all' || (what === 'told' ? r.told : r.area === what)) && (!q || `${r.text} ${r.note} ${scopeLabel(r.scope)}`.toLowerCase().includes(q)));

  const tell = async (words_ = say) => {
    if (!words_.trim() || busy) return;
    const ctrl = new AbortController();
    asking.current = ctrl;
    setBusy(true);
    setTold(null);
    setNote(null);
    try {
      const answer = await understand(
        {
          say: words_.trim(),
          language: about.language,
          people: about.people,
          voices: voices.map((v) => ({ id: v.voice_id, name: v.name })),
          exports: exportCatalog(),
          motions: TEXT_INS.map((x) => ({ id: x.id, name: x.label })),
          now: memory.items.map(({ id, text, scope }) => ({ id, text, scope })),
        },
        ctrl.signal
      );
      if (!ctrl.signal.aborted) setTold(answer);
    } catch (err) {
      if (!ctrl.signal.aborted) reportError(err, { title: 'Dhvani could not read that', safe: 'Nothing was kept.' });
    } finally {
      if (asking.current === ctrl) {
        asking.current = null;
        setBusy(false);
      }
    }
  };
  const keep = async () => {
    if (!told?.entries.length) return;
    let left = told;
    try {
      while (left.entries.length) {
        const [{ area, text, scope, set }, ...rest] = left.entries;
        const item = await m.keep({ area, text, scope, how: 'told', seen: '', ...(set && { set }) }, left.replaces);
        setFresh(item.id);
        // One that could not be saved stays here, with those after it.
        left = { ...left, entries: rest, replaces: [] };
        setTold(rest.length ? left : null);
      }
      const areas = new Set(told.entries.map((e) => e.area));
      setPage(areas.size === 1 ? told.entries[0].area : 'told');
      setSay('');
      setNote('Remembered');
    } catch (err) {
      fail(err);
    }
  };
  const entries = told?.entries ?? [];
  const gone = entries.length ? memory.items.filter((it) => told!.replaces.includes(it.id)) : [];
  // A setting belongs to its step; a wish in words can be moved between the two that read them.
  const areasOf = (entry: ToldEntry) => MEMORY_AREAS.filter((a) => (entry.set ? a.id === entry.area : a.id === 'tr' || a.id === 'edit'));
  const alter = (n: number, change: Partial<ToldEntry>) => setTold((now) => now && { ...now, entries: now.entries.map((e, i) => (i === n ? { ...e, ...change } : e)) });

  const saveFile = () => {
    const { name, text } = memoryFile(memory.items);
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    Object.assign(document.createElement('a'), { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };
  const openFile = async (f: File | undefined) => {
    if (!f) return;
    try {
      const found = readMemoryFile(await f.text(), memory.items, () => crypto.randomUUID());
      if (found.length) await changeMemory((now) => addItems(now, found));
      setPage('all');
      setNote(found.length ? `${found.length} added from ${f.name}` : 'All of that file is here already');
    } catch (err) {
      reportError(err, { title: 'That file could not be opened', safe: 'Your memory is unchanged.' });
    }
  };

  const nav = (id: typeof page, label: string, Icon: React.ComponentType<{ className?: string }>, count: number) => (
    <button key={id} type="button" aria-pressed={page === id} onClick={() => setPage(id)} className={`h-8 w-full flex items-center gap-2.5 rounded-lg px-2.5 text-[12.5px] text-left cursor-default ${page === id ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/50'}`}>
      <Icon className="w-4 h-4 shrink-0" />
      <span className="flex-1 truncate">{label}</span>
      <span className="text-[11px] tabular-nums text-slate-500">{count}</span>
    </button>
  );
  const link = (label: string, button: string, open: () => void) => (
    <div key={label} className="flex items-center gap-3 rounded-lg border border-dashed border-slate-700/80 pl-3 pr-2 py-1.5 text-[12.5px] text-slate-400">
      <span className="flex-1">{label}</span>
      <button type="button" onClick={open} className="h-7 px-2.5 rounded-md border border-slate-700 text-[12px] text-slate-200 hover:bg-slate-800 cursor-default">
        {button}
      </button>
    </div>
  );
  const links = (area: MemoryArea) =>
    q
      ? null
      : area === 'tr'
        ? link(`Your styles, sample scripts and corrected lines, for ${about.language}`, 'Translation style', () => {
            onClose();
            openStyleWindow('lines');
          })
        : area === 'edit'
          ? link('What Story learned from your edits', 'My style', () => setStyleOpen(true))
          : null;
  const list = (area: MemoryArea, head: boolean) => {
    const mine = shown(area);
    if (!mine.length && (head ? !links(area) : false)) return null;
    return (
      <section key={area} className="flex flex-col gap-1.5">
        {head && <h3 className="mt-1.5 text-[12px] font-semibold text-slate-300">{MEMORY_AREAS.find((a) => a.id === area)!.label}</h3>}
        {mine.map((r) => (
          <RowLine key={r.id} row={r} about={about} fresh={r.id === fresh} onChange={put} />
        ))}
        {!mine.length && !head && <p className="py-3 text-[12.5px] text-slate-500">{q ? 'Nothing found' : 'Nothing here yet'}</p>}
        {links(area)}
      </section>
    );
  };

  return (
    <>
      <ToolWindow
        onClose={onClose}
        title="Memory"
        subtitle="What Dhvani knows about how you work, from the first file to the export"
        icon={NotebookPen}
        tone="indigo"
        widthClassName="max-w-[62rem]"
        heightClassName="h-[44rem]"
        bodyScrolls={false}
        headerExtra={
          <label className="h-8 w-48 flex items-center gap-2 px-2.5 rounded-lg border border-slate-700 bg-slate-950/60 focus-within:border-indigo-400">
            <Search className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
            <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find in memory" aria-label="Find in memory" className="flex-1 min-w-0 bg-transparent text-[12.5px] text-slate-100 placeholder:text-slate-500 focus:outline-none" />
          </label>
        }
        footer={
          <>
            <Switch on={memory.on} onChange={(on) => save((now) => ({ ...now, on }))} label="Use the memory" />
            <span role="status" className="flex-1 min-w-0 text-[12.5px] text-slate-400">
              {note && !told ? (
                <span className="text-emerald-300">{note}</span>
              ) : (
                <>
                  <span className="text-slate-200">{memory.on ? 'Used in new work.' : 'Off: nothing is used, noted or asked.'}</span> Kept on this computer.
                </>
              )}
            </span>
            <input ref={file} type="file" accept=".json,application/json" hidden onChange={(e) => { void openFile(e.target.files?.[0]); e.target.value = ''; }} />
            <button type="button" onClick={() => file.current?.click()} title="Add a colleague’s memory beside yours" className={toolSecondaryButton}>
              Open a file
            </button>
            <button type="button" disabled={!memory.items.length} onClick={saveFile} title="A file to give your team" className={toolSecondaryButton}>
              Save as a file
            </button>
            <button type="button" onClick={onClose} className={toolPrimaryButton}>
              Done
            </button>
          </>
        }
      >
        <div className="shrink-0 border-b border-slate-800 px-5 py-3.5 flex flex-col gap-2">
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void tell();
            }}
          >
            <input
              ref={box}
              autoFocus
              value={say}
              maxLength={600}
              onChange={(e) => setSay(e.target.value)}
              placeholder="Tell Dhvani what to remember, in any language"
              aria-label="Tell Dhvani what to remember"
              className="flex-1 min-w-0 h-9 rounded-lg border border-slate-700 bg-slate-950/70 px-3 text-[13px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-400"
            />
            <button type="submit" disabled={!say.trim() || busy} title="Uses your AI key; nothing is kept before you say yes" className={toolPrimaryButton}>
              <StableLabel at={busy ? 1 : 0} className="gap-2">
                <>Remember</>
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> Reading…
                </>
              </StableLabel>
            </button>
          </form>
          {told ? (
            <div role="status" className="rounded-lg border border-indigo-400/50 bg-indigo-500/10 px-3.5 py-3 flex flex-col gap-2.5">
              {entries.length ? (
                <>
                  <div className="flex items-center gap-3">
                    <p className="flex-1 min-w-0 text-[11.5px] text-slate-400">{entries.length > 1 ? `I understood ${entries.length} things` : 'I understood'}</p>
                    <button type="button" onClick={() => { setTold(null); box.current?.focus(); }} className="h-8 px-3 rounded-lg border border-slate-700 text-[12.5px] text-slate-200 hover:bg-slate-800 cursor-default">
                      Not right
                    </button>
                    <button type="button" onClick={() => void keep()} className="h-8 px-3.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-[12.5px] font-semibold text-white cursor-default">
                      {entries.length > 1 ? `Keep ${entries.length}` : 'Keep it'}
                    </button>
                  </div>
                  <div className="flex flex-col gap-3 max-h-[38vh] overflow-y-auto">
                    {entries.map((entry, n) => (
                      <div key={n} role="group" aria-label={entry.text} className={`flex flex-col gap-2 ${n ? 'border-t border-indigo-400/25 pt-3' : ''}`}>
                        <div className="flex items-start gap-2">
                          <p className="flex-1 min-w-0 text-[14px] font-semibold text-slate-100 [overflow-wrap:anywhere]">{entry.text}</p>
                          {entries.length > 1 && (
                            <button type="button" onClick={() => setTold((now) => now && { ...now, entries: now.entries.filter((_, i) => i !== n) })} aria-label={`Leave out: ${entry.text}`} title="Leave this one out" className="shrink-0 w-6 h-6 rounded-md flex items-center justify-center text-slate-400 hover:bg-slate-800 hover:text-white cursor-default">
                              <X className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[11.5px] text-slate-400">
                          <span className="w-14 shrink-0">Used in</span>
                          {areasOf(entry).map((a) => (
                            <button key={a.id} type="button" aria-pressed={entry.area === a.id} onClick={() => alter(n, { area: a.id })} className={chip(entry.area === a.id)}>
                              {a.label}
                            </button>
                          ))}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[11.5px] text-slate-400">
                          <span className="w-14 shrink-0">For</span>
                          {scopesFor(about, entry.scope).map((s) => (
                            <button key={s.value} type="button" aria-pressed={entry.scope === s.value} onClick={() => alter(n, { scope: s.value })} className={chip(entry.scope === s.value)}>
                              {s.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                  {told.ask && <p className="text-[12px] leading-relaxed text-amber-200">{told.ask}</p>}
                  {gone.length > 0 && (
                    <p className="flex items-center gap-2 text-[12px] text-amber-300">
                      <span className="min-w-0">Takes the place of {gone.map((it) => `“${it.text}”`).join(', ')}</span>
                      <button type="button" onClick={() => setTold({ ...told, replaces: [] })} className="shrink-0 underline underline-offset-2 hover:text-amber-200 cursor-default">
                        Keep both
                      </button>
                    </p>
                  )}
                </>
              ) : (
                <p className="text-[13px] leading-relaxed text-amber-200">{told.ask || 'Dhvani could not tell what to remember. Say it another way.'}</p>
              )}
            </div>
          ) : (
            !memory.items.length && (
              <div className="flex flex-wrap gap-1.5">
                {EXAMPLES.map((x) => (
                  <button key={x} type="button" title="Put this in the box" onClick={() => { setSay(x); box.current?.focus(); }} className="h-6 px-2.5 rounded-full border border-slate-700 text-[11.5px] text-slate-300 hover:border-indigo-400 hover:text-white cursor-default">
                    {x}
                  </button>
                ))}
              </div>
            )
          )}
        </div>
        <div className={`flex-1 min-h-0 grid grid-cols-[13rem_minmax(0,1fr)] ${memory.on ? '' : 'opacity-60'}`}>
          <nav aria-label="Memory" className="border-r border-slate-800 p-2.5 flex flex-col gap-0.5 overflow-y-auto [scrollbar-width:thin]">
            {nav('all', 'Everything', NotebookPen, shown('all').length)}
            {nav('told', 'What you told it', MessageSquare, shown('told').length)}
            {m.project && nav('here', 'This project', FolderOpen, m.here.length)}
            <span className="my-1.5 border-t border-slate-800" />
            {MEMORY_AREAS.map((a) => nav(a.id, a.label, ICONS[a.id], shown(a.id).length))}
          </nav>
          <div className="overflow-y-auto overscroll-contain px-4 py-3 flex flex-col gap-2 [scrollbar-width:thin]">
            {page === 'here' ? (
              <HereList memory={m} />
            ) : page === 'all' ? (
              MEMORY_AREAS.map((a) => list(a.id, true))
            ) : page === 'told' ? (
              <section className="flex flex-col gap-1.5">
                {shown('told').map((r) => (
                  <RowLine key={r.id} row={r} about={about} fresh={r.id === fresh} onChange={put} />
                ))}
                {!shown('told').length && <p className="py-3 text-[12.5px] text-slate-500">Nothing yet. Say it in the box above, in your own words.</p>}
              </section>
            ) : (
              list(page, false)
            )}
          </div>
        </div>
      </ToolWindow>
      {styleOpen && <StyleOver traits={traits} onClose={() => setStyleOpen(false)} />}
    </>
  );
};

const USE_KEY = 'dhvani.myStyle.use';
/** My style over the Memory window, as Story opens it. */
const StyleOver: React.FC<{ traits: Trait[]; onClose: () => void }> = ({ traits, onClose }) => {
  const [use, setUse] = useState(() => localStorage.getItem(USE_KEY) !== '0');
  return (
    <MyStyleWindow
      traits={traits}
      onChange={storeMyStyle}
      use={use}
      onUse={(on) => {
        setUse(on);
        localStorage.setItem(USE_KEY, on ? '1' : '0');
      }}
      onClose={onClose}
    />
  );
};

/** What is used in the open project, by step; each can be off in it alone. */
export const HereList: React.FC<{ memory: AppMemory; tight?: boolean }> = ({ memory: m, tight }) => (
  <section className={`flex flex-col ${tight ? 'gap-1' : 'gap-1.5'}`}>
    {!tight && <p className="mb-1 text-[12.5px] leading-relaxed text-slate-400">What is used in “{m.project}”. Turned off here, it stays in the memory for every other project.</p>}
    {MEMORY_AREAS.map((a) => {
      const mine = m.here.filter((it) => it.area === a.id);
      return mine.length ? (
        <React.Fragment key={a.id}>
          <h3 className={`${tight ? 'text-[11px] text-slate-500' : 'mt-1.5 text-[12px] font-semibold text-slate-300'}`}>{a.label}</h3>
          {mine.map((it) => {
            const on = !m.about.off.includes(it.id);
            return (
              <div key={it.id} className={`flex items-center gap-2.5 ${tight ? 'py-0.5' : 'rounded-lg border border-slate-800 bg-slate-950/50 px-3 py-2'}`}>
                <span className={`flex-1 min-w-0 ${tight ? 'text-[12px]' : 'text-[13px]'} leading-snug [overflow-wrap:anywhere] ${on ? 'text-slate-100' : 'text-slate-500'}`}>{it.text}</span>
                <Switch on={on} onChange={(v) => m.useHere(it.id, v)} label={`${it.text}, in this project`} />
              </div>
            );
          })}
        </React.Fragment>
      ) : null;
    })}
    {!m.here.length && <p className="py-3 text-[12.5px] text-slate-500">Nothing in the memory is for this project.</p>}
  </section>
);
