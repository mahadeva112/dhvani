import React, { createContext, forwardRef, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { onAppSpacing, type AppSpacing } from '../../services/appSpacing';
import { fitIcon, isSlanted, type IconNode } from './fitIcon';
import { barSizeOf, lineWidth, mayBeInBar, sizeFromClass } from './iconSize';

/*
 * Every icon in the app is drawn here (2026-12-23, docs/rail-icons-mocks.html, Mock A): a clean
 * line fitted to whole pixels, with a soft inside of the same colour where the shape closes.
 *
 * Lucide's icons come through this too: `import { Scissors } from 'lucide-react'` works as before,
 * scripts/vite-plugin-icons.mjs hands the import Lucide's drawing made with `createAppIcon`.
 */

export type AppIconData = {
  name: string;
  /** The grid it was drawn on. */
  size: number;
  /** Lucide's own shape list. `opacity` draws a part fainter; `solid` fills a part instead of lining it. */
  node: IconNode;
  /** Each closed part's soft inside on its own, so where two meet it is deeper. */
  layered?: boolean;
  /** Its line in pixels, for a mark drawn finer than the rest. */
  weight?: number;
};

export type AppIconProps = Omit<React.SVGProps<SVGSVGElement>, 'ref'> & { size?: number | string; absoluteStrokeWidth?: boolean };

type Scale = { spacing: AppSpacing; dpr: number };
/** The spacing as the page has it, so the drawing and index.css never differ; a page that never set one is at Normal. */
const scaleNow = (): Scale => ({
  spacing: (typeof document !== 'undefined' && (document.documentElement.dataset.spacing as AppSpacing | undefined)) || 'normal',
  dpr: (typeof window !== 'undefined' && window.devicePixelRatio) || 1,
});
/** Null outside the provider (the benches): the icon reads it as it is drawn. */
const IconScale = createContext<Scale | null>(null);

/** Draws every icon again when the app's Spacing changes, or the window moves to a screen of another sharpness. */
export const IconScaleProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [scale, setScale] = useState(scaleNow);
  useEffect(() => onAppSpacing((spacing) => setScale((s) => ({ ...s, spacing }))), []);
  useEffect(() => {
    const query = window.matchMedia(`(resolution: ${scale.dpr}dppx)`);
    const read = () => setScale((s) => (s.dpr === window.devicePixelRatio ? s : { ...s, dpr: window.devicePixelRatio }));
    query.addEventListener('change', read);
    return () => query.removeEventListener('change', read);
  }, [scale.dpr]);
  return <IconScale.Provider value={scale}>{children}</IconScale.Provider>;
};

/** Marks whose empty and full shapes mean two things (not picked, picked): an empty one stays empty. */
const NO_SOFT = new Set(['circle', 'square', 'star', 'diamond', 'bookmark', 'heart', 'square-dashed', 'circle-dashed']);

type Drawing = { line: string; faint: { d: string; opacity: number }[]; solid: string; soft: string[] };
const drawings = new WeakMap<AppIconData, Map<string, Drawing>>();

const drawingOf = (icon: AppIconData, grid: number, width: number): Drawing => {
  let kept = drawings.get(icon);
  if (!kept) {
    kept = new Map();
    drawings.set(icon, kept);
  }
  const key = `${grid}/${width}`;
  const found = kept.get(key);
  if (found) return found;
  const { lines, fills } = fitIcon(icon.node, grid, width, icon.size);
  const drawing: Drawing = { line: '', faint: [], solid: '', soft: NO_SOFT.has(icon.name) ? [] : icon.layered ? fills : fills.length ? [fills.join('')] : [] };
  icon.node.forEach(([, a], i) => {
    if (a.solid) drawing.solid += lines[i];
    else if (typeof a.opacity === 'number') drawing.faint.push({ d: lines[i], opacity: a.opacity });
    else drawing.line += lines[i];
  });
  kept.set(key, drawing);
  return drawing;
};

const numberOf = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d+(\.\d+)?(px)?$/.test(v) ? parseFloat(v) : NaN;
  return Number.isFinite(n) ? n : null;
};

/** The words, title or label that make an icon say something to a screen reader. */
const speaks = (props: Record<string, unknown>) => Object.keys(props).some((k) => k.startsWith('aria-') || k === 'role' || k === 'title');

export const createAppIcon = (icon: AppIconData) => {
  let slanted: boolean | null = null;
  const AppIcon = forwardRef<SVGSVGElement, AppIconProps>(function AppIcon(
    { size, width, height, color, strokeWidth, absoluteStrokeWidth, className, style, children, ...rest },
    ref
  ) {
    const kept = useContext(IconScale);
    const { spacing, dpr } = kept ?? scaleNow();
    const own = useRef<SVGSVGElement | null>(null);
    const hold = useCallback((el: SVGSVGElement | null) => {
      own.current = el;
      if (typeof ref === 'function') ref(el);
      else if (ref) ref.current = el;
    }, [ref]);
    const fromClass = sizeFromClass(className, spacing);
    const asked = fromClass ?? numberOf(style?.width) ?? numberOf(size) ?? numberOf(width);
    // A style sheet may size it instead, whatever its props say: known once it is in the page.
    const [styled, setStyled] = useState<number | null>(null);
    const look = fromClass === null ? 'measure' : mayBeInBar(className) ? 'bar' : null;
    useLayoutEffect(() => {
      const el = own.current;
      if (!el || !look) return;
      const px = look === 'bar' ? barSizeOf(el) : numberOf(getComputedStyle(el).width);
      setStyled(px || null);
    }, [look, className]);

    const px = (look ? styled : null) ?? asked ?? 24;
    const grid = Math.max(6, Math.round(px * dpr));
    const base = icon.weight ?? lineWidth(px, (slanted ??= isSlanted(icon.node)));
    const asLine = numberOf(strokeWidth);
    // `strokeWidth` is on Lucide's 24 px grid, where 2 is the usual line.
    const line = asLine === null ? base : absoluteStrokeWidth ? asLine : Math.max(1, Math.round(base * asLine * 2) / 4);
    const stroke = Math.round(line * dpr * 100) / 100;
    const drawing = drawingOf(icon, grid, stroke);
    // One drawn full (a Play button, a kept star) has no soft inside under it.
    const full = (rest.fill !== undefined && rest.fill !== 'none') || /(?:^|\s)fill-(?!none)/.test(className ?? '');

    return (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        width={size ?? width ?? 24}
        height={size ?? height ?? 24}
        viewBox={`0 0 ${grid} ${grid}`}
        fill="none"
        stroke={color ?? 'currentColor'}
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden={children || speaks(rest) ? undefined : true}
        {...rest}
        style={style}
        className={`lucide lucide-${icon.name}${className ? ` ${className}` : ''}`}
        ref={hold}
      >
        {!full && drawing.soft.map((d, i) => <path key={`s${i}`} className="icon-soft" d={d} fill={color ?? 'currentColor'} fillOpacity={0.2} stroke="none" />)}
        {drawing.faint.map(({ d, opacity }, i) => <path key={`f${i}`} d={d} opacity={opacity} />)}
        {drawing.line && <path d={drawing.line} />}
        {drawing.solid && <path d={drawing.solid} fill={color ?? 'currentColor'} stroke="none" />}
        {children}
      </svg>
    );
  });
  AppIcon.displayName = icon.name;
  return AppIcon;
};
