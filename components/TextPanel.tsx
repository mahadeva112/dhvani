import {createPortal} from 'react-dom';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlignCenter, AlignLeft, AlignRight, AlignVerticalJustifyCenter, AlignVerticalJustifyEnd, AlignVerticalJustifyStart, Ban, CaseSensitive, Clock, Copy, Layers, LayoutTemplate, MapPin, Minus, Play, Plus, Trash2, Type, Waves, X } from 'lucide-react';
import { InspectorCard, InspectorRange, InspectorRow, InspectorToggle, Segmented, Swatches } from './InspectorCard';
import { WordMotionCard } from './WordMotionCard';
import { Select } from './Select';
import type { TextTracker } from './AutoTools';
import { readLottie, type TextLottie } from '../services/lottieLayer';
import { MotionPresetGallery } from './MotionPresetGallery';
import { CompEditor } from './CompEditor';
import type { Comp } from '../services/comp/model';
import { textScript } from '../services/fontScript';
import { MotionTuneCards } from './MotionTuneCards';
import { KeyedRange, type KeyControl } from './KeyedRange';
import { startCardDrag } from './LibraryMarks';
import { FontSelect } from './FontSelect';
import { TextMotionCanvas } from './TextMotionCanvas';
import { TitlePartsCard } from './TitlePartsCard';
import { MyTextPresets } from './MyTextPresets';
import { MotionAmountRows } from './MotionAmountRows';
import { LookChoice, LookSlider, TextLookSections } from './TextLookSections';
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
  freeTextRow,
  newTitleItem,
  hasTextKey,
  normalizeTextKeys,
  setTextKey,
  textHasShapes,
  motionAmountKeys,
  textKeyAt,
  type TextKeyParam,
  type TextIn,
  type TextItem,
  type TextLoop,
  type TextMotionDef,
  type TextOut,
} from '../services/textOverlay';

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
const MotionSlot: React.FC<{ kind: MotionKind; def: TextMotionDef<string>; seconds: string; open: boolean; onOpen: () => void }> = ({ kind, def, seconds, open, onOpen }) => {
  const sample = useMemo(() => motionSample(kind, def, 34), [kind, def]);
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

/** A text of one look, as it would be added: drawn by the very drawing the preview and the MP4 use. */
const TextLookTile: React.FC<{ look: (typeof TEXT_EFFECTS)[number]; onAdd: () => void }> = ({ look, onAdd }) => {
  const [hover, setHover] = useState(false);
  const sample = useMemo<TextItem>(
    () => ({ ...newTextItem(0, 10, `look-${look.id}`), text: 'Text', effect: look.id, color: look.color, accent: look.accent, size: 26, x: 0.5, y: 0.56, start: 0, end: 2.2, animIn: 'none', animOut: 'none', loop: 'none' }),
    [look]
  );
  return (
    <button
      type="button"
      onClick={onAdd}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => setHover(false)}
      title={`Add a ${look.label} text at the playhead`}
      data-lib-card={`textlook:${look.id}`}
      draggable
      onDragStart={(e) => startCardDrag(e, `textlook:${look.id}`)}
      className="group text-left cursor-default min-w-0"
    >
      <span className="relative block rounded-lg border border-edge group-hover:border-slate-500 overflow-hidden">
        <TextMotionCanvas item={sample} playing={hover} className="block w-full aspect-video" />
      </span>
      <span className="block mt-1 px-0.5 text-[11px] truncate text-slate-400 group-hover:text-slate-100">{look.label}</span>
    </button>
  );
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
  /** Only the add buttons and the list ('list'), or only the picked text's settings ('editor'); both when left out. */
  part?: 'list' | 'editor';
  /** In the editor: the words, look, layer, place and time ('text'), or only In, Loop and Out ('animation'); both when left out. */
  /** The Inspector's tab: the words and their look, where it sits, its animation, or when it shows; all of them when left out. */
  section?: 'text' | 'position' | 'animation' | 'time';
  /** Track: the text follows the person in the picture (its x and y keys), looking on this computer. */
  tracker?: TextTracker;
  videoUrl?: string | null;
}> = ({ texts, selectedId, onSelect, onChange, playhead, total, onSeek, onPlayFrom, part, section, tracker, videoUrl }) => {
  const item = texts.find((t) => t.id === selectedId) ?? null;
  // Track lands its keys seconds later: on the texts as they are then, not as they were when it started.
  const latest = useRef({ texts, onChange });
  latest.current = { texts, onChange };
  const [kind, setKind] = useState<MotionKind>('in');
  const [family, setFamily] = useState('All');
  const titleDef = item && item.title !== 'none' ? TEXT_TITLES.find((d) => d.id === item.title) ?? null : null;
  const show = (tab: NonNullable<typeof section>) => !section || section === tab;
  /** What ↺ puts a section back to: the title as it comes, else a new text. */
  const fresh = item ? (titleDef ? newTitleItem(titleDef, item.start, total, item.id) : newTextItem(item.start, total, item.id)) : null;
  const resetOf = (keys: (keyof TextItem)[], tip: string) => ({
    onReset: () => fresh && update(Object.fromEntries(keys.map((k) => [k, fresh[k]])) as Partial<TextItem>),
    resetDisabled: !fresh || !item || keys.every((k) => item[k] === fresh[k]),
    resetTip: tip,
  });
  const update = (patch: Partial<TextItem>) => item && onChange(texts.map((t) => (t.id === item.id ? { ...t, ...patch } : t)));
  const add = (look?: (typeof TEXT_EFFECTS)[number]) => {
    const fresh = newTextItem(playhead, total);
    // Below the texts already shown then, not on top of them.
    const made = { ...fresh, x: 0.5, y: freeTextRow(texts, fresh.start, fresh.end), ...(look && { effect: look.id, color: look.color, accent: look.accent }) };
    onChange([...texts, made].sort((a, b) => a.start - b.start));
    onSelect(made.id);
  };
  /** A Lottie (.json) as a text with no words: the animation at the playhead, as long as it plays once (at least 2 s). */
  const lottiePicker = useRef<HTMLInputElement>(null);
  const [lottieNote, setLottieNote] = useState('');
  const addLottie = async (file: File) => {
    setLottieNote('');
    let lottie: TextLottie | null = null;
    try {
      lottie = readLottie(JSON.parse(await file.text()), file.name.replace(/\.json$/i, ''));
    } catch {
      lottie = null;
    }
    if (!lottie) return setLottieNote(`${file.name} is not a Lottie animation (a Bodymovin / LottieFiles .json).`);
    const fresh = newTextItem(playhead, total);
    const length = Math.max(2, Math.min(60, lottie.frames / lottie.fps));
    const made: TextItem = { ...fresh, text: ' ', x: 0.5, y: 0.5, size: 10, end: Math.min(total || Infinity, fresh.start + length), animIn: 'none', animOut: 'none', lottie: { ...lottie, loop: true } };
    onChange([...texts, made].sort((a, b) => a.start - b.start));
    onSelect(made.id);
  };
  /** A motion comp (a preset, a blank one or a Lottie opened as layers) as a text with no words, at the playhead for its own length. */
  const addComp = (comp: Comp, words: string) => {
    const fresh = newTextItem(playhead, total);
    const made: TextItem = { ...fresh, text: ' ', sub: words, x: 0.5, y: 0.5, end: Math.min(total || Infinity, fresh.start + comp.duration), animIn: 'none', animOut: 'none', comp };
    onChange([...texts, made].sort((a, b) => a.start - b.start));
    onSelect(made.id);
  };
  const [compOpen, setCompOpen] = useState(false);
  const nudgeTime = (edge: 'start' | 'end', delta: number) => {
    if (!item) return;
    if (edge === 'start') update({ start: Math.max(0, Math.min(item.end - 0.2, item.start + delta)) });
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
    const id = !item ? 'none' : k === 'in' ? item.animIn : k === 'out' ? item.animOut : item.loop;
    return MOTIONS[k].find((m) => m.id === id) ?? MOTIONS[k][0];
  };
  const pickMotion = (k: MotionKind, id: string) => {
    // A new motion starts as it is made: the numbers set for the last one do not carry over.
    const amounts = item?.amounts?.[k] ? { ...item.amounts, [k]: undefined } : item?.amounts;
    const kept = amounts && (amounts.in || amounts.out || amounts.loop) ? amounts : undefined;
    update({ ...(k === 'in' ? { animIn: id as TextIn } : k === 'out' ? { animOut: id as TextOut } : { loop: id as TextLoop }), amounts: kept });
  };
  const families = [...new Set(MOTIONS[kind].map((m) => m.family))];
  const listed = MOTIONS[kind].filter((m) => family === 'All' || m.family === family);

  return (
    <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden custom-scrollbar flex flex-col gap-3 pr-0.5 [&>*]:shrink-0">
      {part !== 'editor' && (
      <>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => add()}
          title="Add a text at the playhead"
          className="h-9 px-3 rounded-lg bg-violet-600 hover:bg-violet-500 text-[12.5px] font-semibold text-white flex items-center gap-1.5 cursor-default"
        >
          <Plus className="w-4 h-4" /> Add text
        </button>
        <button
          type="button"
          onClick={() => lottiePicker.current?.click()}
          title="Add a Lottie animation (.json from After Effects / LottieFiles) at the playhead"
          className="h-9 px-3 rounded-lg border border-violet-400/60 text-[12.5px] text-violet-100 hover:bg-violet-500/15 flex items-center gap-1.5 cursor-default"
        >
          <Plus className="w-4 h-4" /> Lottie
        </button>
        <input
          ref={lottiePicker}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void addLottie(file);
          }}
        />
        <span className="text-[11px] text-slate-500">
          at the playhead <span className="font-mono text-slate-300">{clock(playhead)}</span>
        </span>
      </div>
      {lottieNote && <p className="text-[11px] text-amber-300">{lottieNote}</p>}

      <MotionPresetGallery onAdd={addComp} />

      {/* The Library holds things to add, not the project's own texts (2026-12-19): a text of each look; the texts themselves are on the T lanes */}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-x-2 gap-y-1.5">
        {TEXT_EFFECTS.map((e) => (
          <TextLookTile key={e.id} look={e} onAdd={() => add(e)} />
        ))}
      </div>
      </>
      )}

      {part !== 'list' && item && item.comp && (
        <div className="rounded-xl border border-violet-400/40 p-3 flex flex-col gap-2 bg-[linear-gradient(180deg,rgba(139,92,246,.1),#0f1013_60%)]">
          <span className="text-[12.5px] font-semibold text-violet-100">Motion comp</span>
          <span className="text-[11px] text-slate-400">
            {item.comp.layers.length} layers · {item.comp.duration.toFixed(1)} s · {item.comp.w}×{item.comp.h}
          </span>
          <button type="button" onClick={() => setCompOpen(true)} className="h-8 rounded-lg bg-violet-600 hover:bg-violet-500 text-[12.5px] font-semibold text-white cursor-default">
            Open comp editor
          </button>
          <button type="button" onClick={() => update({ end: item.start + item.comp!.duration })} className="text-[11px] text-violet-300 hover:text-violet-200 cursor-default text-left">
            Show for the comp's length ({item.comp.duration.toFixed(1)} s)
          </button>
          {compOpen && createPortal(<CompEditor comp={item.comp} words={item.sub} title={item.sub || 'Motion comp'} onChange={(comp) => update({ comp })} onClose={() => setCompOpen(false)} />, document.body)}
        </div>
      )}

      {part !== 'list' && item && !item.comp && (
        <>
          {show('text') && (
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
              onApply={(id) => update({ preset: id || undefined })}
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
          <InspectorCard
            icon={Waves}
            title="Animation"
            {...resetOf(['animIn', 'animOut', 'loop', 'animSeconds', 'outSeconds', 'loopSpeed', 'amounts'], titleDef ? 'As the title comes' : 'As a new text comes in and goes')}
            value={`${motionOf('in').label} · ${motionOf('loop').id === 'none' ? 'no loop' : motionOf('loop').label} · ${motionOf('out').label}`}
          >
            <div className="grid grid-cols-3 gap-2">
              {(['in', 'loop', 'out'] as const).map((k) => (
                <MotionSlot
                  key={k}
                  kind={k}
                  def={motionOf(k)}
                  seconds={k === 'in' ? `${item.animSeconds.toFixed(1)} s` : k === 'out' ? `${item.outSeconds.toFixed(1)} s` : `${item.loopSpeed}×`}
                  open={kind === k}
                  onOpen={() => {
                    setKind(k);
                    setFamily('All');
                  }}
                />
              ))}
            </div>
            {(item.animIn !== 'none' || item.animOut !== 'none' || item.loop !== 'none') && (
              <button
                type="button"
                onClick={() => update({ animIn: 'none', animOut: 'none', loop: 'none' })}
                title="No motion in, out or while it shows: the text simply appears and goes"
                className="self-start h-6 px-2.5 rounded-md border border-edge text-[11.5px] text-slate-300 hover:text-white hover:border-slate-500 cursor-default inline-flex items-center gap-1.5"
              >
                <Ban className="w-3 h-3" />
                No motion
              </button>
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
                        : { ...t, animIn: item.animIn, animOut: item.animOut, loop: item.loop, animSeconds: item.animSeconds, outSeconds: item.outSeconds, loopSpeed: item.loopSpeed, amounts: item.amounts }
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

          {show('text') && !titleDef && textScript(item.text) && (
            <InspectorCard icon={Type} title={`${textScript(item.text)!.name} letters`} value={item.scriptFont ?? 'as the font has them'} onReset={() => update({ scriptFont: undefined })} resetDisabled={!item.scriptFont} resetTip="The usual Indian-letter font">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-[84px] shrink-0 text-right text-[11px] text-slate-400">Drawn in</span>
                <FontSelect value={item.scriptFont ?? ''} onChange={(scriptFont) => update({ scriptFont: scriptFont || undefined })} ariaLabel={`Font for the ${textScript(item.text)!.name} letters`} sample={item.text} className="flex-1 min-w-0" />
              </div>
              <p className="text-[11px] text-slate-500 leading-snug">For a font with Latin letters only (Arial Black, Impact, Times): its {textScript(item.text)!.name} letters come out in this one, its Latin ones stay as they are.</p>
            </InspectorCard>
          )}

          {show('text') && !titleDef && (
            <TextLookSections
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

          {show('text') && !titleDef && <WordMotionCard item={item} at={playhead - item.start} onChange={(words) => update({ words })} onSeek={onSeek} />}

          {show('text') && titleDef && (
          <InspectorCard
            icon={CaseSensitive}
            title="Font and colour"
            value={`${item.font} · ${item.bold ? 'bold' : 'regular'} · ${item.size.toFixed(1)} %`}
            {...resetOf(['font', 'bold', 'size', 'shapeSize', 'color', 'accent'], titleDef ? 'Font, size and colours as the title comes' : 'Font, size and colours of a new text')}
          >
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
            <InspectorRow label="Colour">
              <Swatches label="Text colour" value={item.color} colors={['#ffffff', '#fde047', '#f472b6', '#38bdf8', '#111111']} onChange={(color) => update({ color })} />
            </InspectorRow>
            <InspectorRow label={titleDef ? 'Title colour' : 'Effect colour'}>
              <Swatches label="Effect colour" value={item.accent} colors={['#7c3aed', '#d946ef', '#0ea5e9', '#b45309', '#000000']} onChange={(accent) => update({ accent })} />
            </InspectorRow>
          </InspectorCard>
          )}

          {show('text') && titleDef && <TitlePartsCard item={item} onTune={(titleTune) => update({ titleTune })} />}

          {part === 'editor' && show('text') && <MyTextPresets card item={item} onApply={(next) => update(next)} keep={{ look: true, motion: true }} />}

          {show('position') && (
          <InspectorCard
            icon={MapPin}
            title="Transform"
            value={`${Math.round(item.x * 100)} % · ${Math.round(item.y * 100)} %${item.frame ? ` · box ${Math.round(item.frame.w * 100)} × ${item.frame.h ? Math.round(item.frame.h * 100) : 'auto'}` : ''}${item.rotation ? ` · ${item.rotation}°` : ''}`}
            {...resetOf(['x', 'y', 'rotation', 'frame'], titleDef ? 'Where the title comes, upright, its own size' : 'Where a new text goes, upright, its own size')}
          >
            <div className="flex gap-3 items-center">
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
              <div className="flex-1 min-w-0 flex flex-col gap-2">
                <LookSlider label="X" value={item.x} min={0} max={100} step={0.5} scale={100} digits={1} unit=" %" onChange={(x) => update({ x })} />
                <LookSlider label="Y" value={item.y} min={0} max={100} step={0.5} scale={100} digits={1} unit=" %" onChange={(y) => update({ y })} />
              </div>
            </div>
            <LookSlider
              label="Rotation"
              value={item.rotation ?? 0}
              min={-180}
              max={180}
              step={0.5}
              digits={1}
              unit="°"
              onChange={(rotation) => update({ rotation: rotation || undefined })}
              dirty={Boolean(item.rotation)}
              onReset={() => update({ rotation: undefined })}
            />
            {!titleDef && (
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
              On the picture: drag to move, corners to size the text (Shift: all of it), {titleDef ? '' : 'sides for the box, '}the knob above to turn, double-click to type.
            </p>
          </InspectorCard>
          )}

          {show('position') && (() => {
            // Keyframes at the playhead (seconds into the text); outside the text they are set at its nearer end.
            const t = Math.round(Math.min(item.end - item.start, Math.max(0, playhead - item.start)) * 1000) / 1000;
            const keys = item.keys;
            const count = keys ? Object.values(keys).reduce((n, l) => n + (l?.length ?? 0), 0) : 0;
            const ROWS: { p: TextKeyParam; label: string; min: number; max: number; step: number; base: number; shown: (v: number) => string }[] = [
              { p: 'x', label: 'Across', min: -0.2, max: 1.2, step: 0.005, base: item.x, shown: (v) => `${Math.round(v * 100)} %` },
              { p: 'y', label: 'Down', min: -0.2, max: 1.2, step: 0.005, base: item.y, shown: (v) => `${Math.round(v * 100)} %` },
              { p: 'scale', label: 'Size', min: 0.1, max: 4, step: 0.01, base: 1, shown: (v) => `${Math.round(v * 100)} %` },
              { p: 'rotation', label: 'Turn', min: -360, max: 360, step: 1, base: 0, shown: (v) => `${Math.round(v)}°` },
              { p: 'opacity', label: 'Shows', min: 0, max: 1, step: 0.01, base: 1, shown: (v) => `${Math.round(v * 100)} %` },
              { p: 'blur', label: 'Softness', min: 0, max: 1, step: 0.01, base: 0, shown: (v) => `${Math.round(v * 100)} %` },
              { p: 'glow', label: 'Glow', min: 0, max: 3, step: 0.05, base: 0, shown: (v) => `${Math.round(v * 100)} %` },
              // 3D: tipped forward or back, turned sideways, as a clip's tilt.
              { p: 'tiltX', label: 'Tilt (3D)', min: -80, max: 80, step: 0.5, base: item.tilt?.x ?? 0, shown: (v) => `${v.toFixed(1)}°` },
              { p: 'tiltY', label: 'Turn (3D)', min: -80, max: 80, step: 0.5, base: item.tilt?.y ?? 0, shown: (v) => `${v.toFixed(1)}°` },
            ];
            return (
              <InspectorCard icon={MapPin} title="Keyframes" value={count ? `${count} keyframe${count === 1 ? '' : 's'}${item.tracked ? (item.tracked === 'thing' ? ' · following a thing' : ' · following the person') : ''}` : 'none'} onReset={() => update({ keys: undefined, tracked: undefined })} resetDisabled={!count} resetTip="No keyframes">
                <p className="text-[11px] text-slate-500 leading-snug">Move the playhead, then set a value: it is kept as a keyframe there ({clock(item.start + t)}). Between keyframes the text glides.</p>
                {ROWS.map((r) => {
                  const on = hasTextKey(keys, r.p, t);
                  const value = textKeyAt(keys?.[r.p], t, r.base);
                  const list = keys?.[r.p] ?? [];
                  const before = [...list].reverse().find((k) => k.t < t - 0.02);
                  const after = list.find((k) => k.t > t + 0.02);
                  // The same ‹ ◆ › as a clip's (2026-12-19): moving the slider keeps a keyframe at the playhead, as before.
                  const keyed: KeyControl = {
                    state: list.length === 0 ? 'none' : on ? 'on' : 'off',
                    onToggle: () => update({ keys: on ? setTextKey(keys, r.p, t, null) : setTextKey(keys, r.p, t, value, 'inOut') }),
                    onPrev: before ? () => onSeek(item.start + before.t) : null,
                    onNext: after ? () => onSeek(item.start + after.t) : null,
                    blocked: null,
                    // Right-click ◆: how it goes on to the next keyframe, as a clip's does.
                    ease: on ? (list.find((k) => Math.abs(k.t - t) <= 0.02)?.e ?? 'linear') : null,
                    onEase: on ? (e) => update({ keys: setTextKey(keys, r.p, t, value, e) }) : null,
                  };
                  return (
                    <KeyedRange
                      key={r.p}
                      label={r.label}
                      value={value}
                      min={r.min}
                      max={r.max}
                      step={r.step}
                      shown={r.shown(value)}
                      onChange={(v) => update({ keys: setTextKey(keys, r.p, t, v, 'inOut'), tracked: r.p === 'x' || r.p === 'y' ? undefined : item.tracked })}
                      keyed={keyed}
                    />
                  );
                })}
                {tracker && videoUrl && (
                  <div className="flex items-center gap-2 text-[11px]">
                    {tracker.progress !== null ? (
                      <button type="button" onClick={tracker.stop} className="h-7 px-2.5 rounded-lg border border-edge text-slate-200 hover:bg-white/5 cursor-default">
                        Looking {Math.round(tracker.progress * 100)} % · Stop
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          tracker.run({ url: videoUrl, start: item.start, end: item.end, x: item.x, y: item.y }, (k) => {
                            const { texts: all, onChange: save } = latest.current;
                            if (!all.some((x) => x.id === item.id)) return;
                            save(all.map((x) => (x.id === item.id ? { ...x, keys: normalizeTextKeys({ ...(x.keys ?? {}), x: k.x.map((p) => ({ ...p, e: 'inOut' })), y: k.y.map((p) => ({ ...p, e: 'inOut' })) }), tracked: 'person' } : x)));
                          })
                        }
                        title="Find the person in each frame (on this computer) and keep the text where it sits from them, as they move"
                        className="h-7 px-2.5 rounded-lg border border-violet-400/60 text-violet-100 hover:bg-violet-500/15 cursor-default"
                      >
                        Follow the person
                      </button>
                    )}
                    {tracker.progress === null && (
                      <button
                        type="button"
                        onClick={() =>
                          tracker.run({ url: videoUrl, start: item.start, end: item.end, x: item.x, y: item.y, mode: 'spot' }, (k) => {
                            const { texts: all, onChange: save } = latest.current;
                            if (!all.some((x) => x.id === item.id)) return;
                            save(all.map((x) => (x.id === item.id ? { ...x, keys: normalizeTextKeys({ ...(x.keys ?? {}), x: k.x, y: k.y }), tracked: 'thing' } : x)));
                          })
                        }
                        title="Put the text on a thing (a hand, a ball, a sign) at its start, then this keeps it on that thing as it moves"
                        className="h-7 px-2.5 rounded-lg border border-violet-400/60 text-violet-100 hover:bg-violet-500/15 cursor-default"
                      >
                        Follow the thing under it
                      </button>
                    )}
                    <span className="text-slate-500 truncate">sets Across and Down</span>
                  </div>
                )}
                {tracker?.note && <p className="text-[10.5px] leading-snug text-slate-400">{tracker.note}</p>}
              </InspectorCard>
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
