import React, { useEffect, useRef, useState } from 'react';
import type { LaneClock } from './SyncEditTimeline';
import { formatTimecode } from './TimelineControls';
import { timecodeFps } from '../services/timecode';
import { nearestMark, type SnapMark } from '../services/clipEdit';
import { editSound, soundLimits, soundSpans, type SoundEdit, type V1Piece, type V1Runs } from '../services/v1Runs';

/*
 * V1's own sound under the hand, on the Original lane: its ends and cuts drag
 * apart from the picture's, as an Alt + drag on the sound does in DaVinci
 * Resolve (J and L cuts). The picture, the dub and the captions stay.
 */

const DRAG_PX = 3;
const SNAP_PX = 8;
const signed = (s: number) => `${s >= 0 ? '+' : '−'}${Math.abs(s).toFixed(2)} s`;

export const V1SoundEdges: React.FC<{
  clock: LaneClock;
  pieces: V1Piece[];
  /** The video's own length. */
  source: number;
  marks: () => SnapMark[] | null;
  onEdit: (runs: V1Runs, by: number, edit: SoundEdit) => void;
  /** The sound back on its picture at this piece. */
  onReset: (piece: number) => void;
}> = ({ clock, pieces, source, marks, onEdit, onReset }) => {
  const { pct, onScreen } = clock;
  const [drag, setDrag] = useState<{ edit: SoundEdit; at: number; by: number; on: string | null; stuck: boolean } | null>(null);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  const live = useRef({ timeAt: clock.timeAt, marks, onEdit });
  live.current = { timeAt: clock.timeAt, marks, onEdit };
  const spans = soundSpans(pieces);

  const press = (kind: SoundEdit['kind'], piece: number) => (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const edit: SoundEdit = { kind, piece };
    const pointer = e.pointerId;
    const x0 = e.clientX;
    const t0 = clock.timeAt(e.clientX);
    const at = kind === 'start' ? spans[piece].start : spans[piece].end;
    const width = e.currentTarget.closest('[data-v1-sounds]')?.getBoundingClientRect().width || 1;
    const within = (SNAP_PX * clock.windowSeconds) / width;
    const [lo, hi] = soundLimits(pieces, source, edit);
    const rate = timecodeFps();
    let by = 0;
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointer || (!moved && Math.abs(ev.clientX - x0) < DRAG_PX)) return;
      moved = true;
      let d = Math.round((at + live.current.timeAt(ev.clientX) - t0) * rate) / rate - at;
      const near = ev.altKey ? null : nearestMark([at + d], (live.current.marks() ?? []).filter((m) => Math.abs(m.t - at) > 1e-3), within);
      if (near) d += near.by;
      by = Math.max(lo, Math.min(hi, d));
      const stuck = Math.abs(d - by) > 0.5 / rate;
      setDrag({ edit, at, by, on: near && !stuck ? near.mark.name : null, stuck });
    };
    const end = (keep: boolean) => {
      stop.current = null;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', key, true);
      setDrag(null);
      const result = keep && moved ? editSound(pieces, source, edit, by) : null;
      if (result) live.current.onEdit(result.runs, result.by, edit);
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

  const box = (a: number, b: number) => ({ left: `${pct(Math.min(a, b))}%`, width: `${Math.abs(pct(b) - pct(a))}%` });
  const handle = 'absolute top-0 bottom-0 z-[8] touch-none pointer-events-auto group/sound';
  const bar = 'absolute top-0 bottom-0 w-[3px] pointer-events-none group-hover/sound:bg-amber-300';
  const tip = "V1's sound alone: drag to start or end it before or after the picture. The picture stays.\nAlt: no snap · double-click: back with the picture";
  const to = drag ? drag.at + drag.by : 0;
  return (
    <div data-v1-sounds="" className="absolute inset-0 z-[6] pointer-events-none">
      {pieces.map((piece, n) => {
        const { start, end } = spans[n];
        if (piece.removed || !onScreen(Math.min(piece.start, start) - 0.5, Math.max(piece.end, end) + 0.5)) return null;
        const meets = n + 1 < pieces.length && Math.abs(spans[n + 1].start - end) < 1e-3;
        const metBy = n > 0 && Math.abs(spans[n - 1].end - start) < 1e-3;
        const quarter = `calc(${(pct(end) - pct(start)) / 4}%)`;
        const reset = (e: React.MouseEvent) => {
          e.stopPropagation();
          onReset(n);
        };
        /** Where the sound's end is not the picture's: the picture's edge as a dashed line, and how far the sound is from it. */
        const apart = (soundAt: number, pictureAt: number, side: 'starts' | 'ends') =>
          Math.abs(soundAt - pictureAt) > 1e-3 && !drag ? (
            <React.Fragment key={side}>
              <span className="absolute top-0 bottom-0 border-l border-dashed border-white/60" style={{ left: `${pct(pictureAt)}%` }} />
              <span data-v1-sound-apart="" className="absolute top-0.5 rounded bg-slate-950/90 px-1 text-[11px] leading-[15px] font-mono tabular-nums text-amber-100 whitespace-nowrap translate-x-1" style={{ left: `${pct(Math.max(soundAt, pictureAt))}%` }}>
                {side} {signed(soundAt - pictureAt)}
              </span>
              <span className="absolute top-0 bottom-0 w-[2px] -ml-px bg-white/85" style={{ left: `${pct(soundAt)}%` }} />
            </React.Fragment>
          ) : null;
        return (
          <React.Fragment key={`sound${piece.start}`}>
            {!metBy && apart(start, piece.start, 'starts')}
            {apart(end, piece.end, 'ends')}
            <span role="slider" aria-label={`Start of V1's sound at ${formatTimecode(start)}`} aria-valuenow={start} title={tip} className={`${handle} cursor-w-resize`} style={{ left: `calc(${pct(start)}% + ${metBy ? 4 : 0}px)`, width: `min(9px, ${quarter})` }} onPointerDown={press('start', n)} onDoubleClick={reset}>
              <span className={`${bar} left-0`} />
            </span>
            <span role="slider" aria-label={`End of V1's sound at ${formatTimecode(end)}`} aria-valuenow={end} title={tip} className={`${handle} cursor-e-resize -translate-x-full`} style={{ left: `calc(${pct(end)}% - ${meets ? 4 : 0}px)`, width: `min(9px, ${quarter})` }} onPointerDown={press('end', n)} onDoubleClick={reset}>
              <span className={`${bar} right-0`} />
            </span>
            {meets && !pieces[n + 1].removed && (
              <span role="slider" aria-label={`Cut in V1's sound at ${formatTimecode(end)}`} aria-valuenow={end} title={"The cut in V1's sound: drag it before the picture's cut (the next voice comes in early) or after it (this one runs on).\nThe picture stays · Alt: no snap · double-click: back on the picture's cut"} className={`${handle} z-[9] w-2 -ml-1 cursor-col-resize`} style={{ left: `${pct(end)}%` }} onPointerDown={press('roll', n)} onDoubleClick={reset}>
                <span className="absolute inset-y-0 left-[3px] w-[2px] pointer-events-none group-hover/sound:bg-amber-300" />
              </span>
            )}
          </React.Fragment>
        );
      })}
      {drag && (
        <>
          <span className={`absolute top-0 bottom-0 z-[10] ${drag.edit.kind === 'roll' ? 'bg-amber-300/20' : (drag.edit.kind === 'start' ? drag.by > 0 : drag.by < 0) ? 'bg-slate-950/75' : 'bg-emerald-400/30'}`} style={box(drag.at, to)} />
          <span className={`absolute top-0 bottom-0 z-[11] w-[2px] -ml-px ${drag.stuck ? 'bg-rose-500' : drag.on ? 'bg-cyan-300' : 'bg-amber-300'}`} style={{ left: `${pct(to)}%` }} />
          <span data-v1-sound-by="" className={`absolute bottom-0.5 z-[12] rounded bg-slate-950/95 px-1.5 text-[11px] leading-[16px] font-mono tabular-nums whitespace-nowrap translate-x-1.5 ${drag.stuck ? 'text-rose-200' : 'text-amber-100'}`} style={{ left: `${pct(to)}%` }}>
            Sound {signed(drag.by)}
            {drag.stuck ? ' · no further' : drag.on ? ` · ${drag.on}` : ''}
          </span>
        </>
      )}
    </div>
  );
};
