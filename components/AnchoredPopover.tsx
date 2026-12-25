import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMenuMotion } from './useMenuMotion';

interface AnchoredPopoverProps {
  /**
   * The button it opens from; it sits under it, or over it when there is no
   * room below. Null closes it: kept rendered, it fades out first.
   */
  anchor: HTMLElement | null;
  onClose: () => void;
  /** Wanted width and height in pixels; both shrink to fit the window. */
  width: number;
  height: number;
  fitContent?: boolean;
  /** Lets a menu opened inside it run past its edges instead of being cut. */
  spill?: boolean;
  /** For screen readers. */
  label: string;
  children: React.ReactNode;
}

/**
 * A panel opened from a button: under it (over it when the window is short),
 * lined up with the button's nearer edge, growing out of that corner. A click
 * outside or Esc closes it.
 */
export const AnchoredPopover: React.FC<AnchoredPopoverProps> = ({ anchor, onClose, width, height, fitContent, spill = false, label, children }) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top?: number; bottom?: number; width: number; height: number; origin: string } | null>(null);
  const { shown, motion, onAnimationEnd } = useMenuMotion(anchor !== null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useLayoutEffect(() => {
    if (!anchor) return;
    const measure = () => {
      const r = anchor.getBoundingClientRect();
      const w = Math.min(width, window.innerWidth - 16);
      // The button's nearer side: a button on the right half opens leftwards.
      const onRight = r.left + r.width / 2 > window.innerWidth / 2;
      const wantLeft = onRight ? r.right - w : r.left;
      const left = Math.max(8, Math.min(wantLeft, window.innerWidth - w - 8));
      const below = window.innerHeight - r.bottom - 14;
      const above = r.top - 14;
      const up = below < Math.min(height, 360) && above > below;
      const h = Math.max(220, Math.min(height, up ? above : below));
      const origin = `${up ? 'bottom' : 'top'} ${onRight ? 'right' : 'left'}`;
      setPlace(up ? { left, bottom: window.innerHeight - r.top + 6, width: w, height: h, origin } : { left, top: r.bottom + 6, width: w, height: h, origin });
    };
    measure();
    window.addEventListener('resize', measure);
    const onScroll = (e: Event) => {
      if (panelRef.current && e.target instanceof Node && panelRef.current.contains(e.target)) return;
      measure();
    };
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [anchor, width, height]);

  // A click anywhere else closes it; clicks inside stay inside, so a window behind doesn't take them.
  useEffect(() => {
    if (!anchor) return;
    const panel = panelRef.current;
    const keep = (e: Event) => e.stopPropagation();
    panel?.addEventListener('mousedown', keep);
    panel?.addEventListener('pointerdown', keep);
    const away = (e: MouseEvent) => {
      if (anchor.contains(e.target as Node)) return;
      closeRef.current();
    };
    document.addEventListener('mousedown', away);
    // Esc closes it wherever the keys are (a list opened inside it keeps its own Esc).
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      closeRef.current();
      anchor.focus();
    };
    document.addEventListener('keydown', onKey);
    // Typing goes to its first box, such as a search.
    if (panel && !panel.contains(document.activeElement)) panel.querySelector<HTMLElement>('input')?.focus();
    return () => {
      panel?.removeEventListener('mousedown', keep);
      panel?.removeEventListener('pointerdown', keep);
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', onKey);
    };
  }, [anchor, place === null]);

  if (!shown || !place) return null;
  return createPortal(
    <div
      ref={panelRef}
      role="dialog"
      aria-label={label}
      onAnimationEnd={onAnimationEnd}
      style={{ position: 'fixed', left: place.left, top: place.top, bottom: place.bottom, width: place.width, height: fitContent ? undefined : place.height, maxHeight: fitContent ? place.height : undefined, transformOrigin: place.origin }}
      className={`z-[900] flex flex-col bg-[#16171a] rounded-2xl border border-slate-700/80 shadow-[0_24px_60px_-12px_rgba(0,0,0,0.95)] ${spill ? '' : 'overflow-hidden'} ${motion}`}
    >
      {children}
    </div>,
    document.body,
  );
};
