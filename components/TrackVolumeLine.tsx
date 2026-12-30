import React, { useRef, useState } from 'react';
import { moveVolumePoint, volumeDbAt, volumeDbAtY, volumeY, withVolumePoint, withoutVolumePoint, type VolumeKey } from '../services/volumeLine';

/** The room left over and under the line in its lane, px. */
const PAD = 4;
const said = (db: number) => (db <= -60 ? '−∞' : `${db > 0 ? '+' : db < 0 ? '−' : ''}${Math.abs(db).toFixed(1)}`);

/**
 * A track's volume line (2026-12-30), over all of its lane at the timeline's
 * own seconds, as DaVinci's automation curve: pressing the line puts a point
 * there and drags it, a point drags along and up or down, a double-click takes
 * it away. The clips under it stay as they were to pick and move; only the
 * line itself takes the press. Its own colour: a clip's volume line is yellow.
 */
export const TrackVolumeLine: React.FC<{
  name: string;
  line: VolumeKey[] | undefined;
  /** Shown to be worked on; without it the line is only seen, when it has points. */
  editing: boolean;
  onChange: (line: VolumeKey[] | undefined) => void;
  pct: (t: number) => number;
  timeAt: (clientX: number) => number;
  from: number;
  to: number;
  style?: React.CSSProperties;
  height: number;
}> = ({ name, line, editing, onChange, pct, timeAt, from, to, style, height }) => {
  const [draft, setDraft] = useState<VolumeKey[] | undefined | null>(null);
  const [held, setHeld] = useState<{ t: number; db: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ t: number; moved: boolean; made: boolean; y: number; x: number } | null>(null);
  const latest = useRef<VolumeKey[] | undefined>(line);
  const keys = draft === null ? line : draft;
  if ((!editing && !keys?.length) || height < 20) return null;
  const room = height - 2 * PAD;
  const y = (db: number) => PAD + volumeY(db, room);
  const inside = (keys ?? []).filter((k) => k.t > from && k.t < to);
  const path = [from, ...inside.map((k) => k.t), to].map((t, n) => `${n === 0 ? 'M' : 'L'}${pct(t).toFixed(4)} ${y(volumeDbAt(keys, t)).toFixed(2)}`).join(' ');
  const put = (next: VolumeKey[] | undefined) => {
    latest.current = next;
    setDraft(next);
  };
  const press = (e: React.PointerEvent<Element>, at?: VolumeKey) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const t = Math.round(Math.max(0, at ? at.t : timeAt(e.clientX)) * 1000) / 1000;
    const db = at ? at.db : volumeDbAt(keys, t);
    drag.current = { t, moved: false, made: !at, y: e.clientY, x: e.clientX };
    put(at ? keys : withVolumePoint(keys, t, db));
    setHeld({ t, db });
    // The box takes the drag: the point pressed may be drawn anew under the pointer.
    box.current?.setPointerCapture(e.pointerId);
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || !box.current) return;
    if (!d.moved && Math.abs(e.clientY - d.y) < 2 && Math.abs(e.clientX - d.x) < 2) return;
    d.moved = true;
    const top = box.current.getBoundingClientRect().top;
    const want = volumeDbAtY(e.clientY - top - PAD, room);
    // Held near nought, so a line is easily put back to it.
    const db = Math.abs(want) < 0.7 ? 0 : want;
    const to = e.shiftKey ? d.t : Math.max(0, timeAt(e.clientX));
    const next = moveVolumePoint(latest.current, d.t, to, db);
    const landed = next?.reduce((a, b) => (Math.abs(b.t - to) < Math.abs(a.t - to) ? b : a));
    if (!landed) return;
    d.t = landed.t;
    put(next);
    setHeld({ t: landed.t, db: landed.db });
  };
  const drop = () => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    if (d.moved || d.made) onChange(latest.current);
    setDraft(null);
    setHeld(null);
  };
  return (
    <div
      ref={box}
      data-track-line={name}
      className="absolute inset-x-0 z-[6]"
      style={{ ...style, height, pointerEvents: drag.current ? 'auto' : 'none' }}
      onPointerMove={move}
      onPointerUp={drop}
      onLostPointerCapture={drop}
    >
      <svg viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" overflow="visible" className="absolute inset-0 w-full h-full" aria-hidden="true">
        <path d={path} fill="none" stroke="#0b0b0d" strokeOpacity={0.55} strokeWidth={3.5} vectorEffect="non-scaling-stroke" />
        <path d={path} fill="none" stroke="#a5adf5" strokeOpacity={editing ? 1 : 0.6} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
        {editing && (
          <path
            d={path}
            fill="none"
            stroke="transparent"
            strokeWidth={11}
            vectorEffect="non-scaling-stroke"
            style={{ pointerEvents: 'stroke', cursor: 'ns-resize' }}
            onPointerDown={(e) => press(e)}
            onDoubleClick={(e) => e.stopPropagation()}
          >
            <title>{`${name}: its volume line. Press to put a point here and drag it · double-click a point to take it away`}</title>
          </path>
        )}
      </svg>
      {editing &&
        inside.map((k) => (
          <span
            key={k.t}
            role="button"
            aria-label={`${name} volume point ${said(k.db)} dB`}
            title={`${said(k.db)} dB · drag to move, with Shift only up and down · double-click to take it away`}
            className="absolute w-[9px] h-[9px] -ml-[4.5px] -mt-[4.5px] rounded-full bg-[#c7ccff] border border-[#23254d] cursor-move touch-none"
            style={{ left: `${pct(k.t)}%`, top: y(k.db), pointerEvents: 'auto' }}
            onPointerDown={(e) => press(e, k)}
            onDoubleClick={(e) => {
              e.stopPropagation();
              onChange(withoutVolumePoint(line, k.t));
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onChange(withoutVolumePoint(line, k.t));
            }}
          />
        ))}
      {held && (
        <output className="absolute z-10 px-1 h-4 leading-4 rounded-[2px] bg-[#0b0b0d] text-[10px] font-mono text-indigo-100 tabular-nums whitespace-nowrap pointer-events-none" style={{ left: `calc(${pct(held.t)}% + 8px)`, top: Math.min(height - 17, Math.max(1, y(held.db) - 20)) }}>
          {said(held.db)} dB
        </output>
      )}
    </div>
  );
};
