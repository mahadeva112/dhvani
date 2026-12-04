import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { useLiveTime } from '../useLiveTime';
import { trimRange } from '../../services/lineTrim';

/**
 * Simple Mode's timeline: the original's lines on top, the dub's below, one
 * block per line, so where each starts and ends can be compared straight
 * down. The picked line lights in both lanes; a dub line that runs past its
 * room shows amber with the overhang hatched. Click a block to hear it from
 * there and open it in the list; drag a dub block sideways to move the line
 * (it stops at its neighbours, never overlapping them), or drag either edge
 * to trim it to a new length: it is stretched to fit at once and marked for
 * Regenerate, as on ElevenLabs; − / + zoom.
 */
export const SimpleTimeline: React.FC<{
  duration: number;
  cues: { id: string; start: number; end: number }[];
  dubs: { key: string; cueIds: string[]; start: number; end: number; roomEnd: number; long: boolean; trimmed?: boolean }[];
  pickedCueId: string | null;
  pickedKey: string | null;
  currentTime: number;
  isPlaying: boolean;
  getLiveTime?: () => number | null;
  sourceLanguage: string;
  targetLanguage: string;
  onSeek: (time: number) => void;
  onPick: (cueId: string) => void;
  /** A dub line dragged sideways by `delta` seconds. Without it the dub blocks only pick. */
  onMoveDub?: (key: string, delta: number) => void;
  /** A dub line's edge dragged: the box its words should fill now. Without it the edges don't trim. */
  onTrimDub?: (key: string, box: { start: number; end: number }) => void;
}> = ({ duration, cues, dubs, pickedCueId, pickedKey, currentTime, isPlaying, getLiveTime, sourceLanguage, targetLanguage, onSeek, onPick, onMoveDub, onTrimDub }) => {
  const total = Math.max(duration, cues.length ? cues[cues.length - 1].end : 0, dubs.length ? Math.max(...dubs.map((d) => d.end)) : 0, 1);
  const [zoom, setZoom] = useState(1);
  const scrollRef = useRef<HTMLDivElement>(null);
  const now = useLiveTime(currentTime, isPlaying, getLiveTime, 0.04);
  const pct = (t: number) => `${((Math.min(total, Math.max(0, t)) / total) * 100).toFixed(4)}%`;
  /** The dub line being dragged (moved or trimmed), and where it is drawn meanwhile (seconds). */
  const [drag, setDrag] = useState<{ key: string; start: number; end: number } | null>(null);
  /** A drag just ended: the click that follows it does not pick the line. */
  const dragged = useRef(false);
  const pickedCues = useMemo(() => new Set(dubs.find((d) => d.key === pickedKey)?.cueIds ?? (pickedCueId ? [pickedCueId] : [])), [dubs, pickedKey, pickedCueId]);

  // Ruler marks: about one every 90 px of the drawn width.
  const ticks = useMemo(() => {
    const width = (scrollRef.current?.clientWidth || 900) * zoom;
    const want = total / Math.max(1, width / 90);
    const step = [1, 2, 5, 10, 15, 30, 60, 120, 300].find((s) => s >= want) ?? 600;
    return Array.from({ length: Math.floor(total / step) + 1 }, (_, i) => i * step);
  }, [total, zoom]);

  // Zoomed in, the playhead stays in view while playing.
  useEffect(() => {
    const box = scrollRef.current;
    if (!box || zoom === 1 || !isPlaying) return;
    const x = (now / total) * box.scrollWidth;
    if (x < box.scrollLeft + 40 || x > box.scrollLeft + box.clientWidth - 40) box.scrollLeft = Math.max(0, x - box.clientWidth / 3);
  }, [now, zoom, total, isPlaying]);

  const seekAt = (e: React.MouseEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    if (box.width > 0) onSeek(((e.clientX - box.left) / box.width) * total);
  };
  /** How far a dub line may move: up to the end of the line before it and the start of the one after, and not before 0:00. */
  const room = (key: string) => {
    const d = dubs.find((x) => x.key === key)!;
    let prevEnd = 0;
    let nextStart = Infinity;
    for (const o of dubs) {
      if (o.key === key) continue;
      if (o.start < d.start) prevEnd = Math.max(prevEnd, o.end);
      else nextStart = Math.min(nextStart, o.start);
    }
    // Lines that already overlap are left as they are, not pushed apart.
    return { min: Math.min(0, prevEnd - d.start), max: Math.max(0, nextStart - d.end) };
  };

  /** Pointer within this many px of a dub block's edge trims it instead of moving it. */
  const EDGE_PX = 7;

  const startDrag = (e: React.PointerEvent<HTMLButtonElement>, key: string) => {
    dragged.current = false;
    if (e.button !== 0) return;
    const lane = e.currentTarget.parentElement?.getBoundingClientRect();
    const block = e.currentTarget.getBoundingClientRect();
    if (!lane || lane.width <= 0) return;
    // An edge trims (when the block is wide enough to tell its edges from its middle); the middle moves.
    const edge =
      onTrimDub && block.width > EDGE_PX * 3 ? (e.clientX - block.left <= EDGE_PX ? 'start' : block.right - e.clientX <= EDGE_PX ? 'end' : null) : null;
    if (!edge && !onMoveDub) return;
    const d = dubs.find((x) => x.key === key)!;
    const x0 = e.clientX;
    const { min, max } = room(key);
    const { min: shortest, max: longest } = trimRange(d.end - d.start);
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    let moved = false;
    let box = { start: d.start, end: d.end };
    const onMove = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientX - x0) < 3) return;
      moved = true;
      const dt = ((ev.clientX - x0) / lane.width) * total;
      if (edge === 'start') {
        // Never past the line before it, nor shorter or longer than the speed limits allow.
        const lo = Math.max(d.start + min, d.end - longest);
        box = { start: Math.min(d.end - shortest, Math.max(lo, d.start + dt)), end: d.end };
      } else if (edge === 'end') {
        const hi = Math.min(d.end + max, d.start + longest);
        box = { start: d.start, end: Math.max(d.start + shortest, Math.min(hi, d.end + dt)) };
      } else {
        const delta = Math.min(max, Math.max(min, dt));
        box = { start: d.start + delta, end: d.end + delta };
      }
      setDrag({ key, ...box });
    };
    const onUp = () => {
      target.removeEventListener('pointermove', onMove);
      target.removeEventListener('pointerup', onUp);
      target.removeEventListener('pointercancel', onUp);
      setDrag(null);
      if (!moved) return;
      dragged.current = true;
      if (edge) {
        if (Math.abs(box.start - d.start) >= 0.01 || Math.abs(box.end - d.end) >= 0.01) onTrimDub?.(key, box);
      } else if (Math.abs(box.start - d.start) >= 0.01) onMoveDub?.(key, box.start - d.start);
    };
    target.addEventListener('pointermove', onMove);
    target.addEventListener('pointerup', onUp);
    target.addEventListener('pointercancel', onUp);
  };

  const label = (t: number) => `${Math.floor(t / 60)}:${String(Math.round(t % 60)).padStart(2, '0')}`;
  const head = 'h-10 flex items-center gap-2 px-3 text-[12px] text-slate-300 border-b border-edge/60';

  return (
    <section aria-label="Timeline" className="bg-slate-950 border border-edge rounded-2xl overflow-hidden flex shrink-0 select-none">
      <div className="w-[9.5rem] shrink-0 border-r border-edge">
        <div className="h-7 flex items-center justify-between px-3 border-b border-edge/60">
          <span className="text-[11px] text-slate-500">Lines</span>
          <span className="flex gap-1">
            <button type="button" onClick={() => setZoom((z) => Math.max(1, z / 1.6))} disabled={zoom <= 1} aria-label="Zoom out" title="Zoom out" className="w-5 h-5 rounded border border-edge text-slate-400 hover:text-slate-100 disabled:opacity-40 flex items-center justify-center cursor-default">
              <Minus className="w-3 h-3" />
            </button>
            <button type="button" onClick={() => setZoom((z) => Math.min(24, z * 1.6))} aria-label="Zoom in" title="Zoom in" className="w-5 h-5 rounded border border-edge text-slate-400 hover:text-slate-100 flex items-center justify-center cursor-default">
              <Plus className="w-3 h-3" />
            </button>
          </span>
        </div>
        <div className={head}>
          <span className="w-2 h-2 rounded-full bg-slate-400" />
          Original
          <span className="ml-auto text-[10.5px] text-slate-500 truncate">{sourceLanguage}</span>
        </div>
        <div className={head}>
          <span className="w-2 h-2 rounded-full bg-violet-400" />
          Dub
          <span className="ml-auto text-[10.5px] text-slate-500 truncate">{targetLanguage}</span>
        </div>
      </div>

      <div ref={scrollRef} className="flex-1 min-w-0 overflow-x-auto [scrollbar-width:thin]">
        <div className="relative" style={{ width: `${zoom * 100}%` }}>
          <div className="relative h-7 border-b border-edge/60 cursor-default" onClick={seekAt}>
            {ticks.map((t) => (
              <React.Fragment key={t}>
                <span className="absolute bottom-0 w-px h-1.5 bg-slate-700" style={{ left: pct(t) }} />
                {t > 0 && (
                  <span className="absolute top-1.5 -translate-x-1/2 text-[10.5px] text-slate-500 font-mono" style={{ left: pct(t) }}>
                    {label(t)}
                  </span>
                )}
              </React.Fragment>
            ))}
            <span className="absolute top-1 -translate-x-1/2 px-1.5 rounded bg-rose-500 text-white text-[10px] font-mono z-10" style={{ left: pct(now) }}>
              {Math.floor(now / 60)}:{(now % 60).toFixed(2).padStart(5, '0')}
            </span>
          </div>

          <div className="relative h-10 border-b border-edge/60" onClick={seekAt}>
            {cues.map((c) => {
              const on = pickedCues.has(c.id);
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSeek(c.start);
                    onPick(c.id);
                  }}
                  aria-label={`Original line at ${label(c.start)}`}
                  className={`absolute top-2 bottom-2 rounded-full cursor-default ${on ? 'bg-slate-500/50 ring-[1.5px] ring-white' : 'bg-slate-700/60 ring-1 ring-slate-600 hover:bg-slate-600/60'}`}
                  style={{ left: pct(c.start), width: `max(4px, calc(${pct(c.end - c.start)}))` }}
                />
              );
            })}
          </div>

          <div className="relative h-10" onClick={seekAt}>
            {dubs.map((d) => {
              const on = d.key === pickedKey;
              const at = drag?.key === d.key ? drag : null;
              const start = at?.start ?? d.start;
              const end = at?.end ?? d.end;
              const over = d.long ? Math.max(0, end - d.roomEnd) : 0;
              return (
                <button
                  key={d.key}
                  type="button"
                  onPointerDown={(e) => startDrag(e, d.key)}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (dragged.current) {
                      dragged.current = false;
                      return;
                    }
                    onSeek(d.start);
                    onPick(d.cueIds[0]);
                  }}
                  aria-label={`Dub line at ${label(d.start)}${d.long ? ', runs long' : ''}`}
                  title={
                    d.trimmed
                      ? 'New length: Regenerate voices it again to fit · drag an edge to trim · drag the middle to move'
                      : onMoveDub || onTrimDub
                        ? `Click to hear it${onMoveDub ? ' · drag sideways to move it' : ''}${onTrimDub ? ' · drag an edge to trim it to a new length' : ''}`
                        : undefined
                  }
                  className={`group/dub absolute top-2 bottom-2 rounded-full overflow-hidden touch-none ${onMoveDub ? (at ? 'cursor-grabbing z-10 shadow-lg' : 'cursor-grab') : 'cursor-default'} ${
                    d.trimmed ? 'outline-dashed outline-[1.5px] outline-offset-2 outline-sky-400' : ''
                  } ${
                    d.long ? 'bg-amber-500/25 ring-1 ring-amber-500/80' : 'bg-violet-500/30 ring-1 ring-violet-400/70 hover:bg-violet-500/40'
                  } ${on ? '!ring-[1.5px] !ring-white' : ''}`}
                  style={{ left: pct(start), width: `max(4px, calc(${pct(end - start)}))` }}
                >
                  {onTrimDub && (
                    <>
                      <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[7px] cursor-ew-resize flex items-center justify-center opacity-0 group-hover/dub:opacity-100">
                        <span className="w-[2px] h-3 rounded-full bg-white/70" />
                      </span>
                      <span aria-hidden="true" className="absolute inset-y-0 right-0 w-[7px] cursor-ew-resize flex items-center justify-center opacity-0 group-hover/dub:opacity-100">
                        <span className="w-[2px] h-3 rounded-full bg-white/70" />
                      </span>
                    </>
                  )}
                  {over > 0 && (
                    <span
                      className="absolute inset-y-0 right-0"
                      style={{
                        width: `${Math.min(100, (over / Math.max(0.01, end - start)) * 100)}%`,
                        background: 'repeating-linear-gradient(135deg, rgba(245,158,11,.55) 0 3px, transparent 3px 6px)',
                      }}
                    />
                  )}
                </button>
              );
            })}
          </div>

          <span className="pointer-events-none absolute top-0 bottom-0 w-[1.5px] bg-rose-500" style={{ left: pct(now) }} />
        </div>
      </div>
    </section>
  );
};
