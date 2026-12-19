import React, { useCallback, useState } from 'react';
import { Star } from 'lucide-react';

/*
 * The Effects Library's Favourites and Recently used, as Resolve's Library
 * has them: a star on a title, an animation, a caption look, a transition or
 * a look puts it in Favourites; using one puts it first in Recently used.
 * Both are kept on this computer, for every project.
 */

export type MarkKind = 'title' | 'motion' | 'style' | 'transition' | 'look';
export const MARK_KINDS: MarkKind[] = ['title', 'motion', 'style', 'transition', 'look'];

const FAVOURITES_KEY = 'dhvani.videoEdit.favourites';
const RECENT_KEY = 'dhvani.videoEdit.recent';
const RECENT_MAX = 12;

const read = (key: string): string[] => {
  try {
    const list = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
};
const keep = (key: string, list: string[]) => {
  try {
    localStorage.setItem(key, JSON.stringify(list));
  } catch {
    // Kept for this window only.
  }
};

const markKey = (kind: MarkKind, id: string) => `${kind}:${id}`;
/** The ids of one kind in a list of marks, in the list's order. */
export const idsOf = (marks: string[], kind: MarkKind) => marks.filter((m) => m.startsWith(`${kind}:`)).map((m) => m.slice(kind.length + 1));

export interface LibraryMarks {
  favourites: string[];
  recent: string[];
  isFavourite: (kind: MarkKind, id: string) => boolean;
  toggleFavourite: (kind: MarkKind, id: string) => void;
  /** Something was used: it goes first in Recently used. */
  used: (kind: MarkKind, id: string) => void;
}

export const useLibraryMarks = (): LibraryMarks => {
  const [favourites, setFavourites] = useState<string[]>(() => read(FAVOURITES_KEY));
  const [recent, setRecent] = useState<string[]>(() => read(RECENT_KEY));
  const isFavourite = useCallback((kind: MarkKind, id: string) => favourites.includes(markKey(kind, id)), [favourites]);
  const toggleFavourite = useCallback((kind: MarkKind, id: string) => {
    setFavourites((was) => {
      const key = markKey(kind, id);
      const next = was.includes(key) ? was.filter((m) => m !== key) : [...was, key];
      keep(FAVOURITES_KEY, next);
      return next;
    });
  }, []);
  const used = useCallback((kind: MarkKind, id: string) => {
    if (!id) return;
    setRecent((was) => {
      const key = markKey(kind, id);
      const next = [key, ...was.filter((m) => m !== key)].slice(0, RECENT_MAX);
      keep(RECENT_KEY, next);
      return next;
    });
  }, []);
  return { favourites, recent, isFavourite, toggleFavourite, used };
};

/**
 * The star in a tile's corner: shown while the tile is pointed at (its parent
 * has `group`), and always once it is a favourite. It sits inside the tile's
 * own button, so it is a span that acts as a button and keeps its click.
 */
/**
 * A Library card dragged onto the timeline (2026-12-19): it rides the Titles page's drag type, which the
 * timeline already takes, as "lib:<kind>:<id>"; Video edit works out what it landed on.
 */
export const LIBRARY_DRAG = 'application/x-dhvani-title';
let dragged: string | null = null;
export const startCardDrag = (e: React.DragEvent, card: string) => {
  e.dataTransfer.setData(LIBRARY_DRAG, `lib:${card}`);
  e.dataTransfer.effectAllowed = 'copy';
  // Read while dragging (a drag's data can only be read when it is dropped).
  dragged = card;
  const done = () => {
    dragged = null;
    window.removeEventListener('dragend', done, true);
  };
  window.addEventListener('dragend', done, true);
};
/** The Library card being dragged now, or null. */
export const draggingCard = () => dragged;

export const FavouriteStar: React.FC<{ marks?: LibraryMarks; kind: MarkKind; id: string; label: string; className?: string }> = ({ marks, kind, id, label, className = 'right-1 top-1' }) => {
  if (!marks || !id) return null;
  const on = marks.isFavourite(kind, id);
  const toggle = (e: React.SyntheticEvent) => {
    e.preventDefault();
    e.stopPropagation();
    marks.toggleFavourite(kind, id);
  };
  return (
    <span
      role="button"
      tabIndex={0}
      aria-pressed={on}
      aria-label={on ? `Take ${label} out of Favourites` : `Add ${label} to Favourites`}
      title={on ? 'In Favourites: click to take it out' : 'Add to Favourites'}
      onClick={toggle}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') toggle(e);
      }}
      className={`absolute z-10 w-6 h-6 rounded-md bg-black/60 grid place-items-center cursor-default transition-opacity ${className} ${
        on ? 'opacity-100 text-amber-300' : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100 text-slate-200 hover:text-amber-200'
      }`}
    >
      <Star className={`w-3.5 h-3.5 ${on ? 'fill-current' : ''}`} />
    </span>
  );
};
