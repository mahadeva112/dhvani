import React, { useLayoutEffect, useRef, useState } from 'react';
import { ChevronRight, Download, Loader2 } from 'lucide-react';
import { Select, type SelectOption } from './Select';

/* What the Export window's pages are made of (looks: ExportFrame.css). */

/** A titled group of rows. */
export const Group: React.FC<{ title: string; end?: React.ReactNode; label?: string; children: React.ReactNode }> = ({ title, end, label, children }) => (
  <section aria-label={label ?? title} className="xw-group">
    <header>
      <h3>{title}</h3>
      {end && <span className="end">{end}</span>}
    </header>
    {children}
  </section>
);

/** One setting: its name at the left, its control or value at the right. */
export const Row: React.FC<{ name: React.ReactNode; hint?: React.ReactNode; title?: string; children: React.ReactNode }> = ({ name, hint, title, children }) => (
  <div className="xw-row" title={title}>
    <span className="name">
      {name}
      {hint && <small>{hint}</small>}
    </span>
    {children}
  </div>
);

/** The app's dropdown, its words at the row's end. */
export const Pick: React.FC<{ value: string; onChange: (value: string) => void; options: SelectOption[]; label: string; menuWidth?: number; disabled?: boolean; placeholder?: string; title?: string }> = ({ label, menuWidth = 240, ...rest }) => (
  <span className="xw-pick">
    <Select {...rest} ariaLabel={label} size="sm" menuWidth={menuWidth} />
  </span>
);

/** One of a few, side by side: the mark slides to the picked one. */
export const Choice = <T extends string>({
  value,
  onChange,
  options,
  label,
  low = false,
}: {
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: string; title?: string; disabled?: boolean }[];
  label: string;
  /** A little lower, for a tight row. */
  low?: boolean;
}) => {
  const box = useRef<HTMLDivElement>(null);
  const [mark, setMark] = useState<{ left: number; width: number } | null>(null);
  useLayoutEffect(() => {
    const row = box.current;
    if (!row) return;
    const read = () => {
      const on = row.querySelector<HTMLElement>('[aria-pressed="true"]');
      setMark((m) => (!on ? null : m?.left === on.offsetLeft && m.width === on.offsetWidth ? m : { left: on.offsetLeft, width: on.offsetWidth }));
    };
    read();
    const watch = new ResizeObserver(read);
    watch.observe(row);
    return () => watch.disconnect();
  }, [value, options.length]);
  return (
    <div ref={box} role="group" aria-label={label} className={`xw-seg ${low ? 'low' : ''}`}>
      {mark && <i aria-hidden="true" style={{ width: mark.width, transform: `translateX(${mark.left}px)` }} />}
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} disabled={o.disabled} title={o.title} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
};

/** On or off. */
export const Switch: React.FC<{ on: boolean; onChange?: (on: boolean) => void; label: string; low?: boolean; title?: string }> = ({ on, onChange, label, low = false, title }) => (
  <button type="button" role="switch" aria-checked={on} aria-label={label} title={title} disabled={!onChange} onClick={() => onChange?.(!on)} className={`xw-switch ${low ? 'low' : ''}`} />
);

/** A file a click saves: its format, what it is. `opens` for one that opens something instead. */
export const FileRow: React.FC<{ tag: React.ReactNode; title: string; hint?: React.ReactNode; dot?: string; busy?: string | null; disabled?: boolean; opens?: boolean; tip?: string; onClick: () => void }> = ({
  tag,
  title,
  hint,
  dot,
  busy,
  disabled,
  opens = false,
  tip,
  onClick,
}) => (
  <button type="button" className="xw-file" disabled={disabled || Boolean(busy)} title={tip} onClick={onClick}>
    <span className="tag">{tag}</span>
    {dot && <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: dot }} aria-hidden="true" />}
    <span className="words">
      <b>{busy || title}</b>
      {hint && <small>{hint}</small>}
    </span>
    {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : opens ? <ChevronRight className="w-4 h-4" /> : <Download className="w-4 h-4" />}
  </button>
);
