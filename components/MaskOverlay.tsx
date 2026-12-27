import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReviewClock } from './ReviewVideoPanel';
import { useLiveFrame } from './useLiveTime';
import { useTakeKeys } from './firstKeys';
import { svgOf } from './maskPaths';
import type { PathData } from '../services/comp/model';
import { MASK_COLOURS, addPoint, boxOf, cleanMasks, keptPath, nearestOn, newMask, removePoints, roundPoint, seenPath, setMask, turnPath, type PathMask } from '../services/clipMasks';
import { onFrame, onPicture, type Lay } from '../services/followPlace';

/*
 * Masks on the picture (a clip's, or a stretch of V1's), to draw and change by
 * hand, as After Effects has them: the pen puts a corner at a click and a curve at a drag; points and
 * their arms are dragged, a double-click on the line adds a point, one on a
 * point turns it from corner to curve, Delete takes it off. What is changed
 * goes in the keyframe at the playhead once the path has keyframes.
 */

type P = { x: number; y: number };

export const MaskOverlay: React.FC<{
  /** Whose they are: another one lets go of the picked points. */
  owner: string;
  masks?: PathMask[];
  onChange: (masks: PathMask[]) => void;
  /** When it shows on the timeline, and where the masks' own clock starts there. */
  span: { start: number; end: number };
  base: number;
  /** Its own picture's width ÷ height, where that lies in the frame at a time, and the frame's shape. */
  ratio: number;
  layAt: (t: number) => Lay;
  aspect: number;
  clock: ReviewClock;
  picked: string | null;
  onPick: (id: string | null) => void;
  pen: boolean;
  onPenDone: () => void;
}> = ({ owner, masks: given, onChange, span, base, ratio, layAt, aspect, clock, picked, onPick, pen, onPenDone }) => {
  const root = useRef<SVGSVGElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [now, setNow] = useState(clock.currentTime);
  useLiveFrame(clock.currentTime, clock.isPlaying, clock.getLiveTime, setNow);
  /** A path being dragged: shown at once, kept when let go. */
  const [draft, setDraft] = useState<{ id: string; path: PathData } | null>(null);
  const [points, setPoints] = useState<ReadonlySet<number>>(new Set());
  const [drawn, setDrawn] = useState<PathData | null>(null);
  const [hover, setHover] = useState<P | null>(null);
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const read = () => setBox({ w: el.clientWidth, h: el.clientHeight });
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  useEffect(() => setPoints(new Set()), [picked, owner]);
  useEffect(() => {
    if (!pen) setDrawn(null);
  }, [pen]);

  const masks = cleanMasks(given) ?? [];
  const mt = now - base;
  const lay = layAt(now);
  const toPx = (x: number, y: number): P => {
    const p = onFrame(lay, aspect, x, y);
    return { x: p.x * box.w, y: p.y * box.h };
  };
  /** The pointer in shares of the clip's picture. */
  const at = (e: { clientX: number; clientY: number }): P => {
    const r = root.current!.getBoundingClientRect();
    return onPicture(lay, aspect, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
  };
  const shapeOf = (m: PathMask) => (draft?.id === m.id ? draft.path : seenPath(m, mt));
  const save = (m: PathMask, seen: PathData) => onChange(masks.map((x) => (x.id === m.id ? setMask(x, 'path', keptPath(x, mt, seen), mt) : x)));

  /** Drags something: `next` is the path with the pointer at `p`, from where it was pressed. */
  const drag = (e: React.PointerEvent, m: PathMask, next: (p: P, from: P, ev: PointerEvent) => PathData) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const from = at(e);
    const [x0, y0] = [e.clientX, e.clientY];
    let last: PathData | null = null;
    const move = (ev: PointerEvent) => {
      if (!last && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 3) return;
      last = next(at(ev), from, ev);
      setDraft({ id: m.id, path: last });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      setDraft(null);
      if (last) save(m, last);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };
  const moved = (p: PathData, which: (k: number) => boolean, dx: number, dy: number): PathData => ({ ...p, v: p.v.map(([x, y], k) => (which(k) ? [x + dx, y + dy] : [x, y])) });

  const finishPen = (path: PathData | null) => {
    onPenDone();
    if (!path || path.v.length < 3) return;
    const m = newMask({ ...path, c: true }, ratio, masks.length);
    onChange([...masks, m]);
    onPick(m.id);
  };
  useTakeKeys((e) => {
    if ((e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable="true"]')) return false;
    if (pen) {
      if (e.key === 'Escape') finishPen(null);
      else if (e.key === 'Enter') finishPen(drawn);
      else if (e.key === 'Backspace' || e.key === 'Delete') setDrawn((d) => (d && d.v.length > 1 ? { v: d.v.slice(0, -1), i: d.i.slice(0, -1), o: d.o.slice(0, -1), c: false } : null));
      else return false;
      return true;
    }
    const m = masks.find((x) => x.id === picked);
    if (!m) return false;
    if (e.key === 'Escape') {
      if (points.size) setPoints(new Set());
      else onPick(null);
      return true;
    }
    // With a point picked, Delete is for it, not for the clip.
    if ((e.key !== 'Delete' && e.key !== 'Backspace') || !points.size) return false;
    const less = removePoints(m, points, mt);
    if (less) onChange(masks.map((x) => (x.id === m.id ? less : x)));
    setPoints(new Set());
    return true;
  });

  const on = now >= span.start && now < span.end;
  const line = (p: PathData) => svgOf({ v: p.v.map(([x, y]) => pair(toPx(x, y))), i: arms(p, p.i), o: arms(p, p.o), c: p.c });
  const pair = (q: P): [number, number] => [q.x, q.y];
  function arms(p: PathData, list: [number, number][]) {
    return list.map(([dx, dy], k): [number, number] => {
      const a = toPx(p.v[k][0], p.v[k][1]);
      const b = toPx(p.v[k][0] + dx, p.v[k][1] + dy);
      return [b.x - a.x, b.y - a.y];
    });
  }
  const m = masks.find((x) => x.id === picked) ?? null;
  const colour = (k: number) => MASK_COLOURS[k % MASK_COLOURS.length];

  return (
    <div className="absolute inset-0 z-20 grid place-items-center [container-type:size] pointer-events-none">
      <svg
        ref={root}
        data-mask-overlay=""
        className={`overflow-visible ${pen ? 'pointer-events-auto cursor-crosshair touch-none' : ''}`}
        style={{ width: `min(100cqw, ${aspect * 100}cqh)`, aspectRatio: String(aspect) }}
        onPointerMove={(e) => pen && setHover(at(e))}
        onPointerDown={(e) => {
          if (!pen || e.button !== 0) return;
          e.preventDefault();
          e.stopPropagation();
          const p = at(e);
          // Back on the first point: closed.
          if (drawn && drawn.v.length > 2) {
            const a = toPx(drawn.v[0][0], drawn.v[0][1]);
            const b = toPx(p.x, p.y);
            if (Math.hypot(a.x - b.x, a.y - b.y) < 10) return finishPen(drawn);
          }
          const k = drawn?.v.length ?? 0;
          setDrawn((d) => ({ v: [...(d?.v ?? []), [p.x, p.y]], i: [...(d?.i ?? []), [0, 0]], o: [...(d?.o ?? []), [0, 0]], c: false }));
          // Dragged on: a curve, its arms out both ways.
          const pull = (ev: PointerEvent) => {
            const q = at(ev);
            const [dx, dy] = [q.x - p.x, q.y - p.y];
            if (Math.hypot(dx * box.w, dy * box.h) < 4) return;
            setDrawn((d) => d && { ...d, i: d.i.map((x, j) => (j === k ? [-dx, -dy] : x)), o: d.o.map((x, j) => (j === k ? [dx, dy] : x)) });
          };
          const up = () => {
            window.removeEventListener('pointermove', pull);
            window.removeEventListener('pointerup', up);
          };
          window.addEventListener('pointermove', pull);
          window.addEventListener('pointerup', up);
        }}
        onDoubleClick={(e) => e.stopPropagation()}
      >
        {/* So the pen's clicks land anywhere on the picture */}
        {pen && <rect width={box.w} height={box.h} fill="transparent" />}
        {on && box.w > 0 && !pen &&
          masks.map((x, k) =>
            x.id === picked ? null : (
              <path key={x.id} d={line(shapeOf(x))} fill="transparent" stroke={colour(k)} strokeOpacity={x.mode === 'none' ? 0.35 : 0.8} strokeWidth={1.25} className="pointer-events-auto cursor-pointer" style={{ pointerEvents: 'stroke' }} onPointerDown={(e) => { e.stopPropagation(); onPick(x.id); }} />
            )
          )}
        {on && box.w > 0 && !pen && m && (() => {
          const p = shapeOf(m);
          const c = colour(masks.indexOf(m));
          const b = boxOf(p);
          const top = toPx(b.x, b.y - b.h / 2);
          const middle = toPx(b.x, b.y);
          const len = Math.max(1, Math.hypot(top.x - middle.x, top.y - middle.y));
          const knob = { x: top.x + ((top.x - middle.x) / len) * 26, y: top.y + ((top.y - middle.y) / len) * 26 };
          return (
            <g>
              <path d={line(p)} fill="transparent" stroke="none" className="cursor-move" style={{ pointerEvents: 'fill' }} onPointerDown={(e) => drag(e, m, (q, from) => moved(p, () => true, q.x - from.x, q.y - from.y))} />
              <path d={line(p)} fill="none" stroke="#000" strokeOpacity={0.55} strokeWidth={3} pointerEvents="none" />
              <path d={line(p)} fill="none" stroke={c} strokeWidth={1.5} pointerEvents="none" />
              <path
                d={line(p)}
                fill="none"
                stroke="transparent"
                strokeWidth={10}
                className="cursor-move"
                style={{ pointerEvents: 'stroke' }}
                onPointerDown={(e) => drag(e, m, (q, from) => moved(p, () => true, q.x - from.x, q.y - from.y))}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  const q = at(e);
                  const { seg, u } = nearestOn(p, q.x, q.y, ratio);
                  onChange(masks.map((x) => (x.id === m.id ? addPoint(x, seg, u) : x)));
                  setPoints(new Set([seg + 1]));
                }}
              >
                <title>Drag to move the mask · double-click to add a point</title>
              </path>
              {/* Turns it about its middle */}
              <line x1={top.x} y1={top.y} x2={knob.x} y2={knob.y} stroke={c} strokeWidth={1} pointerEvents="none" />
              <circle
                cx={knob.x}
                cy={knob.y}
                r={5}
                fill={c}
                stroke="#000"
                strokeOpacity={0.6}
                className="cursor-grab"
                style={{ pointerEvents: 'all' }}
                onPointerDown={(e) =>
                  drag(e, m, (q, from, ev) => {
                    const angle = (z: P) => (Math.atan2(z.y - b.y, (z.x - b.x) * ratio) * 180) / Math.PI;
                    const deg = angle(q) - angle(from);
                    return turnPath(p, ev.shiftKey ? Math.round(deg / 15) * 15 : deg, ratio);
                  })
                }
              >
                <title>Drag to turn the mask (Shift: by 15°)</title>
              </circle>
              {/* The picked points' arms */}
              {[...points].flatMap((k) =>
                (['i', 'o'] as const).flatMap((side) => {
                  const arm = p[side][k];
                  if (!arm || (!arm[0] && !arm[1])) return [];
                  const a = toPx(p.v[k][0], p.v[k][1]);
                  const q = toPx(p.v[k][0] + arm[0], p.v[k][1] + arm[1]);
                  return [
                    <g key={`${side}${k}`}>
                      <line x1={a.x} y1={a.y} x2={q.x} y2={q.y} stroke={c} strokeWidth={1} pointerEvents="none" />
                      <circle
                        cx={q.x}
                        cy={q.y}
                        r={4}
                        fill="#111"
                        stroke={c}
                        strokeWidth={1.5}
                        className="cursor-pointer"
                        style={{ pointerEvents: 'all' }}
                        onPointerDown={(e) =>
                          drag(e, m, (z, _from, ev) => {
                            const v: [number, number] = [z.x - p.v[k][0], z.y - p.v[k][1]];
                            const other = side === 'i' ? 'o' : 'i';
                            const far = p[other][k];
                            // The other arm stays in line with it, as long as it was (Alt: on its own).
                            const l = Math.hypot(v[0] * ratio, v[1]) || 1;
                            const keep = Math.hypot(far[0] * ratio, far[1]);
                            const back: [number, number] = ev.altKey || !keep ? far : [(-v[0] * keep) / l, (-v[1] * keep) / l];
                            return { ...p, [side]: p[side].map((x, j) => (j === k ? v : x)), [other]: p[other].map((x, j) => (j === k ? back : x)) };
                          })
                        }
                      >
                        <title>Drag to bend the line (Alt: this side only)</title>
                      </circle>
                    </g>,
                  ];
                })
              )}
              {p.v.map(([x, y], k) => {
                const q = toPx(x, y);
                const picks = points.has(k);
                return (
                  <rect
                    key={k}
                    data-mask-point={k}
                    x={q.x - 4}
                    y={q.y - 4}
                    width={8}
                    height={8}
                    rx={p.i[k][0] || p.i[k][1] || p.o[k][0] || p.o[k][1] ? 4 : 1}
                    fill={picks ? c : '#fff'}
                    stroke={picks ? '#fff' : '#000'}
                    strokeWidth={1.25}
                    className="cursor-pointer"
                    style={{ pointerEvents: 'all' }}
                    onPointerDown={(e) => {
                      const set = e.shiftKey ? new Set(picks ? [...points].filter((j) => j !== k) : [...points, k]) : picks ? points : new Set([k]);
                      setPoints(set);
                      if (!e.shiftKey) drag(e, m, (z, from) => moved(p, (j) => set.has(j), z.x - from.x, z.y - from.y));
                      else e.stopPropagation();
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      save(m, roundPoint(p, k));
                      setPoints(new Set([k]));
                    }}
                  >
                    <title>Drag to move · double-click: corner or curve · Delete: takes it off</title>
                  </rect>
                );
              })}
            </g>
          );
        })()}
        {pen && drawn && (
          <g pointerEvents="none">
            <path d={line(drawn) + (hover ? `L${pair(toPx(hover.x, hover.y)).join(',')}` : '')} fill="rgba(251,191,36,0.12)" stroke={MASK_COLOURS[masks.length % MASK_COLOURS.length]} strokeWidth={1.5} />
            {drawn.v.map(([x, y], k) => {
              const q = toPx(x, y);
              return <rect key={k} x={q.x - (k ? 3 : 5)} y={q.y - (k ? 3 : 5)} width={k ? 6 : 10} height={k ? 6 : 10} rx={k ? 1 : 5} fill="#fff" stroke="#000" />;
            })}
          </g>
        )}
      </svg>
      {pen && (
        <span className="absolute left-1/2 top-3 -translate-x-1/2 px-2.5 h-6 leading-6 rounded bg-black/75 text-[12px] text-white whitespace-nowrap">
          {drawn && drawn.v.length > 2 ? 'Click the first point (or Enter) to close it · Backspace: one point back' : 'Click for a corner, drag for a curve · Esc to leave'}
        </span>
      )}
    </div>
  );
};
