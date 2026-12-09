import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PencilLine, Search, X } from 'lucide-react';

/** One dub line where Sync placed it: on the dub's clock. */
export interface TurboScriptLine {
  key: string;
  start: number;
  end: number;
  /** The dub's words. */
  target: string;
  /** What was said in the original. */
  source: string;
  speaker?: string;
}

/** The panels Turbo's interface row opens on the left of Video edit. */
export type TurboPane = 'media' | 'effects' | 'script' | 'voices' | 'dub';

const clock = (t: number) => {
  const s = Math.max(0, t);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${(s % 60).toFixed(1).padStart(4, '0')}`;
};

/**
 * Turbo's Script panel in Video edit: every dub line in time order, the dub's
 * words over the original's in grey. The line being heard is lit and kept in
 * view while it plays; a click plays from that line. A search narrows the
 * list by either language. Only read here: Sync never changes the script.
 */
export const TurboScriptPanel: React.FC<{
  lines: TurboScriptLine[];
  time: number;
  playing: boolean;
  onSeek: (t: number) => void;
  /** Change the wording: Review, where every line can be typed into. */
  onEdit?: () => void;
  /** The edit button's words: "Translate in Review" before there is a translation. */
  editLabel?: string;
}> = ({ lines, time, playing, onSeek, onEdit, editLabel = 'Change wording in Review' }) => {
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const shown = useMemo(
    () => (needle ? lines.filter((l) => `${l.target} ${l.source} ${l.speaker ?? ''}`.toLowerCase().includes(needle)) : lines),
    [lines, needle]
  );
  // The line under the playhead, or the last one started before it.
  let at = -1;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].start <= time + 0.01) at = i;
    else break;
  }
  const atKey = at >= 0 && time <= lines[at].end + 0.25 ? lines[at].key : null;
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!playing || !atKey) return;
    const row = listRef.current?.querySelector<HTMLElement>(`[data-line="${CSS.escape(atKey)}"]`);
    row?.scrollIntoView({ block: 'nearest' });
  }, [atKey, playing]);

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="shrink-0 p-2 border-b border-edge">
        <label className="h-8 flex items-center gap-2 px-2.5 rounded-lg bg-[#0d0e10] border border-edge text-slate-400 focus-within:border-violet-500/60">
          <Search className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Find in ${lines.length} lines`}
            aria-label="Find in the script"
            className="flex-1 min-w-0 bg-transparent text-[12.5px] text-slate-100 placeholder:text-slate-500 outline-none"
          />
          {query && (
            <button type="button" onClick={() => setQuery('')} aria-label="Clear the search" className="w-5 h-5 rounded grid place-items-center hover:text-slate-100 cursor-default">
              <X className="w-3 h-3" />
            </button>
          )}
        </label>
      </div>
      <div ref={listRef} role="list" aria-label="Script" className="flex-1 min-h-0 overflow-y-auto custom-scrollbar">
        {shown.length === 0 && <p className="p-4 text-[12px] text-slate-500">{lines.length ? 'No line has that.' : 'No dub lines yet.'}</p>}
        {shown.map((l) => {
          const on = l.key === atKey;
          return (
            <button
              key={l.key}
              type="button"
              role="listitem"
              data-line={l.key}
              onClick={() => onSeek(l.start)}
              title="Play from this line"
              className={`w-full text-left grid grid-cols-[52px_minmax(0,1fr)] gap-2 px-3 py-2 border-b border-[#1b1c20] cursor-default ${
                on ? 'bg-violet-500/10 shadow-[inset_2px_0_0_#8b5cf6]' : 'hover:bg-white/[.03]'
              }`}
            >
              <span className="pt-0.5 font-mono text-[10.5px] tabular-nums text-slate-500">{clock(l.start)}</span>
              <span className="min-w-0">
                {l.speaker && <span className="mr-1.5 text-[10.5px] text-slate-500">{l.speaker}</span>}
                <span className={`text-[13px] leading-snug ${on ? 'text-white' : 'text-slate-200'}`}>{l.target || '—'}</span>
                {l.source && <span className="block mt-0.5 text-[11.5px] leading-snug text-slate-500">{l.source}</span>}
              </span>
            </button>
          );
        })}
      </div>
      {onEdit && (
        <div className="shrink-0 p-2 border-t border-edge">
          <button
            type="button"
            onClick={onEdit}
            title="Open Review to change the wording; the next Sync voices the lines changed"
            className="w-full h-8 rounded-lg border border-edge text-[12.5px] text-slate-200 hover:bg-white/5 hover:text-white flex items-center justify-center gap-1.5 cursor-default"
          >
            <PencilLine className="w-3.5 h-3.5" />
            {editLabel}
          </button>
        </div>
      )}
    </div>
  );
};
