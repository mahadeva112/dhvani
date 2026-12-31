import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlignCenter, AlignLeft, AlignRight, AlignVerticalJustifyCenter, AlignVerticalJustifyEnd, AlignVerticalJustifyStart, Ban, CaseSensitive, Clock, Copy, Eye, Layers, LayoutTemplate, MapPin, Minus, Play, Plus, Trash2, Type, Waves, X } from 'lucide-react';
import { StableLabel } from './StableLabel';
import { InspectorCard, InspectorRange, InspectorRow, InspectorToggle, Segmented, Swatches } from './InspectorCard';
import { WordMotionCard } from './WordMotionCard';
import { Select } from './Select';
import type { TextTracker } from './AutoTools';
import { textScript } from '../services/fontScript';
import { MotionTuneCards } from './MotionTuneCards';
import { KeyedRange, type KeyControl } from './KeyedRange';
import { FontSelect } from './FontSelect';
import { CompControlsCard } from './CompControlsCard';
import { TitleLinesCard, TitleShapesCard } from './TitleSizeCards';
import { wordControls } from '../services/comp/controls';
import { autoControls } from '../services/comp/settings';
import { TextMotionCanvas } from './TextMotionCanvas';
import { TitlePartsCard } from './TitlePartsCard';
import { MyTextPresets } from './MyTextPresets';
import { MotionAmountRows } from './MotionAmountRows';
import { AnimBuilderCard } from './AnimBuilderCard';
import { IconCard } from './IconCard';
import { ICON_EFFECTS, type IconEffect } from '../services/iconItem';
import { buildUnitMs, type BuildAnim } from '../services/motion/build';
import { presetById } from '../services/motion/play';
import { LookRow, LookChoice, LookSlider, TextLookSections } from './TextLookSections';
import {
  TEXT_EFFECTS,
  TEXT_INS,
  TEXT_LOOPS,
  TEXT_OUTS,
  TEXT_TITLES,
  drawTextItem,
  textLayers,
  textWeight,
  newTextItem,
  newTitleItem,
  hasTextKey,
  normalizeTextKeys,
  setTextKey,
  textHasShapes,
  motionAmountKeys,
  textKeyAt,
  withBuild,
  withMotion,
  type TextKeyParam,
  type TextIn,
  type TextItem,
  type TextLoop,
  type TextMotionDef,
  type TextOut,
  textFrom,
} from '../services/textOverlay';
import type { Follow } from '../services/follow';
import { FollowCard, type Follower } from './FollowThing';

/*
 * Video edit's Text tab: titles, names and words of its own over the picture,
 * each with an effect, a place and its own coming in and going. The effect
 * tiles are drawn with the same drawing as the preview and the MP4.
 */

/** 62.5 -> "1:02.5" */
const clock = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${(Math.max(0, s) % 60).toFixed(1).padStart(4, '0')}`;

/** One frame at 25 fps. */
const FRAME = 0.04;

const EffectTile: React.FC<{ effect: TextItem['effect']; label: string; on: boolean; onPick: () => void; color: string; accent: string; font: string }> = ({
  effect,
  label,
  on,
  onPick,
  color,
  accent,
  font,
}) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = 120 * ratio;
    canvas.height = 48 * ratio;
    // A plain dark card, a little lighter at the top: the effect alone, crisp.
    const g = ctx.createRadialGradient(canvas.width / 2, 0, 0, canvas.width / 2, 0, canvas.width * 1.1);
    g.addColorStop(0, '#2a2c33');
    g.addColorStop(0.6, '#17181c');
    g.addColorStop(1, '#121316');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    drawTextItem(
      ctx,
      { ...newTextItem(0, 3, 'tile'), text: 'Aa ध्या', effect, color, accent, font, size: 40, x: 0.5, y: 0.52, animIn: 'none', animOut: 'none' },
      canvas.width,
      canvas.height
    );
  }, [effect, color, accent, font]);
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onPick}
      className={`rounded-lg border overflow-hidden text-left cursor-default ${on ? 'border-violet-400 ring-2 ring-violet-400/40' : 'border-edge hover:border-slate-500'}`}
    >
      <canvas ref={ref} className="block w-full h-[48px]" aria-hidden="true" />
      <span className={`block py-1 text-center text-[10.5px] bg-[#121316] ${on ? 'text-violet-100' : 'text-slate-400'}`}>{label}</span>
    </button>
  );
};


type MotionKind = 'in' | 'loop' | 'out';
const MOTIONS: Record<MotionKind, TextMotionDef<string>[]> = { in: TEXT_INS, loop: TEXT_LOOPS, out: TEXT_OUTS };
const KIND_LABEL: Record<MotionKind, string> = { in: 'In', loop: 'Loop', out: 'Out' };

/** A plain white sample doing one motion: coming in, looping, or going after a moment. */
const motionSample = (kind: MotionKind, def: TextMotionDef<string>, size = 30): TextItem => ({
  ...newTextItem(0, 10, `m-${kind}-${def.id}`),
  text: def.by === 'words' ? 'Big news' : 'Title',
  effect: 'plain',
  color: '#ffffff',
  size,
  x: 0.5,
  y: 0.54,
  start: 0,
  end: kind === 'out' ? 1.9 : kind === 'loop' ? 2.6 : 2.2,
  animIn: kind === 'in' ? (def.id as TextIn) : 'none',
  animOut: kind === 'out' ? (def.id as TextOut) : 'none',
  loop: kind === 'loop' ? (def.id as TextLoop) : 'none',
  animSeconds: 0.8,
  outSeconds: 0.8,
});

const NoMotion: React.FC<{ aspect: string }> = ({ aspect }) => (
  <span className={`flex items-center justify-center ${aspect} bg-[radial-gradient(120%_90%_at_50%_0%,#2a2c33,#121316)] text-slate-500`}>
    <Ban className="w-5 h-5" />
  </span>
);

/** One motion as a card that plays itself while pointed at, or while it is the one in use. */
const MotionTile: React.FC<{ kind: MotionKind; def: TextMotionDef<string>; on: boolean; onPick: () => void }> = ({ kind, def, on, onPick }) => {
  const [hover, setHover] = useState(false);
  const sample = useMemo(() => motionSample(kind, def), [kind, def]);
  const by = def.by === 'words' ? ' (word by word)' : def.by ? ' (letter by letter)' : '';
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onPick}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => setHover(false)}
      title={`${def.label}${def.label === 'Word by word' ? '' : by}`}
      className="text-left cursor-default min-w-0"
    >
      <span className={`relative block rounded-lg border overflow-hidden ${on ? 'border-violet-400 ring-1 ring-violet-400' : 'border-edge hover:border-slate-500'}`}>
        {def.id === 'none' ? <NoMotion aspect="aspect-[1/0.78]" /> : <TextMotionCanvas item={sample} playing={hover || on} className="block w-full aspect-[1/0.78]" />}
      </span>
      <span className={`block mt-1 px-0.5 text-[11px] truncate ${on ? 'text-violet-100' : 'text-slate-400'}`}>{def.label}</span>
    </button>
  );
};

/** The text's own In, Loop or Out: a card playing it, its name and how long it takes. */
const MotionSlot: React.FC<{ kind: MotionKind; def: TextMotionDef<string>; seconds: string; open: boolean; onOpen: () => void; /** An own animation (the Animation builder's) in its place. */ own?: BuildAnim }> = ({ kind, def, seconds, open, onOpen, own }) => {
  const sample = useMemo(() => ({ ...motionSample(kind, own ? { id: 'none', label: '', family: '' } : def, 34), ...(own ? { build: { [kind]: own } } : {}) }), [kind, def, own]);
  const none = def.id === 'none';
  return (
    <button
      type="button"
      aria-pressed={open}
      onClick={onOpen}
      title={`Change how it ${kind === 'in' ? 'comes in' : kind === 'out' ? 'goes' : 'moves while it shows'}`}
      className="text-left cursor-default min-w-0"
    >
      <span className={`relative block rounded-lg border overflow-hidden ${open ? 'border-violet-400 ring-1 ring-violet-400' : 'border-edge hover:border-slate-500'}`}>
        <span className="absolute top-1 left-1.5 z-10 text-[9.5px] uppercase tracking-wide text-slate-500 font-semibold">{KIND_LABEL[kind]}</span>
        {none ? <NoMotion aspect="aspect-[2.3/1]" /> : <TextMotionCanvas item={sample} playing className="block w-full aspect-[2.3/1]" />}
      </span>
      <span className="flex items-baseline justify-between gap-1 mt-1 px-0.5 min-w-0">
        <span className={`text-[11.5px] truncate ${open ? 'text-violet-100' : 'text-slate-300'}`}>{def.label}</span>
        {!none && <span className="font-mono text-[10.5px] text-slate-500 shrink-0">{seconds}</span>}
      </span>
    </button>
  );
};

/** A look in small ("Aa"), for the Effect dropdown: drawn by the very drawing the preview and the MP4 use. */
const EffectSwatch: React.FC<{ effect: TextItem['effect']; color: string; accent: string; font: string }> = ({ effect, color, accent, font }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = 44 * ratio;
    canvas.height = 20 * ratio;
    ctx.fillStyle = '#121316';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    drawTextItem(ctx, { ...newTextItem(0, 3, 'swatch'), text: 'Aa', effect, color, accent, font, size: 62, x: 0.5, y: 0.54, animIn: 'none', animOut: 'none' }, canvas.width, canvas.height);
  }, [effect, color, accent, font]);
  return <canvas ref={ref} aria-hidden="true" className="block w-[44px] h-[20px] rounded-[2px] border border-black/60" />;
};

export const TextPanel: React.FC<{
  texts: TextItem[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onChange: (texts: TextItem[]) => void;
  playhead: number;
  total: number;
  onSeek: (t: number) => void;
  /** Plays the dub from `t`, to see a text move. */
  onPlayFrom?: (t: number) => void;
  /** In the Inspector: one row for the effect, and cards of its own for the presets. */
  part?: 'editor';
  /** In the editor: the words, look, layer, place and time ('text'), or only In, Loop and Out ('animation'); both when left out. */
  /** The Inspector's tab: the words and their look, where it sits, its animation, or when it shows; all of them when left out. */
  section?: 'text' | 'style' | 'position' | 'animation' | 'time';
  /** Track: the text follows the person in the picture (its x and y keys), looking on this computer. */
  tracker?: TextTracker;
  videoUrl?: string | null;
  /** Stick to a thing: the text goes with what a box is drawn round on the picture. */
  stick?: { follower: Follower; picking: boolean; onPick: (item: TextItem) => void; /** Puts it in the scene, by how the camera moves. */ onScene?: (item: TextItem, way: 'stand' | 'lie') => void; onLeave: () => void; onChange: (item: TextItem, follow: Follow | undefined) => void; stale: (item: TextItem) => string | null };
}> = ({ texts, selectedId, onSelect, onChange, playhead, total, onSeek, onPlayFrom, part, section, tracker, videoUrl, stick }) => {
  const item = texts.find((t) => t.id === selectedId) ?? null;
  // Track lands its keys seconds later: on the texts as they are then, not as they were when it started.
  const latest = useRef({ texts, onChange });
  latest.current = { texts, onChange };
  const [kind, setKind] = useState<MotionKind>('in');
  const [family, setFamily] = useState('All');
  const titleDef = item && item.title !== 'none' ? TEXT_TITLES.find((d) => d.id === item.title) ?? null : null;
  const show = (tab: NonNullable<typeof section>) => !section || section === tab;
  /** A motion title with no settings picked for it shows its words, fonts and colours all the same. */
  const compShown = useMemo(() => item?.comp && (item.comp.controls?.length ? item.comp : { ...item.comp, controls: autoControls(item.comp) }), [item?.comp]);
  /** What ↺ puts a section back to: the title as it comes, else a new text. */
  const fresh = item ? (titleDef ? newTitleItem(titleDef, item.start, total, item.id) : { ...newTextItem(item.start, total, item.id), ...(item.comp ? { x: 0.5, y: 0.5 } : {}) }) : null;
  const resetOf = (keys: (keyof TextItem)[], tip: string) => ({
    onReset: () => fresh && update(Object.fromEntries(keys.map((k) => [k, fresh[k]])) as Partial<TextItem>),
    resetDisabled: !fresh || !item || keys.every((k) => item[k] === fresh[k]),
    resetTip: tip,
  });
  const update = (patch: Partial<TextItem>) => item && onChange(texts.map((t) => (t.id === item.id ? { ...t, ...patch } : t)));
  const nudgeTime = (edge: 'start' | 'end', delta: number) => {
    if (!item) return;
    if (edge === 'start') update(textFrom(item, Math.max(0, Math.min(item.end - 0.2, item.start + delta))));
    else update({ end: Math.min(total || Infinity, Math.max(item.start + 0.2, item.end + delta)) });
  };

  const timeBox = (edge: 'start' | 'end') =>
    item && (
      <div className="rounded-lg border border-edge bg-[#16171b] p-2 flex flex-col gap-1">
        <span className="text-[10.5px] text-slate-500">{edge === 'start' ? 'Shows from' : 'Until'}</span>
        <span className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => nudgeTime(edge, -FRAME)}
            title="One frame earlier"
            aria-label={`${edge === 'start' ? 'Show' : 'End'} one frame earlier`}
            className="w-6 h-6 rounded-md bg-slate-800 hover:bg-slate-700 flex items-center justify-center cursor-default"
          >
            <Minus className="w-3 h-3" />
          </button>
          <span className="flex-1 text-center font-mono text-[12.5px] tabular-nums text-slate-100">{clock(item[edge])}</span>
          <button
            type="button"
            onClick={() => nudgeTime(edge, FRAME)}
            title="One frame later"
            aria-label={`${edge === 'start' ? 'Show' : 'End'} one frame later`}
            className="w-6 h-6 rounded-md bg-slate-800 hover:bg-slate-700 flex items-center justify-center cursor-default"
          >
            <Plus className="w-3 h-3" />
          </button>
        </span>
        <button type="button" onClick={() => nudgeTime(edge, playhead - item[edge])} className="text-[11px] text-violet-300 hover:text-violet-200 cursor-default">
          To the playhead
        </button>
      </div>
    );
  const motionOf = (k: MotionKind): TextMotionDef<string> => {
    const own = item?.build?.[k];
    if (own) return { id: 'own', label: (own.preset && presetById(own.preset)?.name) || 'Your own', family: '' };
    const id = !item ? 'none' : k === 'in' ? item.animIn : k === 'out' ? item.animOut : item.loop;
    return MOTIONS[k].find((m) => m.id === id) ?? MOTIONS[k][0];
  };
  const pickMotion = (k: MotionKind, id: string) => {
    // A new motion starts as it is made: the numbers set for the last one do not carry over.
    const amounts = item?.amounts?.[k] ? { ...item.amounts, [k]: undefined } : item?.amounts;
    const kept = amounts && (amounts.in || amounts.out || amounts.loop) ? amounts : undefined;
    const build = item?.build && withBuild(item, k, null).build;
    update({ ...(k === 'in' ? { animIn: id as TextIn } : k === 'out' ? { animOut: id as TextOut } : { loop: id as TextLoop }), amounts: kept, preset: undefined, tune: undefined, build });
  };
  const families = [...new Set(MOTIONS[kind].map((m) => m.family))];
  const listed = MOTIONS[kind].filter((m) => (family === 'All' || m.family === family) && !(titleDef && m.family === 'Advanced' && m.by));

  return (
    <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden custom-scrollbar flex flex-col gap-3 pr-0.5 [&>*]:shrink-0">
      {/* A title made in Motion: opened from Motion in the rail, its bar's double-click or right-click (user, 2026-12-22: not here too) */}
      {item?.comp && show('text') && (
        <CompControlsCard
          comp={compShown!}
          onChange={(comp, control, value) => update({ comp, ...(control.id === wordControls(compShown!)[0]?.id ? { text: String(value), sub: String(value) } : {}) })}
        >
          <TitleLinesCard key={item.id} comp={item.comp} onChange={(comp) => update({ comp })} />
        </CompControlsCard>
      )}
      {item?.comp && show('style') && <TitleShapesCard key={item.id} comp={item.comp} onChange={(comp) => update({ comp })} />}
      {item?.comp && section === 'animation' && <p className="px-1 text-[11px] text-slate-400">How it comes in and goes is made in Motion: double-click it on the timeline.</p>}
      {item && item.comp && show('text') && (
        <div className="flex flex-col gap-2 px-1">
          <span className="text-[11px] text-slate-400">
            {item.comp.layers.length} {item.comp.layers.length === 1 ? 'layer' : 'layers'} · {item.comp.duration.toFixed(1)} s · {item.comp.w}×{item.comp.h}
          </span>
          {/* One with fixed ends fills any clip: it has no length of its own to go back to. */}
          {!item.comp.fixedEnds && (
          <button type="button" onClick={() => update({ end: item.start + item.comp!.duration })} className="self-start h-7 px-2.5 rounded-md bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-200 cursor-default">
            Show for its own length ({item.comp.duration.toFixed(1)} s)
          </button>
          )}
        </div>
      )}

      {item && (!item.comp || section === 'position' || section === 'time') && (
        <>
          {show('text') && item.icon && !titleDef && <IconCard item={item} effects={TEXT_EFFECTS.filter((e) => ICON_EFFECTS.includes(e.id as IconEffect))} swatch={(e) => <EffectSwatch effect={e.id} color={e.color} accent={e.accent} font={item.font} />} onChange={update} />}
          {show('text') && !(item.icon && !titleDef) && (
          <div className="rounded-xl border border-fuchsia-400/30 p-3 flex flex-col gap-3 bg-[linear-gradient(180deg,rgba(217,70,239,.08),#0f1013_50%)]">
            <textarea
              value={item.text}
              onChange={(e) => update({ text: e.target.value })}
              rows={2}
              aria-label="The text"
              className="w-full resize-none rounded-lg border border-edge bg-[#0b0c0e] px-3 py-2 text-[14.5px] text-white focus:outline-none focus:border-violet-400/60"
            />
            {titleDef && titleDef.subLabel && (
              <label className="flex flex-col gap-1">
                <span className="text-[10.5px] uppercase tracking-wide text-slate-500 font-semibold">{titleDef.subLabel}</span>
                <input
                  value={item.sub}
                  onChange={(e) => update({ sub: e.target.value })}
                  aria-label={titleDef.subLabel}
                  className="w-full rounded-lg border border-edge bg-[#0b0c0e] px-3 py-1.5 text-[13px] text-white focus:outline-none focus:border-violet-400/60"
                />
              </label>
            )}
            {titleDef ? (
              <div className="flex items-center gap-2 text-[12px]">
                <LayoutTemplate className="w-4 h-4 text-violet-300 shrink-0" aria-hidden="true" />
                <span className="text-slate-300 truncate">
                  Ready-made: <b className="text-white font-semibold">{titleDef.label}</b>
                </span>
                <span className="flex-1" />
                <button
                  type="button"
                  onClick={() => update({ title: 'none', sub: '', effect: 'plain', color: '#ffffff', accent: '#000000' })}
                  title="Keep the words and motion, drop the title's shapes"
                  className="text-[11.5px] text-slate-400 hover:text-slate-200 cursor-default shrink-0"
                >
                  Make plain text
                </button>
              </div>
            ) : (
            part === 'editor' ? (
              // In the Inspector one row, as Resolve's: the looks to browse are in the Library (Texts), which adds a new text in one.
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="ve-small w-[78px] shrink-0 text-[11px] text-slate-400 truncate">Effect</span>
                <span className="flex-1 min-w-0">
                  <Select
                    value={item.effect}
                    onChange={(v) => {
                      const e = TEXT_EFFECTS.find((x) => x.id === v);
                      if (e) update({ effect: e.id, color: e.color, accent: e.accent });
                    }}
                    options={TEXT_EFFECTS.map((e) => ({ value: e.id, label: e.label, preview: <EffectSwatch effect={e.id} color={e.color} accent={e.accent} font={item.font} /> }))}
                    ariaLabel="The text's effect"
                    size="sm"
                    searchable={false}
                    className="w-full"
                  />
                </span>
              </div>
            ) : (
            <>
            <span className="text-[10.5px] uppercase tracking-wide text-slate-500 font-semibold">Effect</span>
            <div className="grid grid-cols-4 gap-2">
              {TEXT_EFFECTS.map((e) => (
                <EffectTile
                  key={e.id}
                  effect={e.id}
                  label={e.label}
                  on={item.effect === e.id}
                  color={e.color}
                  accent={e.accent}
                  font={item.font}
                  onPick={() => update({ effect: e.id, color: e.color, accent: e.accent })}
                />
              ))}
            </div>
            <MyTextPresets item={item} onApply={(next) => update(next)} />
            </>
            )
            )}
          </div>
          )}

          {show('animation') && (
          <>
          {part === 'editor' && <MyTextPresets card item={item} onApply={(next) => update(next)} keep={{ look: false, motion: true }} />}
          {item.preset && !titleDef && (
            <MotionTuneCards
              id={item.preset}
              where="this text"
              tune={item.tune ?? {}}
              onTune={(tune) => update({ tune: Object.keys(tune).length ? tune : undefined })}
              onApply={(id) => update(withMotion(item, id))}
            />
          )}
          {item.preset && !titleDef && (
            <InspectorCard
              icon={Waves}
              title="Movement"
              value={item.amounts?.in ? 'set by hand' : 'as made'}
              onReset={() => update({ amounts: undefined })}
              resetDisabled={!item.amounts?.in}
              resetTip="Movement as the animation is made"
            >
              <MotionAmountRows
                keys={['move', 'angle', 'size', 'turn', 'blur', 'spread']}
                value={item.amounts?.in}
                onChange={(a) => update({ amounts: a ? { in: a } : undefined })}
              />
            </InspectorCard>
          )}
          <AnimBuilderCard key={item.id} build={item.build} sample={item} wholeOnly={Boolean(titleDef || item.icon)} onChange={(p, anim) => update(withBuild(item, p, anim))} />
          <InspectorCard
            icon={Waves}
            title="Animation"
            {...resetOf(['animIn', 'animOut', 'loop', 'animSeconds', 'outSeconds', 'loopSpeed', 'amounts', 'build'], titleDef ? 'As the title comes' : 'As a new text comes in and goes')}
            value={`${motionOf('in').label} · ${motionOf('loop').id === 'none' ? 'no loop' : motionOf('loop').label} · ${motionOf('out').label}`}
          >
            <div className="grid grid-cols-3 gap-2">
              {(['in', 'loop', 'out'] as const).map((k) => (
                <MotionSlot
                  key={k}
                  kind={k}
                  def={motionOf(k)}
                  own={item.build?.[k]}
                  seconds={item.build?.[k] ? `${(buildUnitMs(item.build[k]) / 1000).toFixed(1)} s` : k === 'in' ? `${item.animSeconds.toFixed(1)} s` : k === 'out' ? `${item.outSeconds.toFixed(1)} s` : `${item.loopSpeed}×`}
                  open={kind === k}
                  onOpen={() => {
                    setKind(k);
                    setFamily('All');
                  }}
                />
              ))}
            </div>
            {(item.animIn !== 'none' || item.animOut !== 'none' || item.loop !== 'none' || item.build) && (
              <button
                type="button"
                onClick={() => update({ animIn: 'none', animOut: 'none', loop: 'none', preset: undefined, tune: undefined, build: undefined })}
                title="No motion in, out or while it shows: the text simply appears and goes"
                className="self-start h-6 px-2.5 rounded-md border border-edge text-[11.5px] text-slate-300 hover:text-white hover:border-slate-500 cursor-default inline-flex items-center gap-1.5"
              >
                <Ban className="w-3 h-3" />
                No motion
              </button>
            )}
            {item.preset && !titleDef && (
              <p className="text-[11.5px] text-amber-200">Picking an In, Loop or Out replaces the current motion preset.</p>
            )}
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Kind of motion">
              {['All', ...families].map((f) => (
                <button
                  key={f}
                  type="button"
                  aria-pressed={family === f}
                  onClick={() => setFamily(f)}
                  className={`h-6 px-2.5 rounded-full border text-[11.5px] cursor-default ${
                    family === f ? 'border-violet-400/50 bg-violet-500/15 text-violet-100' : 'border-edge text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
            {kind === 'in' && item.animIn !== 'none' && (
              <InspectorRange label="In takes" value={item.animSeconds} min={0.1} max={1.5} step={0.05} shown={`${item.animSeconds.toFixed(2)} s`} onChange={(animSeconds) => update({ animSeconds })} def={0.4} />
            )}
            {kind === 'out' && item.animOut !== 'none' && (
              <InspectorRange label="Out takes" value={item.outSeconds} min={0.1} max={1.5} step={0.05} shown={`${item.outSeconds.toFixed(2)} s`} onChange={(outSeconds) => update({ outSeconds })} def={0.4} />
            )}
            {kind === 'loop' && item.loop !== 'none' && (
              <InspectorRange label="Speed" value={item.loopSpeed} min={0.25} max={3} step={0.25} shown={`${item.loopSpeed}×`} onChange={(loopSpeed) => update({ loopSpeed })} def={1} />
            )}
            <MotionAmountRows
              keys={motionAmountKeys(kind, motionOf(kind).id)}
              value={item.amounts?.[kind]}
              onChange={(a) => {
                const next = { ...item.amounts, [kind]: a };
                if (!a) delete next[kind];
                update({ amounts: Object.keys(next).length ? next : undefined });
              }}
            />
            <div className="grid grid-cols-[repeat(auto-fill,minmax(80px,1fr))] gap-2">
              {listed.map((m) => (
                <MotionTile key={m.id} kind={kind} def={m} on={motionOf(kind).id === m.id} onPick={() => pickMotion(kind, m.id)} />
              ))}
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() =>
                  onChange(
                    texts.map((t) =>
                      t.id === item.id
                        ? t
                        : { ...t, animIn: item.animIn, animOut: item.animOut, loop: item.loop, animSeconds: item.animSeconds, outSeconds: item.outSeconds, loopSpeed: item.loopSpeed, amounts: item.amounts, build: item.build, ...(item.build?.in || item.build?.out ? { preset: undefined, tune: undefined } : {}) }
                    )
                  )
                }
                disabled={texts.length < 2}
                title="Give every text on T1 this In, Loop and Out"
                className="h-8 px-3 rounded-lg border border-[#2a2c32] bg-[#16171b] text-[12px] text-slate-200 hover:border-slate-500 disabled:opacity-40 flex items-center gap-1.5 cursor-default"
              >
                <Copy className="w-3.5 h-3.5" /> Use on all texts
              </button>
              {onPlayFrom && (
                <button
                  type="button"
                  onClick={() => onPlayFrom(Math.max(0, item.start - 0.3))}
                  title="Play from just before this text"
                  className="h-8 px-3 rounded-lg border border-[#2a2c32] bg-[#16171b] text-[12px] text-slate-200 hover:border-slate-500 flex items-center gap-1.5 cursor-default"
                >
                  <Play className="w-3.5 h-3.5" /> Play it
                </button>
              )}
            </div>
          </InspectorCard>
          </>
          )}

          {show('position') && (
          <InspectorCard icon={Layers} title="Layer" value={item.behind ? 'T2 · behind the person' : 'T1 · in front'} {...resetOf(['behind', 'edge', 'grow'], 'T1, in front, with the usual edge')}>
            <InspectorRow label="On">
              <Segmented
                label="Layer"
                value={item.behind ? 'behind' : 'front'}
                options={[
                  ['front', 'T1 · In front'],
                  ['behind', 'T2 · Behind person'],
                ]}
                onChange={(v) => update({ behind: v === 'behind' })}
              />
            </InspectorRow>
            {item.behind && (
              <>
                <InspectorRange label="Edge" value={item.edge} min={0} max={1} step={0.05} shown={item.edge < 0.2 ? 'Sharp' : item.edge > 0.65 ? 'Soft' : `${Math.round(item.edge * 100)} %`} onChange={(edge) => update({ edge })} />
                <InspectorRange
                  label="Grow"
                  value={item.grow}
                  min={-1}
                  max={1}
                  step={0.05}
                  shown={item.grow === 0 ? '0' : `${item.grow > 0 ? '+' : '−'}${Math.round(Math.abs(item.grow) * 100)} %`}
                  onChange={(grow) => update({ grow })}
                />
              </>
            )}
            <p className="text-[11px] text-slate-500">
              {item.behind
                ? 'The speaker is cut out of each frame on this computer and stands in front of this text. Grow if the text bites into hair; the person chip on the picture shows the cut.'
                : 'Behind person puts the text behind the speaker’s head and shoulders. Or drag it down from T1 to T2 on the timeline.'}
            </p>
          </InspectorCard>
          )}

          {show('text') && !titleDef && !item.icon && textScript(item.text) && (
            <InspectorCard icon={Type} title={`${textScript(item.text)!.name} letters`} value={item.scriptFont ?? 'as the font has them'} onReset={() => update({ scriptFont: undefined })} resetDisabled={!item.scriptFont} resetTip="The usual Indian-letter font">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-[84px] shrink-0 text-right text-[11px] text-slate-400">Drawn in</span>
                <FontSelect value={item.scriptFont ?? ''} onChange={(scriptFont) => update({ scriptFont: scriptFont || undefined })} ariaLabel={`Font for the ${textScript(item.text)!.name} letters`} sample={item.text} className="flex-1 min-w-0" />
              </div>
              <p className="text-[11px] text-slate-500 leading-snug">For a font with Latin letters only (Arial Black, Impact, Times): its {textScript(item.text)!.name} letters come out in this one, its Latin ones stay as they are.</p>
            </InspectorCard>
          )}

          {(item.icon ? show('style') : show('text') || show('style')) && !titleDef && (
            <TextLookSections
              only={item.icon ? 'look' : section === 'text' ? 'letters' : section === 'style' ? 'look' : undefined}
              shade={item.shade}
              onShade={(shade) => update({ shade })}
              layers={textLayers(item)}
              baseLayers={textLayers({ ...item, shade: undefined })}
              base={{ weight: textWeight({ ...item, shade: undefined }), lineHeight: 1.2, maxWidth: 0.92 }}
              font={item.font}
              onFont={(font) => update({ font })}
              sample={item.text}
              size={item.size}
              sizeRange={[2, 30]}
              onSize={(size) => update({ size, ...(textHasShapes(item) && item.shapeSize === undefined ? { shapeSize: item.size } : {}) })}
              sizeDirty={Boolean(fresh && item.size !== fresh.size)}
              onSizeReset={() => fresh && update({ size: fresh.size })}
              shapes={
                textHasShapes(item)
                  ? {
                      size: item.shapeSize ?? item.size,
                      onSize: (shapeSize) => update({ shapeSize }),
                      dirty: item.shapeSize !== undefined && Math.abs(item.shapeSize - item.size) > 0.05,
                      onReset: () => update({ shapeSize: undefined }),
                      label: textHasShapes({ ...item, effect: 'plain', shade: item.shade && { ...item.shade, stroke: undefined, shadow: undefined, glow: undefined } }) ? 'Shape size' : 'Effect size',
                      onAll: (size) => {
                        const k = size / item.size;
                        update({ size, ...(item.shapeSize ? { shapeSize: Math.round(Math.min(60, Math.max(1, item.shapeSize * k)) * 10) / 10 } : {}) });
                      },
                    }
                  : undefined
              }
              color={item.color}
              onColor={(color) => update({ color })}
              accent={{ label: 'Effect colour', value: item.accent, onChange: (accent) => update({ accent }) }}
              partOf={item.id}
            />
          )}

          {show('text') && !titleDef && !item.icon && <WordMotionCard item={item} at={playhead - item.start} onChange={(words) => update({ words })} onSeek={onSeek} />}

          {(show('text') || show('style')) && titleDef && (
          <InspectorCard
            icon={CaseSensitive}
            title={section === 'text' ? 'Font and size' : section === 'style' ? 'Colour' : 'Font and colour'}
            value={`${item.font} · ${item.bold ? 'bold' : 'regular'} · ${item.size.toFixed(1)} %`}
            {...resetOf(['font', 'bold', 'size', 'shapeSize', 'color', 'accent'], titleDef ? 'Font, size and colours as the title comes' : 'Font, size and colours of a new text')}
          >
            {show('text') && (
            <>
            <InspectorRow label="Font">
              <FontSelect value={item.font} onChange={(font) => update({ font })} ariaLabel="Text font" className="w-[210px]" sample={item.text} />
            </InspectorRow>
            <InspectorRow label="Bold">
              <InspectorToggle label="Bold" on={item.bold} onChange={(bold) => update({ bold })} />
            </InspectorRow>
            <InspectorRange
              label="Text size"
              value={item.size}
              min={2}
              max={30}
              step={0.5}
              shown={`${item.size.toFixed(1)} %`}
              onChange={(size) => update({ size, ...(item.shapeSize === undefined ? { shapeSize: item.size } : {}) })}
            />
            <InspectorRange
              label="Shape size"
              value={item.shapeSize ?? item.size}
              min={1}
              max={60}
              step={0.5}
              def={item.size}
              shown={`${(item.shapeSize ?? item.size).toFixed(1)} %`}
              onChange={(shapeSize) => update({ shapeSize: Math.abs(shapeSize - item.size) < 0.05 ? undefined : shapeSize })}
            />
            <InspectorRange
              label="All"
              value={item.size}
              min={2}
              max={30}
              step={0.5}
              shown={`${item.size.toFixed(1)} %`}
              onChange={(size) => update({ size, ...(item.shapeSize ? { shapeSize: Math.round(Math.min(60, Math.max(1, (item.shapeSize * size) / item.size)) * 10) / 10 } : {}) })}
            />
            </>
            )}
            {show('style') && (
            <>
            <InspectorRow label="Colour">
              <Swatches label="Text colour" value={item.color} colors={['#ffffff', '#fde047', '#f472b6', '#38bdf8', '#111111']} onChange={(color) => update({ color })} />
            </InspectorRow>
            <InspectorRow label={titleDef ? 'Title colour' : 'Effect colour'}>
              <Swatches label="Effect colour" value={item.accent} colors={['#7c3aed', '#d946ef', '#0ea5e9', '#b45309', '#000000']} onChange={(accent) => update({ accent })} />
            </InspectorRow>
            </>
            )}
          </InspectorCard>
          )}

          {show('style') && titleDef && <TitlePartsCard item={item} onTune={(titleTune) => update({ titleTune })} />}

          {part === 'editor' && show('style') && <MyTextPresets card item={item} onApply={(next) => update(next)} keep={{ look: true, motion: true }} />}

          {show('position') && (() => {
            // Keyframes at the playhead (seconds into the text); outside the text they are set at its nearer end.
            const t = Math.round(Math.min(item.end - item.start, Math.max(0, playhead - item.start)) * 1000) / 1000;
            const keys = item.keys;
            const count = keys ? Object.values(keys).reduce((n, l) => n + (l?.length ?? 0), 0) : 0;
            const own = (p: TextKeyParam) => (keys?.[p]?.length ?? 0) > 0;
            const tilt = item.tilt ?? { x: 0, y: 0 };
            const setTilt = (x: number, y: number): Partial<TextItem> => ({ tilt: x || y ? { x, y } : undefined });
            /**
             * One row: its value with no keyframes (`base`), what its keyframes are counted from (`zero`: a turn's are
             * added to the text's own), how it starts, and what a change writes before it has keyframes. Those with
             * nothing of their own (size, how much shows…) keep a keyframe there, which holds for the whole text.
             */
            type Row = { p: TextKeyParam; label: string; min: number; max: number; step: number; base: number; zero?: number; def: number; scale: number; unit: string; digits?: number; plain?: (v: number) => Partial<TextItem> };
            const PLACE: Row[] = [
              { p: 'x', label: 'Position X', min: -0.2, max: 1.2, step: 0.005, base: item.x, def: 0.5, scale: 100, unit: ' %', digits: 1, plain: (x) => ({ x }) },
              { p: 'y', label: 'Position Y', min: -0.2, max: 1.2, step: 0.005, base: item.y, def: fresh?.y ?? 0.2, scale: 100, unit: ' %', digits: 1, plain: (y) => ({ y }) },
              { p: 'scale', label: 'Zoom', min: 0.1, max: 4, step: 0.01, base: 1, def: 1, scale: 100, unit: ' %' },
              { p: 'rotation', label: 'Rotation', min: -360, max: 360, step: 0.5, base: item.rotation ?? 0, zero: item.rotation ?? 0, def: 0, scale: 1, unit: '°', digits: 1, plain: (v) => ({ rotation: Math.max(-180, Math.min(180, v)) || undefined }) },
              // 3D: tipped forward or back, turned sideways, as a clip's tilt.
              { p: 'tiltX', label: 'Tilt (3D)', min: -80, max: 80, step: 0.5, base: tilt.x, def: 0, scale: 1, unit: '°', digits: 1, plain: (v) => setTilt(v, tilt.y) },
              { p: 'tiltY', label: 'Turn (3D)', min: -80, max: 80, step: 0.5, base: tilt.y, def: 0, scale: 1, unit: '°', digits: 1, plain: (v) => setTilt(tilt.x, v) },
            ];
            const SHOWS: Row[] = [
              { p: 'opacity', label: 'Opacity', min: 0, max: 1, step: 0.01, base: 1, def: 1, scale: 100, unit: ' %' },
              { p: 'blur', label: 'Softness', min: 0, max: 1, step: 0.01, base: 0, def: 0, scale: 100, unit: ' %' },
              { p: 'glow', label: 'Glow', min: 0, max: 3, step: 0.05, base: 0, def: 0, scale: 100, unit: ' %' },
            ];
            const now = (r: Row) => (own(r.p) ? (r.zero ?? 0) + textKeyAt(keys![r.p], t, r.base) : r.base);
            const untrack = (ps: TextKeyParam[]) => (ps.some((p) => p === 'x' || p === 'y') ? { tracked: undefined } : {});
            const jump = (times: number[]) => {
              const past = Math.max(...times.filter((x) => x < t - 0.02));
              const next = Math.min(...times.filter((x) => x > t + 0.02));
              return { onPrev: Number.isFinite(past) ? () => onSeek(item.start + past) : null, onNext: Number.isFinite(next) ? () => onSeek(item.start + next) : null };
            };
            const without = (ps: TextKeyParam[]) => normalizeTextKeys({ ...(keys ?? {}), ...Object.fromEntries(ps.map((p) => [p, undefined])) });
            const row = (r: Row) => {
              const list = keys?.[r.p] ?? [];
              const on = hasTextKey(keys, r.p, t);
              const value = now(r);
              const kept = value - (r.zero ?? 0);
              const keyed: KeyControl = {
                state: list.length === 0 ? 'none' : on ? 'on' : 'off',
                onToggle: () => {
                  const next = on ? setTextKey(keys, r.p, t, null) : setTextKey(keys, r.p, t, kept, 'inOut');
                  // Its last keyframe gone: the text stays where it is now.
                  update({ keys: next, ...(on ? untrack([r.p]) : {}), ...(on && list.length === 1 && r.plain ? r.plain(value) : {}) });
                },
                ...jump(list.map((k) => k.t)),
                blocked: null,
                // Right-click ◆: how it goes on to the next keyframe, as a clip's does.
                ease: on ? (list.find((k) => Math.abs(k.t - t) <= 0.02)?.e ?? 'linear') : null,
                onEase: on ? (e) => update({ keys: setTextKey(keys, r.p, t, kept, e) }) : null,
                onClear: () => update({ keys: without([r.p]), ...untrack([r.p]), ...startOf([r]) }),
              };
              return (
                <KeyedRange
                  key={r.p}
                  label={r.label}
                  value={value}
                  min={r.min}
                  max={r.max}
                  step={r.step}
                  shown={`${(value * r.scale).toFixed(r.digits ?? 0)}${r.unit}`}
                  box={{ scale: r.scale, unit: r.unit, digits: r.digits }}
                  onChange={(v) => (own(r.p) || !r.plain ? update({ keys: setTextKey(keys, r.p, t, v - (r.zero ?? 0), 'inOut'), ...untrack([r.p]) }) : update(r.plain(v)))}
                  keyed={keyed}
                  def={r.def}
                />
              );
            };
            /** How these start, as a change to the text. */
            const startOf = (rows: Row[]): Partial<TextItem> => {
              const has = (p: TextKeyParam) => rows.some((r) => r.p === p);
              const nextTilt = { x: has('tiltX') ? 0 : tilt.x, y: has('tiltY') ? 0 : tilt.y };
              return {
                ...(has('x') ? { x: 0.5 } : {}),
                ...(has('y') ? { y: fresh?.y ?? 0.2 } : {}),
                ...(has('rotation') ? { rotation: undefined } : {}),
                ...(has('tiltX') || has('tiltY') ? { tilt: nextTilt.x || nextTilt.y ? nextTilt : undefined } : {}),
              };
            };
            /** A section's own ◆: a keyframe of each of its rows here, or all of them away. */
            const all = (rows: Row[]): KeyControl => {
              const times = rows.flatMap((r) => (keys?.[r.p] ?? []).map((k) => k.t));
              const every = rows.every((r) => hasTextKey(keys, r.p, t));
              return {
                state: times.length === 0 ? 'none' : every ? 'on' : 'off',
                onToggle: () =>
                  update({
                    keys: rows.reduce((k, r) => (every ? setTextKey(k, r.p, t, null) : hasTextKey(keys, r.p, t) ? k : setTextKey(k, r.p, t, now(r) - (r.zero ?? 0), 'inOut')), keys),
                    ...(every ? untrack(rows.map((r) => r.p)) : {}),
                  }),
                ...jump(times),
              };
            };
            // A motion title is drawn whole at its place: it moves and zooms, and turns or fades in Motion.
            const rows = item.comp ? PLACE.filter((r) => r.p === 'x' || r.p === 'y' || r.p === 'scale') : PLACE;
            const placed = resetOf(['x', 'y', 'rotation', 'frame', 'tilt'], titleDef ? 'Where the title comes, upright, its own size, with no keyframes' : 'Where a new text goes, upright, its own size, with no keyframes');
            const moving = rows.some((r) => own(r.p));
            const showing = SHOWS.some((r) => own(r.p));
            return (
              <>
              {stick && (
                <FollowCard
                  id={item.id}
                  what="text"
                  follow={item.follow}
                  follower={stick.follower}
                  picking={stick.picking}
                  onPick={() => stick.onPick(item)}
                  onScene={stick.onScene && ((way) => stick.onScene!(item, way))}
                  onLeave={stick.onLeave}
                  onChange={(follow) => stick.onChange(item, follow)}
                  stale={stick.stale(item)}
                />
              )}
              <InspectorCard
                icon={MapPin}
                title="Transform"
                value={count ? `${count} keyframe${count === 1 ? '' : 's'}${item.tracked ? (item.tracked === 'thing' ? ' · following a thing' : ' · following the person') : ''}` : `${Math.round(item.x * 100)} % · ${Math.round(item.y * 100)} %`}
                keyed={all(rows)}
                onReset={() => fresh && update({ x: fresh.x, y: fresh.y, rotation: fresh.rotation, frame: fresh.frame, tilt: undefined, keys: without(rows.map((r) => r.p)), tracked: undefined })}
                resetDisabled={placed.resetDisabled && !moving}
                resetTip={placed.resetTip}
              >
                {rows.map(row)}
                {!item.comp && (
                <LookRow label="Quick place">
              <div className="grid grid-cols-3 gap-1 p-1.5 rounded-lg bg-[#16171b] border border-edge shrink-0" role="group" aria-label="Quick place">
                {[0.15, 0.5, 0.85].flatMap((y) =>
                  [0.2, 0.5, 0.8].map((x) => {
                    const on = Math.abs(item.x - x) < 0.02 && Math.abs(item.y - y) < 0.02;
                    return (
                      <button
                        key={`${x}-${y}`}
                        type="button"
                        onClick={() => update({ x, y })}
                        aria-label={`Place at ${Math.round(x * 100)}% across, ${Math.round(y * 100)}% down`}
                        className={`w-7 h-[18px] rounded-sm cursor-default ${on ? 'bg-violet-400' : 'bg-slate-700 hover:bg-slate-600'}`}
                      />
                    );
                  })
                )}
              </div>
                </LookRow>
                )}
                {!item.comp && tracker && videoUrl && (
                      <div className="flex items-center gap-2 h-7 text-[11px]">
                          <button
                            type="button"
                            onClick={() =>
                              tracker.progress !== null ? tracker.stop() : tracker.run({ url: videoUrl, start: item.start, end: item.end, x: item.x, y: item.y }, (k) => {
                                const { texts: all, onChange: save } = latest.current;
                                if (!all.some((x) => x.id === item.id)) return;
                                save(all.map((x) => (x.id === item.id ? { ...x, keys: normalizeTextKeys({ ...(x.keys ?? {}), x: k.x.map((p) => ({ ...p, e: 'inOut' })), y: k.y.map((p) => ({ ...p, e: 'inOut' })) }), tracked: 'person' } : x)));
                              })
                            }
                            title={tracker.progress !== null ? 'Stop' : 'Find the person in each frame (on this computer) and keep the text where it sits from them, as they move'}
                            className={`h-7 px-2.5 shrink-0 rounded-lg border cursor-default ${tracker.progress !== null ? 'border-edge text-slate-200 hover:bg-white/5' : 'border-violet-400/60 text-violet-100 hover:bg-violet-500/15'}`}
                          >
                            <StableLabel at={tracker.progress !== null ? 1 : 0} className="tabular-nums">{['Follow the person', `Looking ${String(Math.round((tracker.progress ?? 0) * 100)).padStart(3, '\u2007')} % · Stop`]}</StableLabel>
                          </button>
                        {/* What came of it, in the hint's own place */}
                        <span role="status" className={`flex-1 min-w-0 line-clamp-2 leading-[14px] ${tracker.note ? 'text-slate-300' : 'text-slate-500'}`} title={tracker.note ?? undefined}>{tracker.note ?? 'sets Position X and Y'}</span>
                      </div>
                    )}
                {!titleDef && !item.icon && !item.comp && (
                  <>
                    <LookChoice
                      label="Box"
                      value={item.frame ? (item.frame.h ? 'fixed' : 'width') : 'auto'}
                      options={[
                        ['auto', 'Auto', 'The box is the text’s own size, as before'],
                        ['width', 'Wrap', 'A set width: the lines wrap at it, the box grows down'],
                        ['fixed', 'Fixed', 'A set width and height: the text gets smaller until it fits'],
                      ]}
                      onChange={(mode) =>
                        update({
                          frame:
                            mode === 'auto'
                              ? undefined
                              : mode === 'width'
                                ? { ...(item.frame ?? {}), w: item.frame?.w ?? 0.6, h: undefined }
                                : { ...(item.frame ?? {}), w: item.frame?.w ?? 0.6, h: item.frame?.h ?? 0.3 },
                        })
                      }
                      dirty={Boolean(item.frame)}
                      onReset={() => update({ frame: undefined })}
                    />
                    {item.frame && (
                      <>
                        <LookSlider
                          label="Width"
                          value={item.frame.w}
                          min={5}
                          max={100}
                          step={0.5}
                          scale={100}
                          digits={1}
                          unit=" %"
                          onChange={(w) => update({ frame: { ...item.frame!, w } })}
                        />
                        {item.frame.h !== undefined && (
                          <LookSlider
                            label="Height"
                            value={item.frame.h}
                            min={3}
                            max={100}
                            step={0.5}
                            scale={100}
                            digits={1}
                            unit=" %"
                            onChange={(h) => update({ frame: { ...item.frame!, h } })}
                          />
                        )}
                        <LookChoice
                          label="Across"
                          value={item.shade?.align ?? 'center'}
                          options={[
                            ['left', <AlignLeft key="l" className="w-3.5 h-3.5 mx-auto" aria-label="Left" />, 'Lines to the box’s left'],
                            ['center', <AlignCenter key="c" className="w-3.5 h-3.5 mx-auto" aria-label="Centre" />, 'Lines centred in the box'],
                            ['right', <AlignRight key="r" className="w-3.5 h-3.5 mx-auto" aria-label="Right" />, 'Lines to the box’s right'],
                          ]}
                          onChange={(align) => update({ shade: { ...(item.shade ?? {}), align: align === 'center' ? undefined : align } })}
                          dirty={Boolean(item.shade?.align && item.shade.align !== 'center')}
                          onReset={() => update({ shade: { ...(item.shade ?? {}), align: undefined } })}
                        />
                        {item.frame.h !== undefined && (
                          <LookChoice
                            label="Up / down"
                            value={item.frame.valign ?? 'middle'}
                            options={[
                              ['top', <AlignVerticalJustifyStart key="t" className="w-3.5 h-3.5 mx-auto" aria-label="Top" />, 'Lines at the box’s top'],
                              ['middle', <AlignVerticalJustifyCenter key="m" className="w-3.5 h-3.5 mx-auto" aria-label="Middle" />, 'Lines in the box’s middle'],
                              ['bottom', <AlignVerticalJustifyEnd key="b" className="w-3.5 h-3.5 mx-auto" aria-label="Bottom" />, 'Lines at the box’s bottom'],
                            ]}
                            onChange={(valign) => update({ frame: { ...item.frame!, valign: valign === 'middle' ? undefined : valign } })}
                            dirty={Boolean(item.frame.valign && item.frame.valign !== 'middle')}
                            onReset={() => update({ frame: { ...item.frame!, valign: undefined } })}
                          />
                        )}
                        <LookSlider
                          label="Padding"
                          value={item.frame.pad ?? 0}
                          min={0}
                          max={2}
                          step={0.05}
                          digits={2}
                          unit=" em"
                          onChange={(pad) => update({ frame: { ...item.frame!, pad: pad || undefined } })}
                          dirty={Boolean(item.frame.pad)}
                          onReset={() => update({ frame: { ...item.frame!, pad: undefined } })}
                        />
                      </>
                    )}
                  </>
                )}
                <p className="text-[11px] text-slate-500">
                  {item.comp ? 'On the picture: drag to move, corners to size all of it. Its lines are sized under Text, its shapes under Style.' : item.icon ? 'On the picture: drag to move, corners to size it, the knob above to turn.' : `On the picture: drag to move, corners to size the text (Shift: all of it), ${titleDef ? '' : 'sides for the box, '}the knob above to turn, double-click to type.`}
                </p>
              </InspectorCard>
              {!item.comp && (
              <InspectorCard
                icon={Eye}
                title="Opacity and glow"
                value={showing ? 'Keyframed' : 'As it is'}
                keyed={all(SHOWS)}
                onReset={() => update({ keys: without(SHOWS.map((r) => r.p)) })}
                resetDisabled={!showing}
                resetTip="All of it shows, sharp, with no glow of its own"
              >
                {SHOWS.map(row)}
              </InspectorCard>
              )}
              </>
            );
          })()}

          {show('time') && (
          <InspectorCard icon={Clock} title="When" value={`${clock(item.start)} – ${clock(item.end)}`}>
            <div className="grid grid-cols-2 gap-2">
              {timeBox('start')}
              {timeBox('end')}
            </div>
          </InspectorCard>
          )}

          {show('text') && (
          <div className="flex gap-2 pb-2">
            <button
              type="button"
              onClick={() => {
                const copy = { ...item, id: `${item.id}c${Date.now().toString(36)}`, start: item.end, end: item.end + (item.end - item.start) };
                onChange([...texts, copy].sort((a, b) => a.start - b.start));
                onSelect(copy.id);
              }}
              className="h-8 px-3 rounded-lg border border-[#2a2c32] bg-[#16171b] text-[12px] text-slate-200 hover:border-slate-500 flex items-center gap-1.5 cursor-default"
            >
              <Copy className="w-3.5 h-3.5" /> Duplicate after
            </button>
            <span className="flex-1" />
            <button
              type="button"
              onClick={() => {
                onChange(texts.filter((t) => t.id !== item.id));
                onSelect(null);
              }}
              title="Delete this text (Delete key)"
              className="h-8 px-3 rounded-lg border border-[#2a2c32] bg-[#16171b] text-[12px] text-rose-300 hover:border-rose-400/60 hover:text-rose-200 flex items-center gap-1.5 cursor-default"
            >
              <Trash2 className="w-3.5 h-3.5" /> Delete
            </button>
          </div>
          )}
        </>
      )}
    </div>
  );
};
