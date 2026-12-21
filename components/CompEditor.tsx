/**
 * The motion comp editor, After Effects' way of working in a window: the
 * picture with handles, the layers, each layer's properties (stopwatch,
 * keys, expressions), the timeline with its keys, and a graph editor for how
 * each key eases into the next. Every change is a CompOp (services/comp/ops.ts).
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Copy, Diamond, Download, Eye, EyeOff, Layers, Pause, Play, Plus, Save, Trash2, Upload, X } from 'lucide-react';
import type { Comp, Ease, Key, Layer, LayerType, Prop } from '../services/comp/model.ts';
import { BLEND_MODES, EFFECT_TYPES } from '../services/comp/model.ts';
import { applyOps, type CompOp } from '../services/comp/ops.ts';
import { renderComp, layerHandles } from '../services/comp/render.ts';
import { compReady } from '../services/comp/item.ts';
import { EFFECT_PARAMS } from '../services/comp/effects.ts';
import { EASES, bezierEase, easeOf, isExpr, isKeyed, keyedAt, propAt, sortKeys } from '../services/comp/value.ts';
import { checkExpression } from '../services/comp/expression.ts';
import { compToLottie, lottieToComp } from '../services/comp/lottie.ts';
import { COMP_PRESETS, buildPreset, toUserPreset } from '../services/comp/presets.ts';
import { ellipsePath, rectPath } from '../services/comp/path.ts';

type Kind = 'num' | 'vec' | 'color' | 'str' | 'select' | 'bool' | 'path';
interface PropDef {
  path: string;
  label: string;
  kind: Kind;
  def: unknown;
  options?: readonly string[];
  animatable?: boolean;
}

const USER_PRESETS_KEY = 'dhvani:compPresets';
export const loadUserPresets = (): { name: string; comp: string; words: string }[] => {
  try {
    return JSON.parse(localStorage.getItem(USER_PRESETS_KEY) ?? '[]');
  } catch {
    return [];
  }
};

const getAt = (o: unknown, path: string) => path.split('.').reduce<unknown>((x, k) => (x && typeof x === 'object' ? (x as Record<string, unknown>)[k] : undefined), o);
const fmt = (n: number) => (Math.abs(n) >= 100 ? n.toFixed(0) : Math.abs(n) >= 10 ? n.toFixed(1) : n.toFixed(2));

const transformDefs = (l: Layer, comp: Comp): PropDef[] => [
  { path: 'transform.anchor', label: 'Anchor point', kind: 'vec', def: l.solid || l.image ? [(l.solid ?? l.image)!.w / 2, (l.solid ?? l.image)!.h / 2] : [0, 0], animatable: true },
  { path: 'transform.position', label: 'Position', kind: 'vec', def: l.threeD ? [comp.w / 2, comp.h / 2, 0] : [comp.w / 2, comp.h / 2], animatable: true },
  { path: 'transform.scale', label: 'Scale', kind: 'vec', def: l.threeD ? [100, 100, 100] : [100, 100], animatable: true },
  ...(l.threeD
    ? [
        { path: 'transform.rotationX', label: 'X rotation', kind: 'num' as Kind, def: 0, animatable: true },
        { path: 'transform.rotationY', label: 'Y rotation', kind: 'num' as Kind, def: 0, animatable: true },
        { path: 'transform.rotation', label: 'Z rotation', kind: 'num' as Kind, def: 0, animatable: true },
      ]
    : [{ path: 'transform.rotation', label: 'Rotation', kind: 'num' as Kind, def: 0, animatable: true }]),
  { path: 'transform.opacity', label: 'Opacity', kind: 'num', def: 100, animatable: true },
  { path: 'transform.skew', label: 'Skew', kind: 'num', def: 0, animatable: true },
  { path: 'transform.skewAxis', label: 'Skew axis', kind: 'num', def: 0, animatable: true },
];
const TEXT_DEFS: PropDef[] = [
  { path: 'text.text', label: 'Source text', kind: 'str', def: '', animatable: true },
  { path: 'text.font', label: 'Font', kind: 'str', def: 'Montserrat' },
  { path: 'text.weight', label: 'Weight', kind: 'num', def: 700 },
  { path: 'text.size', label: 'Size', kind: 'num', def: 100, animatable: true },
  { path: 'text.fill', label: 'Fill', kind: 'color', def: '#ffffff', animatable: true },
  { path: 'text.stroke', label: 'Stroke', kind: 'color', def: '#000000', animatable: true },
  { path: 'text.strokeWidth', label: 'Stroke width', kind: 'num', def: 0, animatable: true },
  { path: 'text.tracking', label: 'Tracking', kind: 'num', def: 0, animatable: true },
  { path: 'text.leading', label: 'Leading', kind: 'num', def: 120, animatable: true },
  { path: 'text.justify', label: 'Justify', kind: 'select', def: 'center', options: ['left', 'center', 'right'] },
  { path: 'text.anchorGrouping', label: 'Anchor grouping', kind: 'select', def: 'chars', options: ['chars', 'words', 'lines', 'all'] },
  { path: 'text.groupAlign', label: 'Grouping alignment', kind: 'vec', def: [0, 0], animatable: true },
];
const ANIM_PROPS: Record<string, { kind: Kind; def: unknown }> = {
  position: { kind: 'vec', def: [0, 100] },
  anchor: { kind: 'vec', def: [0, 0] },
  scale: { kind: 'vec', def: [0, 0] },
  rotation: { kind: 'num', def: 90 },
  rotationX: { kind: 'num', def: -90 },
  rotationY: { kind: 'num', def: 90 },
  skew: { kind: 'num', def: 20 },
  opacity: { kind: 'num', def: 0 },
  fill: { kind: 'color', def: '#e0262b' },
  stroke: { kind: 'color', def: '#ffffff' },
  strokeWidth: { kind: 'num', def: 4 },
  tracking: { kind: 'num', def: 500 },
  blur: { kind: 'vec', def: [20, 20] },
  characterOffset: { kind: 'num', def: 10 },
};
const SELECTOR_DEFS: PropDef[] = [
  { path: 'start', label: 'Start', kind: 'num', def: 0, animatable: true },
  { path: 'end', label: 'End', kind: 'num', def: 100, animatable: true },
  { path: 'offset', label: 'Offset', kind: 'num', def: 0, animatable: true },
  { path: 'amount', label: 'Amount', kind: 'num', def: 100, animatable: true },
  { path: 'basedOn', label: 'Based on', kind: 'select', def: 'chars', options: ['chars', 'charsNoSpaces', 'words', 'lines'] },
  { path: 'shape', label: 'Shape', kind: 'select', def: 'square', options: ['square', 'rampUp', 'rampDown', 'triangle', 'round', 'smooth'] },
  { path: 'mode', label: 'Mode', kind: 'select', def: 'add', options: ['add', 'subtract', 'intersect', 'min', 'max', 'difference'] },
  { path: 'easeHigh', label: 'Ease high', kind: 'num', def: 0, animatable: true },
  { path: 'easeLow', label: 'Ease low', kind: 'num', def: 0, animatable: true },
  { path: 'randomize', label: 'Randomize order', kind: 'bool', def: false },
];
const MASK_DEFS: PropDef[] = [
  { path: 'mode', label: 'Mode', kind: 'select', def: 'add', options: ['add', 'subtract', 'intersect', 'difference', 'none'] },
  { path: 'feather', label: 'Feather', kind: 'num', def: 0, animatable: true },
  { path: 'opacity', label: 'Opacity', kind: 'num', def: 100, animatable: true },
  { path: 'expansion', label: 'Expansion', kind: 'num', def: 0, animatable: true },
  { path: 'inverted', label: 'Inverted', kind: 'bool', def: false },
];

const kindOf = (v: unknown): Kind => (typeof v === 'number' ? 'num' : Array.isArray(v) ? 'vec' : typeof v === 'string' && /^#[0-9a-f]{3,8}$/i.test(v) ? 'color' : typeof v === 'boolean' ? 'bool' : 'str');

const LAYER_TEMPLATES: Record<string, (comp: Comp) => Partial<Layer> & { type: LayerType }> = {
  Text: () => ({ type: 'text', name: 'Text', text: { text: 'TEXT', font: 'Montserrat', weight: 800, size: 140, fill: '#ffffff', justify: 'center' } }),
  Rectangle: () => ({ type: 'shape', name: 'Rectangle', shapes: [{ ty: 'group', items: [{ ty: 'rect', size: [400, 200], roundness: 0 }, { ty: 'fill', color: '#ffffff' }] }] }),
  Ellipse: () => ({ type: 'shape', name: 'Ellipse', shapes: [{ ty: 'group', items: [{ ty: 'ellipse', size: [300, 300] }, { ty: 'fill', color: '#ffffff' }] }] }),
  Star: () => ({ type: 'shape', name: 'Star', shapes: [{ ty: 'group', items: [{ ty: 'star', points: 5, outerRadius: 160, innerRadius: 70 }, { ty: 'fill', color: '#ffd400' }] }] }),
  Line: () => ({ type: 'shape', name: 'Line', shapes: [{ ty: 'group', items: [{ ty: 'path', path: { v: [[-300, 0], [300, 0]], i: [[0, 0], [0, 0]], o: [[0, 0], [0, 0]], c: false } }, { ty: 'trim', start: 0, end: 100 }, { ty: 'stroke', color: '#ffffff', width: 6 }] }] }),
  Solid: (c) => ({ type: 'solid', name: 'Solid', solid: { color: '#202024', w: c.w, h: c.h } }),
  Null: () => ({ type: 'null', name: 'Null' }),
  Camera: (c) => ({ type: 'camera', name: 'Camera', camera: { zoom: c.w * 1.38889, poi: [c.w / 2, c.h / 2, 0] }, transform: { position: [c.w / 2, c.h / 2, -c.w * 1.38889] } }),
  Adjustment: () => ({ type: 'adjustment', name: 'Adjustment', effects: [] }),
};

// ---- Small inputs ------------------------------------------------------------

const NumIn: React.FC<{ v: number; onV: (n: number) => void; w?: string }> = ({ v, onV, w = 'w-16' }) => {
  const [txt, setTxt] = useState(fmt(v));
  const drag = useRef<{ x: number; v: number } | null>(null);
  useEffect(() => setTxt(fmt(v)), [v]);
  return (
    <input
      value={txt}
      onChange={(e) => setTxt(e.target.value)}
      onBlur={() => {
        const n = Number(txt);
        if (Number.isFinite(n)) onV(n);
        else setTxt(fmt(v));
      }}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      onPointerDown={(e) => {
        if (e.altKey || e.button === 1) {
          drag.current = { x: e.clientX, v };
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
        }
      }}
      onPointerMove={(e) => drag.current && onV(drag.current.v + (e.clientX - drag.current.x) * (e.shiftKey ? 10 : 1))}
      onPointerUp={() => (drag.current = null)}
      title="Alt-drag to scrub"
      className={`${w} h-6 rounded bg-[#0f1013] border border-edge px-1 text-[11.5px] font-mono text-sky-300 tabular-nums`}
    />
  );
};

const ValueIn: React.FC<{ kind: Kind; v: unknown; options?: readonly string[]; onV: (v: unknown) => void }> = ({ kind, v, options, onV }) => {
  if (kind === 'num') return <NumIn v={Number(v) || 0} onV={onV} />;
  if (kind === 'vec') {
    const a = Array.isArray(v) ? v : [0, 0];
    return (
      <span className="flex gap-1">
        {a.map((x, i) => (
          <NumIn key={i} v={Number(x) || 0} onV={(n) => onV(a.map((y, j) => (j === i ? n : y)))} w="w-14" />
        ))}
      </span>
    );
  }
  if (kind === 'color')
    return (
      <span className="flex items-center gap-1">
        <input type="color" value={String(v ?? '#ffffff').slice(0, 7)} onChange={(e) => onV(e.target.value + (String(v ?? '').length === 9 ? String(v).slice(7) : ''))} className="w-6 h-6 bg-transparent" />
        <input value={String(v ?? '')} onChange={(e) => onV(e.target.value)} className="w-20 h-6 rounded bg-[#0f1013] border border-edge px-1 text-[11px] font-mono text-slate-200" />
      </span>
    );
  if (kind === 'select')
    return (
      <select value={String(v ?? options?.[0] ?? '')} onChange={(e) => onV(e.target.value)} className="h-6 rounded bg-[#0f1013] border border-edge px-1 text-[11.5px] text-slate-200">
        {options?.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
    );
  if (kind === 'path') return <span className="text-[11px] text-slate-400">{(v as { v?: unknown[] })?.v?.length ?? 0} points</span>;
  if (kind === 'bool') return <input type="checkbox" checked={Boolean(v)} onChange={(e) => onV(e.target.checked)} />;
  return <input value={String(v ?? '')} onChange={(e) => onV(e.target.value)} className="flex-1 min-w-0 h-6 rounded bg-[#0f1013] border border-edge px-1 text-[11.5px] text-slate-200" />;
};

// ---- The graph editor: one key's ease as a bezier you drag -------------------

const EaseGraph: React.FC<{ ease: Ease | undefined; onEase: (e: Ease) => void; values?: number[] }> = ({ ease, onEase, values }) => {
  const S = 180;
  const P = 24;
  const e = !ease || ease === 'linear' ? [0, 0, 1, 1] : ease === 'hold' ? [1, 0, 1, 0] : ease;
  const ref = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<0 | 1 | null>(null);
  const toXY = (x: number, y: number) => [P + x * S, P + S - y * S];
  const fromXY = (cx: number, cy: number) => {
    const r = ref.current!.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (cx - r.left - P) / S)), Math.round(((P + S - (cy - r.top)) / S) * 1000) / 1000];
  };
  const curve = Array.from({ length: 41 }, (_, i) => {
    const x = i / 40;
    const y = ease === 'hold' ? 0 : !ease || ease === 'linear' ? x : bezierEase(ease, x);
    return toXY(x, y).join(',');
  }).join(' ');
  const [h1x, h1y] = toXY(e[0], e[1]);
  const [h2x, h2y] = toXY(e[2], e[3]);
  return (
    <div className="flex gap-3 items-start">
      <svg
        ref={ref}
        width={S + P * 2}
        height={S + P * 2}
        className="bg-[#0c0d10] rounded border border-edge select-none"
        onPointerMove={(ev) => {
          if (drag === null) return;
          const [x, y] = fromXY(ev.clientX, ev.clientY);
          const next = [...e] as [number, number, number, number];
          next[drag * 2] = x;
          next[drag * 2 + 1] = y;
          onEase(next);
        }}
        onPointerUp={() => setDrag(null)}
        onPointerLeave={() => setDrag(null)}
      >
        <rect x={P} y={P} width={S} height={S} fill="none" stroke="#2a2c33" />
        <line x1={P} y1={P + S} x2={P + S} y2={P} stroke="#2a2c33" strokeDasharray="3 3" />
        {values && values.length > 1 && (
          <polyline
            fill="none"
            stroke="#3b82f680"
            points={values
              .map((v, i) => {
                const lo = Math.min(...values);
                const hi = Math.max(...values);
                return toXY(i / (values.length - 1), hi === lo ? 0.5 : (v - lo) / (hi - lo)).join(',');
              })
              .join(' ')}
          />
        )}
        <polyline points={curve} fill="none" stroke="#a78bfa" strokeWidth={2} />
        {ease !== 'hold' && (
          <>
            <line x1={P} y1={P + S} x2={h1x} y2={h1y} stroke="#f59e0b" />
            <line x1={P + S} y1={P} x2={h2x} y2={h2y} stroke="#f59e0b" />
            <circle cx={h1x} cy={h1y} r={6} fill="#f59e0b" onPointerDown={(ev) => { (ev.target as Element).setPointerCapture(ev.pointerId); setDrag(0); }} />
            <circle cx={h2x} cy={h2y} r={6} fill="#f59e0b" onPointerDown={(ev) => { (ev.target as Element).setPointerCapture(ev.pointerId); setDrag(1); }} />
          </>
        )}
      </svg>
      <div className="flex flex-col gap-1 text-[11px]">
        <span className="text-slate-500">Ease to the next key</span>
        <div className="grid grid-cols-2 gap-1">
          {Object.keys(EASES).map((n) => (
            <button key={n} type="button" onClick={() => onEase(EASES[n])} className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-left">
              {n}
            </button>
          ))}
        </div>
        <span className="font-mono text-slate-400">{Array.isArray(ease) ? `cubic-bezier(${ease.map((x) => x.toFixed(2)).join(', ')})` : ease ?? 'linear'}</span>
      </div>
    </div>
  );
};

interface Ed {
  comp: Comp;
  commit: (ops: CompOp[]) => void;
  lt: (l: Layer | null) => number;
  setT: (t: number) => void;
  selProp: { base: string; path: string; t?: number } | null;
  setSelProp: (p: { base: string; path: string; t?: number } | null) => void;
  setNote: (m: string) => void;
}

  /** One property row: stopwatch, name, value (at the playhead), add/remove key, expression. */
const PropRow: React.FC<{ base: string; def: PropDef; layerId: string; ed: Ed }> = ({ base, def, layerId, ed }) => {
  const { comp, commit, lt, setT, selProp, setSelProp, setNote } = ed;
    const full = base ? `${base}.${def.path}` : def.path;
    const l = comp.layers.find((x) => x.id === layerId)!;
    const raw = getAt(l, full) as Prop<unknown> | undefined;
    const keyed = isKeyed(raw) || (isExpr(raw) && Boolean((raw as { k?: unknown[] }).k?.length));
    const expr = isExpr(raw) ? (raw as { x: string }).x : null;
    const at = lt(l);
    const value = propAt(raw, def.def, { t: at });
    const keys: Key<unknown>[] = isKeyed(raw) ? sortKeys(raw.k) : isExpr(raw) && (raw as { k?: Key<unknown>[] }).k ? sortKeys((raw as { k: Key<unknown>[] }).k) : [];
    const onKey = keys.find((k) => Math.abs(k.t - at) < 0.5 / comp.fps);
    const [showX, setShowX] = useState(Boolean(expr));
    const [xTxt, setXTxt] = useState(expr ?? '');
    const setV = (v: unknown) => commit([keyed ? { op: 'key', layer: layerId, path: full, t: at, v, ...(onKey?.e ? { e: onKey.e } : {}) } : isExpr(raw) ? { op: 'set', layer: layerId, path: `${full}.v`, value: v } : { op: 'set', layer: layerId, path: full, value: v }]);
    const selected = selProp?.path === full;
    return (
      <div className={`flex flex-col ${selected ? 'bg-violet-500/10' : ''}`}>
        <div className="flex items-center gap-1.5 h-7 px-1">
          {def.animatable ? (
            <button
              type="button"
              title={keyed ? 'Stop animating (keeps the value here)' : 'Animate: a key at the playhead'}
              onClick={() => commit([keyed ? { op: 'set', layer: layerId, path: full, value } : { op: 'key', layer: layerId, path: full, t: at, v: value }])}
              className={`w-4 h-4 rounded-full border ${keyed ? 'bg-amber-400 border-amber-300' : 'border-slate-500'}`}
            />
          ) : (
            <span className="w-4" />
          )}
          <button type="button" onClick={() => setSelProp({ base, path: full })} className="w-32 shrink-0 text-left text-[11.5px] text-slate-300 truncate cursor-default">
            {def.label}
          </button>
          <ValueIn kind={def.kind} v={value} options={def.options} onV={setV} />
          <span className="flex-1" />
          {keyed && (
            <span className="flex items-center gap-0.5">
              <button type="button" title="Previous key" onClick={() => { const k = [...keys].reverse().find((x) => x.t < at - 1e-6); if (k) setT(k.t * (l.stretch || 1) + (l.start ?? 0)); }} className="text-slate-400 text-[11px] px-0.5">‹</button>
              <button
                type="button"
                title={onKey ? 'Take this key away' : 'Add a key here'}
                onClick={() => commit([onKey ? { op: 'unkey', layer: layerId, path: full, t: onKey.t } : { op: 'key', layer: layerId, path: full, t: at, v: value }])}
              >
                <Diamond className={`w-3.5 h-3.5 ${onKey ? 'fill-amber-400 text-amber-400' : 'text-slate-500'}`} />
              </button>
              <button type="button" title="Next key" onClick={() => { const k = keys.find((x) => x.t > at + 1e-6); if (k) setT(k.t * (l.stretch || 1) + (l.start ?? 0)); }} className="text-slate-400 text-[11px] px-0.5">›</button>
            </span>
          )}
          {def.animatable && (
            <button type="button" title="Expression" onClick={() => setShowX((s) => !s)} className={`text-[11px] italic px-1 rounded ${expr ? 'text-emerald-300 bg-emerald-500/15' : 'text-slate-500'}`}>
              ƒx
            </button>
          )}
        </div>
        {showX && (
          <div className="flex gap-1 px-6 pb-1">
            <textarea
              value={xTxt}
              onChange={(e) => setXTxt(e.target.value)}
              rows={2}
              placeholder='wiggle(2, 20)   •   loopOut("cycle")   •   value + [0, Math.sin(time*4)*20]'
              className="flex-1 rounded bg-[#0b0c0f] border border-edge p-1 font-mono text-[11px] text-emerald-200"
            />
            <div className="flex flex-col gap-1">
              <button
                type="button"
                onClick={() => {
                  const err = xTxt.trim() ? checkExpression(xTxt) : null;
                  if (err) return setNote(`Expression: ${err}`);
                  commit([{ op: 'expr', layer: layerId, path: full, x: xTxt.trim() ? xTxt : null }]);
                }}
                className="px-2 py-0.5 rounded bg-emerald-600 text-white text-[11px]"
              >
                Use
              </button>
              {expr && (
                <button type="button" onClick={() => commit([{ op: 'expr', layer: layerId, path: full, x: null }])} className="px-2 py-0.5 rounded bg-slate-700 text-[11px] text-slate-200">
                  Off
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    );
  };

const Group: React.FC<{ id: string; label: string; right?: React.ReactNode; children: React.ReactNode; open: Record<string, boolean>; setOpen: React.Dispatch<React.SetStateAction<Record<string, boolean>>> }> = ({ id, label, right, children, open, setOpen }) => (
    <div className="border-b border-edge/60">
      <div className="flex items-center gap-1 h-7 px-1">
        <button type="button" onClick={() => setOpen((o) => ({ ...o, [id]: !o[id] }))} className="flex items-center gap-1 text-[12px] font-semibold text-slate-200 cursor-default">
          {open[id] !== false ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
          {label}
        </button>
        <span className="flex-1" />
        {right}
      </div>
      {open[id] !== false && <div className="pb-1">{children}</div>}
    </div>
  );


// ---- The editor -----------------------------------------------------------------

export const CompEditor: React.FC<{
  comp: Comp;
  onChange: (c: Comp) => void;
  onClose: () => void;
  /** The words it was made for (for saving a preset). */
  words?: string;
  title?: string;
}> = ({ comp, onChange, onClose, words, title }) => {
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [sel, setSel] = useState<string | null>(comp.layers[0]?.id ?? null);
  const [selProp, setSelProp] = useState<{ base: string; path: string; t?: number } | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({ transform: true, text: true, animators: true, effects: true, masks: true, layer: false });
  const [note, setNote] = useState('');
  const [history, setHistory] = useState<Comp[]>([]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const errors = useRef(new Set<string>());
  const layer = comp.layers.find((l) => l.id === sel) ?? null;

  const commit = useCallback(
    (ops: CompOp[]) => {
      try {
        const next = applyOps(comp, ops);
        setHistory((h) => [...h.slice(-49), comp]);
        onChange(next);
        setNote('');
      } catch (e) {
        setNote(e instanceof Error ? e.message : String(e));
      }
    },
    [comp, onChange]
  );
  const undo = () => {
    const prev = history[history.length - 1];
    if (!prev) return;
    setHistory((h) => h.slice(0, -1));
    onChange(prev);
  };

  // Draw.
  useEffect(() => {
    void compReady(comp);
  }, [comp]);
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, c.width, c.height);
    // A checkerboard: what is clear shows the video under it.
    const cs = 16;
    for (let y = 0; y < c.height; y += cs) for (let x = 0; x < c.width; x += cs) {
      ctx.fillStyle = ((x + y) / cs) % 2 ? '#1a1b1f' : '#141518';
      ctx.fillRect(x, y, cs, cs);
    }
    errors.current = new Set();
    renderComp(ctx, comp, t, c.width, c.height, { errors: errors.current });
  }, [comp, t]);
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    const step = (now: number) => {
      setT((x) => {
        const n = x + (now - last) / 1000;
        return n >= comp.duration ? 0 : n;
      });
      last = now;
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing, comp.duration]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'TEXTAREA') return;
      if (e.key === ' ') {
        e.preventDefault();
        setPlaying((p) => !p);
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'z') undo();
      else if (e.key === 'ArrowRight') setT((x) => Math.min(comp.duration, x + 1 / comp.fps));
      else if (e.key === 'ArrowLeft') setT((x) => Math.max(0, x - 1 / comp.fps));
      else if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // The layer's own time at the playhead (its keys are in it).
  const lt = (l: Layer | null) => (l ? (t - (l.start ?? 0)) / (l.stretch || 1) : t);

  const ed: Ed = { comp, commit, lt, setT, selProp, setSelProp, setNote };

  // Picture handles: drag the selected layer's anchor to move it.
  const handles = useMemo(() => (layer && layer.type !== 'camera' ? layerHandles(comp, layer.id, t) : null), [comp, layer, t]);
  const dragging = useRef<{ x: number; y: number; pos: number[] } | null>(null);
  // The picture as big as its space allows, in the comp's shape.
  const viewBox = useRef<HTMLDivElement>(null);
  const [space, setSpace] = useState({ w: 720, h: 405 });
  useEffect(() => {
    const el = viewBox.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => setSpace({ w: e.contentRect.width - 16, h: e.contentRect.height - 16 }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const viewW = Math.max(120, Math.round(Math.min(space.w, (space.h * comp.w) / comp.h)));
  const viewH = Math.round((viewW * comp.h) / comp.w);
  const k = viewW / comp.w;

  // Timeline.
  const animatedPaths = (l: Layer): { path: string; keys: Key<unknown>[] }[] => {
    const out: { path: string; keys: Key<unknown>[] }[] = [];
    const walk = (o: unknown, base: string) => {
      if (!o || typeof o !== 'object') return;
      if (isKeyed(o as never) || (isExpr(o as never) && (o as { k?: unknown[] }).k)) {
        out.push({ path: base, keys: sortKeys((o as { k: Key<unknown>[] }).k) });
        return;
      }
      for (const [k2, v] of Object.entries(o as Record<string, unknown>)) walk(v, base ? `${base}.${k2}` : k2);
    };
    walk(l, '');
    return out;
  };
  const tlW = Math.max(200, Math.round(space.w - 190));
  const timeX = (s: number) => (s / comp.duration) * tlW;
  const keyDrag = useRef<{ layer: string; path: string; from: number; x0: number } | null>(null);

  const selectedKeys: Key<unknown>[] = useMemo(() => {
    if (!selProp || !layer) return [];
    const raw = getAt(layer, selProp.path) as Prop<unknown>;
    return isKeyed(raw) ? sortKeys(raw.k) : isExpr(raw) && (raw as { k?: Key<unknown>[] }).k ? sortKeys((raw as { k: Key<unknown>[] }).k) : [];
  }, [selProp, layer]);
  const graphKey = selectedKeys.find((kk) => Math.abs(kk.t - (selProp?.t ?? -1)) < 1e-6) ?? selectedKeys.find((kk, i) => i < selectedKeys.length - 1 && kk.t <= lt(layer) && selectedKeys[i + 1].t > lt(layer)) ?? selectedKeys[0];
  const graphValues = useMemo(() => {
    if (!graphKey || !layer || !selProp) return undefined;
    const i = selectedKeys.indexOf(graphKey);
    const next = selectedKeys[i + 1];
    if (!next || typeof graphKey.v !== 'number') return undefined;
    return Array.from({ length: 30 }, (_, j) => Number(keyedAt(selectedKeys, graphKey.t + ((next.t - graphKey.t) * j) / 29)));
  }, [graphKey, selectedKeys, layer, selProp]);

  const exportLottie = () => {
    const blob = new Blob([JSON.stringify(compToLottie(comp))], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${(title ?? comp.name ?? 'comp').replace(/[^\w\- ]+/g, '').trim() || 'comp'}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  const importLottie = async (file: File) => {
    try {
      const c = lottieToComp(JSON.parse(await file.text()));
      if (!c) return setNote(`${file.name} is not a Lottie animation.`);
      setHistory((h) => [...h, comp]);
      onChange(c);
      setSel(c.layers[0]?.id ?? null);
    } catch {
      setNote(`${file.name} could not be read.`);
    }
  };
  const savePreset = () => {
    const name = window.prompt('Name for this preset', title ?? comp.name ?? 'My animation');
    if (!name) return;
    const list = loadUserPresets().filter((p) => p.name !== name);
    list.push({ name, comp: toUserPreset(comp, words ?? ''), words: words ?? '' });
    localStorage.setItem(USER_PRESETS_KEY, JSON.stringify(list));
    setNote(`Saved "${name}" to My animations.`);
  };
  const lottieInput = useRef<HTMLInputElement>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [presetOpen, setPresetOpen] = useState(false);

  return (
    <div className="fixed inset-0 z-[90] bg-black/70 flex items-center justify-center" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="w-[min(1500px,96vw)] h-[min(940px,94vh)] rounded-xl bg-[#121316] border border-edge shadow-2xl flex flex-col overflow-hidden text-slate-200">
        {/* Header */}
        <div className="h-10 shrink-0 flex items-center gap-2 px-3 border-b border-edge">
          <Layers className="w-4 h-4 text-violet-300" />
          <span className="text-[13px] font-semibold">Motion comp</span>
          <span className="text-[12px] text-slate-500 truncate max-w-[220px]">{title ?? comp.name}</span>
          <span className="flex-1" />
          <label className="text-[11px] text-slate-400 flex items-center gap-1">
            Length <NumIn v={comp.duration} onV={(n) => commit([{ op: 'comp', set: { duration: Math.max(0.1, n) } }])} />s
          </label>
          <label className="text-[11px] text-slate-400 flex items-center gap-1">
            fps <NumIn v={comp.fps} onV={(n) => commit([{ op: 'comp', set: { fps: Math.max(1, Math.round(n)) } }])} w="w-10" />
          </label>
          <label className="text-[11px] text-slate-400 flex items-center gap-1">
            <input type="checkbox" checked={Boolean(comp.loop)} onChange={(e) => commit([{ op: 'comp', set: { loop: e.target.checked } }])} /> Loop
          </label>
          <button type="button" onClick={() => setPresetOpen((x) => !x)} className="h-7 px-2 rounded bg-slate-800 hover:bg-slate-700 text-[12px]">Presets</button>
          <button type="button" onClick={() => lottieInput.current?.click()} title="Open a Lottie (.json) here" className="h-7 px-2 rounded bg-slate-800 hover:bg-slate-700 text-[12px] flex items-center gap-1"><Upload className="w-3.5 h-3.5" /> Lottie</button>
          <input ref={lottieInput} type="file" accept=".json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importLottie(f); }} />
          <button type="button" onClick={exportLottie} title="Save as a Lottie (.json)" className="h-7 px-2 rounded bg-slate-800 hover:bg-slate-700 text-[12px] flex items-center gap-1"><Download className="w-3.5 h-3.5" /> Lottie</button>
          <button type="button" onClick={savePreset} title="Keep as one of My animations" className="h-7 px-2 rounded bg-slate-800 hover:bg-slate-700 text-[12px] flex items-center gap-1"><Save className="w-3.5 h-3.5" /> Preset</button>
          <button type="button" onClick={undo} disabled={!history.length} className="h-7 px-2 rounded bg-slate-800 hover:bg-slate-700 text-[12px] disabled:opacity-40">Undo</button>
          <button type="button" onClick={onClose} className="w-7 h-7 rounded hover:bg-slate-700 flex items-center justify-center" aria-label="Close"><X className="w-4 h-4" /></button>
        </div>
        {presetOpen && (
          <div className="shrink-0 border-b border-edge p-2 flex flex-wrap gap-1 max-h-32 overflow-y-auto">
            {COMP_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                title={p.description}
                onClick={() => {
                  const c = buildPreset(p.id, { text: words?.trim() || 'TEXT', duration: comp.duration });
                  if (!c) return;
                  setHistory((h) => [...h, comp]);
                  onChange(c);
                  setSel(c.layers[0]?.id ?? null);
                  setPresetOpen(false);
                }}
                className="px-2 py-1 rounded bg-slate-800 hover:bg-violet-600 text-[11.5px]"
              >
                {p.name}
              </button>
            ))}
          </div>
        )}
        {note && <div className="shrink-0 px-3 py-1 text-[11.5px] text-amber-300 bg-amber-500/10">{note}</div>}

        <div className="flex-1 min-h-0 flex">
          {/* Layers */}
          <div className="w-60 shrink-0 border-r border-edge flex flex-col">
            <div className="h-8 flex items-center gap-1 px-2 border-b border-edge">
              <span className="text-[12px] font-semibold">Layers</span>
              <span className="flex-1" />
              <div className="relative">
                <button type="button" onClick={() => setAddOpen((x) => !x)} className="h-6 px-1.5 rounded bg-violet-600 text-white text-[11px] flex items-center gap-0.5"><Plus className="w-3 h-3" /> Layer</button>
                {addOpen && (
                  <div className="absolute right-0 top-7 z-10 w-36 rounded border border-edge bg-[#1a1b20] shadow-xl">
                    {Object.entries(LAYER_TEMPLATES).map(([name, make]) => (
                      <button
                        key={name}
                        type="button"
                        onClick={() => {
                          const l = make(comp);
                          const id = `${l.type}${Date.now().toString(36)}`;
                          commit([{ op: 'addLayer', layer: { ...l, id }, index: 0 }]);
                          setSel(id);
                          setAddOpen(false);
                        }}
                        className="w-full text-left px-2 py-1 text-[12px] hover:bg-violet-600/40"
                      >
                        {name}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div className="flex-1 overflow-y-auto">
              {comp.layers.map((l, i) => (
                <div
                  key={l.id}
                  onClick={() => setSel(l.id)}
                  className={`flex items-center gap-1 h-7 px-1.5 text-[12px] border-b border-edge/40 cursor-default ${l.id === sel ? 'bg-violet-600/25' : 'hover:bg-white/5'}`}
                >
                  <span className="w-4 text-[10px] text-slate-500 tabular-nums">{i + 1}</span>
                  <button type="button" onClick={(e) => { e.stopPropagation(); commit([{ op: 'set', layer: l.id, path: 'hidden', value: l.hidden ? null : true }]); }}>
                    {l.hidden ? <EyeOff className="w-3.5 h-3.5 text-slate-600" /> : <Eye className="w-3.5 h-3.5 text-slate-400" />}
                  </button>
                  <span className="text-[9.5px] uppercase text-slate-500 w-9 truncate">{l.type}</span>
                  <span className="flex-1 truncate">{l.name ?? l.id}</span>
                  {l.matte && <span title={`Track matte: ${l.matte.mode}`} className="text-[9px] text-sky-300">TM</span>}
                  {l.parent && <span title={`Parent: ${l.parent}`} className="text-[9px] text-amber-300">P</span>}
                  {l.threeD && <span className="text-[9px] text-pink-300">3D</span>}
                </div>
              ))}
            </div>
            {layer && (
              <div className="shrink-0 border-t border-edge p-1.5 flex gap-1">
                <button type="button" title="Up" onClick={() => commit([{ op: 'moveLayer', layer: layer.id, index: Math.max(0, comp.layers.indexOf(layer) - 1) }])} className="flex-1 h-6 rounded bg-slate-800 text-[11px]">▲</button>
                <button type="button" title="Down" onClick={() => commit([{ op: 'moveLayer', layer: layer.id, index: comp.layers.indexOf(layer) + 1 }])} className="flex-1 h-6 rounded bg-slate-800 text-[11px]">▼</button>
                <button type="button" title="Duplicate" onClick={() => commit([{ op: 'duplicate', layer: layer.id }])} className="flex-1 h-6 rounded bg-slate-800 flex items-center justify-center"><Copy className="w-3 h-3" /></button>
                <button type="button" title="Delete" onClick={() => { commit([{ op: 'removeLayer', layer: layer.id }]); setSel(null); }} className="flex-1 h-6 rounded bg-slate-800 flex items-center justify-center"><Trash2 className="w-3 h-3 text-rose-300" /></button>
              </div>
            )}
          </div>

          {/* Viewer + timeline */}
          <div className="flex-1 min-w-0 flex flex-col">
            <div ref={viewBox} className="flex-1 min-h-0 min-w-0 overflow-hidden flex items-center justify-center bg-[#0b0c0e] relative">
              <div className="relative" style={{ width: viewW, height: viewH }}>
                <canvas ref={canvas} width={viewW} height={viewH} className="block rounded" />
                {handles && (
                  <svg
                    width={viewW}
                    height={viewH}
                    className="absolute inset-0"
                    onPointerMove={(e) => {
                      const d = dragging.current;
                      if (!d || !layer) return;
                      const dx = (e.clientX - d.x) / k;
                      const dy = (e.clientY - d.y) / k;
                      const next = [d.pos[0] + dx, d.pos[1] + dy, ...(d.pos.length > 2 ? [d.pos[2]] : [])];
                      const raw = layer.transform?.position;
                      const keyed = isKeyed(raw as never);
                      // Moves the layer in its parent's space: fine for unparented layers; parented ones move by the same amount.
                      onChange(applyOps(comp, [keyed ? { op: 'key', layer: layer.id, path: 'transform.position', t: lt(layer), v: next } : { op: 'set', layer: layer.id, path: 'transform.position', value: next }]));
                    }}
                    onPointerUp={() => (dragging.current = null)}
                    style={{ pointerEvents: 'none' }}
                  >
                    <polygon points={handles.corners.map(([x, y]) => `${x * k},${y * k}`).join(' ')} fill="none" stroke="#a78bfa" strokeDasharray="4 3" />
                    <circle
                      cx={handles.anchor[0] * k}
                      cy={handles.anchor[1] * k}
                      r={7}
                      fill="#a78bfa"
                      stroke="#fff"
                      style={{ pointerEvents: 'all', cursor: 'move' }}
                      onPointerDown={(e) => {
                        (e.currentTarget.ownerSVGElement as SVGSVGElement).style.pointerEvents = 'all';
                        (e.target as Element).setPointerCapture(e.pointerId);
                        setHistory((h) => [...h, comp]);
                        dragging.current = { x: e.clientX, y: e.clientY, pos: propAt(layer!.transform?.position, [comp.w / 2, comp.h / 2], { t: lt(layer) }) as number[] };
                      }}
                    />
                  </svg>
                )}
              </div>
              {errors.current.size > 0 && <div className="absolute left-2 bottom-2 text-[11px] text-rose-300 bg-black/60 rounded px-2 py-1">Expression: {[...errors.current][0]}</div>}
            </div>
            {/* Transport */}
            <div className="h-9 shrink-0 flex items-center gap-2 px-2 border-t border-edge">
              <button type="button" onClick={() => setPlaying((p) => !p)} className="w-7 h-7 rounded bg-violet-600 flex items-center justify-center" aria-label={playing ? 'Pause' : 'Play'}>
                {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              </button>
              <span className="font-mono text-[12px] tabular-nums text-slate-300 w-24">
                {t.toFixed(2)}s · f{Math.round(t * comp.fps)}
              </span>
              <input type="range" min={0} max={comp.duration} step={1 / comp.fps} value={t} onChange={(e) => setT(Number(e.target.value))} className="flex-1" />
            </div>
            {/* Timeline */}
            <div className="h-56 shrink-0 border-t border-edge overflow-y-auto">
              <div className="relative" style={{ marginLeft: 180, width: tlW }}>
                <div
                  className="h-5 border-b border-edge relative cursor-ew-resize"
                  onPointerDown={(e) => {
                    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                    setT(Math.max(0, Math.min(comp.duration, ((e.clientX - r.left) / tlW) * comp.duration)));
                  }}
                >
                  {Array.from({ length: Math.floor(comp.duration) + 1 }, (_, s) => (
                    <span key={s} className="absolute top-0 text-[9.5px] text-slate-500" style={{ left: timeX(s) }}>
                      {s}s
                    </span>
                  ))}
                </div>
                <div className="absolute top-0 bottom-0 w-px bg-rose-500 pointer-events-none" style={{ left: timeX(t), height: 2000 }} />
              </div>
              {comp.layers.map((l) => (
                <div key={l.id}>
                  <div className={`flex items-center h-6 ${l.id === sel ? 'bg-violet-600/10' : ''}`} onClick={() => setSel(l.id)}>
                    <span className="w-[180px] shrink-0 px-2 text-[11.5px] truncate">{l.name ?? l.id}</span>
                    <div className="relative h-4" style={{ width: tlW }}>
                      <div
                        className="absolute top-0.5 h-3 rounded bg-slate-600/60"
                        style={{ left: timeX(l.in ?? 0), width: Math.max(2, timeX((l.out ?? comp.duration) - (l.in ?? 0))) }}
                      />
                    </div>
                  </div>
                  {l.id === sel &&
                    animatedPaths(l).map(({ path, keys }) => (
                      <div key={path} className={`flex items-center h-5 ${selProp?.path === path ? 'bg-violet-500/10' : ''}`}>
                        <button type="button" onClick={() => setSelProp({ base: '', path })} className="w-[180px] shrink-0 pl-5 pr-1 text-left text-[10.5px] text-slate-400 truncate cursor-default">
                          {path}
                        </button>
                        <div
                          className="relative h-4"
                          style={{ width: tlW }}
                          onPointerMove={(e) => {
                            const d = keyDrag.current;
                            if (!d) return;
                            const nt = Math.max(0, d.from + ((e.clientX - d.x0) / tlW) * comp.duration);
                            const snapped = Math.round(nt * comp.fps) / comp.fps;
                            const raw = getAt(l, d.path) as { k: Key<unknown>[] };
                            const key = raw.k.find((kk) => Math.abs(kk.t - d.from) < 1e-6);
                            if (!key || Math.abs(snapped - d.from) < 1e-6) return;
                            onChange(applyOps(comp, [{ op: 'unkey', layer: l.id, path: d.path, t: d.from }, { op: 'key', layer: l.id, path: d.path, t: snapped, v: key.v, ...(key.e ? { e: key.e } : {}) }]));
                            keyDrag.current = { ...d, from: snapped, x0: e.clientX - ((nt - snapped) / comp.duration) * tlW };
                            setSelProp({ base: '', path: d.path, t: snapped });
                          }}
                          onPointerUp={() => (keyDrag.current = null)}
                        >
                          {keys.map((kk) => {
                            const x = timeX(kk.t * (l.stretch || 1) + (l.start ?? 0));
                            const on = selProp?.path === path && selProp.t !== undefined && Math.abs(selProp.t - kk.t) < 1e-6;
                            return (
                              <span
                                key={kk.t}
                                title={`${kk.t.toFixed(2)}s · ${JSON.stringify(kk.v).slice(0, 40)} · ${Array.isArray(kk.e) ? 'bezier' : kk.e ?? 'linear'}`}
                                onPointerDown={(e) => {
                                  e.stopPropagation();
                                  (e.target as Element).setPointerCapture(e.pointerId);
                                  setHistory((h) => [...h, comp]);
                                  keyDrag.current = { layer: l.id, path, from: kk.t, x0: e.clientX };
                                  setSelProp({ base: '', path, t: kk.t });
                                }}
                                onDoubleClick={() => commit([{ op: 'unkey', layer: l.id, path, t: kk.t }])}
                                className={`absolute top-0.5 w-3 h-3 -ml-1.5 rotate-45 ${kk.e === 'hold' ? 'rounded-none' : 'rounded-[2px]'} ${on ? 'bg-amber-300' : 'bg-amber-500/80'} cursor-ew-resize`}
                                style={{ left: x }}
                              />
                            );
                          })}
                        </div>
                      </div>
                    ))}
                </div>
              ))}
            </div>
          </div>

          {/* Properties */}
          <div className="w-[420px] shrink-0 border-l border-edge flex flex-col">
            <div className="flex-1 min-h-0 overflow-y-auto">
              {!layer && <p className="p-3 text-[12px] text-slate-500">Pick a layer.</p>}
              {layer && (
                <>
                  <div className="flex items-center gap-1 h-8 px-2 border-b border-edge">
                    <input value={layer.name ?? ''} placeholder={layer.id} onChange={(e) => commit([{ op: 'set', layer: layer.id, path: 'name', value: e.target.value || null }])} className="flex-1 h-6 rounded bg-[#0f1013] border border-edge px-1 text-[12px]" />
                    <span className="text-[10px] uppercase text-slate-500">{layer.type}</span>
                  </div>
                  <Group open={open} setOpen={setOpen} id="layer" label="Layer">
                    <div className="grid grid-cols-[110px_1fr] gap-y-1 gap-x-2 px-2 text-[11.5px] items-center">
                      <span>In / out (s)</span>
                      <span className="flex gap-1">
                        <NumIn v={layer.in ?? 0} onV={(n) => commit([{ op: 'set', layer: layer.id, path: 'in', value: n }])} />
                        <NumIn v={layer.out ?? comp.duration} onV={(n) => commit([{ op: 'set', layer: layer.id, path: 'out', value: n }])} />
                      </span>
                      <span>Start / stretch</span>
                      <span className="flex gap-1">
                        <NumIn v={layer.start ?? 0} onV={(n) => commit([{ op: 'set', layer: layer.id, path: 'start', value: n }])} />
                        <NumIn v={layer.stretch ?? 1} onV={(n) => commit([{ op: 'set', layer: layer.id, path: 'stretch', value: n || 1 }])} />
                      </span>
                      <span>Parent</span>
                      <select value={layer.parent ?? ''} onChange={(e) => commit([{ op: 'set', layer: layer.id, path: 'parent', value: e.target.value || null }])} className="h-6 rounded bg-[#0f1013] border border-edge text-[11.5px]">
                        <option value="">None</option>
                        {comp.layers.filter((x) => x.id !== layer.id).map((x) => <option key={x.id} value={x.id}>{x.name ?? x.id}</option>)}
                      </select>
                      <span>Track matte</span>
                      <span className="flex gap-1">
                        <select value={layer.matte?.layer ?? ''} onChange={(e) => commit([{ op: 'set', layer: layer.id, path: 'matte', value: e.target.value ? { layer: e.target.value, mode: layer.matte?.mode ?? 'alpha' } : null }])} className="flex-1 h-6 rounded bg-[#0f1013] border border-edge text-[11.5px]">
                          <option value="">None</option>
                          {comp.layers.filter((x) => x.id !== layer.id).map((x) => <option key={x.id} value={x.id}>{x.name ?? x.id}</option>)}
                        </select>
                        {layer.matte && (
                          <select value={layer.matte.mode} onChange={(e) => commit([{ op: 'set', layer: layer.id, path: 'matte.mode', value: e.target.value }])} className="h-6 rounded bg-[#0f1013] border border-edge text-[11.5px]">
                            {['alpha', 'alphaInv', 'luma', 'lumaInv'].map((m) => <option key={m}>{m}</option>)}
                          </select>
                        )}
                      </span>
                      <span>Blend</span>
                      <select value={layer.blend ?? 'normal'} onChange={(e) => commit([{ op: 'set', layer: layer.id, path: 'blend', value: e.target.value === 'normal' ? null : e.target.value }])} className="h-6 rounded bg-[#0f1013] border border-edge text-[11.5px]">
                        {BLEND_MODES.map((m) => <option key={m}>{m}</option>)}
                      </select>
                      <span>Switches</span>
                      <span className="flex gap-3">
                        {(['threeD', 'motionBlur', 'solo'] as const).map((s) => (
                          <label key={s} className="flex items-center gap-1">
                            <input type="checkbox" checked={Boolean(layer[s])} onChange={(e) => commit([{ op: 'set', layer: layer.id, path: s, value: e.target.checked || null }])} />
                            {s === 'threeD' ? '3D' : s === 'motionBlur' ? 'Motion blur' : 'Solo'}
                          </label>
                        ))}
                      </span>
                    </div>
                  </Group>
                  {layer.type !== 'camera' && (
                    <Group open={open} setOpen={setOpen} id="transform" label="Transform">
                      {transformDefs(layer, comp).map((d) => <PropRow key={d.path} base="" def={d} layerId={layer.id} ed={ed} />)}
                    </Group>
                  )}
                  {layer.camera && (
                    <Group open={open} setOpen={setOpen} id="camera" label="Camera">
                      <PropRow base="" def={{ path: 'transform.position', label: 'Position', kind: 'vec', def: [comp.w / 2, comp.h / 2, -comp.w * 1.38889], animatable: true }} layerId={layer.id} ed={ed} />
                      <PropRow base="" def={{ path: 'camera.poi', label: 'Point of interest', kind: 'vec', def: [comp.w / 2, comp.h / 2, 0], animatable: true }} layerId={layer.id} ed={ed} />
                      <PropRow base="" def={{ path: 'camera.zoom', label: 'Zoom', kind: 'num', def: comp.w * 1.38889, animatable: true }} layerId={layer.id} ed={ed} />
                    </Group>
                  )}
                  {layer.text && (
                    <Group open={open} setOpen={setOpen} id="text" label="Text">
                      {TEXT_DEFS.map((d) => <PropRow key={d.path} base="" def={d} layerId={layer.id} ed={ed} />)}
                    </Group>
                  )}
                  {layer.text && (
                    <Group open={open} setOpen={setOpen}
                      id="animators"
                      label="Animators"
                      right={
                        <select
                          value=""
                          onChange={(e) => {
                            const p = e.target.value;
                            if (!p) return;
                            const list = layer.text?.animators ?? [];
                            commit([{ op: 'set', layer: layer.id, path: `text.animators.${list.length}`, value: { name: `Animator ${list.length + 1}`, props: { [p]: ANIM_PROPS[p].def }, selectors: [{ type: 'range', start: 0, end: 100, offset: 0 }] } }]);
                          }}
                          className="h-6 rounded bg-violet-600 text-white text-[11px]"
                        >
                          <option value="">+ Animate…</option>
                          {Object.keys(ANIM_PROPS).map((p) => <option key={p}>{p}</option>)}
                        </select>
                      }
                    >
                      {(layer.text.animators ?? []).map((an, ai) => (
                        <div key={ai} className="mx-1 mb-1 rounded border border-edge/70">
                          <div className="flex items-center gap-1 px-1 h-7 bg-white/5">
                            <span className="text-[11.5px] font-semibold flex-1">{an.name ?? `Animator ${ai + 1}`}</span>
                            <select
                              value=""
                              onChange={(e) => {
                                const p = e.target.value;
                                if (p) commit([{ op: 'set', layer: layer.id, path: `text.animators.${ai}.props.${p}`, value: ANIM_PROPS[p].def }]);
                              }}
                              className="h-5 rounded bg-slate-800 text-[10.5px]"
                            >
                              <option value="">+ Property</option>
                              {Object.keys(ANIM_PROPS).filter((p) => !(p in an.props)).map((p) => <option key={p}>{p}</option>)}
                            </select>
                            <select
                              value=""
                              onChange={(e) => {
                                const ty = e.target.value;
                                if (!ty) return;
                                const sel2 = ty === 'range' ? { type: 'range', start: 0, end: 100 } : ty === 'wiggly' ? { type: 'wiggly', maxAmount: 100, minAmount: -100, wigglesPerSecond: 2 } : { type: 'expression', amount: 'textIndex / textTotal * 100' };
                                commit([{ op: 'set', layer: layer.id, path: `text.animators.${ai}.selectors.${an.selectors.length}`, value: sel2 }]);
                              }}
                              className="h-5 rounded bg-slate-800 text-[10.5px]"
                            >
                              <option value="">+ Selector</option>
                              <option>range</option>
                              <option>wiggly</option>
                              <option>expression</option>
                            </select>
                            <button type="button" onClick={() => commit([{ op: 'set', layer: layer.id, path: `text.animators.${ai}`, value: null }])}><Trash2 className="w-3 h-3 text-rose-300" /></button>
                          </div>
                          {Object.keys(an.props).map((p) => (
                            <div key={p} className="flex items-center">
                              <div className="flex-1"><PropRow base={`text.animators.${ai}.props`} def={{ path: p, label: p, kind: ANIM_PROPS[p]?.kind ?? 'num', def: ANIM_PROPS[p]?.def ?? 0, animatable: true }} layerId={layer.id} ed={ed} /></div>
                              <button type="button" className="px-1" onClick={() => commit([{ op: 'set', layer: layer.id, path: `text.animators.${ai}.props.${p}`, value: null }])}><X className="w-3 h-3 text-slate-500" /></button>
                            </div>
                          ))}
                          {an.selectors.map((s, si) => (
                            <div key={si} className="mx-1 my-1 rounded bg-black/20">
                              <div className="flex items-center px-1 h-6 text-[11px] text-sky-300">
                                <span className="flex-1">{s.type} selector</span>
                                <button type="button" onClick={() => commit([{ op: 'set', layer: layer.id, path: `text.animators.${ai}.selectors.${si}`, value: null }])}><X className="w-3 h-3 text-slate-500" /></button>
                              </div>
                              {s.type === 'range' && SELECTOR_DEFS.map((d) => <PropRow key={d.path} base={`text.animators.${ai}.selectors.${si}`} def={d} layerId={layer.id} ed={ed} />)}
                              {s.type === 'wiggly' &&
                                (['maxAmount', 'minAmount', 'wigglesPerSecond', 'correlation', 'temporalPhase', 'spatialPhase'] as const).map((k2) => (
                                  <PropRow key={k2} base={`text.animators.${ai}.selectors.${si}`} def={{ path: k2, label: k2, kind: 'num', def: { maxAmount: 100, minAmount: -100, wigglesPerSecond: 2, correlation: 50, temporalPhase: 0, spatialPhase: 0 }[k2], animatable: true }} layerId={layer.id} ed={ed} />
                                ))}
                              {s.type === 'expression' && (
                                <div className="px-1 pb-1">
                                  <ExprBox value={s.amount} onUse={(x) => commit([{ op: 'set', layer: layer.id, path: `text.animators.${ai}.selectors.${si}.amount`, value: x }])} onError={setNote} />
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      ))}
                    </Group>
                  )}
                  {layer.shapes && (
                    <Group open={open} setOpen={setOpen} id="shapes" label="Contents">
                      <ShapesEditor layer={layer} onSet={(v) => commit([{ op: 'set', layer: layer.id, path: 'shapes', value: v }])} onError={setNote} />
                    </Group>
                  )}
                  {layer.solid && (
                    <Group open={open} setOpen={setOpen} id="solid" label="Solid">
                      <PropRow base="" def={{ path: 'solid.color', label: 'Colour', kind: 'color', def: '#808080', animatable: true }} layerId={layer.id} ed={ed} />
                      <PropRow base="" def={{ path: 'solid.w', label: 'Width', kind: 'num', def: comp.w }} layerId={layer.id} ed={ed} />
                      <PropRow base="" def={{ path: 'solid.h', label: 'Height', kind: 'num', def: comp.h }} layerId={layer.id} ed={ed} />
                    </Group>
                  )}
                  {layer.type !== 'camera' && layer.type !== 'null' && (
                    <Group open={open} setOpen={setOpen}
                      id="masks"
                      label="Masks"
                      right={
                        <span className="flex gap-1">
                          {(['Rect', 'Ellipse'] as const).map((m) => (
                            <button
                              key={m}
                              type="button"
                              onClick={() => {
                                const h = layerHandles(comp, layer.id, t);
                                const xs = h ? h.corners.map((c) => c[0]) : [0, 400];
                                const ys = h ? h.corners.map((c) => c[1]) : [0, 200];
                                // In the layer's own space: its box, before any transform.
                                const size = layer.solid ?? layer.image;
                                const w = size ? size.w : Math.max(...xs) - Math.min(...xs);
                                const hh = size ? size.h : Math.max(...ys) - Math.min(...ys);
                                const cx = size ? size.w / 2 : 0;
                                const cy = size ? size.h / 2 : layer.text ? -(layer.text.size as number ?? 100) * 0.35 : 0;
                                const path = m === 'Rect' ? rectPath(cx, cy, w, hh) : ellipsePath(cx, cy, w, hh);
                                commit([{ op: 'set', layer: layer.id, path: `masks.${layer.masks?.length ?? 0}`, value: { mode: 'add', path } }]);
                              }}
                              className="h-6 px-1.5 rounded bg-slate-800 text-[11px]"
                            >
                              + {m}
                            </button>
                          ))}
                        </span>
                      }
                    >
                      {(layer.masks ?? []).map((m, mi) => (
                        <div key={mi} className="mx-1 mb-1 rounded border border-edge/70">
                          <div className="flex items-center h-6 px-1 text-[11.5px] bg-white/5">
                            <span className="flex-1">{m.name ?? `Mask ${mi + 1}`}</span>
                            <button type="button" onClick={() => commit([{ op: 'set', layer: layer.id, path: `masks.${mi}`, value: null }])}><Trash2 className="w-3 h-3 text-rose-300" /></button>
                          </div>
                          <PropRow base={`masks.${mi}`} def={{ path: 'path', label: 'Mask path', kind: 'path', def: { v: [], i: [], o: [], c: true }, animatable: true }} layerId={layer.id} ed={ed} />
                          {MASK_DEFS.map((d) => <PropRow key={d.path} base={`masks.${mi}`} def={d} layerId={layer.id} ed={ed} />)}
                        </div>
                      ))}
                    </Group>
                  )}
                  {layer.type !== 'camera' && layer.type !== 'null' && (
                    <Group open={open} setOpen={setOpen}
                      id="effects"
                      label="Effects"
                      right={
                        <select
                          value=""
                          onChange={(e) => {
                            const ty = e.target.value;
                            if (ty) commit([{ op: 'set', layer: layer.id, path: `effects.${layer.effects?.length ?? 0}`, value: { type: ty, p: {} } }]);
                          }}
                          className="h-6 rounded bg-violet-600 text-white text-[11px]"
                        >
                          <option value="">+ Effect…</option>
                          {EFFECT_TYPES.map((x) => <option key={x}>{x}</option>)}
                        </select>
                      }
                    >
                      {(layer.effects ?? []).map((ef, ei) => (
                        <div key={ei} className="mx-1 mb-1 rounded border border-edge/70">
                          <div className="flex items-center h-6 px-1 text-[11.5px] bg-white/5 gap-1">
                            <input type="checkbox" checked={ef.enabled !== false} onChange={(e) => commit([{ op: 'set', layer: layer.id, path: `effects.${ei}.enabled`, value: e.target.checked ? null : false }])} />
                            <span className="flex-1">{ef.type}</span>
                            <button type="button" onClick={() => commit([{ op: 'set', layer: layer.id, path: `effects.${ei}`, value: null }])}><Trash2 className="w-3 h-3 text-rose-300" /></button>
                          </div>
                          {Object.entries(EFFECT_PARAMS[ef.type]).map(([pk, pd]) => (
                            <PropRow key={pk} base={`effects.${ei}.p`} def={{ path: pk, label: pk, kind: kindOf(pd), def: pd, animatable: typeof pd === 'number' || Array.isArray(pd) || kindOf(pd) === 'color' }} layerId={layer.id} ed={ed} />
                          ))}
                        </div>
                      ))}
                    </Group>
                  )}
                </>
              )}
            </div>
            {/* Graph editor */}
            <div className="shrink-0 border-t border-edge p-2">
              <div className="text-[11.5px] text-slate-400 mb-1">
                Graph editor {selProp ? <span className="text-slate-200">· {selProp.path}</span> : '· pick a keyed property or a key'}
              </div>
              {layer && selProp && graphKey && selectedKeys.indexOf(graphKey) < selectedKeys.length - 1 ? (
                <EaseGraph
                  ease={graphKey.e}
                  values={graphValues}
                  onEase={(e) => commit([{ op: 'key', layer: layer.id, path: selProp.path, t: graphKey.t, v: graphKey.v, e: easeOf(e) ?? 'linear' }])}
                />
              ) : (
                <p className="text-[11px] text-slate-600">A key with a key after it eases into it; pick one on the timeline.</p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

const ExprBox: React.FC<{ value: string; onUse: (x: string) => void; onError: (m: string) => void }> = ({ value, onUse, onError }) => {
  const [txt, setTxt] = useState(value);
  useEffect(() => setTxt(value), [value]);
  return (
    <div className="flex gap-1">
      <textarea value={txt} onChange={(e) => setTxt(e.target.value)} rows={3} className="flex-1 rounded bg-[#0b0c0f] border border-edge p-1 font-mono text-[11px] text-emerald-200" />
      <button
        type="button"
        onClick={() => {
          const err = checkExpression(txt);
          if (err) onError(`Expression: ${err}`);
          else onUse(txt);
        }}
        className="self-start px-2 py-0.5 rounded bg-emerald-600 text-white text-[11px]"
      >
        Use
      </button>
    </div>
  );
};

/** A shape layer's contents: quick parts to add, and the whole list as JSON for anything else. */
const ShapesEditor: React.FC<{ layer: Layer; onSet: (v: unknown) => void; onError: (m: string) => void }> = ({ layer, onSet, onError }) => {
  const [txt, setTxt] = useState(JSON.stringify(layer.shapes, null, 1));
  useEffect(() => setTxt(JSON.stringify(layer.shapes, null, 1)), [layer.shapes]);
  const add = (item: unknown) => {
    const list = JSON.parse(JSON.stringify(layer.shapes ?? []));
    const group = list.find((g: { ty: string }) => g.ty === 'group');
    if (group) group.items.push(item);
    else list.push(item);
    onSet(list);
  };
  return (
    <div className="px-1 flex flex-col gap-1">
      <div className="flex flex-wrap gap-1">
        {(
          [
            ['Fill', { ty: 'fill', color: '#ffffff' }],
            ['Stroke', { ty: 'stroke', color: '#ffffff', width: 4 }],
            ['Trim paths', { ty: 'trim', start: 0, end: { k: [{ t: 0, v: 0, e: EASES.easeInOut }, { t: 1, v: 100 }] } }],
            ['Repeater', { ty: 'repeater', copies: 5, transform: { position: [80, 0] } }],
            ['Round corners', { ty: 'round', radius: 20 }],
            ['Zig zag', { ty: 'zigzag', size: 10, ridges: 6 }],
            ['Wiggle paths', { ty: 'wiggle', size: 8, detail: 4, speed: 2 }],
            ['Twist', { ty: 'twist', angle: 90 }],
            ['Pucker & bloat', { ty: 'pucker', amount: 30 }],
            ['Gradient fill', { ty: 'gfill', kind: 'linear', start: [-200, 0], end: [200, 0], stops: [[0, '#7c3aed'], [1, '#e0262b']] }],
          ] as const
        ).map(([n, it]) => (
          <button key={n} type="button" onClick={() => add(it)} className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[10.5px]">
            + {n}
          </button>
        ))}
      </div>
      <textarea value={txt} onChange={(e) => setTxt(e.target.value)} rows={10} spellCheck={false} className="rounded bg-[#0b0c0f] border border-edge p-1 font-mono text-[10.5px] text-slate-200" />
      <button
        type="button"
        onClick={() => {
          try {
            onSet(JSON.parse(txt));
          } catch (e) {
            onError(`Contents: ${e instanceof Error ? e.message : String(e)}`);
          }
        }}
        className="self-end px-2 py-0.5 rounded bg-violet-600 text-white text-[11px]"
      >
        Apply contents
      </button>
    </div>
  );
};

export default CompEditor;
