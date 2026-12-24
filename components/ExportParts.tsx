import React, { useLayoutEffect, useRef, useState } from 'react';
import { Check, ChevronRight, X } from 'lucide-react';
import { Select, type SelectOption } from './Select';
import { flipFile, pickedFiles, useExportTicks, type ExportFile, type ListKind } from './ExportNav';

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

/** A tick, or what became of what it asked for. */
export const Tick: React.FC<{ on: boolean; state?: 'saved' | 'bad' }> = ({ on, state }) => (
  <span className={`xw-tick ${state ?? (on ? 'on' : '')}`} aria-hidden="true">
    {state === 'bad' ? <X /> : <Check />}
  </span>
);

/** The files a kind can make, a tick each, in groups. */
export const FileTicks: React.FC<{ kind: ListKind; groups: { title: string; end?: React.ReactNode; files: ExportFile[] }[]; /** Every file of the kind, when only some of its groups are drawn here. */ all?: ExportFile[] }> = ({ kind, groups, all }) => {
  const ticks = useExportTicks();
  const files = all ?? groups.flatMap((g) => g.files);
  const there = files.map((f) => f.id);
  const picked = pickedFiles(kind, ticks, { files, about: null, blocked: null }).map((f) => f.id);
  return (
    <>
      {groups
        .filter((g) => g.files.length > 0)
        .map((g) => (
          <Group key={g.title} title={g.title} end={g.end}>
            <div className="xw-box">
              {g.files.map((f) => {
                const on = picked.includes(f.id);
                return (
                  <button key={f.id} type="button" role="checkbox" aria-checked={on} title={f.tip} className={`xw-file ${on ? 'on' : ''}`} onClick={() => flipFile(kind, f.id, there)}>
                    <Tick on={on} />
                    <span className="tag">{f.tag}</span>
                    {f.dot && <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: f.dot }} aria-hidden="true" />}
                    <span className="words">
                      <b>{f.title}</b>
                      {f.hint && <small>{f.hint}</small>}
                    </span>
                  </button>
                );
              })}
            </div>
          </Group>
        ))}
    </>
  );
};

/** What is seldom changed, folded away under one line. */
export const More: React.FC<{ title?: React.ReactNode; value?: string; disabled?: boolean; children: React.ReactNode }> = ({ title = 'More', value, disabled = false, children }) => {
  const [open, setOpen] = useState(false);
  const shown = open && !disabled;
  return (
    <>
      <button type="button" className="xw-more" aria-expanded={shown} disabled={disabled} onClick={() => setOpen(!open)}>
        <ChevronRight className={`w-4 h-4 transition-transform ${shown ? 'rotate-90' : ''}`} /> {title}
        {value && <span title={value}>{value}</span>}
      </button>
      {shown && children}
    </>
  );
};
