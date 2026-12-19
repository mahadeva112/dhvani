import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Diamond } from 'lucide-react';
import { KEY_SNAP, easeAt, keyIndexAt, withEase, withKey, withoutKey, type ClipKeys, type KeyEase, type KeyParam } from '../services/videoEdit';
import { RowReset, differs } from './InspectorCard';

/*
 * A setting's slider with Resolve's keyframe buttons: the diamond adds a
 * keyframe at the playhead (or takes away the one there), the arrows go to
 * the keyframe before or after. Once a setting has keyframes, moving its
 * slider changes the keyframe at the playhead, or adds one there.
 */

export interface KeyControl {
  /** none: no keyframes; on: one at the playhead; off: keyframes, none here. */
  state: 'none' | 'on' | 'off';
  onToggle: () => void;
  onPrev: (() => void) | null;
  onNext: (() => void) | null;
  /** Why the diamond can't be used now (the playhead is off the clip). */
  blocked?: string | null;
  /** How the keyframe at the playhead goes on to the next one (right-click the diamond). */
  ease?: KeyEase | 'mixed' | null;
  onEase?: ((e: KeyEase) => void) | null;
}

/** The five ways from a keyframe to the next, as Resolve's keyframe menu has them. */
export const EASES: { e: KeyEase; label: string; hint: string; path: string }[] = [
  { e: 'linear', label: 'Linear', hint: 'Straight on at one speed', path: 'M1 11 L17 1' },
  { e: 'in', label: 'Ease in', hint: 'Starts slow, then speeds up', path: 'M1 11 Q13 11 17 1' },
  { e: 'out', label: 'Ease out', hint: 'Starts fast, ends slow', path: 'M1 11 Q5 1 17 1' },
  { e: 'inOut', label: 'Ease in-out', hint: 'Starts slow and ends slow', path: 'M1 11 C9 11 9 1 17 1' },
  { e: 'hold', label: 'Hold', hint: 'Stays put, then jumps at the next keyframe', path: 'M1 11 L15 11 L15 1 L17 1' },
];

/** A small menu of the five eases, at the pointer (right-click on a keyframe). */
export const KeyEaseMenu: React.FC<{ at: { x: number; y: number }; current: KeyEase | 'mixed' | null; onPick: (e: KeyEase) => void; onClose: () => void; title?: string }> = ({
  at,
  current,
  onPick,
  onClose,
  title = 'From this keyframe to the next',
}) => {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('keydown', key, true);
    };
  }, [onClose]);
  const left = Math.min(at.x, window.innerWidth - 200);
  const top = Math.min(at.y, window.innerHeight - 190);
  return createPortal(
    <div
      ref={box}
      role="menu"
      aria-label={title}
      onContextMenu={(e) => e.preventDefault()}
      className="fixed z-[80] w-[188px] py-1 rounded-lg border border-[#2a2c32] bg-[#16171b] shadow-xl text-[12px]"
      style={{ left, top }}
    >
      <div className="px-2.5 pt-0.5 pb-1 text-[10.5px] text-slate-500">{title}</div>
      {EASES.map(({ e, label, hint, path }) => (
        <button
          key={e}
          type="button"
          role="menuitemradio"
          aria-checked={current === e}
          title={hint}
          onClick={() => {
            onPick(e);
            onClose();
          }}
          className={`w-full h-7 px-2.5 flex items-center gap-2 text-left cursor-default ${current === e ? 'text-white bg-violet-500/20' : 'text-slate-300 hover:bg-white/5'}`}
        >
          <svg viewBox="0 0 18 12" className="w-[18px] h-3 shrink-0" aria-hidden>
            <path d={path} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span className="flex-1">{label}</span>
          {current === e && <span className="text-violet-300">✓</span>}
        </button>
      ))}
      {current === 'mixed' && <div className="px-2.5 pt-1 text-[10.5px] text-slate-500">The settings here differ: a pick sets them all.</div>}
    </div>,
    document.body
  );
};

/**
 * `param`'s keyframe buttons at `t` (keyframes' own clock). `current` is its
 * value there; `apply` saves new keyframes and, when the last one goes, the
 * value to keep; `seek` takes the playhead to a keyframe's time.
 */
export const keyControl = (
  keys: ClipKeys | null | undefined,
  param: KeyParam,
  t: number,
  current: number,
  apply: (keys: ClipKeys | null, plain?: number) => void,
  seek: (t: number) => void,
  blocked: string | null = null
): KeyControl => {
  const list = keys?.[param] ?? [];
  const at = keyIndexAt(keys, param, t);
  const before = [...list].reverse().find((k) => k.t < t - KEY_SNAP);
  const after = list.find((k) => k.t > t + KEY_SNAP);
  return {
    state: list.length === 0 ? 'none' : at >= 0 ? 'on' : 'off',
    onToggle: () => {
      if (at < 0) return apply(withKey(keys, param, t, current));
      const next = withoutKey(keys, param, t);
      // The last keyframe gone: the setting stays where it is now.
      apply(next, next?.[param]?.length ? undefined : current);
    },
    onPrev: before ? () => seek(before.t) : null,
    onNext: after ? () => seek(after.t) : null,
    blocked,
    ease: at >= 0 ? easeAt(keys, t, [param]) : null,
    onEase: at >= 0 ? (e) => apply(withEase(keys, t, e, [param])) : null,
  };
};

const tip = (label: string, key: KeyControl) =>
  key.blocked
    ? key.blocked
    : key.state === 'on'
      ? `Take away this keyframe of ${label}; right-click to ease it (now ${EASES.find((x) => x.e === key.ease)?.label ?? 'Linear'})`
      : key.state === 'off'
        ? `Add a keyframe of ${label} here (moving the slider adds one too)`
        : `Add a keyframe of ${label} at the playhead, so it can change over time`;

/** A slider on one line, as Resolve's: its label, the slider, the value, then its keyframe buttons. */
export const KeyedRange: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  shown: string;
  onChange: (v: number) => void;
  keyed: KeyControl;
  /** How it starts: a changed value (with no keyframes) lights and gets its own ↺. */
  def?: number;
}> = ({ label, value, min, max, step, shown, onChange, keyed, def }) => {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  // With keyframes the value moves over time: its keyframes say so, in amber, not "changed".
  const changed = keyed.state === 'none' && differs(value, def, step);
  return (
  // The one slider row of the Inspector (2026-12-19): label set right, slider, value box, ‹ ◆ ›, ↺ — as InspectorRange.
  <div className="flex items-center gap-1.5 h-[26px] min-w-0" data-changed={def !== undefined ? String(changed) : undefined}>
    <span className={`ve-small w-[84px] shrink-0 text-right text-[11px] truncate ${keyed.state !== 'none' ? 'text-amber-200/90' : changed ? 'text-white' : 'text-slate-400'}`} title={label}>
      {label}
    </span>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      // Keyed and the playhead off the clip: there is no frame to key.
      disabled={Boolean(keyed.blocked) && keyed.state !== 'none'}
      title={Boolean(keyed.blocked) && keyed.state !== 'none' ? keyed.blocked ?? undefined : undefined}
      aria-label={label}
      className={`flex-1 min-w-0 h-[14px] ${keyed.state !== 'none' ? 'accent-amber-400' : changed ? 'accent-indigo-400' : 'accent-slate-300'}`}
    />
    <span className={`w-[58px] h-[22px] shrink-0 px-1.5 rounded-[2px] border border-black bg-[#0c0d0f] text-right font-mono text-[13px] leading-[20px] tabular-nums truncate ${changed ? 'text-indigo-300' : 'text-slate-100'}`}>{shown}</span>
    {/* The arrows keep their room, so the sliders line up whether a setting has keyframes or not. */}
    <button
      type="button"
      onClick={keyed.onPrev ?? undefined}
      disabled={!keyed.onPrev}
      title={`The keyframe of ${label} before`}
      aria-label={`Previous keyframe of ${label}`}
      className={`w-3.5 h-5 shrink-0 rounded text-slate-400 hover:text-slate-100 disabled:opacity-25 grid place-items-center cursor-default ${keyed.state === 'none' ? 'invisible' : ''}`}
    >
      <ChevronLeft className="w-3 h-3" />
    </button>
    <button
      type="button"
      onClick={keyed.onToggle}
      onContextMenu={(e) => {
        e.preventDefault();
        if (keyed.onEase && !keyed.blocked) setMenu({ x: e.clientX, y: e.clientY });
      }}
      disabled={Boolean(keyed.blocked)}
      aria-pressed={keyed.state === 'on'}
      title={tip(label, keyed)}
      aria-label={keyed.state === 'on' ? `Remove keyframe of ${label}` : `Add keyframe of ${label}`}
      className={`w-5 h-5 shrink-0 rounded grid place-items-center cursor-default disabled:opacity-30 ${
        keyed.state === 'none' ? 'text-slate-500 hover:text-slate-200' : 'text-amber-300 hover:text-amber-200'
      }`}
    >
      <Diamond className={`w-3 h-3 ${keyed.state === 'on' ? 'fill-current' : ''} ${keyed.state === 'on' && keyed.ease && keyed.ease !== 'linear' ? 'text-sky-300' : ''}`} />
    </button>
    <button
      type="button"
      onClick={keyed.onNext ?? undefined}
      disabled={!keyed.onNext}
      title={`The keyframe of ${label} after`}
      aria-label={`Next keyframe of ${label}`}
      className={`w-3.5 h-5 shrink-0 rounded text-slate-400 hover:text-slate-100 disabled:opacity-25 grid place-items-center cursor-default ${keyed.state === 'none' ? 'invisible' : ''}`}
    >
      <ChevronRight className="w-3 h-3" />
    </button>
    {def !== undefined && <RowReset changed={changed} label={label} onReset={() => onChange(def)} />}
    {menu && keyed.onEase && <KeyEaseMenu at={menu} current={keyed.ease ?? null} onPick={keyed.onEase} onClose={() => setMenu(null)} title={`${label}: to the next keyframe`} />}
  </div>
  );
};
