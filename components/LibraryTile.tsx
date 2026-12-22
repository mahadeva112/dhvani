import React, { createContext, useContext } from 'react';

/*
 * How the Library's Effects show what can be added: as DaVinci's Effects
 * Library does, one thin row each with a small picture and its name, or as
 * bigger cards. One switch in the panel's head turns all three kinds
 * (text animations, clip effects, transitions) at once.
 */

export type LibraryView = 'list' | 'cards';
const VIEW_KEY = 'dhvani.videoEdit.effectsView';
export const readLibraryView = (): LibraryView => {
  try {
    return localStorage.getItem(VIEW_KEY) === 'cards' ? 'cards' : 'list';
  } catch {
    return 'list';
  }
};
export const keepLibraryView = (view: LibraryView) => {
  try {
    localStorage.setItem(VIEW_KEY, view);
  } catch {
    // Kept for this window only.
  }
};

const ViewContext = createContext<LibraryView>('cards');
export const LibraryViewProvider = ViewContext.Provider;
export const useLibraryView = () => useContext(ViewContext);

/** The tiles of one kind: rows, two across only where there is room, or cards. */
export const TileGrid: React.FC<{ children: React.ReactNode }> = ({ children }) =>
  useLibraryView() === 'list' ? (
    <div className="-mx-1.5 grid grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-x-1">{children}</div>
  ) : (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-x-2 gap-y-2">{children}</div>
  );

type ButtonProps = Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children'>;

/** One thing to add. `thumb` fills its box; `extra` sits at the row's end, or on the card's corner. */
export const LibraryTile: React.FC<ButtonProps & { label: string; thumb: React.ReactNode; on?: boolean; extra?: React.ReactNode; 'data-lib-card'?: string }> = ({ label, thumb, on = false, extra, ...button }) => {
  const list = useLibraryView() === 'list';
  const edge = on ? 'border-indigo-400' : 'border-white/[0.08] group-enabled:group-hover:border-slate-500';
  if (list)
    return (
      <button
        type="button"
        {...button}
        className={`group h-[34px] min-w-0 flex items-center gap-2 px-1.5 rounded-[3px] text-left cursor-default outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-slate-400/70 disabled:opacity-45 ${
          on ? 'bg-indigo-500/25 text-white' : 'text-slate-300 enabled:hover:bg-white/[0.06] enabled:hover:text-white'
        }`}
      >
        <span className={`relative block shrink-0 w-[46px] h-[26px] rounded-[2px] border overflow-hidden ${edge}`}>{thumb}</span>
        <span className="flex-1 min-w-0 truncate text-[11px]">{label}</span>
        {extra}
      </button>
    );
  return (
    <button type="button" {...button} className="group min-w-0 text-left cursor-default outline-none focus-visible:ring-1 focus-visible:ring-slate-400/70 rounded-[3px] disabled:opacity-45">
      <span className={`relative block w-full aspect-video rounded-[3px] border overflow-hidden ${edge}`}>
        {thumb}
        {extra && <span className="absolute top-1 right-1">{extra}</span>}
      </span>
      <span className={`block mt-1 px-0.5 truncate text-[11px] ${on ? 'text-white' : 'text-slate-400 group-enabled:group-hover:text-slate-100'}`}>{label}</span>
    </button>
  );
};

/** A plain icon as a tile's picture. */
export const TileIcon: React.FC<{ icon: React.ComponentType<{ className?: string }> }> = ({ icon: Icon }) => {
  const list = useLibraryView() === 'list';
  return (
    <span className="absolute inset-0 grid place-items-center bg-[radial-gradient(120%_90%_at_50%_0%,#2a2c33,#121316)] text-slate-300 group-enabled:group-hover:text-white">
      <Icon className={list ? 'w-3.5 h-3.5' : 'w-5 h-5'} />
    </span>
  );
};

/** A kind's head, which stays at the top while its tiles scroll. Only these comes up when it is pointed at. */
export const TileHead: React.FC<{ label: string; count: number; onOnly?: () => void }> = ({ label, count, onOnly }) => (
  <span className="group/head sticky -top-3 z-[2] -mx-3 px-3 h-7 flex items-center gap-2 bg-slate-900 text-[11px] font-semibold text-slate-200">
    <span className="truncate">{label}</span>
    <span className="font-normal text-[10px] tabular-nums text-slate-500">{count}</span>
    <span className="flex-1 h-px bg-white/[0.07]" />
    {onOnly && (
      <button
        type="button"
        onClick={onOnly}
        title={`Only ${label}`}
        className="shrink-0 max-w-0 -ml-2 overflow-hidden whitespace-nowrap font-normal text-[11px] text-indigo-300 hover:text-indigo-200 cursor-default group-hover/head:max-w-none group-hover/head:ml-0 focus-visible:max-w-none focus-visible:ml-0"
      >
        Only these
      </button>
    )}
  </span>
);

/** Where a click puts it, in one line that is never cut off by a hint beside it: the hint is its tooltip. */
export const AddsTo: React.FC<{ target: string | null; none: string; hint?: string }> = ({ target, none, hint }) => (
  <div title={hint} className="shrink-0 h-6 -mt-1 flex items-center gap-1.5 min-w-0 text-[11px] text-slate-400 border-b border-edge pb-1.5">
    {target ? (
      <>
        <span className="shrink-0">Adds to</span>
        <span className="min-w-0 truncate font-semibold text-slate-100">{target}</span>
      </>
    ) : (
      <span className="min-w-0 truncate">{none}</span>
    )}
  </div>
);
