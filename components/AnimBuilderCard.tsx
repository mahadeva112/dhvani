import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Copy, Eye, EyeOff, Hammer, Plus, RefreshCw, Shuffle, Trash2 } from 'lucide-react';
import { InspectorCard, Segmented } from './InspectorCard';
import { LookChoice, LookColor, LookRow, LookSlider, NumBox } from './TextLookSections';
import { Select } from './Select';
import { CurveEdit } from './MotionTuneCards';
import { TextMotionCanvas } from './TextMotionCanvas';
import { EASE, type Bezier } from '../services/motion/anim';
import { PRESETS, presetById } from '../services/motion/play';
import {
  BUILD_PARTS,
  BUILD_PROPS,
  EASE_KINDS,
  EASE_WAYS,
  TINT_COLOUR,
  buildLimits,
  buildProp,
  buildUnitMs,
  easeAt,
  easeParts,
  newLayer,
  normalizeAnim,
  starterAnim,
  type BuildAnim,
  type BuildBy,
  type BuildEase,
  type BuildLayer,
  type BuildOrder,
  type BuildPart,
  type BuildProp,
  type BuildValue,
  type TextBuild,
} from '../services/motion/build';
import type { TextItem } from '../services/textOverlay';

/*
 * The Inspector's Animation builder: a way in, a movement and a way out made of
 * layers (services/motion/build.ts), each open to be changed. Start from any
 * of the ready ones or from nothing; say what moves (letters, words, lines,
 * the whole text), who goes first and how fast; and set each layer's values,
 * its place in time (drag its bar) and its curve.
 */

const PART_LABEL: Record<BuildPart, string> = { in: 'In', loop: 'While it shows', out: 'Out' };
const PART_FAMILY: Record<BuildPart, string> = { in: 'Ways in', loop: 'Emphasis', out: 'Ways out' };
const BY: [BuildBy, string, string][] = [
  ['letters', 'Letters', 'Each letter in turn (joined letters stay together)'],
  ['words', 'Words', 'Each word in turn'],
  ['lines', 'Lines', 'Each line in turn'],
  ['whole', 'All', 'The whole text at once'],
];
const ORDER: [BuildOrder, string, string][] = [
  ['start', 'Start', 'The first one first'],
  ['end', 'End', 'The last one first'],
  ['center', 'Middle', 'From the middle out to both ends'],
  ['edges', 'Edges', 'From both ends in to the middle'],
  ['random', 'Mix', 'In a shuffled order'],
];
const DEEP = new Set<BuildProp>(['z', 'tiltX', 'tiltY']);
const COLOURS = ['#fbbf24', '#f97316', '#ef4444', '#ec4899', '#a78bfa', '#38bdf8', '#22c55e', '#ffffff'];
const iconButton = 'w-[22px] h-[22px] shrink-0 rounded-[3px] grid place-items-center text-slate-500 hover:text-slate-100 hover:bg-white/[0.06] cursor-default disabled:opacity-40';
const plainButton = 'h-[26px] px-2.5 rounded-[3px] border border-[#2a2c32] bg-[#16171b] text-slate-200 hover:border-slate-500 text-[11px] flex items-center gap-1.5 cursor-default whitespace-nowrap disabled:opacity-40';

const middle = (v: BuildValue) => (typeof v === 'number' ? v : (v[0] + v[1]) / 2);
/** A value as it reads: "80 %", "−45°", "−100…100 %". */
const reads = (v: BuildValue, prop: BuildProp) => {
  const { unit } = buildProp(prop);
  const one = (n: number) => String(Math.round(unit === '%' ? n * 100 : n)).replace('-', '−');
  return `${typeof v === 'number' ? one(v) : `${one(v[0])}…${one(v[1])}`}${unit === '%' ? ' %' : unit}`;
};

/* ---------- curves ---------- */

/** A curve drawn small: how far along it is over its time. */
const CurveMark: React.FC<{ ease: BuildEase | undefined }> = ({ ease }) => {
  const d = useMemo(() => {
    const pts = Array.from({ length: 25 }, (_, i) => [i / 24, easeAt(ease, i / 24)]);
    return `M${pts.map(([x, y]) => `${(2 + x * 24).toFixed(1)} ${(14 - y * 10).toFixed(1)}`).join('L')}`;
  }, [ease]);
  return (
    <svg viewBox="0 0 28 18" className="w-7 h-[18px] shrink-0 text-indigo-300" aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
};

const EaseRow: React.FC<{ value: BuildEase | undefined; onChange: (e: BuildEase | undefined) => void; label: string }> = ({ value, onChange, label }) => {
  const own = Array.isArray(value);
  const parts = own ? null : easeParts(typeof value === 'string' ? value : 'linear')!;
  const options = useMemo(
    () => [...EASE_KINDS.map((k) => ({ value: k.id, label: k.label, preview: <CurveMark ease={k.id === 'linear' ? 'linear' : `${k.id}.${parts?.way ?? 'out'}`} /> })), { value: 'own', label: 'Bend by hand', preview: <CurveMark ease={EASE.back} /> }],
    [parts?.way]
  );
  return (
    <>
      <LookRow label="Curve">
        <div className="flex-1 min-w-0">
          <Select
            size="sm"
            className="w-full"
            searchable={false}
            ariaLabel={`${label}: curve`}
            value={own ? 'own' : parts!.kind}
            onChange={(k) => onChange(k === 'own' ? EASE.out : k === 'linear' ? undefined : `${k}.${parts?.way ?? 'out'}`)}
            options={options}
          />
        </div>
      </LookRow>
      {parts && parts.kind !== 'linear' && <LookChoice label="Slow at" value={parts.way} options={EASE_WAYS.map((w) => [w.id, w.label, w.hint] as [typeof w.id, string, string])} onChange={(w) => onChange(`${parts.kind}.${w}`)} />}
      {own && <CurveEdit value={value as unknown as Bezier} onChange={(b) => onChange(b)} label={`${label}: drag the white points`} />}
    </>
  );
};

/* ---------- one layer ---------- */

const ValueRow: React.FC<{ label: string; prop: BuildProp; value: BuildValue; whole: boolean; onChange: (v: BuildValue) => void }> = ({ label, prop, value, whole, onChange }) => {
  const def = buildProp(prop);
  const scale = def.unit === '%' ? 100 : 1;
  const [lo, hi] = buildLimits(prop);
  const box = (v: number, set: (n: number) => void, name: string) => (
    <NumBox label={name} value={v * scale} min={lo * scale} max={hi * scale} step={1} unit={def.unit} onChange={(n) => set(n / scale)} />
  );
  const byChance = Array.isArray(value);
  return (
    <LookRow label={label} tip={byChance ? 'Each one gets a value of its own between these two' : def.hint}>
      {byChance ? (
        <>
          {box(value[0], (n) => onChange([n, value[1]]), `${def.label} ${label.toLowerCase()}, least`)}
          <span className="text-[11px] text-slate-500">to</span>
          {box(value[1], (n) => onChange([value[0], n]), `${def.label} ${label.toLowerCase()}, most`)}
          <span className="flex-1" />
        </>
      ) : (
        <>
          <input
            type="range"
            min={def.min * scale}
            max={def.max * scale}
            step={def.step * scale}
            value={value * scale}
            onChange={(e) => onChange(Number(e.target.value) / scale)}
            aria-label={`${def.label} ${label.toLowerCase()}`}
            className="flex-1 min-w-0 accent-indigo-400"
          />
          {box(value, onChange, `${def.label} ${label.toLowerCase()} value`)}
        </>
      )}
      <button
        type="button"
        aria-pressed={byChance}
        disabled={whole && !byChance}
        onClick={() => {
          if (byChance) return onChange(Math.round(middle(value) * 1000) / 1000);
          // Either way from where it is, about its resting place.
          const far = Math.abs(value - def.rest) || Math.abs(def.start - def.rest);
          const low = Math.max(def.id === 'opacity' || def.id === 'blur' || def.id === 'glow' || def.id === 'tint' || def.id.startsWith('scale') ? 0 : lo, def.rest - far);
          onChange([low, Math.min(hi, def.rest + far)]);
        }}
        title={whole ? 'For letters, words or lines: the whole text is only one' : byChance ? 'The same for every one' : 'A different one for each, by chance'}
        aria-label={`${def.label} ${label.toLowerCase()}: by chance`}
        className={`${iconButton} ${byChance ? 'text-indigo-300! bg-indigo-500/15' : ''}`}
      >
        <Shuffle className="w-3 h-3" />
      </button>
    </LookRow>
  );
};

const LayerRow: React.FC<{
  layer: BuildLayer;
  /** The scale of the time bars, ms. */
  span: number;
  whole: boolean;
  loop: boolean;
  open: boolean;
  onOpen: () => void;
  onChange: (l: BuildLayer) => void;
  onCopy: () => void;
  onRemove: () => void;
}> = ({ layer, span, whole, loop, open, onOpen, onChange, onCopy, onRemove }) => {
  const def = buildProp(layer.prop);
  const track = useRef<HTMLDivElement>(null);
  const delay = layer.delay ?? 0;
  const set = (patch: Partial<BuildLayer>) => {
    const next = { ...layer, ...patch };
    for (const k of Object.keys(next) as (keyof BuildLayer)[]) if (next[k] === undefined) delete next[k];
    onChange(next);
  };
  /** Drags the bar (its start) or its right end (its length), in steps of 10 ms. */
  const drag = (what: 'move' | 'end') => (e: React.PointerEvent) => {
    if (e.button !== 0 || !track.current) return;
    e.preventDefault();
    e.stopPropagation();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const perPx = span / Math.max(1, track.current.clientWidth);
    const x0 = e.clientX;
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientX - x0) < 3) return;
      moved = true;
      const by = Math.round(((ev.clientX - x0) * perPx) / 10) * 10;
      if (what === 'move') set({ delay: Math.max(0, delay + by) || undefined });
      else set({ ms: Math.max(20, layer.ms + by) });
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      if (!moved && what === 'move') onOpen();
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  };
  return (
    <div className={`rounded-[3px] border ${open ? 'border-slate-600 bg-white/[0.02]' : 'border-[#2a2c32]'} ${layer.off ? 'opacity-50' : ''}`} data-build-layer={layer.prop}>
      <div className="flex items-center gap-1 h-[28px] pl-1 pr-0.5 min-w-0">
        <button type="button" onClick={onOpen} aria-expanded={open} title={`${def.hint}. Click to ${open ? 'close' : 'change'}`} className="w-[96px] shrink-0 h-full flex items-center gap-1 min-w-0 text-left cursor-default">
          <ChevronDown className={`w-3 h-3 shrink-0 text-slate-500 ${open ? '' : '-rotate-90'}`} />
          <span className="text-[11px] text-slate-200 truncate">{def.label}</span>
        </button>
        <div ref={track} className="relative flex-1 min-w-[40px] h-[16px] rounded-[2px] bg-black/40">
          <div
            onPointerDown={drag('move')}
            title={`${reads(layer.from, layer.prop)} → ${reads(layer.to, layer.prop)}, ${delay ? `from ${delay} ms, ` : ''}for ${layer.ms} ms. Drag to start it sooner or later, its right end for its length`}
            className="absolute top-0 bottom-0 rounded-[2px] bg-indigo-500/55 hover:bg-indigo-500/75 touch-none"
            style={{ left: `${(delay / span) * 100}%`, width: `max(6px, ${(layer.ms / span) * 100}%)` }}
          >
            <span onPointerDown={drag('end')} className="absolute right-0 top-0 bottom-0 w-[6px] cursor-ew-resize touch-none" />
          </div>
        </div>
        <button type="button" onClick={() => set({ off: layer.off ? undefined : true })} aria-pressed={!layer.off} title={layer.off ? 'Bring it back' : 'Leave it out for now'} aria-label={`${def.label}: ${layer.off ? 'bring back' : 'leave out'}`} className={iconButton}>
          {layer.off ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
        </button>
        <button type="button" onClick={onRemove} title="Remove this layer" aria-label={`Remove ${def.label}`} className={`${iconButton} hover:text-rose-300!`}>
          <Trash2 className="w-3 h-3" />
        </button>
      </div>
      {open && (
        <div className="flex flex-col gap-1.5 px-1.5 pb-2 pt-0.5">
          <ValueRow label="From" prop={layer.prop} value={layer.from} whole={whole} onChange={(from) => set({ from })} />
          <ValueRow label="To" prop={layer.prop} value={layer.to} whole={whole} onChange={(to) => set({ to })} />
          {layer.prop === 'tint' && <LookColor label="Colour" value={layer.color ?? TINT_COLOUR} colors={COLOURS} onChange={(color) => set({ color })} />}
          <LookSlider label="Starts at" value={delay} min={0} max={3000} step={10} unit=" ms" onChange={(v) => set({ delay: v || undefined })} dirty={delay > 0} onReset={() => set({ delay: undefined })} />
          <LookSlider label="Length" value={layer.ms} min={20} max={3000} step={10} unit=" ms" onChange={(ms) => set({ ms })} />
          <EaseRow value={layer.ease} onChange={(ease) => set({ ease })} label={def.label} />
          {!whole && (
            <LookSlider
              label="Late by up to"
              value={layer.jitter ?? 0}
              min={0}
              max={1000}
              step={10}
              unit=" ms"
              onChange={(v) => set({ jitter: v || undefined })}
              dirty={Boolean(layer.jitter)}
              onReset={() => set({ jitter: undefined })}
            />
          )}
          <button type="button" onClick={onCopy} title={loop ? 'Another layer after this one, going back: a movement and its return' : 'Another layer after this one, going on from where it ends'} className={`${plainButton} self-start`}>
            <Copy className="w-3 h-3" /> {loop ? 'Then back again' : 'Then another'}
          </button>
        </div>
      )}
    </div>
  );
};

/* ---------- where it turns about ---------- */

const PivotRow: React.FC<{ value: BuildAnim['pivot']; onChange: (p: BuildAnim['pivot']) => void }> = ({ value, onChange }) => {
  const [x, y] = value ?? [0.5, 0.5];
  const names = [
    ['Top left', 'Top', 'Top right'],
    ['Left', 'Middle', 'Right'],
    ['Bottom left', 'Bottom', 'Bottom right'],
  ];
  return (
    <LookRow label="Turns about" tip="The point it grows, slants and turns about">
      <span role="group" aria-label="Turns about" className="grid grid-cols-3 gap-[3px] p-1 rounded-[3px] border border-[#2a2c32] bg-[#0b0c0e]">
        {names.flatMap((row, j) =>
          row.map((name, i) => {
            const on = Math.abs(x - i / 2) < 0.01 && Math.abs(y - j / 2) < 0.01;
            return (
              <button
                key={name}
                type="button"
                aria-pressed={on}
                aria-label={name}
                title={name}
                onClick={() => onChange(i === 1 && j === 1 ? undefined : [i / 2, j / 2])}
                className={`w-[14px] h-[10px] rounded-[2px] cursor-default ${on ? 'bg-indigo-400' : 'bg-slate-700 hover:bg-slate-500'}`}
              />
            );
          })
        )}
      </span>
    </LookRow>
  );
};

/* ---------- the card ---------- */

export const AnimBuilderCard: React.FC<{
  build: TextBuild | undefined;
  onChange: (part: BuildPart, anim: BuildAnim | null) => void;
  /** The text it plays on in the card's small picture: the picked one, or a caption's words in the captions' look. */
  sample: TextItem;
  /** A ready-made title is drawn whole: letters, words and lines cannot move apart. */
  wholeOnly?: boolean;
  open?: boolean;
}> = ({ build, onChange, sample, wholeOnly = false, open }) => {
  const [part, setPart] = useState<BuildPart>(() => BUILD_PARTS.find((p) => build?.[p]) ?? 'in');
  const [openLayer, setOpenLayer] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const anim = build?.[part];
  // A ready one picked in the Library shows its own part.
  const shown = useRef(build);
  /** The ready one picked in this card itself: no need to call for it. */
  const chosen = useRef<string | undefined>(undefined);
  const [called, setCalled] = useState(0);
  useEffect(() => {
    const was = shown.current;
    shown.current = build;
    const fresh = BUILD_PARTS.find((p) => build?.[p]?.preset && build[p]!.preset !== was?.[p]?.preset);
    if (!fresh) return;
    setPart(fresh);
    // Put on from the Library: the card opens on it, ready to be changed.
    if (build![fresh]!.preset !== chosen.current) setCalled((n) => n + 1);
  }, [build]);
  useEffect(() => {
    setOpenLayer(null);
    setAdding(false);
  }, [part, anim?.preset]);

  const ready = useMemo(() => PRESETS.filter((p) => p.build?.[part]), [part]);
  const options = useMemo(() => [{ value: '', label: 'None' }, ...ready.map((p) => ({ value: p.id, label: p.name, find: p.desc }))], [ready]);
  const set = (patch: Partial<BuildAnim>) => {
    if (!anim) return;
    const next = { ...anim, ...patch };
    for (const k of Object.keys(next) as (keyof BuildAnim)[]) if (next[k] === undefined) delete next[k];
    onChange(part, next);
  };
  const setLayers = (layers: BuildLayer[]) => (layers.length ? set({ layers }) : onChange(part, null));
  const takeReady = (id: string) => {
    chosen.current = id;
    onChange(part, id ? { ...presetById(id)!.build![part]! } : null);
  };
  const another = () => {
    const pool = ready.filter((p) => p.id !== anim?.preset);
    takeReady(pool[Math.floor(Math.random() * pool.length)].id);
  };
  const by = wholeOnly ? 'whole' : (anim?.by ?? 'letters');
  const speed = anim?.speed ?? 1;
  const unitMs = anim ? buildUnitMs(anim) : 0;
  const span = Math.max(300, ...(anim?.layers ?? []).map((l) => (l.delay ?? 0) + l.ms));
  const deep = anim?.layers.some((l) => DEEP.has(l.prop));
  const madeAs = anim?.preset ? presetById(anim.preset)?.build?.[part] : undefined;
  // Compared as saved: a saved text's settings may be written in another order.
  const changed = Boolean(madeAs && anim && JSON.stringify(normalizeAnim(madeAs, part)) !== JSON.stringify(normalizeAnim(anim, part)));
  const chance = anim && (anim.order === 'random' || anim.layers.some((l) => l.jitter || Array.isArray(l.from) || Array.isArray(l.to) || l.order === 'random'));
  const preview = useMemo<TextItem>(
    () => ({ ...sample, id: 'anim-builder', x: 0.5, y: 0.5, start: 0, end: Math.max(2.4, Math.min(5, sample.end - sample.start)), keys: undefined, tilt: undefined, rotation: undefined, behind: false, cover: undefined, screen: undefined, copy: undefined, frame: undefined, shapeSize: undefined, size: 30, build }),
    [sample, build]
  );
  const names = BUILD_PARTS.flatMap((p) => (build?.[p] ? [`${PART_LABEL[p]}: ${(build[p]!.preset && presetById(build[p]!.preset!)?.name) || 'own'}`] : []));

  return (
    <InspectorCard icon={Hammer} title="Animation builder" value={names.length ? names.join(' · ') : 'none yet'} open={open ?? Boolean(build)} focusKey={called}>
      <Segmented<BuildPart> label="Which part" value={part} options={BUILD_PARTS.map((p) => [p, `${PART_LABEL[p]}${build?.[p] ? ' ●' : ''}`])} onChange={setPart} />
      {build && <TextMotionCanvas item={preview} playing className="block w-full aspect-[2.6/1] rounded-[3px] border border-black" />}
      <LookRow label="Start from">
        <div className="flex-1 min-w-0">
          <Select size="sm" className="w-full" searchable ariaLabel={`Ready animations: ${PART_FAMILY[part].toLowerCase()}`} value={anim ? (anim.preset ?? 'own') : ''} onChange={takeReady} options={anim && !anim.preset ? [{ value: 'own', label: 'Your own', disabled: true }, ...options] : options} />
        </div>
        <button type="button" onClick={another} title="Another ready one" aria-label="Another ready one" className={`${iconButton} border border-[#2a2c32] bg-[#16171b] w-[26px]! h-[26px]!`}>
          <RefreshCw className="w-3.5 h-3.5" />
        </button>
      </LookRow>
      {!anim ? (
        <div className="flex flex-col gap-1.5">
          <button type="button" onClick={() => onChange(part, wholeOnly ? { ...starterAnim(part), by: 'whole' } : starterAnim(part))} className="self-start h-[26px] px-2.5 rounded-[3px] bg-indigo-500 hover:bg-indigo-400 text-white text-[11px] font-medium flex items-center gap-1.5 cursor-default whitespace-nowrap">
            <Plus className="w-3.5 h-3.5" /> Build your own
          </button>
          <p className="ve-small text-[11px] text-slate-500 leading-snug">Or start from one of the {ready.length} ready ones above and change anything in it.</p>
        </div>
      ) : (
        <>
          {!wholeOnly && <LookChoice label="Moves" value={by} options={BY} onChange={(v) => set({ by: v })} dirty={Boolean(madeAs && madeAs.by !== anim.by)} onReset={madeAs ? () => set({ by: madeAs.by }) : undefined} />}
          <LookSlider
            label={by === 'whole' ? 'Length' : 'Each takes'}
            value={Math.round(unitMs)}
            min={50}
            max={4000}
            step={10}
            unit=" ms"
            onChange={(ms) => {
              const next = Math.min(10, Math.max(0.1, (unitMs * speed) / Math.max(1, ms)));
              set({ speed: Math.abs(next - 1) < 0.004 ? undefined : next });
            }}
            dirty={speed !== 1}
            onReset={() => set({ speed: undefined })}
          />
          {by !== 'whole' && (
            <>
              <LookSlider
                label="Gap"
                value={Math.round(anim.gap / speed)}
                min={0}
                max={500}
                step={5}
                unit=" ms"
                onChange={(ms) => set({ gap: ms * speed, layers: anim.layers.map(({ gap: _g, ...l }) => l) })}
                dirty={Boolean(madeAs && Math.abs(madeAs.gap - anim.gap) > 0.5)}
                onReset={madeAs ? () => set({ gap: madeAs.gap }) : undefined}
              />
              <LookChoice
                label="First"
                value={anim.order ?? 'start'}
                options={ORDER}
                onChange={(order) => set({ order: order === 'start' ? undefined : order, layers: anim.layers.map(({ order: _o, ...l }) => l) })}
                dirty={Boolean(madeAs && madeAs.order !== anim.order)}
                onReset={madeAs ? () => set({ order: madeAs.order }) : undefined}
              />
            </>
          )}
          {part === 'loop' && (
            <>
              <LookSlider label="Rest between" value={anim.rest ?? 0} min={0} max={5000} step={50} unit=" ms" onChange={(v) => set({ rest: v || undefined })} dirty={(anim.rest ?? 0) !== (madeAs?.rest ?? anim.rest ?? 0)} onReset={() => set({ rest: madeAs?.rest })} />
              <LookChoice<number>
                label="How often"
                value={anim.times ?? 0}
                options={[
                  [0, 'All the time'],
                  [1, 'Once'],
                  [2, 'Twice'],
                  [3, '3 times'],
                ]}
                onChange={(n) => set({ times: n || undefined })}
              />
            </>
          )}

          <div className="flex items-center gap-2 pt-1">
            <span className="text-[12px] font-semibold text-slate-300">Layers</span>
            <span className="ve-small flex-1 text-right text-[11px] text-slate-500 tabular-nums">0 – {span < 1000 ? `${span} ms` : `${(span / 1000).toFixed(2)} s`}</span>
          </div>
          <div className="flex flex-col gap-1">
            {anim.layers.map((layer, i) => (
              <LayerRow
                key={i}
                layer={layer}
                span={span}
                whole={by === 'whole'}
                loop={part === 'loop'}
                open={openLayer === i}
                onOpen={() => setOpenLayer((o) => (o === i ? null : i))}
                onChange={(l) => setLayers(anim.layers.map((x, n) => (n === i ? l : x)))}
                onCopy={() => {
                  const next: BuildLayer = { ...layer, from: layer.to, to: part === 'loop' ? layer.from : layer.to, delay: (layer.delay ?? 0) + layer.ms };
                  setLayers([...anim.layers.slice(0, i + 1), next, ...anim.layers.slice(i + 1)]);
                  setOpenLayer(i + 1);
                }}
                onRemove={() => {
                  setLayers(anim.layers.filter((_, n) => n !== i));
                  setOpenLayer(null);
                }}
              />
            ))}
          </div>
          {adding ? (
            <div role="group" aria-label="Add a layer" className="grid grid-cols-3 gap-1 p-1 rounded-[3px] border border-[#2a2c32] bg-[#0b0c0e]">
              {BUILD_PROPS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  title={p.hint}
                  onClick={() => {
                    const ms = Math.min(span, 600);
                    const made = newLayer(p.id, part, part === 'loop' ? 300 : ms);
                    // A movement goes there and comes back.
                    const back: BuildLayer[] = part === 'loop' ? [{ ...made, from: made.to, to: made.from, delay: 300 }] : [];
                    set({ layers: [...anim.layers, made, ...back], ...(DEEP.has(p.id) && !anim.lens ? { lens: 10 } : {}) });
                    setOpenLayer(anim.layers.length);
                    setAdding(false);
                  }}
                  className="h-[24px] px-1.5 rounded-[2px] text-left text-[11px] text-slate-300 hover:bg-white/[0.07] hover:text-white truncate cursor-default"
                >
                  {p.label}
                </button>
              ))}
            </div>
          ) : null}
          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" onClick={() => setAdding((v) => !v)} aria-expanded={adding} disabled={anim.layers.length >= 40} className={plainButton}>
              <Plus className="w-3.5 h-3.5" /> Add a layer
            </button>
            {chance && (
              <button type="button" onClick={() => set({ seed: (anim.seed ?? 1) + 1 })} title="Another draw of everything picked by chance" className={plainButton}>
                <Shuffle className="w-3.5 h-3.5" /> New draw
              </button>
            )}
            {changed && (
              <button type="button" onClick={() => takeReady(anim.preset!)} title={`Every layer as ${presetById(anim.preset!)?.name} is made`} className={plainButton}>
                As made
              </button>
            )}
            <button type="button" onClick={() => onChange(part, null)} title={`No ${PART_FAMILY[part].toLowerCase()} here`} className={`${plainButton} hover:text-rose-300`}>
              <Trash2 className="w-3.5 h-3.5" /> Take off
            </button>
          </div>
          <InspectorCard icon={Hammer} title="Turning and depth" open={false} value={deep ? '3D' : ''}>
            <PivotRow value={anim.pivot} onChange={(pivot) => set({ pivot, layers: anim.layers.map(({ pivot: _p, ...l }) => l) })} />
            <LookSlider
              label="Camera"
              value={anim.lens ?? 30}
              min={1.5}
              max={30}
              step={0.5}
              digits={1}
              onChange={(lens) => set({ lens, layers: anim.layers.map(({ lens: _l, ...x }) => x) })}
              dirty={anim.lens !== madeAs?.lens && anim.lens !== undefined}
              onReset={() => set({ lens: madeAs?.lens })}
            />
            <p className="ve-small text-[11px] text-slate-500 leading-snug">{deep ? 'Camera: near (a small number) makes the 3D strong, far makes it flat.' : 'Camera is for 3D turns and Near/far.'}</p>
          </InspectorCard>
        </>
      )}
    </InspectorCard>
  );
};
