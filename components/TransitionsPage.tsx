import React from 'react';
import { Plus } from 'lucide-react';
import { FavouriteStar, type LibraryMarks } from './LibraryMarks';
import { clipBefore, transitionKind, type TransitionKind, type VideoInsert } from '../services/videoEdit';

/*
 * Video edit's Transitions page: a tile per transition, laid on the cut
 * nearest the playhead (or into the picked clip), and the transitions the
 * timeline has, to go to one.
 */

const TILES: { kind: TransitionKind; label: string; hint: string; swatch: string }[] = [
  { kind: 'dissolve', label: 'Cross dissolve', hint: 'The clip before fades into the next (Ctrl + T)', swatch: 'linear-gradient(90deg,#6d5ce8,#14b8a6)' },
  { kind: 'black', label: 'Dip to black', hint: 'The clip before goes to black, the next comes up from it', swatch: 'linear-gradient(90deg,#6d5ce8,#000 50%,#14b8a6)' },
  { kind: 'white', label: 'Dip to white', hint: 'The clip before goes to white, the next comes up from it', swatch: 'linear-gradient(90deg,#6d5ce8,#fff 50%,#14b8a6)' },
];

const NAMES: Record<TransitionKind, string> = { dissolve: 'Cross dissolve', black: 'Dip to black', white: 'Dip to white' };

const fmt = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${(Math.max(0, s) % 60).toFixed(1).padStart(4, '0')}`;

/** The transitions a search finds (the Effects Library's one search). */
export const findTransitions = (query: string) => {
  const q = query.trim().toLowerCase();
  return TILES.filter((t) => !q || t.label.toLowerCase().includes(q) || t.hint.toLowerCase().includes(q)).map((t) => t.kind as string);
};

export const TransitionsPage: React.FC<{
  clips: VideoInsert[];
  limit: number;
  /** The lane's last word (why a transition could not go on), shown under the tiles. */
  note: string;
  onAdd: (kind: TransitionKind) => void;
  onGo: (clip: VideoInsert) => void;
  /** The Effects Library's one search. */
  query?: string;
  /** Only these transitions, in this order (Favourites, Recently used); just the tiles. */
  only?: string[];
  marks?: LibraryMarks;
}> = ({ clips, limit, note, onAdd, onGo, query, only, marks }) => {
  const bare = only !== undefined || query !== undefined;
  const found = query !== undefined ? findTransitions(query) : null;
  const pool = only ? only.map((id) => TILES.find((t) => t.kind === id)).filter((t): t is (typeof TILES)[number] => Boolean(t)) : TILES;
  const tiles = pool.filter((t) => !found || found.includes(t.kind));
  const placed = clips
    .filter((c) => transitionKind(c) && clipBefore(c, clips, limit))
    .sort((a, b) => a.start - b.start);
  return (
    <div className={`flex flex-col gap-3 ${bare ? '' : 'p-3'}`}>
      {!bare && <p className="text-[12px] text-slate-400 leading-snug">Put the playhead on a cut between two clips (or pick the clip after it), then click a transition.</p>}
      <div className="grid grid-cols-3 gap-2">
        {tiles.map((t) => (
          <button
            key={t.kind}
            type="button"
            onClick={() => {
              marks?.used('transition', t.kind);
              onAdd(t.kind);
            }}
            title={t.hint} className="group flex flex-col gap-1 rounded-lg p-1 text-left hover:bg-slate-800/70 cursor-default">
            <span className="relative block w-full aspect-video rounded-md ring-1 ring-edge group-hover:ring-violet-400/60" style={{ background: t.swatch }}>
              <span className="absolute right-1 bottom-1 w-5 h-5 rounded bg-black/60 text-white grid place-items-center opacity-0 group-hover:opacity-100">
                <Plus className="w-3.5 h-3.5" />
              </span>
              <FavouriteStar marks={marks} kind="transition" id={t.kind} label={t.label} />
            </span>
            <span className="text-[11.5px] text-slate-300 truncate px-0.5">{t.label}</span>
          </button>
        ))}
      </div>
      {note && <p className="text-[11.5px] text-amber-300 leading-snug">{note}</p>}
      {!bare && (
      <>
      <div className="flex flex-col gap-1">
        <span className="text-[10.5px] uppercase tracking-wider text-slate-500">On the timeline</span>
        {placed.length === 0 ? (
          <p className="text-[12px] text-slate-500">None yet: cuts between clips are straight cuts.</p>
        ) : (
          placed.map((c) => (
            <button key={c.id} type="button" onClick={() => onGo(c)} title="Go to this cut and set it in the inspector" className="h-8 px-2 rounded-md flex items-center gap-2 text-left text-[12px] text-slate-200 hover:bg-slate-800 cursor-default">
              <span className="font-mono tabular-nums text-slate-400">{fmt(c.start)}</span>
              <span className="flex-1 truncate">{NAMES[transitionKind(c)!]}</span>
              <span className="font-mono tabular-nums text-slate-500">{(c.dissolve ?? 0).toFixed(1)} s</span>
            </button>
          ))
        )}
      </div>
      <p className="text-[11.5px] text-slate-500 leading-snug">The MP4 has every transition. DaVinci exports take cross dissolves; a dip goes there as a straight cut.</p>
      </>
      )}
    </div>
  );
};
