import React, { useEffect, useRef, useState } from 'react';
import { windowAt, type GradeWindow } from '../services/videoLooks';
import type { ReviewClock } from './ReviewVideoPanel';
import { useLiveFrame } from './useLiveTime';

/**
 * A look's window on the picture while its tab is open: its outline, moved by
 * dragging, or drawn: hold the button and go round what the look is for.
 */
export const WindowOverlay: React.FC<{
  window: GradeWindow;
  /** The frame's width ÷ height. */
  aspect: number;
  clock: ReviewClock;
  /** When the look starts: what it follows is timed from there. */
  from: number;
  drawing: boolean;
  onChange: (patch: Partial<GradeWindow>) => void;
  /** Drawing is done, or left. */
  onDrawn: () => void;
}> = ({ window: win, aspect, clock, from, drawing, onChange, onDrawn }) => {
  const box = useRef<HTMLDivElement>(null);
  const shape = useRef<HTMLDivElement>(null);
  const [trail, setTrail] = useState<[number, number][]>([]);
  const drag = useRef<{ dx: number; dy: number } | null>(null);
  const place = (t: number) => {
    const p = windowAt(win, t - from);
    if (!shape.current) return;
    shape.current.style.left = `${(p.x - win.w / 2) * 100}%`;
    shape.current.style.top = `${(p.y - win.h / 2) * 100}%`;
  };
  useLiveFrame(clock.currentTime, clock.isPlaying, clock.getLiveTime, place);
  useEffect(() => place(clock.getLiveTime?.() ?? clock.currentTime));
  useEffect(() => {
    if (!drawing) return setTrail([]);
    const leave = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      onDrawn();
    };
    globalThis.addEventListener('keydown', leave, true);
    return () => globalThis.removeEventListener('keydown', leave, true);
  }, [drawing]);
  const at = (e: React.PointerEvent): [number, number] => {
    const r = box.current!.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))];
  };
  const finish = () => {
    const xs = trail.map((p) => p[0]);
    const ys = trail.map((p) => p[1]);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const w = x1 - x0;
    const h = y1 - y0;
    // A dot or a line is no shape: drawing goes on.
    if (trail.length < 6 || w < 0.02 || h < 0.02) return setTrail([]);
    const step = Math.max(1, Math.ceil(trail.length / 50));
    const r3 = (v: number) => Math.round(v * 1000) / 1000;
    const path = trail.filter((_, i) => i % step === 0).map(([x, y]) => [r3((x - x0) / w), r3((y - y0) / h)] as [number, number]);
    onChange({ shape: 'draw', path, x: r3((x0 + x1) / 2), y: r3((y0 + y1) / 2), w: r3(w), h: r3(h), points: undefined });
    onDrawn();
  };
  const outline = 'stroke-white [paint-order:stroke]';
  return (
    <div className="absolute inset-0 grid place-items-center [container-type:size] pointer-events-none">
      <div
        ref={box}
        data-window-overlay
        className={`relative ${drawing ? 'pointer-events-auto cursor-crosshair touch-none' : ''}`}
        style={{ width: `min(100cqw, ${aspect * 100}cqh)`, aspectRatio: String(aspect) }}
        onPointerDown={(e) => {
          if (!drawing || e.button !== 0) return;
          e.preventDefault();
          e.stopPropagation();
          e.currentTarget.setPointerCapture(e.pointerId);
          setTrail([at(e)]);
        }}
        onPointerMove={(e) => {
          if (!drawing || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
          const p = at(e);
          setTrail((was) => (was.length && Math.hypot(p[0] - was[was.length - 1][0], p[1] - was[was.length - 1][1]) < 0.006 ? was : [...was, p]));
        }}
        onPointerUp={() => drawing && trail.length > 0 && finish()}
      >
        {!drawing && (
          <div
            ref={shape}
            role="button"
            aria-label="Move the window"
            title="Drag to move the window"
            className="absolute pointer-events-auto cursor-move touch-none"
            style={{ width: `${win.w * 100}%`, height: `${win.h * 100}%` }}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.preventDefault();
              e.stopPropagation();
              e.currentTarget.setPointerCapture(e.pointerId);
              const p = at(e);
              const here = windowAt(win, (clock.getLiveTime?.() ?? clock.currentTime) - from);
              drag.current = { dx: here.x - p[0], dy: here.y - p[1] };
            }}
            onPointerMove={(e) => {
              if (!drag.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
              const p = at(e);
              const r3 = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000;
              onChange({ x: r3(p[0] + drag.current.dx), y: r3(p[1] + drag.current.dy), points: undefined });
            }}
            onPointerUp={() => {
              drag.current = null;
            }}
          >
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" className="absolute inset-0 w-full h-full overflow-visible" fill="transparent">
              {win.shape === 'oval' ? (
                <ellipse cx="50" cy="50" rx="50" ry="50" className={outline} strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
              ) : win.shape === 'draw' && win.path ? (
                <polygon points={win.path.map(([x, y]) => `${x * 100},${y * 100}`).join(' ')} className={outline} strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
              ) : (
                <rect x="0" y="0" width="100" height="100" className={outline} strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
              )}
            </svg>
          </div>
        )}
        {trail.length > 1 && (
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" className="absolute inset-0 w-full h-full pointer-events-none">
            <polyline points={trail.map(([x, y]) => `${x * 100},${y * 100}`).join(' ')} fill="rgba(255,255,255,0.08)" stroke="#fff" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
          </svg>
        )}
      </div>
    </div>
  );
};
