import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronLeft, ChevronRight, RotateCcw } from 'lucide-react';
import type { KeyEase } from '../services/videoEdit';

/*
 * The right edge of every Inspector row and of every section's head, as
 * Resolve's Inspector has it (user, 2026-12-22): one straight column of
 * keyframe diamonds, one of ↺. A row that can't have keyframes keeps the
 * room, so the columns never break; a head's diamond and ↺ are for all of
 * its section.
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
  /** Every keyframe off and the setting as it starts: what ↺ does once there are keyframes. */
  onClear?: () => void;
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
          {current === e && <Check className="w-3.5 h-3.5 shrink-0 text-violet-300" />}
        </button>
      ))}
      {current === 'mixed' && <div className="px-2.5 pt-1 text-[10.5px] text-slate-500">The settings here differ: a pick sets them all.</div>}
    </div>,
    document.body
  );
};

const tip = (label: string, key: KeyControl) =>
  key.blocked
    ? key.blocked
    : key.state === 'on'
      ? `Take away this keyframe of ${label}; right-click to ease it (now ${EASES.find((x) => x.e === key.ease)?.label ?? 'Linear'})`
      : key.state === 'off'
        ? `Add a keyframe of ${label} here (moving the slider adds one too)`
        : `Add a keyframe of ${label} at the playhead, so it can change over time`;

/** ‹ ◆ › then ↺. The diamond: grey, no keyframes; an amber outline, keyframes elsewhere; solid amber, one at the playhead. */
export const RowTail: React.FC<{
  label: string;
  keyed?: KeyControl | null;
  /** Something to go back from: ↺ is lit. */
  changed?: boolean;
  onReset?: () => void;
  resetTip?: string;
}> = ({ label, keyed, changed = false, onReset, resetTip }) => {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const arrow = (go: (() => void) | null, name: string, Icon: typeof ChevronLeft) => (
    <button
      type="button"
      onClick={go ?? undefined}
      disabled={!go}
      tabIndex={go ? 0 : -1}
      title={`The keyframe of ${label} ${name === 'Previous' ? 'before' : 'after'}`}
      aria-label={`${name} keyframe of ${label}`}
      className={`w-3 h-5 shrink-0 grid place-items-center text-slate-300 hover:text-white disabled:opacity-25 cursor-default ${keyed?.state === 'none' ? 'invisible' : ''}`}
    >
      <Icon className="w-3 h-3" />
    </button>
  );
  return (
    <span className="shrink-0 flex items-center gap-1" data-row-tail="">
      <span className={`w-[42px] items-center justify-center ${keyed ? 'flex' : 'hidden [[aria-label=Inspector]_&]:flex'}`}>
        {keyed && (
          <>
            {arrow(keyed.onPrev, 'Previous', ChevronLeft)}
            <button
              type="button"
              onClick={keyed.onToggle}
              onContextMenu={(e) => {
                if (!keyed.onEase || keyed.blocked) return;
                e.preventDefault();
                e.stopPropagation();
                setMenu({ x: e.clientX, y: e.clientY });
              }}
              disabled={Boolean(keyed.blocked)}
              aria-pressed={keyed.state === 'on'}
              title={tip(label, keyed)}
              aria-label={keyed.state === 'on' ? `Remove keyframe of ${label}` : `Add keyframe of ${label}`}
              className={`w-[18px] h-5 shrink-0 grid place-items-center cursor-default disabled:opacity-30 ${keyed.state === 'none' ? 'text-slate-400 hover:text-white' : 'text-amber-400 hover:text-amber-300'}`}
            >
              <svg viewBox="0 0 10 10" className="w-[9px] h-[9px]" aria-hidden="true">
                <path d="M5 .6 9.4 5 5 9.4 .6 5Z" fill={keyed.state === 'off' ? 'none' : 'currentColor'} stroke="currentColor" strokeWidth={1.2} strokeLinejoin="round" />
              </svg>
            </button>
            {arrow(keyed.onNext, 'Next', ChevronRight)}
          </>
        )}
      </span>
      {onReset ? (
        <button
          type="button"
          onClick={onReset}
          disabled={!changed}
          title={resetTip ?? `${label} back to how it starts`}
          aria-label={`Reset ${label}`}
          className="w-[18px] h-5 shrink-0 grid place-items-center text-slate-300 hover:text-white disabled:text-slate-600 disabled:opacity-100! cursor-default"
        >
          <RotateCcw className="w-3 h-3" />
        </button>
      ) : (
        <span className="w-[18px] shrink-0 hidden [[aria-label=Inspector]_&]:block" />
      )}
      {menu && keyed?.onEase && <KeyEaseMenu at={menu} current={keyed.ease ?? null} onPick={keyed.onEase} onClose={() => setMenu(null)} title={`${label}: to the next keyframe`} />}
    </span>
  );
};
