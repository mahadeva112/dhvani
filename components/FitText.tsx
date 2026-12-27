import React, { useLayoutEffect, useRef } from 'react';

/** The smallest a fitted line's text gets, in pixels: a line that needs smaller isn't written, and is read by zooming in. */
const MIN_FONT_PX = 7;
/** Font sizes are tried in steps of this many pixels. */
const FONT_STEP_PX = 0.5;
/** A bar narrower than this (px) shows no text at all, as in DaVinci: at that zoom a line is read by zooming in. */
export const FIT_TEXT_MIN_WIDTH_PX = 16;

/**
 * Every FitText on the page is fitted together, in a few rounds: each round
 * sets the size of every text still being fitted, then reads them all, so
 * the page is laid out once a round instead of once a step per bar (a
 * zoomed-out lane of 1500 lines froze the page for 115 s that way). Each
 * text's size is found by halving the sizes it can have.
 */
type Fit = {
  outer: HTMLDivElement;
  inner: HTMLDivElement;
  maxPx: number;
  minPx: number;
  /** The box's width when last fitted; -1 to fit again whatever it is. */
  width: number;
};

const fits = new Map<Element, Fit>();
const pending = new Set<Fit>();
let scheduled = false;
let observer: ResizeObserver | null = null;

const sizeAt = (fit: Fit, step: number) => fit.minPx + step * FONT_STEP_PX;
const overflows = ({ outer, inner }: Fit) => inner.offsetHeight > outer.clientHeight + 1 || inner.scrollWidth > inner.clientWidth + 1;

const flush = () => {
  scheduled = false;
  const batch = [...pending].filter((f) => f.outer.isConnected);
  pending.clear();
  // Read every width first, then write: one layout for all of them.
  const widths = batch.map((f) => f.outer.clientWidth);
  const todo: { fit: Fit; lo: number; hi: number }[] = [];
  batch.forEach((fit, n) => {
    const width = widths[n];
    if (width === fit.width) return;
    fit.width = width;
    if (width < FIT_TEXT_MIN_WIDTH_PX) {
      fit.inner.style.display = 'none';
      return;
    }
    fit.inner.style.display = '';
    const top = Math.max(0, Math.round((fit.maxPx - fit.minPx) / FONT_STEP_PX));
    fit.inner.style.fontSize = `${sizeAt(fit, top)}px`;
    todo.push({ fit, lo: 0, hi: top });
  });
  // The full size first: most lines fit at it, and are done in this round.
  let open = todo.filter((t) => {
    if (!overflows(t.fit)) {
      t.lo = t.hi;
      return false;
    }
    t.hi -= 1;
    return t.hi > t.lo;
  });
  // The largest size that fits, by halving; one that never fits ends at the smallest, and isn't written.
  while (open.length > 0) {
    const mids = open.map((t) => Math.ceil((t.lo + t.hi) / 2));
    open.forEach((t, n) => (t.fit.inner.style.fontSize = `${sizeAt(t.fit, mids[n])}px`));
    const over = open.map((t) => overflows(t.fit));
    open.forEach((t, n) => {
      if (over[n]) t.hi = mids[n] - 1;
      else t.lo = mids[n];
    });
    open = open.filter((t) => t.hi > t.lo);
  }
  for (const t of todo) t.fit.inner.style.fontSize = `${sizeAt(t.fit, t.lo)}px`;
  const smallest = todo.filter((t) => t.lo === 0);
  const tooLong = smallest.map((t) => overflows(t.fit));
  smallest.forEach((t, n) => {
    if (tooLong[n]) t.fit.inner.style.display = 'none';
  });
};

const schedule = (fit: Fit) => {
  pending.add(fit);
  if (scheduled) return;
  scheduled = true;
  queueMicrotask(flush);
};

const resizeObserver = () =>
  (observer ??= new ResizeObserver((entries) => {
    for (const entry of entries) {
      const fit = fits.get(entry.target);
      if (fit) schedule(fit);
    }
  }));

// The app's font may come in after the first texts were fitted in another one: they are fitted again in it.
if (typeof document !== 'undefined')
  document.fonts?.addEventListener('loadingdone', () => {
    for (const fit of fits.values()) {
      fit.width = -1;
      schedule(fit);
    }
  });

/**
 * Text that fits the box it is drawn in, which keeps its size: it breaks
 * between words first, and only when it still doesn't fit (or one word is
 * wider than the box) does the text get smaller, down to `minPx`. A word is
 * never broken. Text that still doesn't fit, or in a box narrower than
 * FIT_TEXT_MIN_WIDTH_PX, isn't drawn. Used for a line's words on Review's lanes.
 */
export const FitText: React.FC<{
  maxPx?: number;
  minPx?: number;
  lineHeight?: number;
  className?: string;
  /** The box, inside the element it fills. */
  style?: React.CSSProperties;
  children: React.ReactNode;
  fitKey: string;
}> = ({ maxPx = 12, minPx = MIN_FONT_PX, lineHeight = 1.15, className = 'inset-0 justify-center px-1.5 py-0.5', style, children, fitKey }) => {
  const box = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const outer = box.current;
    const inner = body.current;
    if (!outer || !inner) return;
    const fit: Fit = { outer, inner, maxPx, minPx, width: -1 };
    fits.set(outer, fit);
    schedule(fit);
    // The bar widens and narrows with the zoom.
    const ro = resizeObserver();
    ro.observe(outer);
    return () => {
      ro.unobserve(outer);
      fits.delete(outer);
      pending.delete(fit);
    };
  }, [fitKey, maxPx, minPx]);
  return (
    <div
      ref={box}
      className={`absolute flex flex-col overflow-hidden pointer-events-none ${className}`}
      // Its text's size changes lay out this box only, never the page around it.
      style={{ ...style, contain: 'strict' }}
    >
      <div ref={body} className="break-normal" style={{ overflowWrap: 'normal', lineHeight }}>
        {children}
      </div>
    </div>
  );
};
