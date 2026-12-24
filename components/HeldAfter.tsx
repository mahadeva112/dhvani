import React, { useEffect, useRef, useState } from 'react';
import type { LaneClock } from './SyncEditTimeline';
import { formatTimecode } from './TimelineControls';
import { timecodeFps } from '../services/timecode';
import { nearestMark, type SnapMark } from '../services/clipEdit';

const DRAG_PX = 4;
const SNAP_PX = 8;

/** Everything after a time, held together (Y): what the timeline needs to draw and drag it. */
export interface HeldRest {
  from: number;
  /** How far back it can go (0 or less). */
  lo: number;
  count: number;
  marks: () => SnapMark[] | null;
  onMove: (by: number) => void;
  onClear: () => void;
}

/**
 * The rest of the timeline as one block over every track: dragged, it opens a
 * gap or closes one; , and . take it a frame (Shift: ten); a click or Esc lets go.
 */
export const HeldAfter: React.FC<{ clock: LaneClock; held: HeldRest }> = ({ clock, held }) => {
  const { pct } = clock;
  const [drag, setDrag] = useState<{ by: number; on: string | null; stuck: boolean } | null>(null);
  const live = useRef({ held, timeAt: clock.timeAt });
  live.current = { held, timeAt: clock.timeAt };
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (stop.current || e.ctrlKey || e.metaKey || e.altKey || (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable))) return;
      const way = e.key === ',' || e.key === '<' ? -1 : e.key === '.' || e.key === '>' ? 1 : 0;
      if (e.key !== 'Escape' && !way) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (way) live.current.held.onMove((way * (e.shiftKey ? 10 : 1)) / timecodeFps());
      else live.current.held.onClear();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
  const press = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const pointer = e.pointerId;
    const x0 = e.clientX;
    const t0 = clock.timeAt(x0);
    const { from, lo } = held;
    const width = e.currentTarget.parentElement?.getBoundingClientRect().width || 1;
    const within = (SNAP_PX * clock.windowSeconds) / width;
    const rate = timecodeFps();
    let by = 0;
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointer || (!moved && Math.abs(ev.clientX - x0) < DRAG_PX)) return;
      moved = true;
      let d = Math.round((live.current.timeAt(ev.clientX) - t0) * rate) / rate;
      // Its start lands on the playhead and on what stays; what moves along is nothing to land on.
      const marks = ev.altKey ? null : live.current.held.marks()?.filter((m) => Math.abs(m.t - from) > 1e-3 && (m.name === 'playhead' || m.t < from));
      const near = marks && nearestMark([from + d], marks, within);
      if (near) d += near.by;
      by = Math.max(lo, d);
      setDrag({ by, on: near && by === d ? near.mark.name : null, stuck: d < lo - 0.5 / rate });
    };
    const end = (keep: boolean) => {
      stop.current = null;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', key, true);
      setDrag(null);
      if (!keep) return;
      if (!moved) live.current.held.onClear();
      else if (Math.abs(by) > 1e-3) live.current.held.onMove(by);
    };
    const up = (ev: PointerEvent) => ev.pointerId === pointer && end(true);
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
  const by = drag?.by ?? 0;
  const at = held.from + by;
  return (
    <>
      {drag && by !== 0 && (
        <span className={`absolute inset-y-0 pointer-events-none ${by > 0 ? 'bg-slate-950/70' : 'bg-amber-300/10'}`} style={{ left: `${pct(Math.min(held.from, at))}%`, width: `${pct(Math.max(held.from, at)) - pct(Math.min(held.from, at))}%` }} />
      )}
      <div
        data-held-after=""
        role="button"
        aria-label={`Everything from ${formatTimecode(held.from)} on, held together`}
        title={'Drag to move everything after here, on every track: right opens a gap, left closes one (Alt: no snap)\n, and . move it a frame (Shift: ten) · a click or Esc lets go'}
        className="absolute inset-y-0 right-0 pointer-events-auto touch-none cursor-ew-resize bg-amber-300/10 border-l-2 border-amber-300 ring-1 ring-inset ring-amber-300/40"
        style={{ left: `max(0%, ${pct(at)}%)` }}
        onPointerDown={press}
      >
        <span data-held-by="" className={`sticky left-1 inline-block m-1 rounded bg-slate-950/95 px-1.5 text-[11px] leading-[17px] tabular-nums whitespace-nowrap ${drag?.stuck ? 'text-rose-200' : 'text-amber-100'}`}>
          {drag ? `${by >= 0 ? '+' : '−'}${Math.abs(by).toFixed(2)} s · ${formatTimecode(at)}${drag.stuck ? ' · no more room before it' : drag.on ? ` · ${drag.on}` : ''}` : `Everything after ${formatTimecode(held.from)} · ${held.count} held · drag to move`}
        </span>
      </div>
    </>
  );
};
