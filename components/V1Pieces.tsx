import React, { useEffect, useRef, useState } from 'react';
import type { LaneClock } from './SyncEditTimeline';
import { dropPiece, type Drop, type V1Piece } from '../services/v1Runs';
import { formatTimecode } from './TimelineControls';
import { timecodeFps } from '../services/timecode';

/** A press moved less than this is a click. */
const DRAG_PX = 4;
/** How near an edge comes, in pixels, before it lands on another edge or the playhead. */
const SNAP_PX = 8;

export interface V1Gap {
  start: number;
  end: number;
}
const NONE: V1Gap[] = [];

/**
 * V1's pieces under the hand, as DaVinci Resolve's Edit page has them: a
 * click picks a piece or an empty stretch, a drag moves a piece into an empty
 * stretch or in between two others (a yellow line says where), Esc puts it
 * back. It keeps the drag to itself, so the window is not drawn again while
 * it lasts; `onMove` is told once, at the end.
 */
export const V1Pieces: React.FC<{
  clock: LaneClock;
  pieces: V1Piece[];
  /** Where clips of other files stand on V1: a dragged piece goes round them too. */
  others?: V1Gap[];
  gaps: V1Gap[];
  picked: V1Gap | null;
  pickedGap: V1Gap | null;
  /** Times a dragged piece's edges land on, besides the pieces' own; empty with Snap off. */
  marks: () => number[] | null;
  onPick: (piece: V1Piece) => void;
  onPickGap: (gap: V1Gap) => void;
  onMove: (piece: V1Piece, drop: Drop) => void;
  onMenu: (e: React.MouseEvent, at: { piece?: V1Piece; gap?: V1Gap }) => void;
  /** Every piece is picked along with the rest: a drag moves the whole timeline (its lead-in). */
  onDragAll?: (clientX: number) => boolean;
}> = ({ clock, pieces, others = NONE, gaps, picked, pickedGap, marks, onPick, onPickGap, onMove, onMenu, onDragAll }) => {
  const { pct, onScreen, timeAt } = clock;
  const [drag, setDrag] = useState<{ piece: V1Piece; x: number; drop: Drop } | null>(null);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  const live = useRef({ timeAt, pieces, others, marks, onMove });
  live.current = { timeAt, pieces, others, marks, onMove };
  const same = (a: V1Gap | null, b: V1Gap) => Boolean(a) && Math.abs(a!.start - b.start) < 1e-3 && Math.abs(a!.end - b.end) < 1e-3;

  const press = (piece: V1Piece) => (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if (onDragAll?.(e.clientX)) return;
    e.stopPropagation();
    onPick(piece);
    const x0 = e.clientX;
    const t0 = timeAt(e.clientX);
    const laneWidth = e.currentTarget.parentElement?.getBoundingClientRect().width || 1;
    const perPx = clock.windowSeconds / laneWidth;
    let now: { piece: V1Piece; x: number; drop: Drop } | null = null;
    const move = (ev: PointerEvent) => {
      if (!now && Math.abs(ev.clientX - x0) < DRAG_PX) return;
      const len = piece.end - piece.start;
      let x = piece.start + live.current.timeAt(ev.clientX) - t0;
      // Either edge lands on a piece's edge, the playhead, a clip's edge or a marker near it.
      const own = live.current.marks();
      if (own && !ev.altKey) {
        const edges = [0, ...own, ...live.current.pieces.filter((p) => p !== piece).flatMap((p) => [p.start, p.end])];
        let best = SNAP_PX * perPx;
        let by = 0;
        for (const edge of edges)
          for (const at of [x, x + len]) {
            const off = edge - at;
            if (Math.abs(off) < best) {
              best = Math.abs(off);
              by = off;
            }
          }
        x += by;
        if (by === 0) x = Math.round(x * timecodeFps()) / timecodeFps();
      } else x = Math.round(x * timecodeFps()) / timecodeFps();
      now = { piece, x: Math.max(0, x), drop: dropPiece([...live.current.pieces, ...live.current.others], piece.start, piece.end, x) };
      setDrag(now);
    };
    const end = (keep: boolean) => {
      stop.current = null;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', key, true);
      setDrag(null);
      if (keep && now?.drop.map) live.current.onMove(piece, now.drop);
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

  const box = (span: V1Gap) => ({ left: `${pct(span.start)}%`, width: `${pct(span.end) - pct(span.start)}%` });
  return (
    <>
      {gaps.map((gap) =>
        onScreen(gap.start, gap.end) ? (
          <div
            key={`gap${gap.start}`}
            role="button"
            aria-label={`Empty stretch of V1, ${(gap.end - gap.start).toFixed(1)} s`}
            aria-pressed={same(pickedGap, gap)}
            title={`V1 is empty here: black in the MP4 where no clip is over it · click it and press Delete to close it`}
            className={`absolute top-0.5 bottom-0.5 z-[5] rounded-[2px] flex items-center justify-center overflow-hidden text-[11px] cursor-default ${
              same(pickedGap, gap) ? 'bg-white/[0.09] text-amber-200 ring-1 ring-inset ring-amber-300' : 'text-slate-500 hover:bg-white/[0.04]'
            }`}
            style={box(gap)}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.stopPropagation();
              onPickGap(gap);
            }}
            onContextMenu={(e) => {
              onPickGap(gap);
              onMenu(e, { gap });
            }}
          >
            <span className="px-1 truncate tabular-nums">{(gap.end - gap.start).toFixed(1)} s</span>
          </div>
        ) : null
      )}
      {pieces.map((piece) =>
        onScreen(piece.start, piece.end) ? (
          <div
            key={`piece${piece.start}`}
            role="button"
            aria-label={`Piece of V1 from ${formatTimecode(piece.start)} to ${formatTimecode(piece.end)}`}
            aria-pressed={same(picked, piece)}
            title={'Drag it to an empty stretch, or between two pieces (Alt: no snap)\nDelete takes it off and leaves the gap · Shift + Delete closes the gap · right-click for more'}
            className={`absolute top-0 bottom-0 z-[5] touch-none cursor-default ${drag?.piece === piece ? 'opacity-0' : ''}`}
            style={box(piece)}
            onPointerDown={press(piece)}
            onContextMenu={(e) => {
              onPick(piece);
              onMenu(e, { piece });
            }}
          />
        ) : null
      )}
      {drag && (
        <>
          {/* Where it was, dimmed; where the pointer has it; and where it goes in. */}
          <span className="absolute top-0 bottom-0 z-[8] pointer-events-none bg-slate-950/70" style={box(drag.piece)} />
          <span
            className="absolute top-0 bottom-0 z-[9] pointer-events-none rounded-[3px] bg-[#2f62b3]/70 ring-2 ring-inset ring-amber-300 overflow-hidden"
            style={box({ start: drag.x, end: drag.x + drag.piece.end - drag.piece.start })}
          >
            <span className="absolute left-1 top-0.5 rounded bg-slate-950/80 px-1 text-[11px] font-mono tabular-nums text-amber-100 whitespace-nowrap">{formatTimecode(drag.drop.start)}</span>
          </span>
          {drag.drop.cut !== null && <span className="absolute top-0 bottom-0 z-[10] w-[3px] -ml-px pointer-events-none bg-amber-300" style={{ left: `${pct(drag.drop.cut)}%` }} />}
        </>
      )}
    </>
  );
};
