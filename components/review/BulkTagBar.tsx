import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, RotateCcw, Tag } from 'lucide-react';
import type { AudioSegment } from '../../types';
import { PERFORMANCE_TAG_GROUPS } from '../../server/lib/sourceSections.js';
import { addTagOnce, dropAllTags, dropTagPart, tagTally } from '../../services/tagCheck';

/**
 * Tags on many lines at once (docs/tags-advanced-panel-mock.html): the second
 * row of the bar over Review's list while cues are ticked. A tag added to all
 * goes at the start of each line that hasn't it; a tag removed goes from
 * every ticked line; "Back to heard" drops the user's own tags. Only tags
 * move, never words; every line changed becomes the user's (kept when the
 * original is heard again).
 */

export interface BulkTagLine {
  segment: AudioSegment;
  /** The line with its tags now (heard or the user's), or its plain words. */
  text: string;
  /** Its tags were set by hand. */
  mine: boolean;
}

const btn =
  'h-7 px-2.5 inline-flex items-center gap-1.5 rounded-md border border-slate-700 text-slate-200 hover:bg-slate-800 hover:border-slate-500 disabled:opacity-40 cursor-default';

/** Closes a menu on a click outside it or on Escape. */
const useMenu = () => {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', away);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('pointerdown', away);
      window.removeEventListener('keydown', esc);
    };
  }, [open]);
  return { open, setOpen, box };
};

export const BulkTagBar: React.FC<{
  lines: BulkTagLine[];
  onSet: (segment: AudioSegment, tagged: string) => void;
  /** Drops a line's own tags: back to what was heard, or to none. */
  onReset?: (segment: AudioSegment) => void;
}> = ({ lines, onSet, onReset }) => {
  const add = useMenu();
  const remove = useMenu();
  const [query, setQuery] = useState('');
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    if (!note) return;
    const timer = window.setTimeout(() => setNote(null), 3500);
    return () => window.clearTimeout(timer);
  }, [note]);
  const tally = tagTally(lines.map((line) => line.text));
  const mine = lines.filter((line) => line.mine);
  const n = (count: number) => `${count} line${count === 1 ? '' : 's'}`;

  /** Puts `change` on every ticked line it alters; says how many. */
  const apply = (change: (text: string) => string, said: (changed: number, same: number) => string) => {
    let changed = 0;
    for (const line of lines) {
      const next = change(line.text);
      if (next === line.text) continue;
      onSet(line.segment, next);
      changed++;
    }
    setNote(said(changed, lines.length - changed));
  };
  const addAll = (tag: string) => {
    const clean = tag.trim().replace(/^\[|\]$/g, '').trim();
    if (!clean) return;
    add.setOpen(false);
    setQuery('');
    apply(
      (text) => addTagOnce(text, clean),
      (changed, same) => `[${clean}] added to ${n(changed)}${same ? ` · ${same} had it` : ''}`
    );
  };

  const needle = query.trim().toLowerCase();
  const groups = PERFORMANCE_TAG_GROUPS.map((group) => ({ ...group, tags: group.tags.filter((tag) => !needle || tag.includes(needle)) })).filter((group) => group.tags.length);
  const known = PERFORMANCE_TAG_GROUPS.some((group) => group.tags.includes(needle));

  return (
    <div className="w-full flex flex-wrap items-center gap-2 pt-2 mt-0.5 border-t border-slate-800">
      <span className="inline-flex items-center gap-1.5 text-slate-500">
        <Tag className="w-3.5 h-3.5" /> Tags
      </span>

      <div className="relative" ref={add.box}>
        <button type="button" onClick={() => add.setOpen(!add.open)} aria-expanded={add.open} className={btn} title="Add one tag at the start of every ticked line">
          + Tag to all <ChevronDown className="w-3 h-3" />
        </button>
        {add.open && (
          <div className="absolute z-40 left-0 bottom-8 w-64 rounded-xl border border-slate-700 bg-slate-950 shadow-2xl p-1.5">
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return;
                e.preventDefault();
                // The tag typed, else the first that matches, else the words typed as the user's own.
                addAll(known ? needle : groups[0]?.tags[0] ?? query);
              }}
              placeholder="Search tags, or type your own"
              aria-label="Tag to add"
              className="w-full h-7 mb-1 rounded-md border border-edge bg-slate-900 px-2 text-[12px] text-slate-200 outline-none focus:border-indigo-500"
            />
            <div className="max-h-64 overflow-y-auto custom-scrollbar">
              {needle && !known && (
                <button type="button" onClick={() => addAll(query)} className="w-full text-left px-2 py-1 rounded text-[12px] text-emerald-300 hover:bg-slate-800 cursor-default">
                  + Add “{query.trim()}” as your own
                </button>
              )}
              {groups.map((group) => (
                <div key={group.name} className="py-0.5">
                  <div className="px-2 pt-1 text-[10.5px] uppercase tracking-wide text-slate-500">{group.name}</div>
                  {group.tags.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => addAll(tag)}
                      className="w-full text-left px-2 py-1 rounded font-mono text-[11.5px] text-slate-300 hover:bg-slate-800 cursor-default"
                    >
                      [{tag}]
                    </button>
                  ))}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="relative" ref={remove.box}>
        <button
          type="button"
          disabled={tally.length === 0}
          onClick={() => remove.setOpen(!remove.open)}
          aria-expanded={remove.open}
          className={btn}
          title={tally.length ? 'Remove a tag from every ticked line' : 'No ticked line has a tag'}
        >
          Remove <ChevronDown className="w-3 h-3" />
        </button>
        {remove.open && (
          <div className="absolute z-40 left-0 bottom-8 w-60 max-h-72 overflow-y-auto custom-scrollbar rounded-xl border border-slate-700 bg-slate-950 shadow-2xl p-1.5">
            {tally.map(({ tag, lines: count }) => (
              <button
                key={tag}
                type="button"
                onClick={() => {
                  remove.setOpen(false);
                  apply(
                    (text) => dropTagPart(text, tag),
                    (changed) => `[${tag}] removed from ${n(changed)}`
                  );
                }}
                className="w-full flex items-center gap-2 px-2 py-1 rounded text-[12px] text-slate-300 hover:bg-slate-800 cursor-default"
              >
                <span className="font-mono text-[11.5px]">[{tag}]</span>
                <span className="ml-auto text-slate-500 tabular-nums">{n(count)}</span>
              </button>
            ))}
            <div className="my-1 border-t border-edge" />
            <button
              type="button"
              onClick={() => {
                remove.setOpen(false);
                apply(dropAllTags, (changed) => `All tags removed from ${n(changed)} · pauses stay`);
              }}
              className="w-full text-left px-2 py-1 rounded text-[12px] text-rose-200 hover:bg-rose-500/10 cursor-default"
              title="Every delivery tag goes from the ticked lines; pauses stay. These lines then stay without tags when the original is heard again."
            >
              All tags (pauses stay)
            </button>
          </div>
        )}
      </div>

      {onReset && (
        <button
          type="button"
          disabled={mine.length === 0}
          onClick={() => {
            for (const line of mine) onReset(line.segment);
            setNote(`${n(mine.length)} back to the heard tags`);
          }}
          className={btn}
          title={mine.length ? `Drop your own tags on ${n(mine.length)}: back to what was heard from the original, or to none` : 'None of the ticked lines has tags of your own'}
        >
          <RotateCcw className="w-3.5 h-3.5" /> Back to heard{mine.length ? ` (${mine.length})` : ''}
        </button>
      )}

      <span className="text-[11.5px] text-slate-500" role="status">
        {note ?? 'Only tags change, never words.'}
      </span>
    </div>
  );
};
