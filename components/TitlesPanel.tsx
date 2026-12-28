import React, { useEffect, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { TextMotionCanvas } from './TextMotionCanvas';
import { BEHIND_PRESETS, TEXT_TITLES, TITLE_GROUPS, newBehindItem, newTitleItem, type TextItem, type TitleGroup } from '../services/textOverlay';
import { TEMPLATES, TEMPLATE_GROUPS, templateText } from '../services/motion/templateText';
import type { TemplateGroup } from '../services/motion/templateKit';
import { CLEAN_LOWER_THIRDS, newLowerThirdItem } from '../services/comp/lowerThirds';
import { loadMotions, motionsNow, newKeptItem, useMotions, type KeptMotion } from '../services/motionStore';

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
/** The user's own: My animations, kept in Motion or by an AI app. Listed only once there is one. */
const MINE = 'Mine';
export type TitleKind = TitleGroup | TemplateGroup | typeof BEHIND | typeof MINE;
type Group = TitleKind;
/** The kinds of title, as the Effects Library's tree lists them under Titles: the user's own, Dhvani's, MotionCaption's templates, then behind the person. */
export const TITLE_KINDS: Group[] = [...new Set<Group>([MINE, ...TITLE_GROUPS, ...TEMPLATE_GROUPS, BEHIND])];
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
  /** Its card's sample, for one that would be too small on a card as it stands on the video. */
  card?: MakeText;
  /** Changes when what it draws does: one of the user's own kept again. */
  of?: number;
}

const ENTRIES: Entry[] = [
  ...CLEAN_LOWER_THIRDS.map((d) => ({
    id: d.id,
    label: d.name,
    group: 'Lower thirds' as Group,
    desc: d.desc,
    make: (at: number, total: number, aspect?: number) => newLowerThirdItem(d, at, total, aspect),
    card: (at: number, total: number) => newLowerThirdItem(d, at, total, 16 / 9, { card: 1.9 }),
  })),
  ...TEXT_TITLES.map((d) => ({ id: d.id, label: d.label, group: d.group as Group, make: (at: number, total: number) => newTitleItem(d, at, total) })),
  ...TEMPLATES.map((t) => ({ id: `mc-${t.id}`, label: TEXT_TITLES.some((d) => d.label === t.name) ? `${t.name} 2` : t.name, group: t.group as Group, desc: t.desc, make: (at: number, total: number, aspect?: number) => templateText(t, at, total, aspect) })),
  ...BEHIND_PRESETS.map((d) => ({ id: `behind-${d.id}`, label: d.label, group: BEHIND as Group, make: (at: number, total: number) => newBehindItem(d, at, total) })),
];

/** The user's own as titles, made once for each list there is. */
let mineOf: KeptMotion[] | null = null;
let mine: Entry[] = [];
const entries = (): Entry[] => {
  const now = motionsNow();
  if (now !== mineOf) {
    mineOf = now;
    mine = now.map((m) => {
      const make: MakeText = (at, total, aspect) => newKeptItem(m, at, total, aspect);
      return { id: `${MINE_ID}${m.id}`, label: m.name, group: MINE as Group, desc: m.about, make, card: (at: number, total: number) => newKeptItem(m, at, total), of: m.at };
    });
  }
  return mine.length ? [...mine, ...ENTRIES] : ENTRIES;
};
const MINE_ID = 'mine-';
/** The kept motion a title's card stands for. */
export const keptOfTitle = (id: string): KeptMotion | undefined => (id.startsWith(MINE_ID) ? motionsNow().find((m) => m.id === id.slice(MINE_ID.length)) : undefined);

const matches = (d: Entry, q: string) => !q || d.label.toLowerCase().includes(q) || d.group.toLowerCase().includes(q) || Boolean(d.desc?.toLowerCase().includes(q));
/** The maker for a title's id (a dragged tile), or null. */
export const titleMaker = (id: string): MakeText | null => entries().find((d) => d.id === id)?.make ?? null;

/** How many titles each kind has, in the tree's order (the Library's list of kinds). */
/** How many titles each kind has (those a search finds, given one), in the tree's order (the Library's list of kinds). */
export const titleKindCounts = (query = '') => {
  const q = query.trim().toLowerCase();
  const all = entries();
  return GROUPS.filter((g) => g !== MINE || mine.length > 0).map((g) => ({ id: g, count: all.filter((d) => d.group === g && matches(d, q)).length }));
};
/** Behind the person goes on T2: it sits apart in the list of kinds. */
export const TITLE_BEHIND = BEHIND;
/** The user's own stand first, apart from the kinds. */
export const TITLE_MINE = MINE;

/** The titles a search finds (the Effects Library's one search). */
export const findTitles = (query: string) => entries().filter((d) => matches(d, query.trim().toLowerCase())).map((d) => d.id);

/** A head and shoulders in front of a behind-the-person sample, so the card shows the text going behind someone. */
const Person: React.FC = () => (
  <svg viewBox="0 0 160 90" preserveAspectRatio="xMidYMax meet" className="absolute inset-0 w-full h-full pointer-events-none" aria-hidden="true">
    <path d="M80 26c-9.5 0-16 7.5-16 17.5 0 6.5 3 12 7.5 15-15 3.5-27 12-31 31.5h79c-4-19.5-16-28-31-31.5 4.5-3 7.5-8.5 7.5-15C96 33.5 89.5 26 80 26z" fill="#3a3d46" />
  </svg>
);

const TitleTile: React.FC<{ entry: Entry; onAdd: () => void; onPreview?: (on: boolean) => void }> = ({ entry, onAdd, onPreview }) => {
  const [hover, setHover] = useState(false);
  const behind = entry.group === BEHIND;
  // Half as big again as on the video, so a small card still reads; pulled in from the edges to fit.
  const sample = useMemo(() => {
    const made = { ...(entry.card ?? entry.make)(0, 10), id: `tile-${entry.id}` };
    // It builds itself and goes again: its own length, not the card's usual one.
    if (entry.card) return entry.group === MINE ? made : { ...made, end: 5 };
    if (behind) return { ...made, end: 2.6, y: 0.4 };
    return { ...made, end: 2.6, size: made.size * 1.5, x: 0.5 + (made.x - 0.5) * 0.6, y: 0.5 + (made.y - 0.5) * 0.75 };
  }, [entry, behind]);
  return (
    <button
      type="button"
      data-lib-card={`title:${entry.id}`}
      onClick={() => {
        onPreview?.(false);
        onAdd();
      }}
      onPointerEnter={() => {
        setHover(true);
        onPreview?.(true);
      }}
      onPointerLeave={() => {
        setHover(false);
        onPreview?.(false);
      }}
      onFocus={() => {
        setHover(true);
        onPreview?.(true);
      }}
      onBlur={() => {
        setHover(false);
        onPreview?.(false);
      }}
      title={behind ? `${entry.label} · ${entry.group}: add it behind the person at the playhead` : `${entry.label} · ${entry.group}${entry.desc ? `\n${entry.desc}` : ''}\nAdd it at the playhead, or drag it onto the timeline`}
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
      </span>
      {/* One card for every kind (2026-12-19): 16:9, a 3 px corner, its name under it; the kind is in the tip */}
      <span className="block mt-1 px-0.5 text-[11px] text-slate-400 group-hover:text-slate-100 truncate">{entry.label}</span>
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
  /** Pointing at a tile shows it on the picture at the playhead (the Viewer's Preview); null when the pointer leaves. */
  onPreview?: (title: { make: MakeText; label: string } | null) => void;
  /** Every kind showing: its head says "Only these", which shows that kind alone (Mock D). */
  onOnly?: (group: Group) => void;
}> = ({ onAdd, group: groupFromTree, query: queryFromLibrary, only, onPreview, onOnly }) => {
  const [ownGroup, setGroup] = useState<Group | 'All'>('All');
  const [ownQuery, setQuery] = useState('');
  const group = groupFromTree ?? ownGroup;
  const q = (queryFromLibrary ?? ownQuery).trim().toLowerCase();
  const bare = only !== undefined || queryFromLibrary !== undefined;
  const kept = useMotions();
  useEffect(() => void loadMotions().catch(() => undefined), []);
  const all = useMemo(entries, [kept]); // eslint-disable-line react-hooks/exhaustive-deps
  const pool = only ? only.map((id) => all.find((d) => d.id === id)).filter((d): d is Entry => Boolean(d)) : all;
  const shown = pool.filter((d) => (group === 'All' || d.group === group) && matches(d, q));
  const groups = only ? [] : GROUPS.filter((g) => shown.some((d) => d.group === g));
  const add = (d: Entry) => {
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
        <div className="grid grid-cols-[repeat(auto-fill,minmax(128px,1fr))] gap-2.5">
          {shown.map((d) => (
            <TitleTile key={`${d.id} ${d.of ?? ''}`} entry={d} onAdd={() => add(d)} onPreview={onPreview && ((on) => onPreview(on ? { make: d.make, label: d.label } : null))} />
          ))}
        </div>
      )}
      {only ? null : groups.length === 0 ? (
        <p className="text-[12px] text-slate-500 px-0.5">No title by that name.</p>
      ) : (
        groups.map((g) => (
          <section key={g} aria-label={g} data-lib-sub={g} className="flex flex-col gap-2">
            {/* The kind's head stays at the top while its cards scroll under it (the Library's one scroll, Mock D) */}
            <span className="sticky -top-3 z-[2] -mx-3 px-3 h-7 -mb-1 flex items-center gap-2 bg-slate-900 text-[10px] uppercase tracking-[0.06em] text-slate-500 font-semibold">
              {g}
              <span className="font-normal tabular-nums text-slate-600">{shown.filter((d) => d.group === g).length}</span>
              <span className="flex-1" />
              {onOnly && group === 'All' && (
                <button
                  type="button"
                  onClick={() => onOnly(g)}
                  title={`Only ${g}`}
                  className="normal-case tracking-normal font-normal text-[11px] text-indigo-300 hover:text-indigo-200 cursor-default"
                >
                  Only these
                </button>
              )}
            </span>
            {g === MINE && !bare && <p className="text-[11px] text-slate-500 -mt-1">Kept in Motion, or by an AI app. Its words and colours change in the Inspector.</p>}
            {g === BEHIND && !bare && <p className="text-[11px] text-slate-500 -mt-1">Goes on T2: the speaker is cut out of each frame and laid over the text.</p>}
            <div className="grid grid-cols-[repeat(auto-fill,minmax(128px,1fr))] gap-2.5">
              {shown
                .filter((d) => d.group === g)
                .map((d) => (
                  <TitleTile key={`${d.id} ${d.of ?? ''}`} entry={d} onAdd={() => add(d)} onPreview={onPreview && ((on) => onPreview(on ? { make: d.make, label: d.label } : null))} />
                ))}
            </div>
          </section>
        ))
      )}
      {!bare && <p className="text-[11px] text-slate-500 pb-2">Point at a title to see it move. A click adds it at the playhead; change its words, colours and motion on the Text page.</p>}
    </div>
  );
};
