import React from 'react';
import { filled } from './rangeFill';

/** A number beside the wheels: its name, a slider, and what it is. */
export const Knob: React.FC<{ label: string; title: string; value: number; min: number; max: number; none: number; /** For a screen reader, where the label alone does not say which. */ name?: string; onChange: (v: number) => void }> = ({ label, title, value, min, max, none, name, onChange }) => (
  <label title={title} className="flex flex-col gap-0.5 text-[11px]">
    <span className="flex justify-between gap-2">
      <span className="text-slate-400">{label}</span>
      <span className={`font-mono tabular-nums ${value === none ? 'text-slate-400' : 'text-white'}`}>{value.toFixed(2)}</span>
    </span>
    <input type="range" min={min} max={max} step={0.01} value={value} style={filled(value, min, max)} onChange={(e) => onChange(Number(e.target.value))} onDoubleClick={() => onChange(none)} aria-label={name ?? label} className="w-full h-[14px] accent-slate-300" />
  </label>
);
