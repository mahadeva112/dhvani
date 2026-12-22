import React, { useRef, useState } from 'react';
import { Pipette } from 'lucide-react';
import { HUES, NO_HUES, cleanHues, type HueCurve, type HueCurves } from '../services/hueCurves';
import { InspectorCard } from './InspectorCard';

/*
 * Hue curves: a point per colour, dragged up or down. The line between two
 * points is what the colours between them get (services/hueCurves.ts).
 */

const KINDS: { id: HueCurve; label: string; tip: (v: number) => string }[] = [
  { id: 'sat', label: 'Saturation', tip: (v) => `${Math.round(100 + v * 100)} % as strong` },
  { id: 'hue', label: 'Hue', tip: (v) => `turned ${Math.round(v * 60)}°` },
  { id: 'light', label: 'Light', tip: (v) => (v === 0 ? 'as it is' : v > 0 ? `lighter by ${Math.round(v * 100)}` : `darker by ${Math.round(-v * 100)}`) },
];
const xOf = (i: number) => ((i + 0.5) / HUES.length) * 100;
const yOf = (v: number) => 50 - v * 42;

export const HueCurvesCard: React.FC<{
  hues: HueCurves | undefined;
  onChange: (hues: HueCurves | undefined) => void;
  wide?: boolean;
}> = ({ hues, onChange, wide }) => {
  const [kind, setKind] = useState<HueCurve>('sat');
  const box = useRef<HTMLDivElement>(null);
  const all = hues ?? NO_HUES;
  const values = all[kind];
  const set = (i: number, v: number) => onChange(cleanHues({ ...all, [kind]: values.map((old, n) => (n === i ? Math.max(-1, Math.min(1, v)) : old)) }));
  const def = KINDS.find((k) => k.id === kind)!;
  // The ends join up: red comes round again after magenta.
  const line = [[xOf(-1), yOf(values[5])], ...values.map((v, i) => [xOf(i), yOf(v)]), [xOf(6), yOf(values[0])]].map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join('');
  return (
    <InspectorCard icon={Pipette} title="Hue curves" foldable={!wide} onReset={() => onChange(undefined)} resetDisabled={!hues} resetTip="Every colour as it was">
      <div role="tablist" aria-label="What changes" className="flex rounded bg-[#0c0d0f] p-0.5">
        {KINDS.map((k) => (
          <button key={k.id} type="button" role="tab" aria-selected={kind === k.id} onClick={() => setKind(k.id)} className={`flex-1 h-6 rounded text-[11px] cursor-default ${kind === k.id ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-200'}`}>
            {k.label}
            {all[k.id].some(Boolean) && <span aria-label="changed" className="inline-block w-1 h-1 ml-1 mb-0.5 rounded-full bg-indigo-400" />}
          </button>
        ))}
      </div>
      <div
        ref={box}
        role="group"
        aria-label={`Hue against ${def.label.toLowerCase()}`}
        className={`relative mt-1.5 rounded-[3px] border border-black overflow-hidden touch-none ${wide ? 'h-[96px]' : 'h-[112px]'}`}
        style={{ background: `linear-gradient(#0c0d0fc4,#0c0d0fc4), linear-gradient(90deg, #d946ef -8.3%, ${HUES.map((h, i) => `${h.color} ${xOf(i)}%`).join(', ')}, #ef4444 108.3%)` }}
      >
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" className="absolute inset-0 w-full h-full">
          <path d="M0 50H100" stroke="#ffffff33" vectorEffect="non-scaling-stroke" />
          <path d={line} fill="none" stroke="#fff" strokeWidth="1.75" vectorEffect="non-scaling-stroke" />
        </svg>
        {HUES.map((h, i) => (
          <button
            key={h.label}
            type="button"
            role="slider"
            aria-label={`${h.label}, ${def.label.toLowerCase()}`}
            aria-orientation="vertical"
            aria-valuemin={-100}
            aria-valuemax={100}
            aria-valuenow={Math.round(values[i] * 100)}
            aria-valuetext={def.tip(values[i])}
            title={`${h.label}: ${def.tip(values[i])} · double-click for none`}
            onPointerDown={(e) => {
              e.preventDefault();
              e.currentTarget.focus();
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              if (!e.currentTarget.hasPointerCapture(e.pointerId) || !box.current) return;
              const r = box.current.getBoundingClientRect();
              const v = (50 - ((e.clientY - r.top) / r.height) * 100) / 42;
              // The middle holds a little, so none is easy to come back to.
              set(i, Math.abs(v) < 0.04 ? 0 : v);
            }}
            onDoubleClick={() => set(i, 0)}
            onKeyDown={(e) => {
              const by = e.key === 'ArrowUp' ? 0.05 : e.key === 'ArrowDown' ? -0.05 : 0;
              if (!by && e.key !== 'Home') return;
              e.preventDefault();
              e.stopPropagation();
              set(i, by ? values[i] + by : 0);
            }}
            className="absolute w-3.5 h-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white cursor-ns-resize shadow-[0_0_0_1px_rgba(0,0,0,0.6)]"
            style={{ left: `${xOf(i)}%`, top: `${yOf(values[i])}%`, background: h.color }}
          />
        ))}
      </div>
    </InspectorCard>
  );
};
