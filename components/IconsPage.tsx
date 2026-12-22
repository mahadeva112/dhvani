import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Shapes, Upload } from 'lucide-react';
import { startCardDrag } from './LibraryMarks';
import { Segmented } from './InspectorCard';
import { Select } from './Select';
import { ToolWindow } from './ToolWindow';
import { iconFromSvg, type TextIcon } from '../services/iconItem';
import { findIcons, iconKinds, iconsNow, libraryIcon, loadIcons, OFTEN, type IconLook, type LibraryIcon } from '../services/iconLibrary';

/*
 * The Library's Icons: thousands of line and filled icons (services/iconLibrary.ts),
 * found by typing (also in Bangla or Hindi). A click puts one on the picture at
 * the playhead, or beside the picked text; a card can be dragged onto the
 * timeline; an SVG file of your own goes the same way.
 */

const RECENT_KEY = 'dhvani.icons.recent';
const LOOK_KEY = 'dhvani.icons.look';
const readRecent = (): string[] => {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((v): v is string => typeof v === 'string').slice(0, 16) : [];
  } catch {
    return [];
  }
};
const keep = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Kept for this window only.
  }
};
export const readIconLook = (): IconLook => {
  try {
    return localStorage.getItem(LOOK_KEY) === 'filled' ? 'filled' : 'line';
  } catch {
    return 'line';
  }
};

/** The icons once they are read, and whether reading them failed. */
export const useIcons = (wanted = true) => {
  const [icons, setIcons] = useState<LibraryIcon[] | null>(iconsNow);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (icons || !wanted || failed) return;
    let live = true;
    loadIcons().then(
      (all) => live && setIcons(all),
      () => live && setFailed(true)
    );
    return () => {
      live = false;
    };
  }, [icons, wanted, failed]);
  return { icons, failed, retry: () => setFailed(false) };
};

/** An icon drawn small, in the colour of the text round it. */
export const IconMark: React.FC<{ icon: Pick<TextIcon, 'line' | 'solid' | 'vw' | 'vh' | 'stroke'>; className?: string }> = ({ icon, className }) => (
  <svg viewBox={`${-icon.vw * 0.04} ${-icon.vh * 0.04} ${icon.vw * 1.08} ${icon.vh * 1.08}`} fill="none" className={className} aria-hidden="true">
    {icon.line && <path d={icon.line} stroke="currentColor" strokeWidth={(icon.stroke / 24) * icon.vh} strokeLinecap="round" strokeLinejoin="round" />}
    {icon.solid && <path d={icon.solid} fill="currentColor" />}
  </svg>
);

const Tile: React.FC<{ icon: LibraryIcon; look: IconLook; on?: boolean; drag: boolean; onPick: (icon: TextIcon) => void; onPreview?: (icon: TextIcon | null) => void }> = React.memo(({ icon, look, on = false, drag, onPick, onPreview }) => (
  <button
    type="button"
    aria-pressed={on}
    onClick={() => onPick(libraryIcon(icon, look))}
    onPointerEnter={onPreview && (() => onPreview(libraryIcon(icon, look)))}
    onPointerLeave={onPreview && (() => onPreview(null))}
    title={icon.name}
    aria-label={icon.name}
    {...(drag ? { 'data-lib-card': `icon:${icon.id}:${look}`, draggable: true, onDragStart: (e: React.DragEvent) => startCardDrag(e, `icon:${icon.id}:${look}`) } : {})}
    className={`min-w-0 h-[54px] rounded-[3px] border flex flex-col items-center justify-center gap-1 cursor-default outline-none focus-visible:ring-1 focus-visible:ring-slate-400/70 ${
      on ? 'border-indigo-400 bg-indigo-500/20 text-white' : 'border-transparent text-slate-200 hover:bg-white/[0.07] hover:text-white'
    }`}
  >
    <IconMark icon={{ line: look === 'filled' ? undefined : icon.line, solid: look === 'filled' ? icon.filled : icon.solid || undefined, vw: 24, vh: 24, stroke: 2 }} className="w-6 h-6 shrink-0" />
    <span className="max-w-full px-0.5 truncate text-[10px] leading-[12px] text-slate-500">{icon.name}</span>
  </button>
));
Tile.displayName = 'IconTile';

/** How many show at first, and how many more each time the end comes near. */
const STEP = 240;

export const IconGrid: React.FC<{
  /** What was typed in the Library's one search; absent: the grid has its own Find. */
  query?: string;
  onPick: (icon: TextIcon) => void;
  onPreview?: (icon: TextIcon | null) => void;
  /** Cards can be dragged onto the timeline. */
  drag?: boolean;
  /** The one in use now. */
  current?: string;
  look?: IconLook;
  /** The first few a search finds, with no kinds and no recent ones (the Library's search over everything). */
  bare?: boolean;
}> = ({ query, onPick, onPreview, drag = false, current, look: startLook, bare = false }) => {
  const { icons, failed, retry } = useIcons();
  const [look, setLook] = useState<IconLook>(startLook ?? readIconLook);
  const [kind, setKind] = useState('');
  const [own, setOwn] = useState('');
  const [recent, setRecent] = useState(readRecent);
  const [shown, setShown] = useState(STEP);
  const [note, setNote] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const typed = (query ?? own).trim();
  const found = useMemo(() => (icons ? findIcons(icons, typed, look, bare ? '' : kind) : []), [icons, typed, look, kind, bare]);
  const kinds = useMemo(() => (icons ? iconKinds(icons, look) : []), [icons, look]);
  /** Before anything is typed or a kind picked: the ones used lately, then the ones most videos need. */
  const [lately, often] = useMemo(() => {
    if (!icons || typed || kind || bare) return [[], []];
    const byId = new Map(icons.map((i) => [i.id, i]));
    const list = (ids: string[]) => ids.map((id) => byId.get(id)).filter((i): i is LibraryIcon => Boolean(i && (look === 'line' || i.filled)));
    return [list(recent), list(OFTEN)];
  }, [icons, typed, kind, bare, recent, look]);
  useEffect(() => setShown(STEP), [typed, look, kind]);
  useEffect(() => {
    const el = end.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && setShown((n) => n + STEP), { rootMargin: '400px' });
    io.observe(el);
    return () => io.disconnect();
  }, [found, shown]);
  const pick = (icon: TextIcon) => {
    if (icon.id !== 'own') {
      const next = [icon.id, ...readRecent().filter((x) => x !== icon.id)].slice(0, 16);
      keep(RECENT_KEY, JSON.stringify(next));
      setRecent(next);
    }
    onPick(icon);
  };
  const pickRef = useRef(pick);
  pickRef.current = pick;
  const previewRef = useRef(onPreview);
  previewRef.current = onPreview;
  // One function for all the tiles, so typing does not draw each of them again.
  const stable = useMemo(() => ({ pick: (i: TextIcon) => pickRef.current(i), preview: (i: TextIcon | null) => previewRef.current?.(i) }), []);
  const tile = (icon: LibraryIcon, key: string) => <Tile key={key} icon={icon} look={look} on={current === icon.id} drag={drag} onPick={stable.pick} onPreview={onPreview ? stable.preview : undefined} />;
  const grid = 'grid grid-cols-[repeat(auto-fill,minmax(58px,1fr))] gap-0.5';
  if (failed)
    return (
      <p className="text-[12px] text-slate-400">
        The icons could not be read.{' '}
        <button type="button" onClick={retry} className="text-indigo-300 hover:text-indigo-200 cursor-default">
          Try again
        </button>
      </p>
    );
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-1.5">
        {query === undefined && (
          <input
            type="search"
            autoFocus
            value={own}
            onChange={(e) => setOwn(e.target.value)}
            onKeyDown={(e) => e.key !== 'Escape' && e.stopPropagation()}
            placeholder="Find an icon: phone, heart, ফুল…"
            aria-label="Find an icon"
            className="flex-1 min-w-[160px] h-7 rounded-[3px] border border-[#2a2c32] bg-[#0b0c0e] px-2 text-[12px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-400/70"
          />
        )}
        <Segmented<IconLook>
          label="How the icons look"
          value={look}
          options={[
            ['line', 'Lines'],
            ['filled', 'Filled'],
          ]}
          onChange={(v) => {
            setLook(v);
            keep(LOOK_KEY, v);
          }}
        />
        {!bare && (
          <button type="button" onClick={() => file.current?.click()} title="An icon of your own: an .svg file" className="h-7 px-2 shrink-0 rounded-[3px] border border-[#2a2c32] text-[11px] text-slate-300 hover:text-white hover:border-slate-500 flex items-center gap-1 cursor-default">
            <Upload className="w-3 h-3" /> SVG…
          </button>
        )}
        {!bare && (
          <Select
            size="sm"
            className="flex-1 min-w-[132px]"
            ariaLabel="Kind of icon"
            value={kind}
            onChange={setKind}
            options={[{ value: '', label: 'All kinds', hint: String(kinds.reduce((n, k) => n + k.count, 0) || '') }, ...kinds.map((k) => ({ value: k.id, label: k.id, hint: String(k.count) }))]}
          />
        )}
        <input
          ref={file}
          type="file"
          accept=".svg,image/svg+xml"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            const icon = iconFromSvg(await f.text(), f.name.replace(/\.svg$/i, '').replace(/[-_]+/g, ' '));
            setNote(icon ? '' : `${f.name} has no path to draw. Turn its shapes into paths (Object to Path) and try again.`);
            if (icon) pick(icon);
          }}
        />
      </div>
      {note && <p className="text-[11px] text-amber-300 leading-snug">{note}</p>}
      {!icons ? (
        <p className="text-[12px] text-slate-500">Reading the icons…</p>
      ) : (
        <>
          {(
            [
              ['Recent', lately],
              ['Often used', often],
            ] as const
          ).map(([label, list]) =>
            list.length ? (
              <React.Fragment key={label}>
                <span className="text-[11px] font-semibold text-slate-300">{label}</span>
                <div className={grid}>{list.map((i) => tile(i, `${label}-${i.id}`))}</div>
              </React.Fragment>
            ) : null
          )}
          {often.length > 0 && <span className="text-[11px] font-semibold text-slate-300">All</span>}
          {found.length === 0 ? (
            <p className="text-[12px] text-slate-500">{look === 'filled' ? 'No filled icon by that name. Lines has more.' : 'No icon by that name.'}</p>
          ) : (
            <div className={grid}>{found.slice(0, bare ? 40 : shown).map((i) => tile(i, i.id))}</div>
          )}
          {!bare && found.length > shown && <div ref={end} className="h-4" />}
        </>
      )}
    </div>
  );
};

/** The Titles section's Icons page. */
export const IconsPage: React.FC<{
  query: string;
  /** Among other kinds of finds: only the nearest few. */
  few?: boolean;
  /** The picked text an icon can go beside, by its words; null with none picked. */
  beside: string | null;
  onAdd: (icon: TextIcon, beside: boolean) => void;
  onPreview?: (icon: TextIcon | null) => void;
}> = ({ query, few = false, beside, onAdd, onPreview }) => {
  const [where, setWhere] = useState<'own' | 'beside'>('own');
  const next = Boolean(beside) && where === 'beside';
  return (
    <>
      {beside && (
        <div className="shrink-0 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
          <span>Goes</span>
          <Segmented<'own' | 'beside'>
            label="Where a click puts it"
            value={where}
            options={[
              ['own', 'On its own'],
              ['beside', `Beside “${beside.length > 14 ? `${beside.slice(0, 13)}…` : beside}”`],
            ]}
            onChange={setWhere}
          />
        </div>
      )}
      <IconGrid query={query} bare={few} drag onPick={(icon) => onAdd(icon, next)} onPreview={next ? undefined : onPreview} />
    </>
  );
};

/** The icons in a window of their own, to pick one for a text or to change one. */
export const IconPicker: React.FC<{ title: string; current?: string; look?: IconLook; onPick: (icon: TextIcon) => void; onClose: () => void }> = ({ title, current, look, onPick, onClose }) => {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [onClose]);
  return createPortal(
    <ToolWindow layerClassName="z-[95]" onClose={onClose} title={title} subtitle="Type what it is, in English, Bangla or Hindi" icon={Shapes} tone="indigo" widthClassName="max-w-[44rem]" heightClassName="h-[34rem]">
      <IconGrid
        current={current}
        look={look}
        onPick={(icon) => {
          onPick(icon);
          onClose();
        }}
      />
    </ToolWindow>,
    document.body
  );
};
