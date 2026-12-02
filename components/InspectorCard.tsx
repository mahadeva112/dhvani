import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';

/*
 * The Video edit inspector's building blocks, so every tab (Mix, Captions,
 * Style, Text) is laid out the same way: a card with an icon, its name and
 * what it is set to now, rows of a label and its control, and switches.
 */

type Icon = React.ComponentType<{ className?: string }>;

/** One card: an icon, its name, what it is set to now; it folds when `foldable`. */
export const InspectorCard: React.FC<{
  icon: Icon;
  title: string;
  value?: React.ReactNode;
  children?: React.ReactNode;
  /** Starts open; a folded card shows its header only. */
  open?: boolean;
  foldable?: boolean;
  /** A switch in the header, for a card that is a thing turned on or off. */
  on?: boolean;
  onToggle?: (on: boolean) => void;
  toggleDisabled?: boolean;
}> = ({ icon: Icon, title, value, children, open: startOpen = true, foldable = true, on, onToggle, toggleDisabled }) => {
  const [open, setOpen] = useState(startOpen);
  const shown = (!foldable || open) && children && on !== false;
  const titleRow = (
    <>
      <span className="w-6 h-6 rounded-md bg-violet-500/[0.13] text-violet-300 flex items-center justify-center shrink-0">
        <Icon className="w-3.5 h-3.5" />
      </span>
      <span className="text-[12.5px] font-semibold text-slate-100 truncate">{title}</span>
      <span className="flex-1 min-w-0 text-right text-[11px] text-slate-400 truncate">{value}</span>
    </>
  );
  return (
    <div className={`rounded-xl border border-edge bg-[#0f1013] ${toggleDisabled ? 'opacity-60' : ''}`}>
      <div className={`flex items-center gap-2 px-3 h-10 ${shown ? 'border-b border-edge' : ''}`}>
        {foldable && on === undefined ? (
          <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex-1 min-w-0 flex items-center gap-2 h-full cursor-default">
            {titleRow}
            <ChevronDown className={`w-3.5 h-3.5 text-slate-500 shrink-0 transition-transform ${open ? '' : '-rotate-90'}`} />
          </button>
        ) : (
          <span className="flex-1 min-w-0 flex items-center gap-2">{titleRow}</span>
        )}
        {on !== undefined && onToggle && <InspectorToggle label={title} on={on} onChange={onToggle} disabled={toggleDisabled} />}
      </div>
      {shown && <div className="p-3 flex flex-col gap-3">{children}</div>}
    </div>
  );
};

/** A label and its control on one line. */
export const InspectorRow: React.FC<{ label: React.ReactNode; children: React.ReactNode }> = ({ label, children }) => (
  <div className="flex items-center justify-between gap-3 text-[12px]">
    <span className="text-slate-400 min-w-0">{label}</span>
    {children}
  </div>
);

export const InspectorToggle: React.FC<{ on: boolean; onChange: (on: boolean) => void; label: string; disabled?: boolean }> = ({ on, onChange, label, disabled }) => (
  <button
    type="button"
    role="switch"
    aria-checked={on}
    aria-label={label}
    disabled={disabled}
    onClick={() => onChange(!on)}
    className={`shrink-0 w-9 h-5 rounded-full relative transition-colors cursor-default disabled:opacity-50 ${on ? 'bg-violet-500' : 'bg-slate-700'}`}
  >
    <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${on ? 'left-[18px]' : 'left-0.5'}`} />
  </button>
);

/** A slider with its label and the value shown on the right. */
export const InspectorRange: React.FC<{ label: string; value: number; min: number; max: number; step: number; shown: string; onChange: (v: number) => void }> = ({
  label,
  value,
  min,
  max,
  step,
  shown,
  onChange,
}) => (
  <label className="flex flex-col gap-1.5">
    <span className="flex justify-between text-[12px]">
      <span className="text-slate-400">{label}</span>
      <span className="font-mono text-slate-100 tabular-nums">{shown}</span>
    </span>
    <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label={label} className="w-full accent-violet-500" />
  </label>
);

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <span role="group" aria-label={label} className="flex rounded-lg border border-[#2a2c32] bg-[#16171b] p-0.5 text-[11px]">
      {options.map(([id, text]) => (
        <button
          key={id}
          type="button"
          aria-pressed={value === id}
          onClick={() => onChange(id)}
          className={`px-2.5 py-1 rounded-md cursor-default ${value === id ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-200'}`}
        >
          {text}
        </button>
      ))}
    </span>
  );
}

/** A row of colour swatches and a rainbow one for any colour. */
export const Swatches: React.FC<{ value: string; colors: string[]; onChange: (c: string) => void; label: string }> = ({ value, colors, onChange, label }) => (
  <span className="flex items-center gap-1.5" role="group" aria-label={label}>
    {colors.map((c) => (
      <button
        key={c}
        type="button"
        onClick={() => onChange(c)}
        aria-label={c}
        aria-pressed={value.toLowerCase() === c.toLowerCase()}
        className={`w-[22px] h-[22px] rounded-full border border-white/15 cursor-default ${value.toLowerCase() === c.toLowerCase() ? 'ring-2 ring-violet-400 ring-offset-2 ring-offset-[#0f1013]' : ''}`}
        style={{ background: c }}
      />
    ))}
    <label className="relative w-[22px] h-[22px] rounded-full border border-white/15 overflow-hidden cursor-default" title="Any colour" style={{ background: 'conic-gradient(red,yellow,lime,cyan,blue,magenta,red)' }}>
      <input type="color" value={value} onChange={(e) => onChange(e.target.value)} aria-label={`${label}: any colour`} className="absolute inset-0 opacity-0" />
    </label>
  </span>
);
