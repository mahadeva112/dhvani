import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Upload } from 'lucide-react';
import { startCardDrag } from './LibraryMarks';
import { LibraryTile, LibraryViewProvider, TileHead } from './LibraryTile';
import { TextMotionCanvas } from './TextMotionCanvas';
import type { MakeText } from './TitlesPanel';
import { readLottie } from '../services/lottieLayer';
import { applyTextPreset, loadTextPresets, TEXT_PRESETS_EVENT } from '../services/textPresets';
import { TEXT_EFFECTS, newTextItem, type TextItem } from '../services/textOverlay';

/*
 * The Titles section's Texts page: a plain text, one in a look, or one kept as
 * a preset, each kind under its own head as on the Titles page. The words typed
 * at the top show in every card and go with the one clicked. A click puts it at
 * the playhead; a card can also be dragged onto the timeline. 3D, animated and
 * glitch titles are Motion's, in its own Library, not here (user, 2026-12-22).
 */

const LOOKS = 'Looks';
const MINE = 'Mine';
export type TextKind = typeof LOOKS | typeof MINE;
const KINDS: TextKind[] = [LOOKS, MINE];
/** Your own sit apart in the list of kinds. */
export const TEXT_MINE = MINE;

interface Entry {
  id: string;
  label: string;
  kind: TextKind;
  /** The text with these words ('' for a sample's). */
  make: (words: string, at: number, total: number) => TextItem;
}

const LOOK_WORDS = 'Your title';

const READY: Entry[] = [
  ...TEXT_EFFECTS.map((e): Entry => ({
    id: `look-${e.id}`,
    label: e.label,
    kind: LOOKS,
    make: (words, at, total) => ({ ...newTextItem(at, total), text: words || LOOK_WORDS, effect: e.id, color: e.color, accent: e.accent }),
  })),
];
/** Saved on this computer: texts kept as presets in the Inspector. */
const mineNow = (): Entry[] => [
  ...loadTextPresets().map((p): Entry => ({
    id: `mine-text-${p.id}`,
    label: p.label,
    kind: MINE,
    make: (words, at, total) => applyTextPreset({ ...newTextItem(at, total), text: words || LOOK_WORDS, effect: 'plain', color: '#ffffff' }, p.look),
  })),
];
const entries = () => [...READY, ...mineNow()];
const matches = (e: Entry, q: string) => !q || e.label.toLowerCase().includes(q) || e.kind.toLowerCase().includes(q);

/** How many of each kind there are, in the page's order (the Library's list of kinds). */
export const textKindCounts = (query = '') => {
  const q = query.trim().toLowerCase();
  const all = entries().filter((e) => matches(e, q));
  return KINDS.map((id) => ({ id: id as string, count: all.filter((e) => e.kind === id).length }));
};
/** How many the Library's one search finds. */
export const findTextCards = (query: string) => entries().filter((e) => matches(e, query.trim().toLowerCase())).length;

/** The words typed on the page, for a card dragged from it. */
let typedWords = '';
/** What a dragged card makes, and its name; null for one that is gone. */
export const textCard = (id: string): { make: MakeText; label: string } | null => {
  const e = entries().find((x) => x.id === id);
  return e ? { label: e.label, make: (at, total) => e.make(typedWords, at, total) } : null;
};

/** Still, a card shows its text settled. */
const restAt = () => 1;

const Tile: React.FC<{ entry: Entry; words: string; onAdd: (make: MakeText) => void; onPreview?: (title: { make: MakeText; label: string } | null) => void }> = ({ entry, words, onAdd, onPreview }) => {
  const [hover, setHover] = useState(false);
  // Big enough to read on a card.
  const sample = useMemo<TextItem>(() => ({ ...entry.make(words, 0, 60), id: `text-card-${entry.id}`, size: 26, x: 0.5, y: 0.53, start: 0, end: 2.2, animIn: 'none', animOut: 'none' }), [entry, words]);
  const make: MakeText = (at, total) => entry.make(words, at, total);
  const point = (on: boolean) => {
    setHover(on);
    onPreview?.(on ? { make, label: entry.label } : null);
  };
  return (
    <LibraryTile
      label={entry.label}
      data-lib-card={`textcard:${entry.id}`}
      draggable
      onDragStart={(e) => startCardDrag(e, `textcard:${entry.id}`)}
      onClick={() => {
        onPreview?.(null);
        onAdd(make);
      }}
      onPointerEnter={() => point(true)}
      onPointerLeave={() => point(false)}
      title={`${entry.label}\nClick to add it at the playhead, or drag it onto the timeline`}
      thumb={<TextMotionCanvas item={sample} playing={hover} restAt={restAt} className="block w-full h-full" />}
    />
  );
};

const clock = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${(Math.max(0, s) % 60).toFixed(1).padStart(4, '0')}`;

export const TextsPage: React.FC<{
  onAdd: (make: MakeText) => void;
  /** Pointing at a card shows it on the picture at the playhead; null when the pointer leaves. */
  onPreview?: (title: { make: MakeText; label: string } | null) => void;
  /** The one kind shown alone; null for every kind. */
  kind?: string | null;
  onOnly?: (kind: string) => void;
  /** What the Library's one search looks for: only the cards then. */
  query?: string;
  playhead: number;
}> = ({ onAdd, onPreview, kind = null, onOnly, query, playhead }) => {
  const [words, setWords] = useState(typedWords);
  const [note, setNote] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const [, again] = useState(0);
  useEffect(() => {
    const reread = () => again((n) => n + 1);
    window.addEventListener(TEXT_PRESETS_EVENT, reread);
    return () => window.removeEventListener(TEXT_PRESETS_EVENT, reread);
  }, []);
  const q = (query ?? '').trim().toLowerCase();
  const list = entries().filter((e) => (!kind || e.kind === kind) && matches(e, q));
  const kinds = KINDS.filter((k) => list.some((e) => e.kind === k));
  const readFile = async (f: File) => {
    setNote('');
    const name = f.name.replace(/\.json$/i, '');
    try {
      const lottie = readLottie(JSON.parse(await f.text()), name);
      if (lottie)
        return onAdd((at, total) => {
          const fresh = newTextItem(at, total);
          // As long as it plays once, at least 2 s.
          const long = Math.max(2, Math.min(60, lottie.frames / lottie.fps));
          return { ...fresh, text: ' ', x: 0.5, y: 0.5, size: 10, end: Math.min(total || Infinity, fresh.start + long), animIn: 'none', animOut: 'none', lottie: { ...lottie, loop: true } };
        });
      setNote(`${f.name} is not a Lottie animation (a Bodymovin / LottieFiles .json).`);
    } catch {
      setNote(`${f.name} could not be read.`);
    }
  };
  const plain = 'h-7 px-2.5 shrink-0 rounded-[3px] border border-[#2a2c32] bg-[#16171b] text-[11px] text-slate-200 hover:border-slate-500 hover:text-white flex items-center gap-1.5 cursor-default whitespace-nowrap';
  return (
    <LibraryViewProvider value="cards">
      {query === undefined && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <button
              type="button"
              onClick={() => onAdd((at, total) => ({ ...newTextItem(at, total), text: words || LOOK_WORDS, effect: 'plain', color: '#ffffff', accent: '#000000' }))}
              title="A plain text at the playhead"
              className="h-7 px-2.5 shrink-0 rounded-[3px] bg-indigo-500 hover:bg-indigo-400 text-[11px] font-medium text-white flex items-center gap-1.5 cursor-default whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" /> Add text
            </button>
            <button type="button" onClick={() => file.current?.click()} title="A Lottie animation (.json from After Effects or LottieFiles), as it is. To change its layers, bring it into Motion instead" className={plain}>
              <Upload className="w-3.5 h-3.5" /> Lottie
            </button>
            <span className="flex-1 min-w-0 text-right truncate text-[11px] text-slate-500" title="Everything here is added at the playhead">
              at <span className="font-mono text-slate-300">{clock(playhead)}</span>
            </span>
          </div>
          <input
            value={words}
            onChange={(e) => {
              typedWords = e.target.value;
              setWords(e.target.value);
            }}
            onKeyDown={(e) => e.stopPropagation()}
            placeholder="Your words, shown in every card"
            aria-label="Words to show in the cards"
            className="h-7 w-full rounded-[3px] border border-[#2a2c32] bg-[#0b0c0e] px-2 text-[12px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-400/70"
          />
          {note && <p className="text-[11px] text-amber-300 leading-snug">{note}</p>}
          <input
            ref={file}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void readFile(f);
            }}
          />
        </div>
      )}
      {kinds.map((k) => {
        const cards = list.filter((e) => e.kind === k);
        return (
          <section key={k} aria-label={k} data-lib-sub={k} className="flex flex-col gap-1.5">
            <TileHead label={k} count={cards.length} onOnly={onOnly && !kind ? () => onOnly(k) : undefined} />
            <div className="grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-x-2 gap-y-2">
              {cards.map((e) => (
                <Tile key={e.id} entry={e} words={words.trim()} onAdd={onAdd} onPreview={onPreview} />
              ))}
            </div>
          </section>
        );
      })}
      {kinds.length === 0 && <p className="text-[12px] text-slate-500">{kind === MINE ? 'Texts you keep as presets show here.' : 'No text by that name.'}</p>}
    </LibraryViewProvider>
  );
};
