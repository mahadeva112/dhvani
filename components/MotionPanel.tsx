import React, { useEffect, useMemo, useState } from 'react';
import { Ban, Gauge, ListOrdered, Search, Shuffle, Trash2, X } from 'lucide-react';
import { FAMILIES, PRESETS, presetById, type Family } from '../services/motion/play';
import type { Mood } from '../services/motion/smart';
import { EMPTY_PATTERN } from '../services/motion/pattern';
import { captionBuild, OWN_MOTION, withCaptionBuild, type CaptionStyle } from '../services/captionStyle';
import { drawTextItem, newTextItem, textMotion, type TextItem } from '../services/textOverlay';
import { TextMotionCanvas } from './TextMotionCanvas';
import { startCardDrag } from './LibraryMarks';
import { AddsTo, LibraryTile, TileGrid, TileHead, TileIcon, useLibraryView } from './LibraryTile';
import { InspectorCard as Card, InspectorRow as Row } from './InspectorCard';
import { LookChoice, LookSlider } from './TextLookSections';
import { Select } from './Select';
import { AnimBuilderCard } from './AnimBuilderCard';
import { BUILD_PARTS } from '../services/motion/build';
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
const sampleOf = (id: string, tune?: MotionTune, small = false): TextItem => ({
  ...newTextItem(0, 10, `motion-${id}`),
  text: small ? 'Abc' : 'Motion',
  effect: 'plain',
  color: '#ffffff',
  size: small ? 46 : 26,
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

/**
 * The moment a still card shows, seconds: the one whose shape looks least like the plain word, bright enough
 * to read and all inside its picture, so no two cards look the same. Shapes are compared at one brightness:
 * a half-faded word is not a different shape. An animation that only fades shows itself partly faded.
 * Found once for each, the first time it shows.
 */
const tellingAt = new Map<string, number>();
const TRY_AT = [0.05, 0.1, 0.16, 0.24, 0.34, 0.48, 0.7, 1.1, 1.5, 1.95, 2.03, 2.1];
const [PROBE_W, PROBE_H] = [64, 36];
let probe: CanvasRenderingContext2D | null = null;
const tellingMoment = (id: string): number => tellingMomentOf(id, () => sampleOf(id, undefined, true));
/** The same for any animated text: `plainAt`, a moment (seconds) it is all in and still; left out, as a text shown still. */
export const tellingMomentOf = (id: string, sample: () => TextItem, plainAt?: number): number => {
  const known = tellingAt.get(id);
  if (known !== undefined) return known;
  if (!probe) {
    const canvas = document.createElement('canvas');
    canvas.width = PROBE_W;
    canvas.height = PROBE_H;
    probe = canvas.getContext('2d', { willReadFrequently: true });
  }
  const ctx = probe;
  let best = 0.24;
  if (ctx) {
    const item = sample();
    const ink = (motion: Parameters<typeof drawTextItem>[4]) => {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, PROBE_W, PROBE_H);
      drawTextItem(ctx, item, PROBE_W, PROBE_H, motion);
      const data = ctx.getImageData(0, 0, PROBE_W, PROBE_H).data;
      const px = Uint8Array.from({ length: PROBE_W * PROBE_H }, (_, i) => data[i * 4]);
      let sum = 0;
      let peak = 0;
      let cut = false;
      px.forEach((v, i) => {
        sum += v;
        if (v > peak) peak = v;
        const x = i % PROBE_W;
        const y = Math.floor(i / PROBE_W);
        if (v > 60 && (x === 0 || y === 0 || x === PROBE_W - 1 || y === PROBE_H - 1)) cut = true;
      });
      return { px, sum, peak, cut };
    };
    const plain = ink(plainAt === undefined ? { inShare: 1, outShare: 0, loopPhase: 0 } : textMotion(item, plainAt));
    let most = -1;
    for (const t of TRY_AT) {
      const now = ink(textMotion(item, t));
      if (now.cut || now.peak < plain.peak * 0.55 || now.sum < plain.sum * 0.3) continue;
      const lift = plain.peak / now.peak;
      let shape = 0;
      for (let i = 0; i < now.px.length; i++) shape += Math.abs(now.px[i] * lift - plain.px[i]);
      // How faded it is counts a little: it is all a plain fade has to show
      const score = shape / plain.sum + 0.15 * (1 - now.peak / plain.peak);
      // The way out only where it plainly tells more than coming in (Fall Off, Blast Out)
      if (score > most * (t > 1.9 && best <= 1.9 ? 1.25 : 1.05)) {
        most = score;
        best = t;
      }
    }
  }
  tellingAt.set(id, best);
  return best;
};

const MotionCard: React.FC<{ id: string; name: string; desc: string; on: boolean; turn: number; onPick: (turns: boolean) => void; tune?: MotionTune; onDrop?: () => void; onPreview?: (id: string | null) => void }> = ({
  id,
  name,
  desc,
  on,
  turn,
  onPick,
  tune,
  onDrop,
  onPreview,
}) => {
  const [hover, setHover] = useState(false);
  const small = useLibraryView() === 'list';
  const sample = useMemo(() => (id ? sampleOf(id, tune, small) : null), [id, tune, small]);
  return (
    <LibraryTile
      label={name}
      on={on}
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
      thumb={sample ? <TextMotionCanvas key={small ? 'row' : 'card'} item={sample} playing={hover} restAt={tellingMoment} className="block w-full h-full" /> : <TileIcon icon={Ban} />}
      extra={
        turn > 0 || onDrop ? (
          <span className="flex items-center gap-1">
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
                className="w-5 h-5 rounded bg-black/60 text-slate-300 hover:text-white grid place-items-center opacity-0 group-hover:opacity-100"
              >
                <Trash2 className="w-3 h-3" />
              </span>
            )}
            {turn > 0 && <span className="min-w-[16px] h-4 px-1 rounded-full bg-indigo-500 text-[10px] font-semibold text-white grid place-items-center">{turn}</span>}
          </span>
        ) : undefined
      }
    />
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
  text: { label: string; presets: string[] } | null;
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
  /** Every kind showing: each kind's head says "Only these", which shows that kind alone (Mock D). */
  onOnly?: (kind: Family | 'Recent' | 'Mine') => void;
  /** Pointing at a card plays it on the picked text or caption in the Viewer; null when the pointer leaves. */
  onPreview?: (id: string | null) => void;
}> = ({ style, onStyleChange, target, captionCount, caption, text, onApply, onApplyTune, kind, query: queryFromLibrary, only, onOnly, onPreview }) => {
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
  // More than one can be on at once: a way in, a movement and a way out.
  const current = target === 'all' ? (style.motion === OWN_MOTION ? BUILD_PARTS.map((p) => style.motionBuild?.[p]?.preset ?? OWN_MOTION) : [style.motion]) : target === 'caption' ? [caption?.motion ?? ''] : (text?.presets ?? []);
  const bareNow = current.every((id) => id === '');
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
      <AddsTo
        target={target === 'text' && text ? `“${text.label.replace(/\n/g, ' / ')}”` : target === 'caption' && caption ? caption.label : captionCount ? `all ${captionCount} captions` : null}
        none="Pick a text first: it goes on that"
        hint={target === 'all' ? 'Pick a text on the timeline, or one caption, to give it an animation of its own' : undefined}
      />
      <div className={bare ? '' : 'flex-1 min-h-0 overflow-y-auto custom-scrollbar pr-0.5'}>
        {kind === 'all' && !only ? (
          // Every kind in one scroll, each under a head that stays at the top (the Library's list of kinds jumps here)
          <div className="flex flex-col gap-2">
            {!q && (
              <TileGrid>
                <MotionCard id="" name="None" desc="" on={bareNow} turn={0} onPick={() => pick('', false)} />
              </TileGrid>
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
                  <TileHead label={k} count={n} onOnly={onOnly ? () => onOnly(k) : undefined} />
                  <TileGrid>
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
                          <MotionCard key={`${k}-${p.id}`} id={p.id} name={p.name} desc={p.desc} on={current.includes(p.id)} turn={turns.indexOf(p.id) + 1} onPick={(t) => pick(p.id, t)} onPreview={onPreview} />
                        ))}
                  </TileGrid>
                </section>
              ))}
          </div>
        ) : family === 'mine' && !only ? (
          mine.filter((m) => !q || m.name.toLowerCase().includes(q)).length === 0 ? (
            <p className="text-[12px] text-slate-500 px-1 py-4">Animations you keep with Save as Mine show here, with their length, letter gap, order and curves, in every project.</p>
          ) : (
            <TileGrid>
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
            </TileGrid>
          )
        ) : list.length === 0 ? (
          <p className="text-[12px] text-slate-500 px-1 py-4">{family === 'recent' && !q ? 'Animations you use show here.' : 'No animation by that name.'}</p>
        ) : (
          <TileGrid>
            {!q && !only && family === 'all' && <MotionCard id="" name="None" desc="" on={bareNow} turn={0} onPick={() => pick('', false)} />}
            {list.map((p) => (
              <MotionCard key={p.id} id={p.id} name={p.name} desc={p.desc} on={current.includes(p.id)} turn={turns.indexOf(p.id) + 1} onPick={(t) => pick(p.id, t)} onPreview={onPreview} />
            ))}
          </TileGrid>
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
  const build = useMemo(() => captionBuild(style), [style]);
  /** The captions' letters, for the builder's small picture. */
  const sample = useMemo<TextItem>(
    () => ({ ...newTextItem(0, 10, 'caption-sample'), text: 'Your captions', effect: 'plain', color: style.color, font: style.font, bold: style.weight !== 'regular', end: 3.2, animIn: 'none', animOut: 'none', loop: 'none' }),
    [style.color, style.font, style.weight]
  );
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
      {target === 'all' && (
        <AnimBuilderCard
          build={build}
          sample={sample}
          open={style.motion === OWN_MOTION}
          onChange={(part, anim) => {
            const next = { ...build, [part]: anim ?? undefined };
            if (!anim) delete next[part];
            onStyleChange({ ...withCaptionBuild(style, next), smart: { ...style.smart, on: false }, pattern: { ...style.pattern, ids: [] } });
          }}
        />
      )}
      {target === 'all' && handPicked > 0 && (
        <Row label={`${handPicked} caption${handPicked === 1 ? ' has' : 's have'} its own`}>
          <button type="button" onClick={onClearHand} title="Every caption follows the one for all again" className="h-7 px-2.5 rounded-lg border border-[#2a2c32] bg-[#16171b] text-[11.5px] text-slate-200 hover:border-slate-500 cursor-default">
            Clear
          </button>
        </Row>
      )}
      <Card icon={Gauge} title="Smart Auto" value={style.smart.on ? `On · all ${captionCount}` : 'Off'} foldable={false}>
        <LookChoice<Mood> label="Mood" value={style.smart.mood} options={MOODS} onChange={(mood) => set({ smart: { ...style.smart, mood } })} />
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
            <LookSlider label="In a row" value={style.pattern.every} min={1} max={5} step={1} onChange={(every) => set({ pattern: { ...style.pattern, every: Math.round(every) } })} />
            <LookChoice<'seq' | 'random'>
              label="Order"
              value={style.pattern.order}
              options={[
                ['seq', 'In order'],
                ['random', 'Random'],
              ]}
              onChange={(order) => set({ pattern: { ...style.pattern, order, seed: order === 'random' ? style.pattern.seed + 1 : style.pattern.seed } })}
            />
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
