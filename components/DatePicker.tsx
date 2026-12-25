import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMenuMotion } from './useMenuMotion';
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';

/*
 * The app's own date picker (2026-12-13): the native <input type="date"> drew
 * Windows' grey calendar, so this one opens a dark card like Select's list.
 * value is 'YYYY-MM-DD' (mode 'date') or 'YYYY-MM' (mode 'month'), the same
 * strings the native inputs gave, so callers keep their data as it was.
 * The title opens months, months' title opens years.
 */

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const pad = (n: number) => String(n).padStart(2, '0');
const iso = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
const daysIn = (y: number, m: number) => new Date(y, m + 1, 0).getDate();

const parse = (v: string) => {
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(v ?? '');
  if (!m) return null;
  return { y: +m[1], m: +m[2] - 1, d: m[3] ? +m[3] : 1 };
};

interface Props {
  value: string;
  onChange: (value: string) => void;
  mode?: 'date' | 'month';
  ariaLabel?: string;
  placeholder?: string;
  className?: string;
}

export const DatePicker: React.FC<Props> = ({ value, onChange, mode = 'date', ariaLabel, placeholder, className = '' }) => {
  const now = new Date();
  const today = { y: now.getFullYear(), m: now.getMonth(), d: now.getDate() };
  const picked = parse(value);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<'days' | 'months' | 'years'>(mode === 'month' ? 'months' : 'days');
  const [cursor, setCursor] = useState(picked ?? today);
  const [place, setPlace] = useState<{ left: number; top: number; up: boolean } | null>(null);
  const { shown: cardShown, motion, onAnimationEnd } = useMenuMotion(open);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const W = 280;

  const openCard = () => {
    setCursor(picked ?? today);
    setView(mode === 'month' ? 'months' : 'days');
    setOpen(true);
  };
  const close = (focus = true) => {
    setOpen(false);
    if (focus) buttonRef.current?.focus();
  };

  useLayoutEffect(() => {
    if (!open) return;
    const measure = () => {
      const r = buttonRef.current?.getBoundingClientRect();
      if (!r) return;
      const below = window.innerHeight - r.bottom - 12;
      const up = below < 340 && r.top > below;
      setPlace({ left: Math.max(8, Math.min(r.left, window.innerWidth - W - 8)), top: up ? r.top - 6 : r.bottom + 6, up });
    };
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const card = cardRef.current;
    const keep = (e: Event) => e.stopPropagation();
    card?.addEventListener('mousedown', keep);
    card?.addEventListener('pointerdown', keep);
    const away = (e: MouseEvent) => {
      if (buttonRef.current?.contains(e.target as Node)) return;
      close(false);
    };
    document.addEventListener('mousedown', away);
    return () => {
      card?.removeEventListener('mousedown', keep);
      card?.removeEventListener('pointerdown', keep);
      document.removeEventListener('mousedown', away);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, place === null]);

  const pickDay = (y: number, m: number, d: number) => {
    onChange(iso(y, m, d));
    close();
  };
  const pickMonth = (m: number) => {
    if (mode === 'month') {
      onChange(`${cursor.y}-${pad(m + 1)}`);
      close();
    } else {
      setCursor({ y: cursor.y, m, d: Math.min(cursor.d, daysIn(cursor.y, m)) });
      setView('days');
    }
  };
  const pickYear = (y: number) => {
    setCursor({ y, m: cursor.m, d: Math.min(cursor.d, daysIn(y, cursor.m)) });
    setView('months');
  };

  /** Moves the cursor by days (days view) or by months; the grid follows. */
  const moveDays = (n: number) => {
    const t = new Date(cursor.y, cursor.m, cursor.d + n);
    setCursor({ y: t.getFullYear(), m: t.getMonth(), d: t.getDate() });
  };
  const moveMonths = (n: number) => {
    const t = new Date(cursor.y, cursor.m + n, 1);
    const y = t.getFullYear();
    const m = t.getMonth();
    setCursor({ y, m, d: Math.min(cursor.d, daysIn(y, m)) });
  };
  const step = (dir: 1 | -1) => (view === 'days' ? moveMonths(dir) : view === 'months' ? setCursor({ ...cursor, y: cursor.y + dir }) : setCursor({ ...cursor, y: cursor.y + dir * 12 }));

  const onKey = (e: React.KeyboardEvent) => {
    if (!open) return;
    e.stopPropagation();
    const k = e.key;
    if (k === 'Escape') return e.preventDefault(), close();
    if (k === 'Tab') return close(false);
    const by: Record<string, number> =
      view === 'days' ? { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 } : view === 'months' ? { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -3, ArrowDown: 3 } : { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -3, ArrowDown: 3 };
    if (k in by) {
      e.preventDefault();
      if (view === 'days') moveDays(by[k]);
      else if (view === 'months') moveMonths(by[k]);
      else setCursor({ ...cursor, y: cursor.y + by[k] });
    } else if (k === 'PageUp' || k === 'PageDown') {
      e.preventDefault();
      step(k === 'PageUp' ? -1 : 1);
    } else if (k === 'Enter' || k === ' ') {
      e.preventDefault();
      if (view === 'days') pickDay(cursor.y, cursor.m, cursor.d);
      else if (view === 'months') pickMonth(cursor.m);
      else pickYear(cursor.y);
    }
  };

  const shown = picked
    ? mode === 'month'
      ? `${MONTHS[picked.m]} ${picked.y}`
      : new Date(picked.y, picked.m, picked.d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
    : null;

  const cell = 'h-8 rounded-lg text-[12.5px] tabular-nums transition-colors cursor-default flex items-center justify-center';
  const navBtn = 'w-7 h-7 rounded-md flex items-center justify-center text-slate-400 hover:text-slate-100 hover:bg-white/[0.06] cursor-default';

  const daysGrid = () => {
    const lead = (new Date(cursor.y, cursor.m, 1).getDay() + 6) % 7;
    const total = daysIn(cursor.y, cursor.m);
    const prevTotal = daysIn(cursor.y, cursor.m - 1);
    const cells: { y: number; m: number; d: number; out: boolean }[] = [];
    for (let i = 0; i < 42; i++) {
      const n = i - lead + 1;
      const t = new Date(cursor.y, cursor.m, n);
      cells.push({ y: t.getFullYear(), m: t.getMonth(), d: n < 1 ? prevTotal + n : n > total ? n - total : n, out: n < 1 || n > total });
    }
    return (
      <>
        <div className="grid grid-cols-7 gap-0.5 mb-1">
          {DAYS.map((d, i) => (
            <div key={d} className={`h-6 flex items-center justify-center text-[10.5px] font-semibold uppercase tracking-wide ${i >= 5 ? 'text-slate-600' : 'text-slate-500'}`}>
              {d}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-0.5" role="grid" aria-label={`${MONTHS[cursor.m]} ${cursor.y}`}>
          {cells.map((c) => {
            const isPicked = picked && picked.y === c.y && picked.m === c.m && picked.d === c.d;
            const isToday = today.y === c.y && today.m === c.m && today.d === c.d;
            const isCursor = cursor.y === c.y && cursor.m === c.m && cursor.d === c.d;
            return (
              <button
                key={`${c.m}-${c.d}`}
                type="button"
                tabIndex={-1}
                aria-selected={!!isPicked}
                aria-label={new Date(c.y, c.m, c.d).toDateString()}
                onClick={() => pickDay(c.y, c.m, c.d)}
                onMouseEnter={() => setCursor({ y: c.y, m: c.m, d: c.d })}
                className={`${cell} relative ${
                  isPicked
                    ? 'bg-indigo-500 text-white font-semibold shadow-[0_4px_14px_-4px_rgba(99,102,241,0.8)]'
                    : isCursor
                      ? 'bg-white/[0.08] text-slate-100'
                      : c.out
                        ? 'text-slate-600'
                        : 'text-slate-300'
                }`}
              >
                {c.d}
                {isToday && !isPicked && <span className="absolute bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-indigo-400" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      </>
    );
  };

  const monthsGrid = () => (
    <div className="grid grid-cols-3 gap-1 py-1">
      {MONTHS.map((name, m) => {
        const isPicked = picked && picked.y === cursor.y && picked.m === m;
        const isNow = today.y === cursor.y && today.m === m;
        return (
          <button
            key={name}
            type="button"
            tabIndex={-1}
            onClick={() => pickMonth(m)}
            onMouseEnter={() => setCursor({ ...cursor, m, d: Math.min(cursor.d, daysIn(cursor.y, m)) })}
            className={`${cell} h-11 ${isPicked ? 'bg-indigo-500 text-white font-semibold' : cursor.m === m ? 'bg-white/[0.08] text-slate-100' : isNow ? 'text-indigo-300' : 'text-slate-300'}`}
          >
            {name.slice(0, 3)}
          </button>
        );
      })}
    </div>
  );

  const yearsGrid = () => {
    const start = cursor.y - (((cursor.y % 12) + 12) % 12);
    return (
      <div className="grid grid-cols-3 gap-1 py-1">
        {Array.from({ length: 12 }, (_, i) => start + i).map((y) => (
          <button
            key={y}
            type="button"
            tabIndex={-1}
            onClick={() => pickYear(y)}
            onMouseEnter={() => setCursor({ ...cursor, y })}
            className={`${cell} h-11 ${picked?.y === y ? 'bg-indigo-500 text-white font-semibold' : cursor.y === y ? 'bg-white/[0.08] text-slate-100' : today.y === y ? 'text-indigo-300' : 'text-slate-300'}`}
          >
            {y}
          </button>
        ))}
      </div>
    );
  };

  const yearStart = cursor.y - (((cursor.y % 12) + 12) % 12);
  const title = view === 'days' ? (
    <>
      {MONTHS[cursor.m]} <span className="text-slate-400 font-normal">{cursor.y}</span>
    </>
  ) : view === 'months' ? (
    <>{cursor.y}</>
  ) : (
    <>
      {yearStart} – {yearStart + 11}
    </>
  );

  const card =
    cardShown && place
      ? createPortal(
          <div
            ref={(el) => {
              // Keys go to the card as soon as it shows; not while it fades out.
              if (el && open && cardRef.current !== el) setTimeout(() => el.focus(), 0);
              cardRef.current = el;
            }}
            tabIndex={-1}
            role="dialog"
            aria-label={ariaLabel ?? 'Pick a date'}
            onKeyDown={onKey}
            onAnimationEnd={onAnimationEnd}
            // Clicks keep focus on the card, so the keys still work after a click swaps the grid.
            onMouseDown={(e) => e.preventDefault()}
            style={{ position: 'fixed', left: place.left, width: W, transformOrigin: place.up ? 'bottom left' : 'top left', ...(place.up ? { bottom: window.innerHeight - place.top } : { top: place.top }) }}
            className={`z-[1000] rounded-xl border border-edge bg-[#16171a] shadow-[0_24px_60px_-12px_rgba(0,0,0,0.95)] p-3 focus:outline-none ${motion} select-none`}
          >
            <div className="flex items-center justify-between mb-2">
              <button
                type="button"
                tabIndex={-1}
                onClick={() => setView(view === 'days' ? 'months' : 'years')}
                disabled={view === 'years'}
                className="h-7 px-2 -ml-1 rounded-md text-[13px] font-semibold text-slate-100 hover:bg-white/[0.06] disabled:hover:bg-transparent cursor-default"
                title={view === 'years' ? undefined : view === 'days' ? 'Pick a month' : 'Pick a year'}
              >
                {title}
              </button>
              <div className="flex items-center gap-0.5">
                <button type="button" tabIndex={-1} className={navBtn} onClick={() => step(-1)} aria-label="Back" title="Back (Page Up)">
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button type="button" tabIndex={-1} className={navBtn} onClick={() => step(1)} aria-label="Next" title="Next (Page Down)">
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
            {view === 'days' ? daysGrid() : view === 'months' ? monthsGrid() : yearsGrid()}
            <div className="flex items-center justify-between mt-2.5 pt-2.5 border-t border-edge">
              <span className="text-[11px] text-slate-500">{picked ? shown : 'Nothing picked'}</span>
              <button
                type="button"
                tabIndex={-1}
                onClick={() => (mode === 'month' ? (onChange(`${today.y}-${pad(today.m + 1)}`), close()) : pickDay(today.y, today.m, today.d))}
                className="h-7 px-2.5 rounded-md text-[12px] font-medium text-indigo-300 hover:text-indigo-200 hover:bg-indigo-500/10 cursor-default"
              >
                {mode === 'month' ? 'This month' : 'Today'}
              </button>
            </div>
          </div>,
          document.body,
        )
      : null;

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => (open ? close() : openCard())}
        onKeyDown={(e) => {
          if (!open && (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            openCard();
          }
        }}
        className={`h-9 w-full rounded-lg border bg-slate-950/60 px-2.5 text-[13px] flex items-center gap-2 text-left cursor-default transition-colors focus:outline-none ${
          open ? 'border-indigo-500' : 'border-slate-700 hover:border-slate-600 focus:border-indigo-500'
        } ${className}`}
      >
        <Calendar className={`w-4 h-4 shrink-0 ${open ? 'text-indigo-400' : 'text-slate-500'}`} aria-hidden="true" />
        <span className={`flex-1 truncate tabular-nums ${shown ? 'text-slate-100' : 'text-slate-500'}`}>{shown ?? placeholder ?? (mode === 'month' ? 'Pick a month' : 'Pick a date')}</span>
      </button>
      {card}
    </>
  );
};
