import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { TextMotionCanvas } from './TextMotionCanvas';
import { TEXT_TITLES, TITLE_GROUPS, newTitleItem, type TextTitleDef, type TitleGroup } from '../services/textOverlay';

/*
 * Video edit's Titles page: ready-made titles (a lower third, a name tag, a big
 * stat, a subscribe button), each drawn and played by the very drawing the
 * preview and the MP4 use. A click puts one at the playhead on T1; its words,
 * colours and motion are then changed on the Text page like any text.
 */

const TitleTile: React.FC<{ def: TextTitleDef; onAdd: () => void }> = ({ def, onAdd }) => {
  const [hover, setHover] = useState(false);
  // Half as big again as on the video, so a small card still reads; pulled in from the edges to fit.
  const sample = useMemo(() => {
    const made = newTitleItem(def, 0, 10, `tile-${def.id}`);
    return { ...made, end: 2.6, size: made.size * 1.5, x: 0.5 + (made.x - 0.5) * 0.6, y: 0.5 + (made.y - 0.5) * 0.75 };
  }, [def]);
  return (
    <button
      type="button"
      onClick={onAdd}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => setHover(false)}
      onFocus={() => setHover(true)}
      onBlur={() => setHover(false)}
      title={`Add ${def.label} at the playhead`}
      className="group text-left cursor-default"
    >
      <span className="block rounded-lg border border-edge group-hover:border-slate-500 group-focus-visible:border-violet-400 overflow-hidden">
        <TextMotionCanvas item={sample} playing={hover} className="block w-full aspect-video" />
      </span>
      <span className="flex items-baseline gap-1.5 mt-1 px-0.5 min-w-0">
        <span className="text-[11.5px] text-slate-300 truncate">{def.label}</span>
        <span className="text-[10.5px] text-slate-500 truncate">{def.group}</span>
      </span>
    </button>
  );
};

export const TitlesPanel: React.FC<{ onAdd: (def: TextTitleDef) => void }> = ({ onAdd }) => {
  const [group, setGroup] = useState<TitleGroup | 'All'>('All');
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const shown = TEXT_TITLES.filter((d) => (group === 'All' || d.group === group) && (!q || d.label.toLowerCase().includes(q) || d.group.toLowerCase().includes(q)));
  const groups = TITLE_GROUPS.filter((g) => shown.some((d) => d.group === g));
  return (
    <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar flex flex-col gap-3 pr-0.5 [&>*]:shrink-0">
      <label className="h-8 flex items-center gap-2 px-2.5 rounded-lg border border-edge bg-[#0b0c0e] focus-within:border-violet-400/60">
        <Search className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Find a title"
          aria-label="Find a title"
          className="flex-1 min-w-0 bg-transparent text-[12.5px] text-slate-100 placeholder:text-slate-500 focus:outline-none"
        />
      </label>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Kind of title">
        {(['All', ...TITLE_GROUPS] as const).map((g) => (
          <button
            key={g}
            type="button"
            aria-pressed={group === g}
            onClick={() => setGroup(g)}
            className={`h-6 px-2.5 rounded-full border text-[11.5px] cursor-default ${
              group === g ? 'border-violet-400/50 bg-violet-500/15 text-violet-100' : 'border-edge text-slate-400 hover:text-slate-200'
            }`}
          >
            {g}
          </button>
        ))}
      </div>
      {groups.length === 0 ? (
        <p className="text-[12px] text-slate-500 px-0.5">No title by that name.</p>
      ) : (
        groups.map((g) => (
          <section key={g} aria-label={g} className="flex flex-col gap-2">
            <span className="flex items-center gap-2 text-[10.5px] uppercase tracking-wide text-slate-500 font-semibold">
              {g}
              <span className="flex-1 h-px bg-edge" />
            </span>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2.5">
              {shown
                .filter((d) => d.group === g)
                .map((d) => (
                  <TitleTile key={d.id} def={d} onAdd={() => onAdd(d)} />
                ))}
            </div>
          </section>
        ))
      )}
      <p className="text-[11px] text-slate-500 pb-2">Point at a title to see it move. A click adds it at the playhead; change its words, colours and motion on the Text page.</p>
    </div>
  );
};
