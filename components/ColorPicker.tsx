import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMenuMotion } from './useMenuMotion';
import { Pipette, Plus } from 'lucide-react';

/*
 * The app's own colour picker. Every colour choice used <input type="color">,
 * which on Windows opens the system's old grey colour box; this one is drawn
 * by the app, in its own look: a shade square, a hue strip, the hex to type,
 * a dropper for a colour on screen, and the colours used last.
 */

const HEX = /^#[0-9a-f]{6}$/i;
const RECENT_KEY = 'dhvani.recentColours.v1';
const RECENT_MAX = 10;

type Hsv = { h: number; s: number; v: number };

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

export const hexToHsv = (hex: string): Hsv => {
  const m = HEX.test(hex) ? hex : '#ffffff';
  const r = parseInt(m.slice(1, 3), 16) / 255;
  const g = parseInt(m.slice(3, 5), 16) / 255;
  const b = parseInt(m.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max ? d / max : 0, v: max };
};

export const hsvToHex = ({ h, s, v }: Hsv): string => {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  return `#${[f(5), f(3), f(1)].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('')}`;
};

const loadRecent = (): string[] => {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    return Array.isArray(raw) ? raw.filter((c) => typeof c === 'string' && HEX.test(c)).slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
};
const rememberColour = (hex: string) => {
  const next = [hex.toLowerCase(), ...loadRecent().filter((c) => c !== hex.toLowerCase())].slice(0, RECENT_MAX);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {}
};

/** Follows a pointer drag over an element, as 0..1 across and down. */
const useDrag = (onMove: (x: number, y: number) => void, onEnd: () => void) => {
  const ref = useRef<HTMLDivElement>(null);
  const move = useRef(onMove);
  const end = useRef(onEnd);
  move.current = onMove;
  end.current = onEnd;
  const at = (e: { clientX: number; clientY: number }) => {
    const r = ref.current!.getBoundingClientRect();
    move.current(clamp01((e.clientX - r.left) / r.width), clamp01((e.clientY - r.top) / r.height));
  };
  const onPointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    ref.current?.setPointerCapture(e.pointerId);
    at(e);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (ref.current?.hasPointerCapture(e.pointerId)) at(e);
  };
  const onPointerUp = (e: React.PointerEvent) => {
    if (ref.current?.hasPointerCapture(e.pointerId)) {
      ref.current.releasePointerCapture(e.pointerId);
      end.current();
    }
  };
  return { ref, onPointerDown, onPointerMove, onPointerUp };
};

type EyeDropperCtor = new () => { open: () => Promise<{ sRGBHex: string }> };

/** The picker itself: shade square, hue strip, hex, dropper and recent colours. */
const ColorPanel: React.FC<{ value: string; onChange: (hex: string) => void; label: string }> = ({ value, onChange, label }) => {
  const [hsv, setHsv] = useState<Hsv>(() => hexToHsv(value));
  const [txt, setTxt] = useState(value);
  const [recent] = useState(loadRecent);
  const last = useRef(value.toLowerCase());
  // A change from outside (Undo, a swatch) moves the picker; its own changes keep their hue.
  useEffect(() => {
    if (value.toLowerCase() !== last.current) {
      last.current = value.toLowerCase();
      setHsv(hexToHsv(value));
    }
    setTxt(value);
  }, [value]);
  const send = (next: Hsv) => {
    setHsv(next);
    const hex = hsvToHex(next);
    last.current = hex;
    setTxt(hex);
    onChange(hex);
  };
  const pick = (hex: string) => {
    const h = hex.toLowerCase();
    last.current = h;
    setHsv(hexToHsv(h));
    setTxt(h);
    onChange(h);
    rememberColour(h);
  };
  const done = () => rememberColour(hsvToHex(hsv));
  const square = useDrag((x, y) => send({ ...hsv, s: x, v: 1 - y }), done);
  const hue = useDrag((x) => send({ ...hsv, h: Math.min(359.9, x * 360) }), done);
  const Dropper = (window as unknown as { EyeDropper?: EyeDropperCtor }).EyeDropper;
  const chip = (c: string) => (
    <button
      key={c}
      type="button"
      onClick={() => pick(c)}
      title={c}
      aria-label={c}
      aria-pressed={value.toLowerCase() === c}
      className={`w-[18px] h-[18px] rounded-[5px] border cursor-default transition-transform hover:scale-110 ${
        value.toLowerCase() === c ? 'border-white ring-1 ring-violet-400' : 'border-white/15'
      }`}
      style={{ background: c }}
    />
  );

  return (
    <div className="w-[232px] p-3 flex flex-col gap-2.5" role="group" aria-label={label}>
      <div
        {...square}
        role="slider"
        aria-label={`${label}: shade`}
        aria-valuetext={`${Math.round(hsv.s * 100)} % colour, ${Math.round(hsv.v * 100)} % light`}
        tabIndex={0}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 0.1 : 0.02;
          const keys: Record<string, Partial<Hsv>> = {
            ArrowLeft: { s: clamp01(hsv.s - step) },
            ArrowRight: { s: clamp01(hsv.s + step) },
            ArrowUp: { v: clamp01(hsv.v + step) },
            ArrowDown: { v: clamp01(hsv.v - step) },
          };
          if (keys[e.key]) {
            e.preventDefault();
            send({ ...hsv, ...keys[e.key] });
          }
        }}
        className="relative h-[140px] rounded-lg cursor-crosshair touch-none focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"
        style={{ background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${hsv.h} 100% 50%))` }}
      >
        <span
          className="absolute w-3.5 h-3.5 -ml-[7px] -mt-[7px] rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.5),0_2px_6px_rgba(0,0,0,0.5)] pointer-events-none"
          style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: hsvToHex(hsv) }}
        />
      </div>
      <div
        {...hue}
        role="slider"
        aria-label={`${label}: hue`}
        aria-valuemin={0}
        aria-valuemax={360}
        aria-valuenow={Math.round(hsv.h)}
        tabIndex={0}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 15 : 3;
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault();
            send({ ...hsv, h: Math.min(359.9, Math.max(0, hsv.h + (e.key === 'ArrowRight' ? step : -step))) });
          }
        }}
        className="relative h-3 rounded-full cursor-pointer touch-none focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"
        style={{ background: 'linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)' }}
      >
        <span
          className="absolute top-1/2 w-3.5 h-3.5 -ml-[7px] -mt-[7px] rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.5)] pointer-events-none"
          style={{ left: `${(hsv.h / 360) * 100}%`, background: `hsl(${hsv.h} 100% 50%)` }}
        />
      </div>
      <div className="flex items-center gap-1.5">
        <span className="w-7 h-7 rounded-md border border-white/15 shrink-0" style={{ background: value }} aria-hidden="true" />
        <input
          value={txt}
          maxLength={7}
          spellCheck={false}
          aria-label={`${label}: hex`}
          title="Hex colour, like #ff8800"
          onChange={(e) => {
            const t = e.target.value.startsWith('#') ? e.target.value : `#${e.target.value}`;
            setTxt(t);
            if (HEX.test(t)) pick(t);
          }}
          onBlur={() => setTxt(value)}
          className="flex-1 min-w-0 h-7 px-2 rounded-md bg-slate-950 border border-edge focus:border-violet-400 font-mono text-[12px] uppercase text-slate-100 outline-none"
        />
        {Dropper && (
          <button
            type="button"
            title="Take a colour from the screen"
            aria-label="Take a colour from the screen"
            onClick={() => {
              new Dropper()
                .open()
                .then((r) => HEX.test(r.sRGBHex) && pick(r.sRGBHex))
                .catch(() => {});
            }}
            className="w-7 h-7 rounded-md border border-edge text-slate-400 hover:text-slate-100 hover:bg-slate-800 flex items-center justify-center shrink-0 cursor-default"
          >
            <Pipette className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
      {recent.length > 0 && (
        <div className="flex flex-col gap-1">
          <span className="text-[10.5px] text-slate-500">Used lately</span>
          <div className="flex flex-wrap gap-1.5">{recent.map(chip)}</div>
        </div>
      )}
    </div>
  );
};

/**
 * A colour button that opens the picker beside it.
 * `look`: 'swatch' shows the colour itself (a row on its own); 'more' is the
 * rainbow ring at the end of a row of swatches, with the colour inside it when
 * that colour isn't one of the row's.
 */
export const ColorPicker: React.FC<{
  value: string;
  onChange: (hex: string) => void;
  label: string;
  look?: 'swatch' | 'more';
  /** For 'more': the row's own colours, so the ring knows whether it holds the colour. */
  rowColors?: string[];
  size?: number;
  className?: string;
}> = ({ value, onChange, label, look = 'swatch', rowColors = [], size = 22, className = '' }) => {
  // Half the swatch, whole and odd or even as it is, so the plus sits on pixels in its middle.
  const plus = 2 * Math.round(size / 4) + (size % 2);
  const [open, setOpen] = useState(false);
  const { shown, motion, onAnimationEnd } = useMenuMotion(open);
  const [place, setPlace] = useState<{ left: number; top: number; origin: string } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  const measure = useCallback(() => {
    const b = button.current?.getBoundingClientRect();
    const p = panel.current;
    if (!b) return;
    const w = p?.offsetWidth ?? 232;
    const h = p?.offsetHeight ?? 260;
    const below = b.bottom + 6;
    const up = below + h > window.innerHeight - 8;
    const top = up ? Math.max(8, b.top - 6 - h) : below;
    const left = Math.min(Math.max(8, b.left + b.width / 2 - w / 2), window.innerWidth - w - 8);
    setPlace({ left, top, origin: up ? 'bottom' : 'top' });
  }, []);
  useLayoutEffect(() => {
    if (open) measure();
  }, [open, measure]);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!panel.current?.contains(t) && !button.current?.contains(t)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        button.current?.focus();
      }
    };
    const onScroll = (e: Event) => {
      if (!panel.current?.contains(e.target as Node)) measure();
    };
    document.addEventListener('pointerdown', away, true);
    window.addEventListener('keydown', key, true);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('pointerdown', away, true);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open, measure]);

  const own = look === 'more' && HEX.test(value) && !rowColors.some((c) => c.toLowerCase() === value.toLowerCase());
  const ring = 'conic-gradient(from 180deg, #f43f5e, #f59e0b, #facc15, #22c55e, #06b6d4, #3b82f6, #a855f7, #f43f5e)';

  return (
    <>
      <button
        ref={button}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={look === 'more' ? `${label}: any colour` : label}
        aria-expanded={open}
        aria-haspopup="dialog"
        title={look === 'more' ? 'Any colour' : `${label}: ${value}`}
        className={`relative shrink-0 rounded-full cursor-default transition-transform hover:scale-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-400 ${
          open || own ? 'ring-2 ring-violet-400 ring-offset-2 ring-offset-[#0f1013]' : ''
        } ${className}`}
        style={{ width: size, height: size, background: look === 'more' ? ring : value, boxShadow: look === 'swatch' ? 'inset 0 0 0 1px rgba(255,255,255,0.15)' : undefined }}
      >
        {look === 'more' && (
          <span
            className="absolute inset-[3px] rounded-full flex items-center justify-center"
            style={{ background: own ? value : '#16171a' }}
          >
            {!own && <Plus className="text-slate-200" style={{ width: plus, height: plus }} strokeWidth={2.5} />}
          </span>
        )}
      </button>
      {shown &&
        createPortal(
          <div
            ref={panel}
            role="dialog"
            aria-label={label}
            onAnimationEnd={onAnimationEnd}
            style={{ position: 'fixed', left: place?.left ?? -9999, top: place?.top ?? -9999, transformOrigin: place?.origin }}
            className={`z-[1000] rounded-xl border border-edge bg-[#16171a] shadow-[0_24px_60px_-12px_rgba(0,0,0,0.95)] ${motion}`}
          >
            <ColorPanel value={value} onChange={onChange} label={label} />
          </div>,
          document.body
        )}
    </>
  );
};
