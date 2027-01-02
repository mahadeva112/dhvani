import { onFrame } from '../services/videoFollow';
import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { LaneClock } from './SyncEditTimeline';
import { formatTimecode } from './TimelineControls';
import { EdgeLight, TrimReach, TrimTip, useEdgePick } from './TrimMarks';
import { pickEdge } from '../services/edgePick';
import { ROLL_CURSOR, TRIM_END_CURSOR, TRIM_START_CURSOR } from './trimCursors';
import { timecodeFps } from '../services/timecode';
import { nearestMark, type SnapMark } from '../services/clipEdit';
import { edgeLimits, editEdge, type EdgeEdit, type EdgeResult, type V1Piece } from '../services/v1Runs';

/*
 * V1's edges under the hand (Mock A, 2026-12-24), as DaVinci Resolve's Edit
 * page and the clips on V2 have them: an edge drags to trim and leaves a gap,
 * with Shift what comes after moves along, and the cut where two pieces meet
 * rolls. What was trimmed is not lost: the edge drags back out over it.
 */

const DRAG_PX = 3;
const SNAP_PX = 8;

/** What the Viewer shows while an edge is dragged: the frame at the edge, or both sides of a rolled cut. */
export interface TrimShown {
  left: { t: number; label: string } | null;
  right: { t: number; label: string } | null;
}
export interface TrimViewStore {
  get: () => TrimShown | null;
  set: (view: TrimShown | null) => void;
  subscribe: (changed: () => void) => () => void;
}
/** Kept outside the window's state: a drag then draws the two frames, not the whole window. */
export const trimViewStore = (): TrimViewStore => {
  let now: TrimShown | null = null;
  const all = new Set<() => void>();
  return {
    get: () => now,
    set: (view) => {
      now = view;
      all.forEach((changed) => changed());
    },
    subscribe: (changed) => {
      all.add(changed);
      return () => all.delete(changed);
    },
  };
};

/** One frame of the video, sought to as the edge moves; a seek waits for the one before it. */
const EdgeFrame: React.FC<{ url: string; t: number; label: string }> = ({ url, t, label }) => {
  const video = useRef<HTMLVideoElement>(null);
  const want = useRef(t);
  want.current = t;
  const seek = () => {
    const el = video.current;
    if (el && el.readyState >= 1 && !el.seeking && Math.abs(el.currentTime - want.current) > 0.012) el.currentTime = onFrame(want.current);
  };
  useEffect(seek, [t]);
  return (
    <div className="relative flex-1 min-w-0 min-h-0">
      <video ref={video} src={url} muted playsInline preload="auto" disablePictureInPicture onLoadedMetadata={seek} onSeeked={seek} className="absolute inset-0 w-full h-full object-contain" />
      <span className="absolute left-2 top-2 rounded bg-black/80 px-2 py-0.5 text-[12px] tabular-nums text-slate-100 whitespace-nowrap">{label}</span>
    </div>
  );
};

export const V1TrimView: React.FC<{ store: TrimViewStore; url: string }> = ({ store, url }) => {
  const view = useSyncExternalStore(store.subscribe, store.get);
  if (!view) return null;
  return (
    <div data-v1-trim-view="" className="absolute inset-0 z-30 flex gap-1 bg-black pointer-events-none">
      {view.left && <EdgeFrame key="left" url={url} {...view.left} />}
      {view.right && <EdgeFrame key="right" url={url} {...view.right} />}
    </div>
  );
};

/** What the edit is called in the note over the timeline and in the undo list. */
export const edgeLabel = (edit: EdgeEdit) =>
  edit.kind === 'roll' ? 'Roll a cut of V1' : `${edit.ripple ? 'Ripple trim' : 'Trim'} the ${edit.kind} of a V1 piece`;

export const V1Edges: React.FC<{
  clock: LaneClock;
  /** All of V1's pieces; the edges of one left out of the MP4 stay as they are. */
  pieces: V1Piece[];
  /** The video's own length. */
  source: number;
  /** What an edge lands on; null with Snap off. */
  marks: () => SnapMark[] | null;
  view: TrimViewStore;
  onPick: (piece: V1Piece) => void;
  onEdit: (edit: EdgeEdit, result: EdgeResult) => void;
  onJoin: (cut: number) => void;
  /** A right-click on the cut between two pieces. */
  onCutMenu?: (cut: number, x: number, y: number) => void;
}> = ({ clock, pieces, source, marks, view, onPick, onEdit, onJoin, onCutMenu }) => {
  const { pct, onScreen, timeAt } = clock;
  const [drag, setDrag] = useState<{ edit: EdgeEdit; piece: V1Piece; result: EdgeResult | null; limits: [number, number]; on: string | null; stuck: string | null; x: number; y: number } | null>(null);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  const live = useRef({ timeAt, marks, onEdit });
  live.current = { timeAt, marks, onEdit };

  /** What holds an edge that was pulled further: the file has no more video, or another piece is there. */
  const stuckOn = (edit: EdgeEdit, piece: V1Piece, right: boolean): string | null => {
    const last = piece.from + piece.end - piece.start;
    if (edit.kind === 'end') return !right ? null : last > source - 0.01 || edgeLimits(pieces, source, edit)[1] > source - last - 1e-3 ? 'the video file ends here' : 'the next piece is here';
    if (edit.kind === 'start') return right ? null : edgeLimits(pieces, source, edit)[0] < 1e-3 - piece.from ? 'the video file starts here' : 'the piece before is here';
    return 'no more video for this cut';
  };

  /** A piece as it is picked: where it starts and ends, of how many. Any other change of V1 and it is no longer that one. */
  const keyOf = (start: number, end: number) => `${pieces.length}|${start}|${end}`;
  /** The edge or cut as it is picked, after an edit that moved it `by` seconds. */
  const edgeOf = (kind: EdgeEdit['kind'], piece: V1Piece, by = 0, ripple = false) => {
    const next = pieces[pieces.indexOf(piece) + 1];
    return {
      owner: 'v1' as const,
      left: kind === 'start' ? null : keyOf(piece.start, piece.end + by),
      right: kind === 'start' ? (ripple ? keyOf(piece.start, piece.end - by) : keyOf(piece.start + by, piece.end)) : kind === 'roll' && next ? keyOf(next.start + by, next.end) : null,
    };
  };
  const pieceAt = (key: string | null) => {
    if (!key) return undefined;
    const [count, start, end] = key.split('|').map(Number);
    return count !== pieces.length ? undefined : pieces.find((p) => !p.removed && Math.abs(p.start - start) < 0.01 && Math.abs(p.end - end) < 0.01);
  };
  const edgeNow = useEdgePick('v1', {
    step: ({ left, right }, frames) => {
      const piece = pieceAt(left ?? right);
      if (!piece || drag) return false;
      const kind = left && right ? 'roll' : left ? 'end' : 'start';
      const edit: EdgeEdit = { kind, at: piece.start };
      const result = editEdge(pieces, source, edit, frames / timecodeFps());
      if (!result) return true;
      onEdit(edit, result);
      pickEdge(edgeOf(kind, piece, result.by));
      return true;
    },
    join: ({ left }) => {
      const piece = pieceAt(left);
      if (!piece || drag) return false;
      pickEdge(null);
      onJoin(piece.end);
      return true;
    },
  });

  const press = (kind: EdgeEdit['kind'], piece: V1Piece) => (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    onPick(piece);
    pickEdge(edgeOf(kind, piece));
    const edit: EdgeEdit = { kind, at: piece.start, ...(kind !== 'roll' && e.shiftKey && { ripple: true }) };
    const x0 = e.clientX;
    const t0 = timeAt(e.clientX);
    const lane = e.currentTarget.closest('[data-v1-edges]')?.getBoundingClientRect().width || 1;
    const within = (SNAP_PX * clock.windowSeconds) / lane;
    const at = kind === 'start' ? piece.start : piece.end;
    const limits = edgeLimits(pieces, source, edit);
    const rate = timecodeFps();
    let result: EdgeResult | null = null;
    let moved = false;
    const show = () => {
      const by = result?.by ?? 0;
      const from = (p: V1Piece, d: number) => p.from + d;
      const secs = (t: number) => `${formatTimecode(t)} of the video`;
      const last = from(piece, piece.end - piece.start) + by;
      if (kind === 'start') view.set({ left: { t: piece.from + by, label: `Starts · ${secs(piece.from + by)}` }, right: null });
      else if (kind === 'end') view.set({ left: { t: Math.max(0, last - 1 / rate), label: `Ends · ${secs(last)}` }, right: null });
      else {
        const next = pieces[pieces.indexOf(piece) + 1];
        view.set({ left: { t: Math.max(0, last - 1 / rate), label: `Before the cut · ${secs(last)}` }, right: { t: next.from + by, label: `After the cut · ${secs(next.from + by)}` } });
      }
    };
    const move = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientX - x0) < DRAG_PX) return;
      moved = true;
      let d = Math.round((at + live.current.timeAt(ev.clientX) - t0) * rate) / rate - at;
      const near = ev.altKey ? null : nearestMark([at + d], (live.current.marks() ?? []).filter((m) => Math.abs(m.t - at) > 1e-3), within);
      if (near) d += near.by;
      result = editEdge(pieces, source, edit, d);
      // Held by a limit, it is not on what it was near.
      const over = d - (result?.by ?? 0);
      const stuck = Math.abs(over) < 0.5 / rate ? null : stuckOn(edit, piece, over > 0);
      setDrag({ edit, piece, result, limits, on: near && Math.abs((result?.by ?? 0) - d) < 2e-3 ? near.mark.name : null, stuck, x: ev.clientX, y: ev.clientY });
      show();
    };
    const end = (keep: boolean) => {
      stop.current = null;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', key, true);
      setDrag(null);
      view.set(null);
      if (keep && result) {
        live.current.onEdit(edit, result);
        pickEdge(edgeOf(kind, piece, result.by, edit.ripple));
      }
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

  const box = (start: number, end: number) => ({ left: `${pct(start)}%`, width: `${pct(end) - pct(start)}%` });
  const meets = (n: number) => n >= 0 && n + 1 < pieces.length && Math.abs(pieces[n + 1].start - pieces[n].end) < 1e-3;
  const handle = 'absolute top-0 bottom-0 z-[8] touch-none';
  const tip = 'Drag to trim: it leaves a gap, and dragging back out brings the video, its dub and captions back\nShift + drag: what comes after moves along · Alt: no snap';
  const by = drag?.result?.by ?? 0;
  const edge = drag && (drag.edit.kind === 'start' ? drag.piece.start : drag.piece.end);
  /** With ripple a start stays where it is and what comes after moves; the edge under the hand is still drawn there. */
  const now = edge !== null ? edge + by : 0;
  /** The picked or held edge, lit where it is now. */
  const lights: { t: number; side: 'start' | 'end' }[] = [];
  if (drag && edge !== null) {
    if (drag.edit.kind !== 'start') lights.push({ t: now, side: 'end' });
    if (drag.edit.kind !== 'end') lights.push({ t: now, side: 'start' });
  } else if (edgeNow) {
    const [a, b] = [pieceAt(edgeNow.left), pieceAt(edgeNow.right)];
    if (a) lights.push({ t: a.end, side: 'end' });
    if (b) lights.push({ t: b.start, side: 'start' });
  }
  /** Out from a held edge, as far as it goes; a cut both ways. */
  const reach = drag && edge !== null ? (drag.edit.kind === 'roll' ? [edge + drag.limits[0], edge + drag.limits[1]] : drag.edit.kind === 'start' ? [edge + drag.limits[0], now] : [now, edge + drag.limits[1]]) : null;
  const out = drag && (drag.edit.kind === 'start' ? by < 0 : by > 0);
  return (
    <div data-v1-edges="" className="absolute inset-0 pointer-events-none [&>*]:pointer-events-auto">
      {pieces.map((piece, n) => {
        if (piece.removed || !onScreen(piece.start - 0.5, piece.end + 0.5)) return null;
        const rollsIn = meets(n - 1);
        const rollsOut = meets(n);
        const third = `calc(${(pct(piece.end) - pct(piece.start)) / 4}%)`;
        return (
          <React.Fragment key={`edges${piece.start}`}>
            <span
              role="slider"
              aria-label={`Start of the V1 piece at ${formatTimecode(piece.start)}`}
              aria-valuenow={piece.start}
              title={tip}
              className={handle}
              style={{ cursor: TRIM_START_CURSOR, left: `calc(${pct(piece.start)}% + ${rollsIn ? 4 : 0}px)`, width: `min(9px, ${third})` }}
              onPointerDown={press('start', piece)}
            />
            <span
              role="slider"
              aria-label={`End of the V1 piece at ${formatTimecode(piece.end)}`}
              aria-valuenow={piece.end}
              title={tip}
              className={`${handle} -translate-x-full`}
              style={{ cursor: TRIM_END_CURSOR, left: `calc(${pct(piece.end)}% - ${rollsOut ? 4 : 0}px)`, width: `min(9px, ${third})` }}
              onPointerDown={press('end', piece)}
            />
            {rollsOut && !pieces[n + 1].removed && (
              <span
                role="slider"
                aria-label={`V1 cut at ${formatTimecode(piece.end)}`}
                aria-valuenow={piece.end}
                title={`V1 cut at ${formatTimecode(piece.end)}. Drag to roll it: one piece grows as the other shrinks, and nothing else moves.\nDouble-click joins two pieces that follow each other in the video.`}
                className={`${handle} z-[9] w-2 -ml-1`}
                style={{ cursor: ROLL_CURSOR, left: `${pct(piece.end)}%` }}
                onPointerDown={press('roll', piece)}
                onContextMenu={onCutMenu && ((e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onCutMenu(piece.end, e.clientX, e.clientY);
                })}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  onJoin(piece.end);
                }}
              />
            )}
          </React.Fragment>
        );
      })}
      {lights.map(({ t, side }) => (
        <span key={side} className="absolute inset-y-0 w-[10px] z-[12] !pointer-events-none" style={{ left: side === 'start' ? `${pct(t)}%` : `calc(${pct(t)}% - 10px)` }}>
          <EdgeLight side={side} />
        </span>
      ))}
      {drag && edge !== null && (
        <>
          {/* As far as the edge can go. */}
          {reach && reach[1] - reach[0] > 1e-3 && <TrimReach className="inset-y-0 !pointer-events-none" style={box(Math.max(0, reach[0]), reach[1])} />}
          {/* What goes, dark; what comes back, blue. */}
          <span className={`absolute top-0 bottom-0 z-[10] !pointer-events-none ${out ? 'bg-[#2f62b3]/75' : 'bg-slate-950/75'}`} style={box(Math.min(edge, now), Math.max(edge, now))} />
          {(drag.stuck || drag.on) && <span className={`absolute top-0 bottom-0 z-[11] w-px !pointer-events-none ${drag.stuck ? 'bg-rose-500' : 'bg-cyan-300'}`} style={{ left: `${pct(now)}%` }} />}
          <TrimTip
            x={drag.x}
            y={drag.y}
            side={drag.edit.kind === 'roll' ? 'cut' : drag.edit.kind}
            by={by}
            length={drag.edit.kind === 'roll' ? undefined : drag.piece.end - drag.piece.start + (drag.edit.kind === 'end' ? by : -by)}
            note={drag.stuck ?? drag.on}
            stuck={Boolean(drag.stuck)}
          />
        </>
      )}
    </div>
  );
};
