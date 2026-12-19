import React, { useEffect, useMemo, useState } from 'react';
import { Ban, Gauge, ListOrdered, Search, Shuffle, Trash2, X } from 'lucide-react';
import { FAMILIES, PRESETS, presetById, type Family } from '../services/motion/play';
import type { Mood } from '../services/motion/smart';
import { EMPTY_PATTERN } from '../services/motion/pattern';
import type { CaptionStyle } from '../services/captionStyle';
import { newTextItem, type TextItem } from '../services/textOverlay';
import { TextMotionCanvas } from './TextMotionCanvas';
import { FavouriteStar, startCardDrag, type LibraryMarks } from './LibraryMarks';
import { InspectorCard as Card, InspectorRange as Range, InspectorRow as Row, Segmented } from './InspectorCard';
import { Select } from './Select';
import { dropMine, MotionTuneCards, readMine, type MineMotion, type MotionTune } from './MotionTuneCards';

/*
 * Video edit's Motion page: MotionCaption's animations (services/motion) as
 * cards that play themselves, put on every caption, on one caption or on a
 * text; and, in the inspector beside the picture, how they come out, how fast
 * they run, Smart Auto and Take turns.
 */

/** What a click on a card changes. */
export type MotionTarget = 'all' | 'caption' | 'text';

const RECENT_KEY = 'dhvani.motion.recent';
const readRecent = (): string[] => {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((id): id is string => typeof id === 'string' && Boolean(presetById(id))).slice(0, 12) : [];
  } catch {
    return [];
  }
};
const keepRecent = (id: string) => {
  const next = [id, ...readRecent().filter((x) => x !== id)].slice(0, 12);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // Kept for this window only.
  }
  // The Library's list of kinds counts Recent again.
  window.dispatchEvent(new Event('dhvani-motion-recent'));
  return next;
};

/** A plain white word doing one animation, over and over while pointed at. */
const sampleOf = (id: string, tune?: MotionTune): TextItem => ({
  ...newTextItem(0, 10, `motion-${id}`),
  text: 'Motion',
  effect: 'plain',
  color: '#ffffff',
  size: 26,
  x: 0.5,
  y: 0.56,
  start: 0,
  end: 2.2,
  animIn: 'none',
  animOut: 'none',
  loop: 'none',
  preset: id,
  ...(tune && Object.keys(tune).length ? { tune } : {}),
});

const MotionCard: React.FC<{ id: string; name: string; desc: string; on: boolean; turn: number; onPick: (turns: boolean) => void; marks?: LibraryMarks; tune?: MotionTune; onDrop?: () => void; onPreview?: (id: string | null) => void }> = ({
  id,
  name,
  desc,
  on,
  turn,
  onPick,
  marks,
  tune,
  onDrop,
  onPreview,
}) => {
  const [hover, setHover] = useState(false);
  const sample = useMemo(() => (id ? sampleOf(id, tune) : null), [id, tune]);
  return (
    <button
      type="button"
      aria-pressed={on}
      data-lib-card={id && !onDrop ? `motion:${id}` : undefined}
      draggable={Boolean(id && !onDrop)}
      onDragStart={(e) => startCardDrag(e, `motion:${id}`)}
      onClick={(e) => onPick(e.ctrlKey || e.metaKey)}
      onPointerEnter={() => {
        setHover(true);
        if (id) onPreview?.(id);
      }}
      onPointerLeave={() => {
        setHover(false);
        if (id) onPreview?.(null);
      }}
      title={id ? `${name}: ${desc}\nCtrl + click: add to Take turns` : 'No animation: the caption just shows'}
      className="group text-left cursor-default min-w-0"
    >
      <span className={`relative block rounded-lg border overflow-hidden ${on ? 'border-white' : turn ? 'border-sky-400/70' : 'border-edge group-hover:border-slate-500'}`}>
        {sample ? (
          <TextMotionCanvas item={sample} playing={hover || on} className="block w-full aspect-video" />
        ) : (
          <span className="flex items-center justify-center aspect-video bg-[radial-gradient(120%_90%_at_50%_0%,#2a2c33,#121316)] text-slate-500">
            <Ban className="w-5 h-5" />
          </span>
        )}
        {!onDrop && <FavouriteStar marks={marks} kind="motion" id={id} label={name} className="left-1 top-1" />}
        {onDrop && (
          <span
            role="button"
            tabIndex={-1}
            onClick={(e) => {
              e.stopPropagation();
              onDrop();
            }}
            title="Take it out of Mine"
            aria-label={`Take ${name} out of Mine`}
            className="absolute left-1 top-1 w-5 h-5 rounded bg-black/60 text-slate-300 hover:text-white grid place-items-center opacity-0 group-hover:opacity-100"
          >
            <Trash2 className="w-3 h-3" />
          </span>
        )}
        {turn > 0 && <span className="absolute top-1 right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-sky-500 text-[10.5px] font-semibold text-white flex items-center justify-center">{turn}</span>}
      </span>
      <span className={`block mt-1 px-0.5 text-[11px] truncate ${on ? 'text-white' : 'text-slate-400 group-hover:text-slate-100'}`}>{name}</span>
    </button>
  );
};

const motionMatches = (p: { name: string; desc: string; family: string }, q: string) => !q || p.name.toLowerCase().includes(q) || p.desc.toLowerCase().includes(q) || p.family.toLowerCase().includes(q);
/** The animations a search finds (the Effects Library's one search). */
export const findMotions = (query: string) => PRESETS.filter((p) => motionMatches(p, query.trim().toLowerCase())).map((p) => p.id);
/** The Effects Library tree's kinds of animation, under Text effects. */
export const MOTION_KINDS: (Family | 'Recent' | 'Mine')[] = ['Mine', 'Recent', ...FAMILIES];
/** How many each kind has now, in MOTION_KINDS' order (the Library's list of kinds): Mine and Recent as kept on this computer. */
export const motionKindCounts = (query = '') => {
  const q = query.trim().toLowerCase();
  return [
    { id: 'Mine', count: readMine().filter((m) => !q || m.name.toLowerCase().includes(q)).length },
    { id: 'Recent', count: readRecent().filter((id) => motionMatches(presetById(id)!, q)).length },
    ...FAMILIES.map((f) => ({ id: f as string, count: PRESETS.filter((p) => p.family === f && motionMatches(p, q)).length })),
  ];
};

/** The library: find, families, where a click puts it, and the cards. */
export const MotionLibrary: React.FC<{
  style: CaptionStyle;
  onStyleChange: (style: CaptionStyle) => void;
  /** Where a click puts it: what is picked (a text, a caption), else every caption. */
  target: MotionTarget;
  captionCount: number;
  /** The caption "This one" changes, and its own animation ('' for none). */
  caption: { label: string; motion: string } | null;
  /** The text picked, for "Text". */
  text: { label: string; preset: string } | null;
  /** Puts an animation ('' for none) where `target` says. */
  onApply: (id: string) => void;
  /** A Mine card: its settings go with it. */
  onApplyTune?: (tune: MotionTune) => void;
  /** The kind picked in the Effects Library's tree: the kind dropdown goes then. */
  kind?: Family | 'all' | 'recent' | 'mine';
  /** The Effects Library's one search: this page's own Find goes then. */
  query?: string;
  /** Only these animations, in this order (Favourites, Recently used); the cards don't scroll on their own. */
  only?: string[];
  marks?: LibraryMarks;
  /** Every kind showing: each kind's head says "Only these", which shows that kind alone (Mock D). */
  onOnly?: (kind: Family | 'Recent' | 'Mine') => void;
  /** Pointing at a card plays it on the picked text or caption in the Viewer; null when the pointer leaves. */
  onPreview?: (id: string | null) => void;
}> = ({ style, onStyleChange, target, captionCount, caption, text, onApply, onApplyTune, kind, query: queryFromLibrary, only, marks, onOnly, onPreview }) => {
  const [ownQuery, setQuery] = useState('');
  const [ownFamily, setFamily] = useState<Family | 'all' | 'recent' | 'mine'>('all');
  const [mine, setMine] = useState<MineMotion[]>(readMine);
  useEffect(() => {
    const again = () => setMine(readMine());
    window.addEventListener('dhvani-motion-mine', again);
    return () => window.removeEventListener('dhvani-motion-mine', again);
  }, []);
  const query = queryFromLibrary ?? ownQuery;
  const family = kind ?? ownFamily;
  const bare = only !== undefined || queryFromLibrary !== undefined;
  const [recent, setRecent] = useState<string[]>(readRecent);
  const counts = useMemo(() => new Map(FAMILIES.map((f) => [f, PRESETS.filter((p) => p.family === f).length])), []);
  const q = query.trim().toLowerCase();
  const pool = only ?? (family === 'recent' ? recent : family === 'mine' ? [] : null);
  const list = (pool ? pool.map((id) => presetById(id)!).filter(Boolean) : PRESETS.filter((p) => family === 'all' || p.family === family)).filter((p) => motionMatches(p, q));
  const current = target === 'all' ? style.motion : target === 'caption' ? (caption?.motion ?? '') : (text?.preset ?? '');
  const turns = style.pattern.ids;
  const pick = (id: string, toTurns: boolean) => {
    if (toTurns && id) {
      // Ctrl + click gathers cards that take turns over the captions.
      const has = turns.includes(id);
      const ids = has ? turns.filter((x) => x !== id) : [...turns, id].slice(-5);
      onStyleChange({ ...style, pattern: { ...style.pattern, ids }, smart: { ...style.smart, on: false } });
      return;
    }
    if (id) setRecent(keepRecent(id));
    marks?.used('motion', id);
    onApply(id);
  };
  // The families sit in one dropdown beside Find, so the cards start two rows down.
  const familyOptions = [
    { value: 'all', label: 'All', hint: String(PRESETS.length) },
    { value: 'mine', label: 'Mine', hint: String(mine.length) },
    { value: 'recent', label: 'Recent', hint: String(recent.length) },
    ...FAMILIES.map((f) => ({ value: f, label: f, hint: String(counts.get(f) ?? 0) })),
  ];
  return (
    <div className={`${bare ? '' : 'flex-1 min-h-0'} flex flex-col gap-2`}>
      {!bare && kind === undefined && (
      <div className="shrink-0 flex items-center gap-1.5">
        <label className="relative flex-1 min-w-0">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Find among ${PRESETS.length}`}
            aria-label="Find an animation"
            className="w-full h-7 pl-8 pr-2 rounded-lg border border-[#2a2c32] bg-[#16171b] text-[12px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-violet-400/70"
          />
        </label>
        <Select
          value={family}
          onChange={(v) => setFamily(v as typeof family)}
          options={familyOptions}
          ariaLabel="Kind of animation"
          title="Kind of animation"
          size="sm"
          searchable={false}
          className="w-[128px] shrink-0"
        />
      </div>
      )}
      {!bare && kind !== undefined && (
        <label className="relative shrink-0">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500" />
          <input
            type="search"
            value={ownQuery}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Find among ${family === 'all' ? PRESETS.length : family === 'recent' ? recent.length : family === 'mine' ? mine.length : (counts.get(family) ?? 0)}`}
            aria-label="Find an animation"
            className="w-full h-7 pl-8 pr-2 rounded-lg border border-[#2a2c32] bg-[#16171b] text-[12px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-violet-400/70"
          />
        </label>
      )}
      {/* Where a click puts it follows what is picked (2026-12-19, docs/library-inspector-fix-mock.html): a text, a caption, else every caption */}
      <div className="shrink-0 h-6 flex items-center gap-1.5 min-w-0 text-[11px] text-slate-400 border-b border-edge pb-1.5">
        <span className="shrink-0">Adds to</span>
        <span className="min-w-0 truncate font-semibold text-slate-100">
          {target === 'text' && text ? `“${text.label.replace(/\n/g, ' / ')}”` : target === 'caption' && caption ? caption.label : captionCount ? `all ${captionCount} captions` : 'nothing yet'}
        </span>
        <span className="flex-1" />
        {target === 'all' && (
          <span className="shrink-0 truncate text-[10px] text-slate-500" title="Pick a text on the timeline, or one caption, to give it an animation of its own">
            {captionCount ? 'pick a text or caption for one' : 'pick a text first'}
          </span>
        )}
      </div>
      <div className={bare ? '' : 'flex-1 min-h-0 overflow-y-auto custom-scrollbar pr-0.5'}>
        {kind === 'all' && !only ? (
          // Every kind in one scroll, each under a head that stays at the top (the Library's list of kinds jumps here)
          <div className="flex flex-col gap-2">
            {!q && (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-x-2 gap-y-1.5">
                <MotionCard id="" name="None" desc="" on={current === ''} turn={0} onPick={() => pick('', false)} />
              </div>
            )}
            {(
              [
                ['Mine', mine.filter((m) => !q || m.name.toLowerCase().includes(q)).length],
                ['Recent', recent.filter((id) => motionMatches(presetById(id)!, q)).length],
                ...FAMILIES.map((f) => [f, q ? PRESETS.filter((p) => p.family === f && motionMatches(p, q)).length : (counts.get(f) ?? 0)] as const),
              ] as [Family | 'Recent' | 'Mine', number][]
            )
              .filter(([, n]) => n > 0)
              .map(([k, n]) => (
                <section key={k} aria-label={k} data-lib-sub={k} className="flex flex-col gap-1.5">
                  <span className="sticky -top-3 z-[2] -mx-3 px-3 h-7 flex items-center gap-2 bg-slate-900 text-[10px] uppercase tracking-[0.06em] text-slate-500 font-semibold">
                    {k}
                    <span className="font-normal tabular-nums text-slate-600">{n}</span>
                    <span className="flex-1" />
                    {onOnly && (
                      <button type="button" onClick={() => onOnly(k)} title={`Only ${k}`} className="normal-case tracking-normal font-normal text-[11px] text-indigo-300 hover:text-indigo-200 cursor-default">
                        Only these
                      </button>
                    )}
                  </span>
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-x-2 gap-y-1.5">
                    {k === 'Mine'
                      ? mine.filter((m) => !q || m.name.toLowerCase().includes(q)).map((m) => (
                          <MotionCard
                            key={m.name}
                            id={m.id}
                            name={m.name}
                            desc={presetById(m.id)?.name ?? ''}
                            on={false}
                            turn={0}
                            tune={m.tune}
                            onPick={() => {
                              onApply(m.id);
                              onApplyTune?.(m.tune);
                            }}
                            onDrop={() => dropMine(m.name)}
                          />
                        ))
                      : (k === 'Recent' ? recent.map((id) => presetById(id)!).filter(Boolean) : PRESETS.filter((p) => p.family === k)).filter((p) => motionMatches(p, q)).map((p) => (
                          <MotionCard key={`${k}-${p.id}`} id={p.id} name={p.name} desc={p.desc} on={current === p.id} turn={turns.indexOf(p.id) + 1} onPick={(t) => pick(p.id, t)} marks={marks} onPreview={onPreview} />
                        ))}
                  </div>
                </section>
              ))}
          </div>
        ) : family === 'mine' && !only ? (
          mine.filter((m) => !q || m.name.toLowerCase().includes(q)).length === 0 ? (
            <p className="text-[12px] text-slate-500 px-1 py-4">Animations you keep with Save as Mine show here, with their length, letter gap, order and curves, in every project.</p>
          ) : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-x-2 gap-y-1.5">
              {mine
                .filter((m) => !q || m.name.toLowerCase().includes(q))
                .map((m) => (
                  <MotionCard
                    key={m.name}
                    id={m.id}
                    name={m.name}
                    desc={presetById(m.id)?.name ?? ''}
                    on={false}
                    turn={0}
                    tune={m.tune}
                    onPick={() => {
                      onApply(m.id);
                      onApplyTune?.(m.tune);
                    }}
                    onDrop={() => dropMine(m.name)}
                  />
                ))}
            </div>
          )
        ) : list.length === 0 ? (
          <p className="text-[12px] text-slate-500 px-1 py-4">{family === 'recent' && !q ? 'Animations you use show here.' : 'No animation by that name.'}</p>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-x-2 gap-y-1.5">
            {!q && !only && family === 'all' && <MotionCard id="" name="None" desc="" on={current === ''} turn={0} onPick={() => pick('', false)} />}
            {list.map((p) => (
              <MotionCard key={p.id} id={p.id} name={p.name} desc={p.desc} on={current === p.id} turn={turns.indexOf(p.id) + 1} onPick={(t) => pick(p.id, t)} marks={marks} onPreview={onPreview} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

const MOODS: [Mood, string][] = [
  ['calm', 'Calm'],
  ['cinematic', 'Cinematic'],
  ['energetic', 'Energetic'],
];

/** The inspector beside the picture while the Motion page is open. */
export const MotionInspector: React.FC<{
  style: CaptionStyle;
  onStyleChange: (style: CaptionStyle) => void;
  target: MotionTarget;
  captionCount: number;
  /** What the target has now ('' for none) and what it is called. */
  current: string;
  where: string;
  onApply: (id: string) => void;
  /** Captions given their own animation by hand. */
  handPicked: number;
  onClearHand: () => void;
  /** The animation's length, letter gap, order, way out and curves (the captions' or the picked text's). */
  tune: MotionTune;
  onTune: (tune: MotionTune) => void;
  /** Every caption gets this animation. */
  onApplyAll: (id: string) => void;
}> = ({ style, onStyleChange, target, captionCount, onApply, handPicked, onClearHand, current, tune, onTune, onApplyAll }) => {
  const set = (patch: Partial<CaptionStyle>) => onStyleChange({ ...style, ...patch });
  const turns = style.pattern.ids;
  return (
    <>
      <MotionTuneCards
        id={current}
        where={target === 'text' ? 'the picked text' : `all ${captionCount} captions`}
        tune={tune}
        onTune={onTune}
        onApply={onApply}
        onApplyAll={target === 'caption' && current ? () => onApplyAll(current) : undefined}
      />
      {target === 'all' && handPicked > 0 && (
        <Row label={`${handPicked} caption${handPicked === 1 ? ' has' : 's have'} its own`}>
          <button type="button" onClick={onClearHand} title="Every caption follows the one for all again" className="h-7 px-2.5 rounded-lg border border-[#2a2c32] bg-[#16171b] text-[11.5px] text-slate-200 hover:border-slate-500 cursor-default">
            Clear
          </button>
        </Row>
      )}
      <Card icon={Gauge} title="Smart Auto" value={style.smart.on ? `On · all ${captionCount}` : 'Off'} foldable={false}>
        <Segmented label="Mood" value={style.smart.mood} options={MOODS} onChange={(mood) => set({ smart: { ...style.smart, mood } })} />
        <p className="text-[11px] text-slate-500 leading-snug">Every caption gets one that suits it: the first line hooks, short lines hit hard, numbers pop, long lines come in gently. Never the same twice in a row. Hand picks stay.</p>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={captionCount === 0}
            onClick={() => set({ smart: { ...style.smart, on: true }, pattern: { ...style.pattern, ids: [] } })}
            className={`h-7 px-3 rounded-lg text-[11.5px] font-medium cursor-default disabled:opacity-40 ${style.smart.on ? 'border border-violet-400/60 bg-violet-500/15 text-violet-100' : 'bg-violet-600 hover:bg-violet-500 text-white'}`}
          >
            {style.smart.on ? 'On' : `Turn on for all ${captionCount}`}
          </button>
          <button
            type="button"
            disabled={!style.smart.on}
            onClick={() => set({ smart: { ...style.smart, seed: style.smart.seed + 1 } })}
            title="Another draw of the same mood"
            className="h-7 px-2.5 rounded-lg border border-[#2a2c32] bg-[#16171b] text-[11.5px] text-slate-200 hover:border-slate-500 flex items-center gap-1.5 cursor-default disabled:opacity-40"
          >
            <Shuffle className="w-3.5 h-3.5" /> Shuffle
          </button>
          <button
            type="button"
            disabled={!style.smart.on}
            onClick={() => set({ smart: { ...style.smart, on: false } })}
            className="h-7 px-2.5 rounded-lg border border-[#2a2c32] bg-[#16171b] text-[11.5px] text-slate-200 hover:border-slate-500 cursor-default disabled:opacity-40"
          >
            Turn off
          </button>
        </div>
      </Card>
      <Card icon={ListOrdered} title="Take turns" value={turns.length ? `${turns.length} animations` : 'Off'} foldable={false}>
        {turns.length === 0 ? (
          <p className="text-[11px] text-slate-500 leading-snug">Ctrl + click 2 to 5 cards: they take turns over the captions.</p>
        ) : (
          <>
            <div className="flex flex-wrap gap-1.5">
              {turns.map((id, n) => (
                <span key={id} className="h-7 pl-2 pr-1 rounded-full border border-sky-400/50 bg-sky-500/10 text-[11.5px] text-sky-100 flex items-center gap-1">
                  <span className="text-sky-300 tabular-nums">{n + 1}</span>
                  {presetById(id)?.name ?? id}
                  <button
                    type="button"
                    onClick={() => set({ pattern: { ...style.pattern, ids: turns.filter((x) => x !== id) } })}
                    title="Take it out"
                    aria-label={`Take ${presetById(id)?.name ?? id} out`}
                    className="w-5 h-5 rounded-full hover:bg-sky-500/20 flex items-center justify-center cursor-default"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
            <Range label="Captions in a row" value={style.pattern.every} min={1} max={5} step={1} shown={String(style.pattern.every)} onChange={(every) => set({ pattern: { ...style.pattern, every } })} />
            <Row label="Order">
              <Segmented
                label="Order"
                value={style.pattern.order}
                options={[
                  ['seq', 'In order'],
                  ['random', 'Random'],
                ]}
                onChange={(order) => set({ pattern: { ...style.pattern, order, seed: order === 'random' ? style.pattern.seed + 1 : style.pattern.seed } })}
              />
            </Row>
            <div className="flex">
              <button type="button" onClick={() => set({ pattern: EMPTY_PATTERN })} className="h-7 px-2.5 rounded-lg border border-[#2a2c32] bg-[#16171b] text-[11.5px] text-slate-200 hover:border-slate-500 cursor-default">
                Stop taking turns
              </button>
            </div>
            {style.smart.on && <p className="text-[11px] text-amber-300/90 leading-snug">Smart Auto is on and picks first: turn it off for these to take turns.</p>}
          </>
        )}
      </Card>
    </>
  );
};
