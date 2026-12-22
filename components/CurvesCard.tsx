import React, { useRef, useState } from 'react';
import { FileUp, Spline, SwatchBook, X } from 'lucide-react';
import { InspectorCard } from './InspectorCard';
import { CURVE_CHANNELS, STRAIGHT, cleanCurve, curveFn, isStraight, packLut, parseCube, type CurveChannel, type CurvePoint, type GradeCurves } from '../services/colourTools';
import type { PackedLut } from '../services/videoLooks';

/*
 * Colour's Curves and LUT cards (pack 7). Curves as Resolve's: Master, then
 * Red, Green and Blue, each a line from black to white; click on the box to
 * add a point, drag one, double-click it to take it away. The LUT card
 * brings in a .cube file (camera LOG to Rec.709, or a look made elsewhere),
 * run before everything else in the look.
 */

const CHANNEL_LOOK: Record<CurveChannel, { label: string; color: string }> = {
  master: { label: 'Master', color: '#e5e7eb' },
  r: { label: 'Red', color: '#f87171' },
  g: { label: 'Green', color: '#4ade80' },
  b: { label: 'Blue', color: '#60a5fa' },
};
const BOX = 176;

const pathOf = (pts: CurvePoint[]) => {
  const f = curveFn(pts);
  return Array.from({ length: 65 }, (_, i) => {
    const x = i / 64;
    return `${i === 0 ? 'M' : 'L'}${(x * BOX).toFixed(2)} ${((1 - f(x)) * BOX).toFixed(2)}`;
  }).join(' ');
};

export const CurvesCard: React.FC<{ curves: GradeCurves | undefined; onChange: (curves: GradeCurves | undefined) => void; /** In the wide Colour panel: a smaller box, no how-to line. */ wide?: boolean }> = ({ curves, onChange, wide = false }) => {
  const [channel, setChannel] = useState<CurveChannel>('master');
  const [draft, setDraft] = useState<CurvePoint[] | null>(null);
  const box = useRef<SVGSVGElement>(null);
  const drag = useRef<number | null>(null);
  const all: GradeCurves = curves ?? { master: STRAIGHT, r: STRAIGHT, g: STRAIGHT, b: STRAIGHT };
  const pts = draft ?? all[channel];
  const save = (next: CurvePoint[]) => {
    const out = { ...all, [channel]: cleanCurve(next) };
    onChange(CURVE_CHANNELS.every((k) => isStraight(out[k])) ? undefined : out);
  };
  const at = (e: React.PointerEvent): CurvePoint => {
    const r = box.current!.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, 1 - (e.clientY - r.top) / r.height))];
  };
  const down = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    const p = at(e);
    // On a point (within 8 px): drag it; elsewhere a new point on the curve's own x, where clicked.
    const r = box.current!.getBoundingClientRect();
    const near = pts.findIndex(([x, y]) => Math.hypot((x - p[0]) * r.width, (y - p[1]) * r.height) < 8);
    let next = pts;
    let index = near;
    if (near < 0) {
      next = [...pts, p].sort((a, b) => a[0] - b[0]);
      index = next.indexOf(p);
    }
    drag.current = index;
    setDraft(next);
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: React.PointerEvent) => {
    const i = drag.current;
    if (i === null || !draft) return;
    const [x, y] = at(e);
    // A point stays between its neighbours; the ends stay at their ends across.
    const lo = i > 0 ? draft[i - 1][0] + 0.01 : 0;
    const hi = i < draft.length - 1 ? draft[i + 1][0] - 0.01 : 1;
    const end = i === 0 || i === draft.length - 1;
    const nx = end ? draft[i][0] : Math.min(hi, Math.max(lo, x));
    setDraft(draft.map((p, n) => (n === i ? [nx, y] : p)));
  };
  const up = () => {
    if (drag.current !== null && draft) save(draft);
    drag.current = null;
    setDraft(null);
  };
  const changed = curves && !CURVE_CHANNELS.every((k) => isStraight(curves[k]));
  return (
    <InspectorCard
      icon={Spline}
      title="Curves"
      value={changed ? CURVE_CHANNELS.filter((k) => !isStraight(all[k])).map((k) => CHANNEL_LOOK[k].label).join(' · ') : 'Straight'}
      onReset={() => onChange(undefined)}
      resetDisabled={!changed}
      resetTip="All four curves straight again"
      foldable={!wide}
    >
      <div className="flex items-center gap-1" role="tablist" aria-label="Curve">
        {CURVE_CHANNELS.map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={channel === k}
            onClick={() => setChannel(k)}
            className={`h-6 px-2 rounded-md text-[11px] flex items-center gap-1 cursor-default ${channel === k ? 'bg-white/10 text-white' : 'text-slate-400 hover:text-slate-200'}`}
          >
            <span className="w-2 h-2 rounded-full" style={{ background: CHANNEL_LOOK[k].color }} />
            {CHANNEL_LOOK[k].label}
            {!isStraight(all[k]) && <span className="w-1 h-1 rounded-full bg-amber-300" aria-label="changed" />}
          </button>
        ))}
        <span className="flex-1" />
        {!isStraight(all[channel]) && (
          <button type="button" onClick={() => save(STRAIGHT)} className="h-6 px-1.5 rounded-md text-[11px] text-slate-400 hover:text-white cursor-default" title={`${CHANNEL_LOOK[channel].label} straight again`}>
            Straight
          </button>
        )}
      </div>
      <svg
        ref={box}
        viewBox={`0 0 ${BOX} ${BOX}`}
        className={`${wide ? 'h-[118px]' : 'w-full max-w-[220px]'} aspect-square self-center rounded-md bg-[#0b0c0e] border border-[#2a2c32] touch-none cursor-crosshair`}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onLostPointerCapture={up}
        role="img"
        aria-label={`${CHANNEL_LOOK[channel].label} curve: click to add a point, drag to move, double-click a point to take it away`}
      >
        {[0.25, 0.5, 0.75].map((g) => (
          <g key={g} stroke="rgba(255,255,255,0.07)">
            <line x1={g * BOX} y1={0} x2={g * BOX} y2={BOX} />
            <line x1={0} y1={g * BOX} x2={BOX} y2={g * BOX} />
          </g>
        ))}
        <line x1={0} y1={BOX} x2={BOX} y2={0} stroke="rgba(255,255,255,0.12)" strokeDasharray="3 3" />
        {/* The other channels faintly, the picked one bright. */}
        {CURVE_CHANNELS.filter((k) => k !== channel && !isStraight(all[k])).map((k) => (
          <path key={k} d={pathOf(all[k])} fill="none" stroke={CHANNEL_LOOK[k].color} strokeOpacity={0.3} strokeWidth={1} />
        ))}
        <path d={pathOf(pts)} fill="none" stroke={CHANNEL_LOOK[channel].color} strokeWidth={1.6} />
        {pts.map(([x, y], i) => (
          <circle
            key={i}
            cx={x * BOX}
            cy={(1 - y) * BOX}
            r={4}
            fill="#0b0c0e"
            stroke={CHANNEL_LOOK[channel].color}
            strokeWidth={1.5}
            onDoubleClick={(e) => {
              e.stopPropagation();
              if (i === 0 || i === pts.length - 1) return;
              save(pts.filter((_, n) => n !== i));
            }}
          />
        ))}
      </svg>
      {!wide && <p className="text-[11px] text-slate-500">Click to add a point, drag it, double-click to take it away. Each colour's curve first, then Master, as the MP4 does.</p>}
    </InspectorCard>
  );
};

export const LutCard: React.FC<{ lut: PackedLut | undefined; onChange: (lut: PackedLut | undefined) => void }> = ({ lut, onChange }) => {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <InspectorCard icon={SwatchBook} title="LUT" value={lut ? lut.name : 'None'} onReset={() => onChange(undefined)} resetDisabled={!lut} resetTip="Take the LUT away">
      <input
        ref={input}
        type="file"
        accept=".cube"
        className="hidden"
        onChange={async (e) => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = '';
          if (!file) return;
          setBusy(true);
          setError(null);
          try {
            const table = parseCube(await file.text(), file.name.replace(/\.cube$/i, ''));
            onChange(packLut(table));
          } catch (err) {
            setError(err instanceof Error ? err.message : 'That .cube file could not be read.');
          } finally {
            setBusy(false);
          }
        }}
      />
      {lut ? (
        <div className="flex items-center gap-2 text-[12px]">
          <SwatchBook className="w-3.5 h-3.5 text-violet-300 shrink-0" />
          <span className="flex-1 min-w-0 truncate text-slate-100" title={lut.name}>
            {lut.name}
          </span>
          <span className="text-[11px] text-slate-500 shrink-0">
            {lut.size}³
          </span>
          <button type="button" onClick={() => onChange(undefined)} aria-label="Take the LUT away" className="w-6 h-6 rounded-md text-slate-400 hover:text-rose-200 grid place-items-center cursor-default">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ) : null}
      <button
        type="button"
        onClick={() => input.current?.click()}
        disabled={busy}
        className="h-8 px-2.5 rounded-lg border border-[#2a2c32] text-[12px] text-slate-200 hover:bg-white/5 disabled:opacity-50 flex items-center gap-1.5 self-start cursor-default"
      >
        <FileUp className="w-3.5 h-3.5" /> {lut ? 'Another .cube…' : 'Bring in a .cube…'}
      </button>
      {error && <p className="text-[11.5px] text-amber-200">{error}</p>}
      <p className="text-[11px] text-slate-500">
        Runs first, then the rest of Colour. Strength mixes it too. The MP4 runs the table exactly; the preview shows a close stand-in. A DaVinci timeline leaves it out (add it there on the clip).
      </p>
    </InspectorCard>
  );
};
