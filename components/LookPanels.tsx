import React, { useRef, useState } from 'react';
import { ArrowLeftToLine, ArrowRightToLine, Contrast, Trash2 } from 'lucide-react';
import type { LaneClock } from './SyncEditTimeline';
import { InspectorCard, InspectorRange } from './InspectorCard';
import { FavouriteStar, startCardDrag, type LibraryMarks } from './LibraryMarks';
import { curveTables, lutApprox, unpackLut } from '../services/colourTools';
import { LOOKS, MIN_LOOK_SECONDS, NEUTRAL_GRADE, lookDef, lookMath, normalizeGrade, svgMatrixValues, type GradeWheel, type LookGrade, type LookId, type LookMath, type VideoLook } from '../services/videoLooks';
import { LookColor, LookSlider } from './TextLookSections';
import { CurvesCard, LutCard } from './CurvesCard';

/** Colours to lean a Primaries wheel towards, as Resolve's wheels: none (white), then warm to cool. */
const LEANS = ['#ffffff', '#ff8a3d', '#ffd166', '#7bd88f', '#4cc9f0', '#5b7cfa', '#c77dff', '#ff5d8f'];
const WHEELS: { key: 'lift' | 'gamma' | 'gain' | 'offset'; label: string; min: number; max: number; none: number; hint: string }[] = [
  { key: 'lift', label: 'Lift', min: -0.5, max: 0.5, none: 0, hint: 'Shadows' },
  { key: 'gamma', label: 'Gamma', min: -1, max: 1, none: 0, hint: 'Mid-tones' },
  { key: 'gain', label: 'Gain', min: 0, max: 2, none: 1, hint: 'Highlights' },
  { key: 'offset', label: 'Offset', min: -0.5, max: 0.5, none: 0, hint: 'Everything' },
];

/** Colour's own settings in the Look inspector: Primaries (Lift, Gamma, Gain, Offset), then Adjust. */
const GradeCards: React.FC<{ grade: LookGrade; onChange: (grade: LookGrade) => void }> = ({ grade, onChange }) => {
  const wheel = (key: (typeof WHEELS)[number]['key'], patch: Partial<GradeWheel>) => onChange({ ...grade, [key]: { ...grade[key], ...patch } });
  const wheelsChanged = WHEELS.some((w) => grade[w.key].master !== w.none || grade[w.key].color !== '#ffffff');
  const adjustChanged = grade.contrast !== 1 || grade.saturation !== 1 || grade.hue !== 0 || grade.temperature !== 0 || grade.tint !== 0;
  return (
    <>
      <LutCard lut={grade.lut} onChange={(lut) => onChange({ ...grade, lut })} />
      <InspectorCard
        icon={Contrast}
        title="Primaries"
        value="Lift · Gamma · Gain · Offset"
        foldable={false}
        onReset={() => onChange({ ...grade, lift: NEUTRAL_GRADE.lift, gamma: NEUTRAL_GRADE.gamma, gain: NEUTRAL_GRADE.gain, offset: NEUTRAL_GRADE.offset })}
        resetDisabled={!wheelsChanged}
        resetTip="All four back to none"
      >
        {WHEELS.map((w) => (
          <div key={w.key} className="flex flex-col gap-1.5 pb-2 border-b border-[#1f2126] last:border-b-0 last:pb-0">
            <span className="text-[11px] text-slate-500">
              <span className="font-semibold text-slate-300">{w.label}</span> · {w.hint}
            </span>
            <LookSlider
              label="Master"
              value={grade[w.key].master}
              min={w.min}
              max={w.max}
              step={0.01}
              digits={2}
              onChange={(master) => wheel(w.key, { master })}
              dirty={grade[w.key].master !== w.none}
              onReset={() => wheel(w.key, { master: w.none })}
            />
            <LookColor
              label="Colour"
              value={grade[w.key].color}
              colors={LEANS}
              onChange={(color) => wheel(w.key, { color })}
              dirty={grade[w.key].color !== '#ffffff'}
              onReset={() => wheel(w.key, { color: '#ffffff' })}
            />
          </div>
        ))}
      </InspectorCard>
      <InspectorCard
        icon={Contrast}
        title="Adjust"
        foldable={false}
        onReset={() => onChange({ ...grade, contrast: 1, saturation: 1, hue: 0, temperature: 0, tint: 0 })}
        resetDisabled={!adjustChanged}
        resetTip="All back to none"
      >
        <LookSlider label="Contrast" value={grade.contrast} min={0} max={200} step={1} scale={100} unit="%" onChange={(contrast) => onChange({ ...grade, contrast })} dirty={grade.contrast !== 1} onReset={() => onChange({ ...grade, contrast: 1 })} />
        <LookSlider label="Saturation" value={grade.saturation} min={0} max={200} step={1} scale={100} unit="%" onChange={(saturation) => onChange({ ...grade, saturation })} dirty={grade.saturation !== 1} onReset={() => onChange({ ...grade, saturation: 1 })} />
        <LookSlider label="Hue" value={grade.hue} min={-180} max={180} step={1} unit="°" onChange={(hue) => onChange({ ...grade, hue })} dirty={grade.hue !== 0} onReset={() => onChange({ ...grade, hue: 0 })} />
        <LookSlider label="Temp" value={grade.temperature} min={-100} max={100} step={1} onChange={(temperature) => onChange({ ...grade, temperature })} dirty={grade.temperature !== 0} onReset={() => onChange({ ...grade, temperature: 0 })} />
        <LookSlider label="Tint" value={grade.tint} min={-100} max={100} step={1} onChange={(tint) => onChange({ ...grade, tint })} dirty={grade.tint !== 0} onReset={() => onChange({ ...grade, tint: 0 })} />
      </InspectorCard>
      <CurvesCard curves={grade.curves} onChange={(curves) => onChange({ ...grade, curves })} />
    </>
  );
};

/*
 * Video edit's Looks: the Filters page (a tile per look on the still at the
 * playhead), the Look lane (each look a bar to move or trim) and the Look
 * inspector (which look, how strong, where). The preview and the tiles draw a
 * look with an SVG filter on the same sums the MP4's ffmpeg filter runs
 * (services/videoLooks.ts).
 */

/** The preview's stand-in for a LUT at a strength (services/colourTools.ts lutApprox), worked out once per table. */
const lutCache = new Map<string, ReturnType<typeof lutApprox> | null>();
export const previewLut = (lut: NonNullable<LookMath['lut']>) => {
  const key = `${lut.size}:${lut.data.length}:${lut.data.slice(0, 64)}:${lut.data.slice(-64)}`;
  if (!lutCache.has(key)) {
    const table = unpackLut(lut);
    lutCache.set(key, table ? lutApprox(table) : null);
    if (lutCache.size > 12) lutCache.delete(lutCache.keys().next().value as string);
  }
  const fit = lutCache.get(key);
  if (!fit) return null;
  const s = Math.min(1, Math.max(0, lut.strength));
  const I = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const steps = fit.tables.r.length - 1;
  const mix = (t: number[]) => t.map((v, i) => i / steps + s * (v - i / steps));
  return { matrix: fit.matrix.map((v, n) => I[n] + s * (v - I[n])), tables: { r: mix(fit.tables.r), g: mix(fit.tables.g), b: mix(fit.tables.b) } };
};

const tableValues = (t: number[]) => t.map((v) => v.toFixed(4)).join(' ');

/**
 * The SVG filters for `defs`, each under its own `id`; render once, refer to
 * them with `url(#id)`. In order, as the MP4's ffmpeg: a LUT (its stand-in),
 * the matrix, the straight line, gamma, then the curves. `split` (A|B) keeps
 * the left half as it was, to compare.
 */
export const LookFilters: React.FC<{ defs: { id: string; math: LookMath;window?:VideoLook["window"] }[]; split?: boolean }> = ({ defs, split = false }) => (
  <svg width="0" height="0" aria-hidden="true" className="absolute pointer-events-none">
    <defs>
      {defs.map(({ id, math,window:win }) => {
        const lut = math.lut ? previewLut(math.lut) : null;
        const curves = math.curves ? curveTables(math.curves) : null;
        return (
          <filter key={id} id={id} colorInterpolationFilters="sRGB" x="0" y="0" width="100%" height="100%" primitiveUnits="objectBoundingBox">
            {lut && (
              <>
                <feColorMatrix type="matrix" values={svgMatrixValues({ matrix: lut.matrix, slope: [1, 1, 1], intercept: [0, 0, 0], gamma: [1, 1, 1] })} />
                <feComponentTransfer>
                  <feFuncR type="table" tableValues={tableValues(lut.tables.r)} />
                  <feFuncG type="table" tableValues={tableValues(lut.tables.g)} />
                  <feFuncB type="table" tableValues={tableValues(lut.tables.b)} />
                </feComponentTransfer>
              </>
            )}
            <feColorMatrix type="matrix" values={svgMatrixValues(math)} />
            <feComponentTransfer>
              <feFuncR type="linear" slope={math.slope[0]} intercept={math.intercept[0]} />
              <feFuncG type="linear" slope={math.slope[1]} intercept={math.intercept[1]} />
              <feFuncB type="linear" slope={math.slope[2]} intercept={math.intercept[2]} />
            </feComponentTransfer>
            {math.gamma.some((g) => Math.abs(g - 1) > 0.0001) && (
              <feComponentTransfer>
                <feFuncR type="gamma" amplitude={1} exponent={math.gamma[0]} offset={0} />
                <feFuncG type="gamma" amplitude={1} exponent={math.gamma[1]} offset={0} />
                <feFuncB type="gamma" amplitude={1} exponent={math.gamma[2]} offset={0} />
              </feComponentTransfer>
            )}
            {curves && (
              <feComponentTransfer>
                <feFuncR type="table" tableValues={tableValues(curves.r)} />
                <feFuncG type="table" tableValues={tableValues(curves.g)} />
                <feFuncB type="table" tableValues={tableValues(curves.b)} />
              </feComponentTransfer>
            )}
            {win&&<>
              <feOffset id={id+'-window'} dx="0" dy="0" x={win.x-win.w/2} y={win.y-win.h/2} width={win.w} height={win.h} result="inside"/>
              <feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="inside"/></feMerge>
            </>}
            {split && (
              <>
                {/* A|B: the graded picture on the right half only, over the picture as it was. */}
                <feOffset dx="0" dy="0" x="0.5" y="0" width="0.5" height="1" result="graded" />
                <feMerge>
                  <feMergeNode in="SourceGraphic" />
                  <feMergeNode in="graded" />
                </feMerge>
              </>
            )}
          </filter>
        );
      })}
    </defs>
  </svg>
);

const fmt = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${(Math.max(0, s) % 60).toFixed(1).padStart(4, '0')}`;

/** The looks a search finds (the Effects Library's one search). */
export const findLooks = (query: string) => {
  const q = query.trim().toLowerCase();
  return LOOKS.filter((l) => !q || l.label.toLowerCase().includes(q)).map((l) => l.id as string);
};

/** The Filters page: every look on the still at the playhead; a click lays it on the Look lane there. */
export const FiltersPage: React.FC<{
  still: string | null;
  onAdd: (look: LookId) => void;
  /** The Effects Library's one search. */
  query?: string;
  /** Only these looks, in this order (Favourites, Recently used); just the tiles. */
  only?: string[];
  marks?: LibraryMarks;
  /** Pointing at a tile shows the look on the picture (the Viewer's Preview); null when the pointer leaves. */
  onPreview?: (look: { id: LookId; label: string } | null) => void;
}> = ({ still, onAdd, query, only, marks, onPreview }) => {
  const prefix = useRef(`lt${Math.random().toString(36).slice(2, 8)}`).current;
  const bare = only !== undefined || query !== undefined;
  const found = query !== undefined ? findLooks(query) : null;
  const pool = only ? only.map((id) => LOOKS.find((l) => l.id === id)).filter((l): l is (typeof LOOKS)[number] => Boolean(l)) : LOOKS;
  const shown = pool.filter((l) => !found || found.includes(l.id));
  return (
    <div className={`flex flex-col gap-3 ${bare ? '' : 'p-3'}`}>
      <LookFilters defs={LOOKS.map((l) => ({ id: `${prefix}-${l.id}`, math: lookMath({ look: l.id, strength: 1 }) }))} />
      {!bare && <p className="text-[12px] text-slate-400 leading-snug">Click a look to lay it on the Look lane at the playhead. Drag it there to move it, its edges to change how long it lasts.</p>}
      <div className="grid grid-cols-3 gap-2">
        {shown.map((l) => (
          <button
            key={l.id}
            type="button"
            onClick={() => {
              marks?.used('look', l.id);
              onPreview?.(null);
              onAdd(l.id);
            }}
            onPointerEnter={() => onPreview?.({ id: l.id, label: l.label })}
            onPointerLeave={() => onPreview?.(null)}
            onFocus={() => onPreview?.({ id: l.id, label: l.label })}
            onBlur={() => onPreview?.(null)}
            title={`Add ${l.label} at the playhead`}
            data-lib-card={`look:${l.id}`}
            draggable
            onDragStart={(e) => startCardDrag(e, `look:${l.id}`)}
            className="group flex flex-col text-left cursor-default min-w-0"
          >
            <span className="relative block w-full aspect-video rounded-lg overflow-hidden bg-slate-800 border border-edge group-hover:border-slate-500">
              {still ? (
                <img src={still} alt="" draggable={false} className="w-full h-full object-cover" style={{ filter: `url(#${prefix}-${l.id})` }} />
              ) : (
                <span className="absolute inset-0" style={{ background: 'linear-gradient(135deg,#c2410c,#0e7490 60%,#e2e8f0)', filter: `url(#${prefix}-${l.id})` }} />
              )}
              <FavouriteStar marks={marks} kind="look" id={l.id} label={l.label} />
            </span>
            <span className="block mt-1 px-0.5 text-[11px] text-slate-400 group-hover:text-slate-100 truncate">{l.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
};

type LookDrag = { id: string; zone: 'start' | 'end' | 'move'; t0: number; x0: number; moved: boolean };

/** The Look lane's bars: drag to move, an edge to trim, click to pick. */
export const LookLaneBody: React.FC<{
  clock: LaneClock;
  looks: VideoLook[];
  pickedId: string | null;
  length: number;
  onPick: (id: string) => void;
  onChange: (looks: VideoLook[]) => void;
  /** Looks picked together with other things (Video edit's one selection): drawn picked. */
  marked?: ReadonlySet<string>;
  /** While the picked things are dragged together: how far, seconds. */
  shift?: number;
  /** Ctrl + click: in or out of what is picked. */
  onToggle?: (id: string) => void;
  /** A press on a look picked with others: true when the group drag took it. */
  onGrab?: (id: string, e: React.PointerEvent<HTMLElement>) => boolean;
}> = ({ clock: { pct, windowSeconds, onScreen, timeAt }, looks, pickedId, length, onPick, onChange, marked, shift = 0, onToggle, onGrab }) => {
  const drag = useRef<LookDrag | null>(null);
  const [draft, setDraft] = useState<VideoLook[] | null>(null);
  const shown = (draft ?? looks).map((l) => (shift && marked?.has(l.id) ? { ...l, start: l.start + shift, end: l.end + shift } : l));
  return (
    <div className="absolute inset-0">
      {shown.map((l) => {
        if (!onScreen(l.start, l.end)) return null;
        const def = lookDef(l.look);
        const picked = l.id === pickedId || Boolean(marked?.has(l.id));
        return (
          <div
            key={l.id}
            role="button"
            tabIndex={-1}
            title={`${def.label} · ${Math.round(l.strength * 100)} %\n${fmt(l.start)} – ${fmt(l.end)}\n\nDrag to move it · drag an edge to change how long it lasts · click to set it`}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.stopPropagation();
              if ((e.ctrlKey || e.metaKey) && onToggle) {
                onToggle(l.id);
                return;
              }
              const box = e.currentTarget.getBoundingClientRect();
              const x = e.clientX - box.left;
              const edge = Math.min(6, box.width / 3);
              const zone = x < edge ? 'start' : x > box.width - edge ? 'end' : 'move';
              if (zone === 'move' && !e.altKey && !e.shiftKey && onGrab?.(l.id, e)) return;
              drag.current = { id: l.id, zone, t0: timeAt(e.clientX), x0: e.clientX, moved: false };
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              const d = drag.current;
              if (!d) return;
              if (!d.moved && Math.abs(e.clientX - d.x0) < 3) return;
              d.moved = true;
              const dt = timeAt(e.clientX) - d.t0;
              setDraft(
                looks.map((o) => {
                  if (o.id !== d.id) return o;
                  if (d.zone === 'start') return { ...o, start: Math.max(0, Math.min(o.end - MIN_LOOK_SECONDS, o.start + dt)) };
                  if (d.zone === 'end') return { ...o, end: Math.min(length, Math.max(o.start + MIN_LOOK_SECONDS, o.end + dt)) };
                  const len = o.end - o.start;
                  const start = Math.max(0, Math.min(length - len, o.start + dt));
                  return { ...o, start, end: start + len };
                })
              );
            }}
            onPointerUp={() => {
              const d = drag.current;
              drag.current = null;
              if (!d) return;
              const next = draft;
              setDraft(null);
              onPick(d.id);
              if (d.moved && next) onChange([...next].sort((a, b) => a.start - b.start));
            }}
            onPointerCancel={() => {
              drag.current = null;
              setDraft(null);
            }}
            className={`group absolute top-1 bottom-1 min-w-[3px] rounded-[4px] border px-1.5 text-[10.5px] leading-[18px] truncate cursor-grab active:cursor-grabbing touch-none select-none ${
              picked ? 'bg-orange-400/35 border-orange-200 text-white' : 'bg-orange-500/15 border-orange-400/40 text-orange-100 hover:bg-orange-500/25'
            }`}
            style={{ left: `${pct(l.start)}%`, width: `${((l.end - l.start) / windowSeconds) * 100}%` }}
          >
            <span aria-hidden="true" className="absolute left-0 top-0 bottom-0 w-1.5 cursor-ew-resize group-hover:bg-orange-200/40" />
            {def.label}
            {l.strength < 1 && <span className="ml-1 opacity-70">{Math.round(l.strength * 100)} %</span>}
            <span aria-hidden="true" className="absolute right-0 top-0 bottom-0 w-1.5 cursor-ew-resize group-hover:bg-orange-200/40" />
          </div>
        );
      })}
    </div>
  );
};

/** The Look inspector: which look, how strong, where it starts and ends. */
export const LookInspector: React.FC<{
  tracking?:React.ReactNode;
  look: VideoLook;
  still: string | null;
  playhead: number;
  length: number;
  onChange: (look: VideoLook) => void;
  onDelete: () => void;
}> = ({ look, still, playhead, length, onChange, onDelete,tracking }) => {
  const prefix = useRef(`li${Math.random().toString(36).slice(2, 8)}`).current;
  const nodes=look.nodes??[]
  const canStart = playhead < look.end - MIN_LOOK_SECONDS;
  const canEnd = playhead > look.start + MIN_LOOK_SECONDS && playhead <= length;
  return (
    <>
      <LookFilters defs={LOOKS.map((l) => ({ id: `${prefix}-${l.id}`, math: lookMath({ look: l.id, strength: look.strength, grade: look.grade }) }))} />
      <div className="rounded border border-edge p-2 text-xs">
      <button onClick={()=>onChange({...look,window:look.window?undefined:{x:.5,y:.5,w:.45,h:.45}})}>{look.window?'Remove window':'+ Power Window · rectangle'}</button>
      {look.window&&<>
       {(['x','y','w','h'] as const).map(k=><label key={k} className="flex gap-2 items-center">{k}<input type="range" min={k==='w'||k==='h'?.02:0} max="1" step=".01" value={look.window![k]} onChange={e=>onChange({...look,window:{...look.window!,[k]:+e.target.value,...(k==='x'||k==='y'?{points:undefined}:{})}})}/>{Math.round(100*look.window![k])}%</label>)}
       {tracking}</>}
      <label className="flex gap-1">Denoise · export<input className="min-w-0 flex-1" type="range" min="0" max="10" value={look.denoise??0} onChange={e=>onChange({...look,denoise:+e.target.value})}/>{look.denoise??0}</label></div>
      <details className="rounded border border-edge p-2 text-xs" open={nodes.length>0}>
       <summary className="cursor-pointer">Grade nodes · {nodes.length} / 8</summary>
       {nodes.map((n,i)=>{
        const update=(p:Partial<typeof n>)=>onChange({...look,nodes:nodes.map((v,j)=>j===i?{...v,...p}:v)})
        return <div className="py-2 border-b border-edge" key={i}>
          <div className="flex gap-2">{i+1}<select className="bg-zinc-800" value={n.look} onChange={e=>update({look:e.target.value as LookId})}>{LOOKS.slice(1).map(l=><option key={l.id} value={l.id}>{l.label}</option>)}</select>
          <button onClick={()=>update({bypass:!n.bypass})}>{n.bypass?'Enable':'Bypass'}</button>
          {i>0&&<button title="Move earlier" onClick={()=>{const next=nodes.slice();next.splice(i,1);next.splice(i-1,0,n);onChange({...look,nodes:next})}}>↑</button>}
          <button title="Remove" onClick={()=>onChange({...look,nodes:nodes.filter((_,j)=>i!==j)})}>×</button></div>
          {i>0&&<label className="flex gap-2"><input type="checkbox" checked={!!n.parallel} onChange={e=>update({parallel:e.target.checked})}/>Parallel · add correction from base</label>}
          {(['strength','hue','range'] as const).map(k=><label className="flex gap-2 items-center" key={k}>{k}<input className="min-w-0 flex-1" type="range" min={k==='range'?1:0} max={k==='strength'?1:k==='hue'?360:180} step={k==='strength'?.01:1} value={n[k]} onChange={e=>update({[k]:Number(e.target.value)})}/>{k==='strength'?Math.round(n[k]*100)+'%':k==='range'&&n.range===180?'All':n[k]+'°'}</label>)}
        </div>
       })}
       <button disabled={nodes.length>=8} className="py-2 text-orange-300" onClick={()=>onChange({...look,nodes:[...nodes,{look:'warm',strength:1,hue:30,range:180}]})}>+ Serial grade</button>
      </details>
      <InspectorCard
        icon={Contrast}
        title="Look"
        value={lookDef(look.look).label}
        foldable={false}
        onReset={() => onChange({ ...look, strength: 1 })}
        resetDisabled={look.strength >= 1}
        resetTip="Full strength again"
      >
        <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Look">
          {LOOKS.map((l) => (
            <button
              key={l.id}
              type="button"
              role="radio"
              aria-checked={l.id === look.look}
              onClick={() => onChange({ ...look, look: l.id, ...(l.id === 'grade' && !look.grade && { grade: NEUTRAL_GRADE }) })}
              title={l.label}
              className={`flex flex-col gap-0.5 rounded-md p-0.5 cursor-default ${l.id === look.look ? 'ring-2 ring-orange-300 bg-slate-800' : 'hover:bg-slate-800/70'}`}
            >
              <span className="block w-full aspect-video rounded overflow-hidden bg-slate-800">
                {still ? (
                  <img src={still} alt="" draggable={false} className="w-full h-full object-cover" style={{ filter: `url(#${prefix}-${l.id})` }} />
                ) : (
                  <span className="block w-full h-full" style={{ background: 'linear-gradient(135deg,#c2410c,#0e7490 60%,#e2e8f0)', filter: `url(#${prefix}-${l.id})` }} />
                )}
              </span>
              <span className="text-[10.5px] text-slate-300 truncate">{l.label}</span>
            </button>
          ))}
        </div>
        <InspectorRange label="Strength" value={look.strength} min={0} max={1} step={0.05} shown={`${Math.round(look.strength * 100)} %`} onChange={(strength) => onChange({ ...look, strength })} def={1} />
      </InspectorCard>
      {look.look === 'grade' && <GradeCards grade={normalizeGrade(look.grade)} onChange={(grade) => onChange({ ...look, grade })} />}
      <InspectorCard icon={ArrowLeftToLine} title="Where" value={`${fmt(look.start)} – ${fmt(look.end)}`} foldable={false}>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={!canStart}
            onClick={() => onChange({ ...look, start: Math.max(0, playhead) })}
            title="Start the look at the playhead"
            className="flex-1 h-8 rounded-lg border border-edge text-[12px] text-slate-200 hover:bg-slate-800 disabled:opacity-40 flex items-center justify-center gap-1.5 cursor-default"
          >
            <ArrowLeftToLine className="w-3.5 h-3.5" /> Start here
          </button>
          <button
            type="button"
            disabled={!canEnd}
            onClick={() => onChange({ ...look, end: Math.min(length, playhead) })}
            title="End the look at the playhead"
            className="flex-1 h-8 rounded-lg border border-edge text-[12px] text-slate-200 hover:bg-slate-800 disabled:opacity-40 flex items-center justify-center gap-1.5 cursor-default"
          >
            <ArrowRightToLine className="w-3.5 h-3.5" /> End here
          </button>
        </div>
      </InspectorCard>
      <button
        type="button"
        onClick={onDelete}
        title="Remove this look (Delete)"
        className="h-8 rounded-lg border border-edge text-[12px] text-rose-300 hover:bg-rose-500/10 flex items-center justify-center gap-1.5 cursor-default"
      >
        <Trash2 className="w-3.5 h-3.5" /> Remove look
      </button>
      <p className="text-[11.5px] text-slate-500 leading-snug">The look colours the video and its clips, under the captions and texts. The MP4 has it; DaVinci exports leave it out.</p>
    </>
  );
};
