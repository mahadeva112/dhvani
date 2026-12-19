import React, { useEffect, useRef, useState } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import type { TimelineNote } from '../types';

/*
 * The editor's own markers on the timeline, as DaVinci Resolve's: a coloured
 * marker on the ruler with a name and notes. A click puts the playhead on it,
 * a hover shows what it says, a double-click opens its dialog, a right-click
 * its colours and Delete, a drag moves it, and a duration marker's end drags
 * to make it longer. Nothing renders or exports them.
 */

/** Resolve's sixteen marker colours, in its own order. */
export const MARKER_COLORS: { name: string; hue: string }[] = [
  { name: 'Blue', hue: '#3b82f6' },
  { name: 'Cyan', hue: '#22d3ee' },
  { name: 'Green', hue: '#22c55e' },
  { name: 'Yellow', hue: '#facc15' },
  { name: 'Red', hue: '#ef4444' },
  { name: 'Pink', hue: '#f472b6' },
  { name: 'Purple', hue: '#a855f7' },
  { name: 'Fuchsia', hue: '#d946ef' },
  { name: 'Rose', hue: '#fb7185' },
  { name: 'Lavender', hue: '#c4b5fd' },
  { name: 'Sky', hue: '#7dd3fc' },
  { name: 'Mint', hue: '#6ee7b7' },
  { name: 'Lemon', hue: '#fef08a' },
  { name: 'Sand', hue: '#d6b77a' },
  { name: 'Cocoa', hue: '#9a6a4a' },
  { name: 'Cream', hue: '#f5efdc' },
];
const DEFAULT_COLOR = 'Blue';
export const markerHue = (m: Pick<TimelineNote, 'color'>) => (MARKER_COLORS.find((c) => c.name === m.color) ?? MARKER_COLORS[0]).hue;
export const markerName = (m: TimelineNote, markers: TimelineNote[]) => m.name?.trim() || `Marker ${markers.findIndex((x) => x.id === m.id) + 1}`;

const clock = (seconds: number) => {
  const t = Math.max(0, seconds);
  return `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
};

export const newMarker = (time: number, color?: string): TimelineNote => ({
  id: `marker-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
  time: Math.max(0, time),
  note: '',
  ...(color && color !== DEFAULT_COLOR ? { color } : {}),
});

export const sortMarkers = (markers: TimelineNote[]) => [...markers].sort((a, b) => a.time - b.time);

/** The marker before or after `now`, as Resolve's Shift + ↑ / ↓. */
export const markerBeside = (markers: TimelineNote[], now: number, step: 1 | -1) => {
  const sorted = sortMarkers(markers);
  return step > 0 ? sorted.find((m) => m.time > now + 0.01) : [...sorted].reverse().find((m) => m.time < now - 0.01);
};

/** Resolve's marker: a rounded tab with a point at its time. */
const MarkerShape: React.FC<{ hue: string; on: boolean }> = ({ hue, on }) => (
  <svg viewBox="0 0 12 14" className="w-3 h-[14px]" aria-hidden="true">
    <path d="M2 .5h8A1.5 1.5 0 0 1 11.5 2v6.6L6 13.4.5 8.6V2A1.5 1.5 0 0 1 2 .5z" fill={hue} stroke={on ? '#fff' : 'rgba(0,0,0,.55)'} strokeWidth={on ? 1.2 : 0.8} />
  </svg>
);

interface MarkerProps {
  markers: TimelineNote[];
  onChange: (markers: TimelineNote[]) => void;
  windowStart: number;
  windowSeconds: number;
  /** Seconds drawn past the right edge, for a timeline that glides. */
  ahead?: number;
  /** Seconds drawn before the left edge, for a wheel scroll back. */
  behind?: number;
  total: number;
  /** The marker whose dialog is open, by id. */
  editingId: string | null;
  onEditingChange: (id: string | null) => void;
  onSeek: (time: number) => void;
}

type Drag = { id: string; x: number; moved: boolean; end: boolean };

/** The markers, drawn over the ruler. */
export const MarkerFlags: React.FC<MarkerProps> = ({ markers, onChange, windowStart, windowSeconds, ahead = 0, behind = 0, total, editingId, onEditingChange, onSeek }) => {
  const rowRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [dragged, setDragged] = useState<{ id: string; time: number; end: boolean } | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const pct = (t: number) => ((t - windowStart) / windowSeconds) * 100;
  const timeAt = (clientX: number) => {
    const box = rowRef.current?.getBoundingClientRect();
    if (!box || box.width === 0) return windowStart;
    return Math.min(total, Math.max(0, windowStart + ((clientX - box.left) / box.width) * windowSeconds));
  };
  const timeOf = (m: TimelineNote) => (dragged?.id === m.id && !dragged.end ? dragged.time : m.time);
  const lengthOf = (m: TimelineNote) => (dragged?.id === m.id && dragged.end ? Math.max(0, dragged.time - m.time) : m.duration ?? 0);
  const editing = markers.find((m) => m.id === editingId) ?? null;
  const hovered = !drag.current && !editing && !menu ? markers.find((m) => m.id === hoverId) ?? null : null;
  const change = (id: string, patch: Partial<TimelineNote>) => onChange(markers.map((x) => (x.id === id ? { ...x, ...patch } : x)));

  const down = (m: TimelineNote, end: boolean) => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: m.id, x: e.clientX, moved: false, end };
  };
  const move = (m: TimelineNote) => (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== m.id) return;
    if (!d.moved && Math.abs(e.clientX - d.x) < 3) return;
    d.moved = true;
    setHoverId(null);
    setDragged({ id: m.id, time: timeAt(e.clientX), end: d.end });
  };
  const up = (m: TimelineNote) => (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    setDragged(null);
    if (!d) return;
    if (d.moved) {
      const time = timeAt(e.clientX);
      if (d.end) {
        const duration = Math.round(Math.max(0, time - m.time) * 100) / 100;
        change(m.id, { duration: duration > 0.05 ? duration : undefined });
      } else onChange(sortMarkers(markers.map((x) => (x.id === m.id ? { ...x, time } : x))));
    } else onSeek(m.time);
  };
  const cancel = () => {
    drag.current = null;
    setDragged(null);
  };

  return (
    <div ref={rowRef} className="absolute inset-0 pointer-events-none">
      {markers.map((m) => {
        const at = timeOf(m);
        const length = lengthOf(m);
        if (at + length < windowStart - behind - 1 || at > windowStart + windowSeconds + ahead + 1) return null;
        const hue = markerHue(m);
        const on = editingId === m.id || menu?.id === m.id;
        return (
          <React.Fragment key={m.id}>
            {length > 0 && (
              <>
                <span
                  aria-hidden="true"
                  className="absolute bottom-[3px] h-[6px] rounded-r-sm pointer-events-none z-10"
                  style={{ left: `${pct(at)}%`, width: `${(length / windowSeconds) * 100}%`, background: hue, opacity: 0.55 }}
                />
                <span
                  role="slider"
                  aria-label={`${markerName(m, markers)}: end`}
                  aria-valuenow={Math.round(length * 10) / 10}
                  title="Drag to change how long the marker runs"
                  onPointerDown={down(m, true)}
                  onPointerMove={move(m)}
                  onPointerUp={up(m)}
                  onPointerCancel={cancel}
                  className="absolute bottom-[1px] -ml-[3px] w-[6px] h-[10px] pointer-events-auto cursor-ew-resize touch-none z-20"
                  style={{ left: `${pct(at + length)}%` }}
                />
              </>
            )}
            <button
              type="button"
              aria-label={`${markerName(m, markers)} at ${clock(at)}${m.note ? `: ${m.note}` : ''}`}
              onPointerDown={down(m, false)}
              onPointerMove={move(m)}
              onPointerUp={up(m)}
              onPointerCancel={cancel}
              onPointerEnter={() => setHoverId(m.id)}
              onPointerLeave={() => setHoverId((id) => (id === m.id ? null : id))}
              onDoubleClick={(e) => {
                e.stopPropagation();
                onEditingChange(m.id);
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setMenu({ id: m.id, x: e.clientX, y: e.clientY });
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === 'F2') {
                  e.preventDefault();
                  e.stopPropagation();
                  onEditingChange(m.id);
                }
              }}
              className="absolute bottom-0 -ml-[6px] w-3 h-[14px] pointer-events-auto cursor-default touch-none z-20 focus:outline-none"
              style={{ left: `${pct(at)}%` }}
            >
              <MarkerShape hue={hue} on={on} />
            </button>
          </React.Fragment>
        );
      })}
      {hovered && (
        <div
          className="absolute top-full mt-1 z-30 max-w-[18rem] px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-900/95 shadow-xl pointer-events-none"
          style={edgeAware(Math.min(100, Math.max(0, pct(hovered.time))))}
        >
          <div className="flex items-center gap-1.5 text-[11.5px] font-semibold text-slate-100">
            <span className="w-2 h-2 rounded-sm shrink-0" style={{ background: markerHue(hovered) }} />
            <span className="truncate">{markerName(hovered, markers)}</span>
          </div>
          <div className="font-mono tabular-nums text-[10.5px] text-slate-400">
            {clock(hovered.time)}
            {hovered.duration ? ` – ${clock(hovered.time + hovered.duration)}` : ''}
          </div>
          {hovered.note && <p className="mt-0.5 text-[11.5px] text-slate-300 whitespace-pre-wrap break-words">{hovered.note}</p>}
          <p className="mt-0.5 text-[10px] text-slate-500">Double-click to edit · right-click for colours</p>
        </div>
      )}
      {menu && (() => {
        const m = markers.find((x) => x.id === menu.id);
        if (!m) return null;
        return (
          <MarkerMenu
            marker={m}
            x={menu.x}
            y={menu.y}
            onColor={(color) => change(m.id, { color: color === DEFAULT_COLOR ? undefined : color })}
            onEdit={() => onEditingChange(m.id)}
            onRemove={() => onChange(markers.filter((x) => x.id !== m.id))}
            onRemoveColor={() => onChange(markers.filter((x) => markerHue(x) !== markerHue(m)))}
            onRemoveAll={() => onChange([])}
            sameColor={markers.filter((x) => markerHue(x) === markerHue(m)).length}
            all={markers.length}
            onClose={() => setMenu(null)}
          />
        );
      })()}
      {editing && (
        <MarkerDialog
          key={editing.id}
          marker={editing}
          label={markerName(editing, markers)}
          left={Math.min(100, Math.max(0, pct(timeOf(editing))))}
          onSave={(patch) => change(editing.id, patch)}
          onRemove={() => {
            onChange(markers.filter((x) => x.id !== editing.id));
            onEditingChange(null);
          }}
          onClose={() => onEditingChange(null)}
        />
      )}
    </div>
  );
};

/** Under a marker, kept inside the timeline at either end. */
const edgeAware = (left: number): React.CSSProperties => ({ left: `${left}%`, transform: `translateX(-${left > 70 ? 100 : left < 30 ? 0 : 50}%)` });

/** Closes on a press anywhere outside `box`, or Esc. */
const useOutside = (box: React.RefObject<HTMLElement | null>, onOutside: () => void) => {
  const latest = useRef(onOutside);
  latest.current = onOutside;
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (box.current?.contains(e.target as Node)) return;
      latest.current();
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [box]);
};

const Swatches: React.FC<{ value: string; onPick: (color: string) => void }> = ({ value, onPick }) => (
  <div className="grid grid-cols-8 gap-1" role="radiogroup" aria-label="Marker colour">
    {MARKER_COLORS.map((c) => (
      <button
        key={c.name}
        type="button"
        role="radio"
        aria-checked={value === c.name}
        title={c.name}
        aria-label={c.name}
        onClick={() => onPick(c.name)}
        className={`w-5 h-5 rounded-[5px] cursor-default ${value === c.name ? 'ring-2 ring-white ring-offset-1 ring-offset-slate-900' : 'hover:ring-1 hover:ring-slate-400'}`}
        style={{ background: c.hue }}
      />
    ))}
  </div>
);

/** A right-click on a marker: its colour, and Delete, as Resolve's. */
const MarkerMenu: React.FC<{
  marker: TimelineNote;
  x: number;
  y: number;
  sameColor: number;
  all: number;
  onColor: (color: string) => void;
  onEdit: () => void;
  onRemove: () => void;
  onRemoveColor: () => void;
  onRemoveAll: () => void;
  onClose: () => void;
}> = ({ marker, x, y, sameColor, all, onColor, onEdit, onRemove, onRemoveColor, onRemoveAll, onClose }) => {
  const boxRef = useRef<HTMLDivElement>(null);
  useOutside(boxRef, onClose);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const color = marker.color ?? DEFAULT_COLOR;
  const item = 'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-slate-200 hover:bg-slate-800 cursor-default';
  const run = (fn: () => void) => () => {
    onClose();
    fn();
  };
  return (
    <div
      ref={boxRef}
      role="menu"
      className="fixed z-[90] w-56 p-1.5 rounded-xl border border-slate-700 bg-slate-900 shadow-2xl pointer-events-auto"
      style={{ left: Math.min(x, window.innerWidth - 232), top: Math.min(y, window.innerHeight - 220) }}
      onPointerDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="px-2 pt-1 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Marker colour</div>
      <div className="px-2 pb-1.5">
        <Swatches value={color} onPick={(c) => (onColor(c), onClose())} />
      </div>
      <div className="h-px bg-slate-800 my-1" />
      <button type="button" role="menuitem" className={item} onClick={run(onEdit)}>
        <Pencil className="w-3.5 h-3.5 text-slate-400" /> Edit marker…
      </button>
      <button type="button" role="menuitem" className={item} onClick={run(onRemove)}>
        <Trash2 className="w-3.5 h-3.5 text-slate-400" /> Delete marker
      </button>
      {sameColor > 1 && sameColor < all && (
        <button type="button" role="menuitem" className={item} onClick={run(onRemoveColor)}>
          <span className="w-3.5 h-3.5 rounded-sm" style={{ background: markerHue(marker) }} /> Delete all {color} markers
        </button>
      )}
      {all > 1 && (
        <button type="button" role="menuitem" className={`${item} text-rose-300`} onClick={run(onRemoveAll)}>
          <Trash2 className="w-3.5 h-3.5" /> Delete all markers
        </button>
      )}
    </div>
  );
};

/** A marker's dialog, as Resolve's: name, notes, colour and duration. */
const MarkerDialog: React.FC<{
  marker: TimelineNote;
  label: string;
  left: number;
  onSave: (patch: Partial<TimelineNote>) => void;
  onRemove: () => void;
  onClose: () => void;
}> = ({ marker, label, left, onSave, onRemove, onClose }) => {
  const [name, setName] = useState(marker.name ?? '');
  const [note, setNote] = useState(marker.note);
  const [color, setColor] = useState(marker.color ?? DEFAULT_COLOR);
  const [duration, setDuration] = useState(marker.duration ? String(marker.duration) : '');
  const boxRef = useRef<HTMLDivElement>(null);
  const save = () => {
    const seconds = Math.max(0, Number(duration) || 0);
    const patch: Partial<TimelineNote> = {
      name: name.trim() || undefined,
      note: note.trim(),
      color: color === DEFAULT_COLOR ? undefined : color,
      duration: seconds > 0.05 ? Math.round(seconds * 100) / 100 : undefined,
    };
    if (patch.name !== marker.name || patch.note !== marker.note || patch.color !== marker.color || patch.duration !== marker.duration) onSave(patch);
  };
  // A click anywhere else keeps what was typed and closes it.
  useOutside(boxRef, () => {
    save();
    onClose();
  });
  const keys = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === 'Escape') onClose();
    if (e.key === 'Enter' && (e.target as HTMLElement).tagName !== 'TEXTAREA') {
      save();
      onClose();
    }
  };
  const field = 'w-full px-2 py-1 rounded-md bg-slate-950 border border-edge text-[12.5px] text-slate-100 focus:outline-none focus:border-sky-400';
  return (
    <div
      ref={boxRef}
      role="dialog"
      aria-label={`${label}: edit`}
      className="absolute top-full mt-1 z-30 w-72 p-2.5 rounded-xl border border-slate-700 bg-slate-900 shadow-2xl pointer-events-auto"
      style={edgeAware(left)}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={keys}
    >
      <div className="flex items-center gap-2 mb-2">
        <span className="w-3 h-3 rounded-sm shrink-0" style={{ background: markerHue({ color }) }} />
        <span className="flex-1 text-[11.5px] font-semibold text-slate-100 truncate">Marker · {clock(marker.time)}</span>
        <button
          type="button"
          onClick={onRemove}
          title="Delete this marker"
          aria-label="Delete this marker"
          className="w-6 h-6 flex items-center justify-center rounded-md text-slate-400 hover:text-rose-300 hover:bg-slate-800 cursor-default"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
      <label className="block text-[10.5px] text-slate-500 mb-0.5">Name</label>
      <input autoFocus type="text" value={name} placeholder={label} aria-label="Marker name" onChange={(e) => setName(e.target.value)} className={field} />
      <label className="block text-[10.5px] text-slate-500 mt-2 mb-0.5">Notes</label>
      <textarea value={note} rows={2} placeholder="e.g. check this again" aria-label="Marker notes" onChange={(e) => setNote(e.target.value)} className={`${field} resize-none`} />
      <div className="flex items-center gap-2 mt-2">
        <label htmlFor={`${marker.id}-duration`} className="text-[10.5px] text-slate-500">Duration</label>
        <input
          id={`${marker.id}-duration`}
          type="number"
          min={0}
          step={0.1}
          value={duration}
          placeholder="0"
          onChange={(e) => setDuration(e.target.value)}
          className={`${field} w-20 font-mono tabular-nums`}
        />
        <span className="text-[10.5px] text-slate-500">s</span>
      </div>
      <label className="block text-[10.5px] text-slate-500 mt-2 mb-1">Colour</label>
      <Swatches value={color} onPick={setColor} />
      <div className="flex items-center justify-between mt-2.5">
        <p className="text-[10.5px] text-slate-500">Only you see markers.</p>
        <button
          type="button"
          onClick={() => (save(), onClose())}
          className="h-7 px-3 rounded-md bg-indigo-500 hover:bg-indigo-400 text-white text-[12px] font-semibold cursor-default"
        >
          Done
        </button>
      </div>
    </div>
  );
};

/** A faint line down the lanes at each marker, in its colour, under everything else. */
export const MarkerLines: React.FC<{ markers: TimelineNote[]; windowStart: number; windowSeconds: number; ahead?: number; behind?: number }> = ({ markers, windowStart, windowSeconds, ahead = 0, behind = 0 }) => (
  <>
    {markers.map((m) =>
      m.time < windowStart - behind || m.time > windowStart + windowSeconds + ahead ? null : (
        <span
          key={m.id}
          aria-hidden="true"
          className="absolute top-6 bottom-0 border-l border-dashed pointer-events-none z-10"
          style={{ left: `${((m.time - windowStart) / windowSeconds) * 100}%`, borderColor: `${markerHue(m)}66` }}
        />
      )
    )}
  </>
);
