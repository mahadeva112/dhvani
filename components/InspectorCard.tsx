import React, { useState } from 'react';
import { ChevronDown, RotateCcw } from 'lucide-react';

/*
 * The Video edit inspector's building blocks, so every tab (Mix, Captions,
 * Style, Text) is laid out the same way, as Resolve's Inspector: sections
 * under a header bar (name, what it is set to now, ↺ reset, a switch), rows
 * of a label and its control, sliders on one line, and switches.
 */

type Icon = React.ComponentType<{ className?: string }>;

/**
 * One section, as Resolve's Inspector draws them: a header bar (fold arrow,
 * name, what it is set to now, ↺ reset, a switch) with its rows under it. It
 * folds when `foldable`. `icon` names the kind of section; the bar leaves it
 * out, as Resolve's does.
 */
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
  /** ↺ in the header: this section's settings back to how they start. */
  onReset?: () => void;
  /** The section is as it starts already: ↺ shows, dimmed. */
  resetDisabled?: boolean;
  /** What ↺ does, for its tip. */
  resetTip?: string;
}> = ({ title, value, children, open: startOpen = true, foldable = true, on, onToggle, toggleDisabled, onReset, resetDisabled, resetTip }) => {
  const [open, setOpen] = useState(startOpen);
  const shown = (!foldable || open) && children && on !== false;
  const titleRow = (
    <>
      <span className="text-[12px] font-semibold text-slate-100 truncate">{title}</span>
      <span className="flex-1 min-w-0 text-right text-[11px] text-slate-500 truncate">{value}</span>
    </>
  );
  return (
    <section data-inspector-section="" className={`group/section flex flex-col ${toggleDisabled ? 'opacity-60' : ''}`}>
      <div className="flex items-center gap-1.5 h-8 pl-1.5 pr-1 rounded-md bg-[#17181d] border border-[#22242a]">
        {foldable && on === undefined ? (
          <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex-1 min-w-0 flex items-center gap-1.5 h-full cursor-default">
            <ChevronDown className={`w-3.5 h-3.5 text-slate-500 shrink-0 transition-transform ${open ? '' : '-rotate-90'}`} />
            {titleRow}
          </button>
        ) : (
          <span className="flex-1 min-w-0 flex items-center gap-1.5 pl-1">{titleRow}</span>
        )}
        {onReset && (
          <button
            type="button"
            onClick={onReset}
            disabled={resetDisabled}
            title={resetTip ?? `Reset ${title}`}
            aria-label={`Reset ${title}`}
            className="w-6 h-6 shrink-0 rounded text-slate-500 hover:text-slate-100 hover:bg-white/5 disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-slate-500 grid place-items-center cursor-default"
          >
            <RotateCcw className="w-3 h-3" />
          </button>
        )}
        {on !== undefined && onToggle && <InspectorToggle label={title} on={on} onChange={onToggle} disabled={toggleDisabled} />}
      </div>
      {shown && <div className="px-1.5 pt-2.5 pb-1 flex flex-col gap-2.5">{children}</div>}
    </section>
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

/** A slider on one line, as Resolve's: its label, the slider, the value on the right. */
export const InspectorRange: React.FC<{ label: string; value: number; min: number; max: number; step: number; shown: string; onChange: (v: number) => void }> = ({
  label,
  value,
  min,
  max,
  step,
  shown,
  onChange,
}) => (
  <label className="flex items-center gap-2 min-w-0 text-[12px]">
    <span className="w-[84px] shrink-0 text-slate-400 truncate" title={label}>
      {label}
    </span>
    <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label={label} className="flex-1 min-w-0 accent-violet-500" />
    <span className="w-[58px] shrink-0 text-right font-mono text-slate-100 tabular-nums truncate">{shown}</span>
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

/** The Inspector's tabs, as Resolve's: an icon over each name, the open one underlined. */
export function InspectorTabs<T extends string>({
  tabs,
  value,
  onChange,
  label,
  className = '',
}: {
  tabs: { id: T; label: string; icon: Icon; hint?: string }[];
  value: T;
  onChange: (id: T) => void;
  label: string;
  className?: string;
}) {
  return (
    <div role="tablist" aria-label={label} className={`shrink-0 flex border-b border-edge ${className}`}>
      {tabs.map(({ id, label: name, icon: TabIcon, hint }) => {
        const on = value === id;
        return (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={on}
            title={hint ?? name}
            onClick={() => onChange(id)}
            className={`flex-1 min-w-0 flex flex-col items-center gap-0.5 pt-1.5 pb-1 -mb-px border-b-2 text-[10.5px] cursor-default transition-colors ${
              on ? 'text-violet-100 border-violet-400' : 'text-slate-500 border-transparent hover:text-slate-200'
            }`}
          >
            <TabIcon className="w-3.5 h-3.5" />
            <span className="truncate max-w-full px-0.5">{name}</span>
          </button>
        );
      })}
    </div>
  );
}
