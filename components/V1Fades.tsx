import React, { useEffect, useRef, useState } from 'react';
import type { LaneClock } from './SyncEditTimeline';
import { formatTimecode } from './TimelineControls';
import { timecodeFps } from '../services/timecode';
import { nearestMark, type SnapMark } from '../services/clipEdit';
import { fadesOf, type V1Fade } from '../services/v1Fades';
import type { V1Piece } from '../services/v1Runs';

/*
 * V1's fades on its lane, as the clips on V2 have them and Resolve's clips do:
 * a white handle in each top corner of a piece, dragged inwards to fade in or
 * out. A double-click on one takes the fade off.
 */

const SNAP_PX = 8;

/** The dark corner a fade leaves of the picture, with its line. */
export const FadeRamp: React.FC<{ side: V1Fade['side']; style: React.CSSProperties }> = ({ side, style }) => (
  <svg className="absolute inset-y-0 h-full pointer-events-none" style={style} viewBox="0 0 10 10" preserveAspectRatio="none" aria-hidden="true">
    <polygon points={side === 'in' ? '0,10 10,0 0,0' : '0,0 10,0 10,10'} fill="rgba(0,0,0,.6)" />
    <line x1="0" y1={side === 'in' ? 10 : 0} x2="10" y2={side === 'in' ? 0 : 10} stroke="#fff" strokeWidth="1.2" vectorEffect="non-scaling-stroke" />
  </svg>
);

/** What a fade being dragged says of itself, under its handle. */
export const FadeNote: React.FC<{ side: V1Fade['side']; seconds: number }> = ({ side, seconds }) => (
  <span className={`absolute top-[13px] ${side === 'in' ? 'left-0' : 'right-0'} rounded bg-slate-950/90 px-1.5 text-[11px] leading-[17px] font-mono tabular-nums text-slate-50 whitespace-nowrap pointer-events-none`}>
    {seconds > 0 ? `Fade ${side} ${seconds.toFixed(2)} s` : 'No fade'}
  </span>
);

export const V1Fades: React.FC<{
  clock: LaneClock;
  pieces: V1Piece[];
  fades: V1Fade[] | undefined;
  /** In and Out, where they cut into a piece: its fades are there. */
  trim: { start: number; end: number } | null;
  picked: { start: number; end: number } | null;
  /** What a fade's end lands on; null with Snap off. */
  marks: () => SnapMark[] | null;
  onPick: (piece: V1Piece) => void;
  onSet: (piece: V1Piece, side: V1Fade['side'], seconds: number) => void;
}> = ({ clock, pieces, fades, trim, picked, marks, onPick, onSet }) => {
  const { pct, onScreen, timeAt } = clock;
  const [drag, setDrag] = useState<{ at: number; side: V1Fade['side']; seconds: number } | null>(null);
  const live = useRef({ timeAt, marks, onSet });
  live.current = { timeAt, marks, onSet };
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);

  const press = (piece: V1Piece, side: V1Fade['side'], from: number, to: number, was: number) => (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    onPick(piece);
    const t0 = timeAt(e.clientX);
    const x0 = e.clientX;
    const lane = e.currentTarget.closest('[data-v1-fades]')?.getBoundingClientRect().width || 1;
    const within = (SNAP_PX * clock.windowSeconds) / lane;
    const rate = timecodeFps();
    let seconds = was;
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientX - x0) < 3) return;
      moved = true;
      const by = live.current.timeAt(ev.clientX) - t0;
      let at = side === 'in' ? from + was + by : to - was + by;
      const near = ev.altKey ? null : nearestMark([at], live.current.marks() ?? [], within);
      if (near) at += near.by;
      const raw = Math.min(to - from, Math.max(0, side === 'in' ? at - from : to - at));
      const whole = near ? raw : Math.round(raw * rate) / rate;
      seconds = whole < 1.5 / rate ? 0 : whole;
      setDrag({ at: piece.start, side, seconds });
    };
    const end = (keep: boolean) => {
      stop.current = null;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', key, true);
      setDrag(null);
      if (keep && moved && Math.abs(seconds - was) > 1e-3) live.current.onSet(piece, side, seconds);
    };
    const up = () => end(true);
    const cancel = () => end(false);
    const key = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      end(false);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', key, true);
    stop.current = cancel;
  };

  return (
    <div data-v1-fades="" className="absolute inset-0 pointer-events-none">
      {pieces.map((piece) => {
        if (piece.removed || !onScreen(piece.start, piece.end)) return null;
        const from = trim && trim.start > piece.start && trim.start < piece.end ? trim.start : piece.start;
        const to = trim && trim.end < piece.end && trim.end > piece.start ? trim.end : piece.end;
        const set = fadesOf(fades, piece);
        const on = Boolean(picked) && Math.abs(picked!.start - piece.start) < 1e-3;
        // Two handles need the room: on a sliver of a piece there is none.
        const wide = ((to - from) / clock.windowSeconds) * 100;
        return (['in', 'out'] as const).map((side) => {
          const dragged = drag && drag.side === side && Math.abs(drag.at - piece.start) < 1e-3;
          const seconds = Math.min(to - from, dragged ? drag.seconds : set[side]);
          if (wide < 1.6 && !seconds) return null;
          const edge = side === 'in' ? from + seconds : to - seconds;
          return (
            <React.Fragment key={`${side}${piece.start}`}>
              {seconds > 0 && <FadeRamp side={side} style={{ left: `${pct(side === 'in' ? from : edge)}%`, width: `${pct(to) - pct(to - seconds)}%`, zIndex: 7 }} />}
              <span
                role="slider"
                tabIndex={-1}
                aria-label={`Fade ${side} of the V1 piece at ${formatTimecode(piece.start)}`}
                aria-valuenow={seconds}
                aria-valuemin={0}
                aria-valuemax={to - from}
                aria-valuetext={seconds > 0 ? `${seconds.toFixed(2)} seconds` : 'none'}
                data-on={on || seconds > 0 || undefined}
                title={`${seconds > 0 ? `Fades ${side} for ${seconds.toFixed(2)} s · drag to change it, double-click for no fade` : `Drag inwards to fade ${side} ${side === 'in' ? 'from' : 'to'} black`} · Alt: no snap`}
                className={`fade-handle absolute top-px z-[13] pointer-events-auto touch-none cursor-ew-resize ${side === 'out' ? '-translate-x-full' : ''}`}
                style={{ left: `${pct(edge)}%` }}
                onPointerDown={press(piece, side, from, to, set[side])}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  if (set[side]) onSet(piece, side, 0);
                }}
              >
                {dragged && <FadeNote side={side} seconds={seconds} />}
              </span>
            </React.Fragment>
          );
        });
      })}
    </div>
  );
};
