import React, { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, RotateCcw } from 'lucide-react';
import { ColorPicker } from './ColorPicker';

/*
 * The Video edit inspector's building blocks, so every tab (Mix, Captions,
 * Style, Text) is laid out the same way, as Resolve's Inspector: sections
 * under a header bar (name, what it is set to now, ↺ reset, a switch), rows
 * of a label and its control, sliders on one line, and switches.
 */

type Icon = React.ComponentType<{ className?: string }>;

/**
 * How many settings inside `ref` differ from how they start (rows marked data-changed), kept up to date
 * as rows change: a card's head and the Inspector's foot say it (2026-12-19, docs/library-inspector-veteran-mock.html).
 */
export const useChangedCount = (ref: React.RefObject<HTMLElement | null>) => {
  const [count, setCount] = useState(0);
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    const recount = () => setCount(box.querySelectorAll('[data-changed="true"]').length);
    recount();
    const watch = new MutationObserver(recount);
    watch.observe(box, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-changed'] });
    return () => watch.disconnect();
  }, [ref]);
  return count;
};

/** "2 changed", indigo, in a head or a foot; nothing when none is. */
export const ChangedNote: React.FC<{ count: number; className?: string }> = ({ count, className = '' }) =>
  count > 0 ? <span className={`ve-small shrink-0 text-[10px] text-indigo-300 tabular-nums ${className}`}>{count} changed</span> : null;

/** A row's ↺: only when its value differs from how it starts; the room stays either way, so rows line up. */
export const RowReset: React.FC<{ changed: boolean; label: string; onReset: () => void }> = ({ changed, label, onReset }) => (
  <button
    type="button"
    onClick={onReset}
    tabIndex={changed ? 0 : -1}
    aria-hidden={!changed}
    title={`${label} back to how it starts`}
    aria-label={`Reset ${label}`}
    className={`w-[18px] h-[18px] shrink-0 rounded-[2px] grid place-items-center cursor-default ${changed ? 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.06]' : 'invisible'}`}
  >
    <RotateCcw className="w-3 h-3" />
  </button>
);

/** A value differs from how it starts by more than half a step of its slider. */
export const differs = (value: number, def: number | undefined, step: number) => def !== undefined && Math.abs(value - def) > step / 2;

/**
 * Who is picked, at the Inspector's top, as Resolve's does: what kind, its name, where it sits and when
 * (a click there goes to its start).
 */
export const InspectorIdentity: React.FC<{ icon: Icon; name: string; where: string; onGo?: () => void; goTip?: string }> = ({ icon: KindIcon, name, where, onGo, goTip }) => (
  <div className="shrink-0 flex items-center gap-2.5 px-3 py-2 border-b border-black bg-[#18191d] min-w-0">
    <span aria-hidden="true" className="w-7 h-7 shrink-0 rounded-[3px] bg-white/[0.06] grid place-items-center text-slate-300">
      <KindIcon className="w-4 h-4" />
    </span>
    <span className="min-w-0 flex-1 flex flex-col">
      <span className="text-[12px] font-semibold text-slate-100 truncate" title={name}>
        {name}
      </span>
      {onGo ? (
        <button type="button" onClick={onGo} title={goTip ?? 'Go to its start'} className="self-start max-w-full text-left text-[10px] font-mono tabular-nums text-slate-500 hover:text-slate-200 truncate cursor-default">
          {where}
        </button>
      ) : (
        <span className="text-[10px] font-mono tabular-nums text-slate-500 truncate">{where}</span>
      )}
    </span>
  </div>
);

/**
 * One section, as Resolve's Inspector draws them: a header bar (fold arrow,
 * name, what it is set to now, ↺ reset, a switch) with its rows under it. It
 * folds when `foldable`. `icon` names the kind of section; the bar leaves it
 * out, as Resolve's does.
 */
/** Inside a card: a card is drawn as a part of it (a thin line and its name), not a box in a box. */
const InsideCard = createContext(false);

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
  /** Changes when a part is picked on the Viewer that this card sets: the card opens, comes into view and lights briefly. */
  focusKey?: number;
}> = ({ title, value, children, open: startOpen = true, foldable = true, on, onToggle, toggleDisabled, onReset, resetDisabled, resetTip, focusKey }) => {
  const [open, setOpen] = useState(startOpen);
  const cardRef = useRef<HTMLElement | null>(null);
  const [lit, setLit] = useState(false);
  useEffect(() => {
    if (!focusKey) return;
    setOpen(true);
    setLit(true);
    const el = cardRef.current;
    const raf = requestAnimationFrame(() => el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
    const off = window.setTimeout(() => setLit(false), 900);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(off);
    };
  }, [focusKey]);
  const shown = (!foldable || open) && children && on !== false;
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const changed = useChangedCount(bodyRef);
  const titleRow = (
    <>
      <span className="text-[13px] font-semibold text-slate-100 truncate">{title}</span>
      <ChangedNote count={shown ? changed : 0} />
      <span className="ve-small flex-1 min-w-0 text-right text-[11px] text-slate-400 truncate">{value}</span>
    </>
  );
  const inside = useContext(InsideCard);
  // A card inside a card: one part of it under a line, its name smaller, no box of its own (2026-12-20: no boxes in boxes).
  if (inside) {
    const partTitle = (
      <>
        <span className="text-[12px] font-semibold text-slate-300 truncate">{title}</span>
        <ChangedNote count={shown ? changed : 0} />
        <span className="ve-small flex-1 min-w-0 text-right text-[11px] text-slate-500 truncate">{value}</span>
      </>
    );
    return (
      <section ref={cardRef} data-inspector-part="" className={`flex flex-col border-t pt-1.5 mt-0.5 transition-colors ${lit ? 'border-indigo-400' : 'border-[#2a2c32]'} ${toggleDisabled ? 'opacity-60' : ''}`}>
        <div className="flex items-center gap-1.5 h-6">
          {on !== undefined && onToggle && <InspectorToggle label={title} on={on} onChange={onToggle} disabled={toggleDisabled} />}
          {foldable && on === undefined ? (
            <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex-1 min-w-0 flex items-center gap-1.5 h-full cursor-default">
              <ChevronDown className={`w-3 h-3 text-slate-500 shrink-0 transition-transform ${open ? '' : '-rotate-90'}`} />
              {partTitle}
            </button>
          ) : (
            <span className="flex-1 min-w-0 flex items-center gap-1.5">{partTitle}</span>
          )}
          {onReset && (
            <button
              type="button"
              onClick={onReset}
              disabled={resetDisabled}
              title={resetTip ?? `Reset ${title}`}
              aria-label={`Reset ${title}`}
              className="w-5 h-5 shrink-0 rounded text-slate-400 hover:text-slate-100 hover:bg-white/5 disabled:opacity-30 grid place-items-center cursor-default"
            >
              <RotateCcw className="w-3 h-3" />
            </button>
          )}
        </div>
        <div ref={bodyRef} className={shown ? 'pt-1 pb-0.5 flex flex-col gap-1.5' : 'hidden'}>
          {shown && children}
        </div>
      </section>
    );
  }
  // DaVinci's Inspector sizes (user, 2026-12-18): a 32 px header band with its switch at the left,
  // 13 px name, 26 px rows with an 11 px label set right and a 22 px value box.
  return (
    <section
      ref={cardRef}
      data-inspector-section=""
      className={`group/section flex flex-col rounded-[2px] border bg-[#141518] transition-colors ${lit ? 'border-indigo-400' : 'border-black/70'} ${toggleDisabled ? 'opacity-60' : ''}`}
    >
      <div className="flex items-center gap-2 h-[32px] pl-2 pr-1 bg-[#1b1c20] border-b border-black/70">
        {on !== undefined && onToggle && <InspectorToggle label={title} on={on} onChange={onToggle} disabled={toggleDisabled} />}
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
            className="w-6 h-6 shrink-0 rounded text-slate-400 hover:text-slate-100 hover:bg-white/5 disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-slate-400 grid place-items-center cursor-default"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
      <div ref={bodyRef} className={shown ? 'px-2 py-2 flex flex-col gap-1.5' : 'hidden'}>
        <InsideCard.Provider value={true}>{shown && children}</InsideCard.Provider>
      </div>
    </section>
  );
};

/** A label and its control on one line. */
export const InspectorRow: React.FC<{ label: React.ReactNode; children: React.ReactNode }> = ({ label, children }) => (
  <div className="flex items-center justify-between gap-3 min-h-[26px] text-[13px]">
    <span className="ve-small text-[11px] text-slate-400 min-w-0">{label}</span>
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
    className={`shrink-0 w-[26px] h-[14px] rounded-full relative transition-colors cursor-default disabled:opacity-50 border border-black/60 ${on ? 'bg-slate-700' : 'bg-slate-800'}`}
  >
    <span className={`absolute top-[1px] w-[10px] h-[10px] rounded-full transition-all ${on ? 'left-[13px] bg-indigo-400 shadow-[0_0_4px_rgba(129,140,248,0.8)]' : 'left-[1px] bg-slate-500'}`} />
  </button>
);

/**
 * A slider on one line, as Resolve's: its label, the slider, the value on the right. With `def` (how it
 * starts), a changed value lights (label white, value indigo) and gets its own ↺.
 */
export const InspectorRange: React.FC<{ label: string; value: number; min: number; max: number; step: number; shown: string; onChange: (v: number) => void; def?: number }> = ({
  label,
  value,
  min,
  max,
  step,
  shown,
  onChange,
  def,
}) => {
  const changed = differs(value, def, step);
  return (
    <div className="flex items-center gap-1 h-[26px] min-w-0" data-changed={def !== undefined ? String(changed) : undefined}>
      <label className="flex-1 min-w-0 flex items-center gap-2">
        <span className={`ve-small w-[84px] shrink-0 text-right text-[11px] truncate ${changed ? 'text-white' : 'text-slate-400'}`} title={label}>
          {label}
        </span>
        <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label={label} className={`flex-1 min-w-0 h-[14px] ${changed ? 'accent-indigo-400' : 'accent-slate-300'}`} />
        <span className={`w-[58px] h-[22px] shrink-0 px-1.5 rounded-[2px] border border-black bg-[#0c0d0f] text-right font-mono text-[13px] leading-[20px] tabular-nums truncate ${changed ? 'text-indigo-300' : 'text-slate-100'}`}>{shown}</span>
      </label>
      {def !== undefined && <RowReset changed={changed} label={label} onReset={() => onChange(def)} />}
    </div>
  );
};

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
    <ColorPicker look="more" value={value} onChange={onChange} label={label} rowColors={colors} size={22} />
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
  tabs: { id: T; label: string; icon: Icon; hint?: string; /** A count or ◆ after its name: how many are on it, or that it has keyframes. */ badge?: string }[];
  value: T;
  onChange: (id: T) => void;
  label: string;
  className?: string;
}) {
  return (
    <div role="tablist" aria-label={label} className={`shrink-0 flex border-b border-edge ${className}`}>
      {tabs.map(({ id, label: name, icon: TabIcon, hint, badge }) => {
        const on = value === id;
        return (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={on}
            title={hint ?? name}
            onClick={() => onChange(id)}
            className={`flex-1 min-w-0 flex flex-col items-center gap-1 pt-2 pb-1.5 -mb-px border-b-2 ve-small text-[11px] cursor-default transition-colors ${
              on ? 'text-white border-indigo-400' : 'text-slate-500 border-transparent hover:text-slate-200'
            }`}
          >
            <TabIcon className="w-5 h-5" />
            <span className="truncate max-w-full px-0.5">
              {name}
              {badge && <span className={`ml-1 tabular-nums ${badge === '◆' ? 'text-amber-300/90' : 'text-slate-400'}`}>{badge}</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}
