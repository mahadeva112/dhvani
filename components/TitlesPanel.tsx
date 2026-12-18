import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { TextMotionCanvas } from './TextMotionCanvas';
import { FavouriteStar, type LibraryMarks } from './LibraryMarks';
import { BEHIND_PRESETS, TEXT_TITLES, TITLE_GROUPS, newBehindItem, newTitleItem, type TextItem, type TitleGroup } from '../services/textOverlay';
import { TEMPLATES, TEMPLATE_GROUPS, templateText } from '../services/motion/templateText';
import type { TemplateGroup } from '../services/motion/templateKit';

/** What a title tile carries when it is dragged onto the timeline: its id (titleMaker turns it back into a maker). */
export const TITLE_DRAG = 'application/x-dhvani-title';

/*
 * Video edit's Titles page: ready-made titles (a lower third, a name tag, a big
 * stat, a subscribe button) and ready texts for behind the person, each drawn
 * and played by the very drawing the preview and the MP4 use. A click puts one
 * at the playhead (a title on T1, a behind text on T2); its words, colours and
 * motion are then changed on the Text page like any text.
 */

const BEHIND = 'Behind person';
export type TitleKind = TitleGroup | TemplateGroup | typeof BEHIND;
type Group = TitleKind;
/** The kinds of title, as the Effects Library's tree lists them under Titles: Dhvani's own, MotionCaption's templates, then behind the person. */
export const TITLE_KINDS: Group[] = [...new Set<Group>([...TITLE_GROUPS, ...TEMPLATE_GROUPS, BEHIND])];
const GROUPS = TITLE_KINDS;

/** Makes the text at the playhead. */
export type MakeText = (at: number, total: number, aspect?: number) => TextItem;

interface Entry {
  id: string;
  label: string;
  group: Group;
  /** What it is, for its tip. */
  desc?: string;
  make: MakeText;
}

const ENTRIES: Entry[] = [
  ...TEXT_TITLES.map((d) => ({ id: d.id, label: d.label, group: d.group as Group, make: (at: number, total: number) => newTitleItem(d, at, total) })),
  ...TEMPLATES.map((t) => ({ id: `mc-${t.id}`, label: TEXT_TITLES.some((d) => d.label === t.name) ? `${t.name} 2` : t.name, group: t.group as Group, desc: t.desc, make: (at: number, total: number, aspect?: number) => templateText(t, at, total, aspect) })),
  ...BEHIND_PRESETS.map((d) => ({ id: `behind-${d.id}`, label: d.label, group: BEHIND as Group, make: (at: number, total: number) => newBehindItem(d, at, total) })),
];

const matches = (d: Entry, q: string) => !q || d.label.toLowerCase().includes(q) || d.group.toLowerCase().includes(q) || Boolean(d.desc?.toLowerCase().includes(q));
/** The maker for a title's id (a dragged tile), or null. */
export const titleMaker = (id: string): MakeText | null => ENTRIES.find((d) => d.id === id)?.make ?? null;

/** The titles a search finds (the Effects Library's one search). */
export const findTitles = (query: string) => ENTRIES.filter((d) => matches(d, query.trim().toLowerCase())).map((d) => d.id);

/** A head and shoulders in front of a behind-the-person sample, so the card shows the text going behind someone. */
const Person: React.FC = () => (
  <svg viewBox="0 0 160 90" preserveAspectRatio="xMidYMax meet" className="absolute inset-0 w-full h-full pointer-events-none" aria-hidden="true">
    <path d="M80 26c-9.5 0-16 7.5-16 17.5 0 6.5 3 12 7.5 15-15 3.5-27 12-31 31.5h79c-4-19.5-16-28-31-31.5 4.5-3 7.5-8.5 7.5-15C96 33.5 89.5 26 80 26z" fill="#3a3d46" />
  </svg>
);

const TitleTile: React.FC<{ entry: Entry; onAdd: () => void; marks?: LibraryMarks }> = ({ entry, onAdd, marks }) => {
  const [hover, setHover] = useState(false);
  const behind = entry.group === BEHIND;
  // Half as big again as on the video, so a small card still reads; pulled in from the edges to fit.
  const sample = useMemo(() => {
    const made = { ...entry.make(0, 10), id: `tile-${entry.id}` };
    if (behind) return { ...made, end: 2.6, y: 0.4 };
    return { ...made, end: 2.6, size: made.size * 1.5, x: 0.5 + (made.x - 0.5) * 0.6, y: 0.5 + (made.y - 0.5) * 0.75 };
  }, [entry, behind]);
  return (
    <button
      type="button"
      onClick={onAdd}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => setHover(false)}
      onFocus={() => setHover(true)}
      onBlur={() => setHover(false)}
      title={behind ? `Add ${entry.label} behind the person at the playhead` : `${entry.desc ? `${entry.desc}\n` : ''}Add ${entry.label} at the playhead, or drag it onto the timeline`}
      draggable={!behind}
      onDragStart={(e) => {
        e.dataTransfer.setData(TITLE_DRAG, entry.id);
        e.dataTransfer.effectAllowed = 'copy';
      }}
      className="group text-left cursor-default"
    >
      <span className="relative block rounded-lg border border-edge group-hover:border-slate-500 group-focus-visible:border-violet-400 overflow-hidden">
        <TextMotionCanvas item={sample} playing={hover} className="block w-full aspect-video" />
        {behind && <Person />}
        <FavouriteStar marks={marks} kind="title" id={entry.id} label={entry.label} />
      </span>
      <span className="flex items-baseline gap-1.5 mt-1 px-0.5 min-w-0">
        <span className="text-[11.5px] text-slate-300 truncate">{entry.label}</span>
        <span className="text-[10.5px] text-slate-500 truncate">{entry.group}</span>
      </span>
    </button>
  );
};

export const TitlesPanel: React.FC<{
  onAdd: (make: MakeText) => void;
  /** The kind picked in the Effects Library's tree ('All' for every kind): the kind chips go then. */
  group?: Group | 'All';
  /** The Effects Library's one search: this page's own Find goes then. */
  query?: string;
  /** Only these titles, in this order (Favourites, Recently used); just the cards. */
  only?: string[];
  marks?: LibraryMarks;
}> = ({ onAdd, group: groupFromTree, query: queryFromLibrary, only, marks }) => {
  const [ownGroup, setGroup] = useState<Group | 'All'>('All');
  const [ownQuery, setQuery] = useState('');
  const group = groupFromTree ?? ownGroup;
  const q = (queryFromLibrary ?? ownQuery).trim().toLowerCase();
  const bare = only !== undefined || queryFromLibrary !== undefined;
  const pool = only ? only.map((id) => ENTRIES.find((d) => d.id === id)).filter((d): d is Entry => Boolean(d)) : ENTRIES;
  const shown = pool.filter((d) => (group === 'All' || d.group === group) && matches(d, q));
  const groups = only ? [] : GROUPS.filter((g) => shown.some((d) => d.group === g));
  const add = (d: Entry) => {
    marks?.used('title', d.id);
    onAdd(d.make);
  };
  return (
    <div className={`${bare ? '' : 'flex-1 min-h-0 overflow-y-auto custom-scrollbar pr-0.5'} flex flex-col gap-3 [&>*]:shrink-0`}>
      {queryFromLibrary === undefined && !only && (
      <label className="h-8 flex items-center gap-2 px-2.5 rounded-lg border border-edge bg-[#0b0c0e] focus-within:border-violet-400/60">
        <Search className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
        <input
          value={ownQuery}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Find a title"
          aria-label="Find a title"
          className="flex-1 min-w-0 bg-transparent text-[12.5px] text-slate-100 placeholder:text-slate-500 focus:outline-none"
        />
      </label>
      )}
      {groupFromTree === undefined && !bare && (
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Kind of title">
        {(['All', ...GROUPS] as const).map((g) => (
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
      )}
      {only && (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2.5">
          {shown.map((d) => (
            <TitleTile key={d.id} entry={d} onAdd={() => add(d)} marks={marks} />
          ))}
        </div>
      )}
      {only ? null : groups.length === 0 ? (
        <p className="text-[12px] text-slate-500 px-0.5">No title by that name.</p>
      ) : (
        groups.map((g) => (
          <section key={g} aria-label={g} className="flex flex-col gap-2">
            <span className="flex items-center gap-2 text-[10.5px] uppercase tracking-wide text-slate-500 font-semibold">
              {g}
              <span className="flex-1 h-px bg-edge" />
            </span>
            {g === BEHIND && !bare && <p className="text-[11px] text-slate-500 -mt-1">Goes on T2: the speaker is cut out of each frame and laid over the text.</p>}
            <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2.5">
              {shown
                .filter((d) => d.group === g)
                .map((d) => (
                  <TitleTile key={d.id} entry={d} onAdd={() => add(d)} marks={marks} />
                ))}
            </div>
          </section>
        ))
      )}
      {!bare && <p className="text-[11px] text-slate-500 pb-2">Point at a title to see it move. A click adds it at the playhead; change its words, colours and motion on the Text page.</p>}
    </div>
  );
};
