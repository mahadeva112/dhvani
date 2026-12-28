import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Maximize2 } from 'lucide-react';
import { EaseList } from './MotionMoves';
import { LANE_PAD, NumIn, Ticks, fmt, nicePath, timeSaid } from './MotionParts';
import { clamp } from './MotionWorkspace';
import type { Comp, Ease, Key, Keyed, Layer } from '../services/comp/model.ts';
import type { CompOp } from '../services/comp/ops.ts';
import { easeAt, easeOf, isSpringy, keyedAt, propAt, valueOf } from '../services/comp/value.ts';

/*
 * The Spline panel, as the Fusion page has it: every keyframed setting of the
 * picked layer as curves of its value over time. The picked one is drawn to
 * its own scale, its keyframes and handles there to be dragged; the others
 * stand faint behind it, and a click on one picks it.
 */

export interface Track {
  path: string;
  keys: Key<unknown>[];
  even?: boolean;
}
const AXES = ['X', 'Y', 'Z'];
/** X, Y and Z as everywhere in Motion; one number in the accent. */
const COLORS = ['#ff7d8c', '#5fd68b', '#6fa8ff'];
const ACCENT = '#9aa5ff';
const DOTS = ['#9aa5ff', '#ffb35c', '#5fd6c4', '#e58cf0', '#f2d15c', '#7cc7ff', '#ff8f7a', '#a6d96a'];
const channelsOf = (keys: Key<unknown>[]) => {
  const v = keys[0]?.v;
  if (typeof v === 'number') return 1;
  if (Array.isArray(v) && v.every((x) => typeof x === 'number')) return Math.min(3, ...keys.map((k) => (Array.isArray(k.v) ? k.v.length : 0)));
  // A colour, a shape, words: only how far it has come from one keyframe to the next.
  return 0;
};
const part = (v: unknown, c: number) => (Array.isArray(v) ? Number(v[c]) : Number(v));
const RULER = 24;
const LEFT = 46;

export const SplineEditor: React.FC<{
  comp: Comp;
  layer: Layer | null;
  tracks: Track[];
  /** The comp second the playhead is on. */
  t: number;
  picked: { path: string; t?: number } | null;
  onPick: (p: { path: string; t?: number }) => void;
  commit: (ops: CompOp[]) => void;
  onSeek: (s: number) => void;
  /** A new pull begins: it is an Undo of its own. */
  onGrab: () => void;
}> = ({ comp, layer, tracks, t, picked, onPick, commit, onSeek, onGrab }) => {
  const box = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState({ w: 520, h: 210 });
  const [zoom, setZoom] = useState(1);
  const [from, setFrom] = useState(0);
  const [speed, setSpeed] = useState(false);
  const [all, setAll] = useState(false);
  /** The heights shown, held still while a keyframe is dragged. */
  const [held, setHeld] = useState<[number, number] | null>(null);
  useEffect(() => {
    if (!box.current || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => setRoom({ w: Math.max(200, e.contentRect.width), h: Math.max(120, e.contentRect.height) }));
    ro.observe(box.current);
    return () => ro.disconnect();
    // The field is there only while a layer with keyframes is picked.
  }, [Boolean(layer && tracks.length)]); // eslint-disable-line react-hooks/exhaustive-deps
  const track = tracks.find((x) => x.path === picked?.path) ?? tracks.find((x) => x.keys.length > 1) ?? tracks[0];
  const stretch = layer?.stretch || 1;
  const start = layer?.start ?? 0;
  const toComp = (k: number) => k * stretch + start;
  const toKey = (s: number) => (s - start) / stretch;
  const now = toKey(t);
  const keys = track?.keys ?? [];
  const count = channelsOf(keys);
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;
  const at = keys.findIndex((k) => picked?.t !== undefined && near(k.t, picked.t));
  // The keyframe picked, or the one the playhead has passed: its ease is the one the list sets.
  const lead = at >= 0 ? at : Math.max(0, keys.reduce((n, k, i) => (k.t <= now + 1e-6 ? i : n), 0));
  const leg = Math.min(lead, keys.length - 2);
  const key = keys[lead];
  const ease = keys[Math.max(0, leg)]?.e;

  // ---- Pixels ----
  const wide = room.w - LEFT;
  const span = (wide - 2 * LANE_PAD) * zoom;
  const X = (s: number) => LANE_PAD + (s / comp.duration) * span - from;
  const timeAt = (x: number) => ((x - LANE_PAD + from) / span) * comp.duration;
  const most = Math.max(0, span + 2 * LANE_PAD - wide);
  useEffect(() => setFrom((f) => clamp(f, 0, most)), [most]);
  const tall = room.h - RULER;
  const prop = useMemo((): Keyed<unknown> => ({ k: keys, ...(track?.even ? { even: true } : {}) }), [keys, track?.even]);
  const STEPS = 260;
  /** Each channel's value (or how fast it changes) at even steps over the whole of the motion. */
  const lines = useMemo(() => {
    const read = (p: Track): number[][] => {
      const n = channelsOf(p.keys);
      const own: Keyed<unknown> = { k: p.keys, ...(p.even ? { even: true } : {}) };
      const steps = Array.from({ length: STEPS + 1 }, (_, i) => toKey((i / STEPS) * comp.duration));
      if (!n) return [steps.map((s) => { const i = p.keys.findIndex((k) => k.t > s); if (i === 0) return 0; if (i < 0) return p.keys.length - 1; const [a, b] = [p.keys[i - 1], p.keys[i]]; return i - 1 + (a.e === 'hold' ? 0 : easeAt(a.e, (s - a.t) / (b.t - a.t))); })];
      const values = steps.map((s) => valueOf(own, s));
      return Array.from({ length: n }, (_, c) => values.map((v) => part(v, c)));
    };
    return new Map(tracks.map((p) => [p.path, read(p)]));
  }, [tracks, comp.duration, start, stretch]); // eslint-disable-line react-hooks/exhaustive-deps
  const own = track ? lines.get(track.path)! : [];
  const pace = useMemo(() => {
    const dt = comp.duration / STEPS;
    return own.length ? [own[0].map((_, i) => Math.hypot(...own.map((c) => (c[Math.min(STEPS, i + 1)] - c[Math.max(0, i - 1)]) / (2 * dt))))] : [];
  }, [own, comp.duration]);
  const shown = speed ? pace : own;
  const fit = useMemo((): [number, number] => {
    const v = shown.flat().filter(Number.isFinite);
    let [lo, hi] = [Math.min(...v), Math.max(...v)];
    if (!v.length) return [0, 1];
    if (hi - lo < 1e-6) [lo, hi] = [lo - Math.max(1, Math.abs(lo) * 0.2), hi + Math.max(1, Math.abs(hi) * 0.2)];
    const pad = (hi - lo) * 0.14;
    return [lo - pad, hi + pad];
  }, [shown]);
  const [lo, hi] = held ?? fit;
  const Y = (v: number) => RULER + 6 + (1 - (v - lo) / (hi - lo)) * (tall - 14);
  const valueAt = (y: number) => lo + (1 - (y - RULER - 6) / (tall - 14)) * (hi - lo);
  const draw = (values: number[], y: (v: number) => number) => values.map((v, i) => `${i ? 'L' : 'M'}${X((i / STEPS) * comp.duration).toFixed(1)} ${y(v).toFixed(1)}`).join('');
  /** Round numbers up the side. */
  const levels = useMemo(() => {
    const raw = (hi - lo) / Math.max(2, Math.floor(tall / 42));
    const base = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 5, 10].map((m) => m * base).find((m) => m >= raw) ?? base * 10;
    return Array.from({ length: Math.floor(hi / step) - Math.ceil(lo / step) + 1 }, (_, n) => (Math.ceil(lo / step) + n) * step);
  }, [lo, hi, tall]);
  const said = (v: number) => (Math.abs(v) >= 10000 ? `${fmt(v / 1000)}k` : String(Number(v.toFixed(hi - lo < 2 ? 2 : hi - lo < 20 ? 1 : 0))));

  // ---- Hands ----
  const local = (e: { clientX: number; clientY: number }) => {
    const b = box.current!.getBoundingClientRect();
    return [e.clientX - b.left - LEFT, e.clientY - b.top] as const;
  };
  const follow = (e: React.PointerEvent, step: (x: number, y: number, ev: PointerEvent) => void, end?: () => void) => {
    e.preventDefault();
    e.stopPropagation();
    onGrab();
    const run = (ev: PointerEvent) => step(...local(ev), ev);
    const stop = () => {
      window.removeEventListener('pointermove', run);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
      setHeld(null);
      end?.();
    };
    window.addEventListener('pointermove', run);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
  };
  const latest = useRef({ keys, commit });
  latest.current = { keys, commit };
  const frame = (s: number) => Math.round(s * comp.fps) / comp.fps;
  const round = (v: number) => Math.round(v * (hi - lo < 20 ? 100 : 10)) / (hi - lo < 20 ? 100 : 10);
  const dragKey = (e: React.PointerEvent, n: number, c: number) => {
    if (!layer || !track || e.button !== 0) return;
    const k = keys[n];
    onPick({ path: track.path, t: k.t });
    const [x0, y0] = local(e);
    let here = k.t;
    let moved = false;
    setHeld([lo, hi]);
    follow(e, (x, y, ev) => {
      if (!moved && Math.hypot(x - x0, y - y0) < 3) return;
      moved = true;
      // Shift keeps to the way it has gone furthest: only the time, or only the value.
      const only = ev.shiftKey ? (Math.abs(x - x0) > Math.abs(y - y0) ? 'time' : 'value') : null;
      const list = latest.current.keys;
      const me = list.findIndex((q) => near(q.t, here));
      if (me < 0) return;
      const gap = 1 / comp.fps / Math.abs(stretch);
      const to = only === 'value' ? here : clamp(toKey(frame(timeAt(X(toComp(k.t)) + x - x0))), (list[me - 1]?.t ?? -Infinity) + gap, (list[me + 1]?.t ?? Infinity) - gap);
      const ops: CompOp[] = [];
      if (!near(to, here)) ops.push({ op: 'moveKey', layer: layer.id, path: track.path, t: here, to });
      if (count && !speed && only !== 'time') {
        const v = round(valueAt(Y(part(k.v, c)) + y - y0));
        const old = list[me].v;
        if (part(old, c) !== v) ops.push({ op: 'key', layer: layer.id, path: track.path, t: to, v: Array.isArray(old) ? old.map((q, d) => (d === c ? v : q)) : v });
      }
      if (!ops.length) return;
      here = to;
      latest.current.commit(ops);
      onPick({ path: track.path, t: to });
    });
  };
  const setEase = (e: Ease) => {
    if (!layer || !track || leg < 0) return;
    const clean = easeOf(e) ?? 'linear';
    if (all) commit([{ op: 'set', layer: layer.id, path: `${track.path}.k`, value: keys.map((k, n) => (n < keys.length - 1 ? { ...k, e: clean } : k)) }]);
    else commit([{ op: 'key', layer: layer.id, path: track.path, t: keys[leg].t, e: clean }]);
  };
  const dragHandle = (e: React.PointerEvent, side: 0 | 1, c: number) => {
    const [a, b] = [keys[leg], keys[leg + 1]];
    const [va, vb] = [part(a.v, c), part(b.v, c)];
    const begin = Array.isArray(ease) ? ease : ([0, 0, 1, 1] as const);
    setHeld([lo, hi]);
    follow(e, (x, y) => {
      const next = [...begin] as [number, number, number, number];
      next[side * 2] = Math.round(clamp((toKey(timeAt(x)) - a.t) / (b.t - a.t), 0, 1) * 1000) / 1000;
      if (Math.abs(vb - va) > 1e-6) next[side * 2 + 1] = Math.round(clamp((valueAt(y) - va) / (vb - va), -3, 4) * 1000) / 1000;
      setEase(next);
    });
  };
  const wheel = useRef<(e: WheelEvent) => void>(() => {});
  wheel.current = (e) => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) {
      const [x] = local(e);
      const s = timeAt(x);
      const next = clamp(zoom * (e.deltaY < 0 ? 1.2 : 1 / 1.2), 1, 24);
      setZoom(next);
      setFrom(clamp(LANE_PAD + (s / comp.duration) * (wide - 2 * LANE_PAD) * next - x, 0, Math.max(0, (wide - 2 * LANE_PAD) * next + 2 * LANE_PAD - wide)));
    } else setFrom((f) => clamp(f + (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY), 0, most));
  };
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const run = (e: WheelEvent) => wheel.current(e);
    el.addEventListener('wheel', run, { passive: false });
    return () => el.removeEventListener('wheel', run);
  }, [Boolean(layer && tracks.length)]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!layer || !tracks.length)
    return (
      <div className="ms-none">
        <b>{layer ? `${layer.name || nicePath(layer.type)} has no keyframes` : 'No layer picked'}</b>
        <span>{layer ? 'Go to a time and click ◆ beside a setting in the Inspector, then again at another time: its curve is drawn here.' : 'Pick a layer among the nodes or above.'}</span>
      </div>
    );

  const colorOf = (c: number) => (count > 1 ? COLORS[c] : ACCENT);
  const handled = !speed && count > 0 && leg >= 0 && keys.length > 1 && !isSpringy(ease) && ease !== 'hold' && !track!.even;
  // Handles stand on the channel that goes furthest between the two.
  const main = handled ? Array.from({ length: count }, (_, c) => c).sort((a, b) => Math.abs(part(keys[leg + 1].v, b) - part(keys[leg].v, b)) - Math.abs(part(keys[leg + 1].v, a) - part(keys[leg].v, a)))[0] : 0;
  const bend = Array.isArray(ease) ? ease : ([0, 0, 1, 1] as const);
  const shownValue = propAt(prop as never, undefined as never, { t: now }) as unknown;
  return (
    <div className="ms-spline">
      <div className="ms-spline-list custom-scrollbar" role="listbox" aria-label="Settings with keyframes">
        {tracks.map((p, n) => {
          const v = valueOf({ k: p.keys, ...(p.even ? { even: true } : {}) }, now);
          return (
            <button key={p.path} type="button" role="option" aria-selected={p === track} onClick={() => onPick({ path: p.path })} title={`${nicePath(p.path, layer)}: ${p.keys.length} keyframe${p.keys.length === 1 ? '' : 's'}`}>
              <i style={{ background: DOTS[n % DOTS.length] }} />
              <span>{nicePath(p.path, layer)}</span>
              <code>{typeof v === 'number' ? fmt(v) : Array.isArray(v) && v.every((x) => typeof x === 'number') ? v.slice(0, 2).map((x) => fmt(x)).join(' ') : ''}</code>
            </button>
          );
        })}
      </div>
      <div className="ms-spline-main">
        <div className="ms-curve-head">
          <b>{nicePath(track!.path, layer)}</b>
          {count > 1 && (
            <span className="ms-axes" aria-hidden="true">
              {Array.from({ length: count }, (_, c) => (
                <i key={c} style={{ color: COLORS[c] }}>
                  {AXES[c]}
                </i>
              ))}
            </span>
          )}
          {key && (
            <span className="ms-key-box" title="The picked keyframe: its time in seconds, and its value">
              <NumIn label="Keyframe time" v={Math.round(toComp(key.t) * 1000) / 1000} onV={(s) => { const to = clamp(toKey(frame(s)), (keys[lead - 1]?.t ?? -Infinity) + 1 / comp.fps, (keys[lead + 1]?.t ?? Infinity) - 1 / comp.fps); commit([{ op: 'moveKey', layer: layer.id, path: track!.path, t: key.t, to }]); onPick({ path: track!.path, t: to }); }} w="w-14" drag={1 / comp.fps} />
              <em>s</em>
              {Array.from({ length: count }, (_, c) => (
                <NumIn key={c} label={`Keyframe value${count > 1 ? ` ${AXES[c]}` : ''}`} v={part(key.v, c)} onV={(v) => commit([{ op: 'key', layer: layer.id, path: track!.path, t: key.t, v: Array.isArray(key.v) ? key.v.map((q, d) => (d === c ? v : q)) : v }])} w="w-14" />
              ))}
            </span>
          )}
          <span className="flex-1" />
          {keys.length > 2 && (
            <label title="An ease picked goes on every keyframe of this setting">
              <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> All keys
            </label>
          )}
          <span role="group" aria-label="What the curve shows" className="ms-choice">
            <button type="button" aria-pressed={!speed} onClick={() => setSpeed(false)}>Value</button>
            <button type="button" aria-pressed={speed} title="How fast it changes" onClick={() => setSpeed(true)}>Speed</button>
          </span>
          <button type="button" className="ms-mini" title="Show the whole of it" aria-label="Show the whole of it" disabled={zoom === 1} onClick={() => { setZoom(1); setFrom(0); }}>
            <Maximize2 />
          </button>
        </div>
        <div className="ms-spline-body">
          <div
            ref={box}
            className="ms-spline-field"
            title=""
            onPointerDown={(e) => {
              const [x, y] = local(e);
              if (x < 0) return;
              if (y < RULER) {
                onSeek(timeAt(x));
                follow(e, (mx) => onSeek(timeAt(mx)));
              }
            }}
            onDoubleClick={(e) => {
              const [x, y] = local(e);
              if (x < 0 || y < RULER || speed) return;
              const when = toKey(frame(clamp(timeAt(x), 0, comp.duration)));
              if (keys.some((k) => near(k.t, when))) return;
              commit([{ op: 'key', layer: layer.id, path: track!.path, t: when, v: keyedAt(keys, when), ...(leg >= 0 && keys[leg].e ? { e: keys[leg].e } : {}) }]);
              onPick({ path: track!.path, t: when });
            }}
          >
            <svg width={room.w} height={room.h} role="img" aria-label={`${nicePath(track!.path, layer)} over time`}>
              <defs>
                <clipPath id="ms-spline-clip">
                  <rect x={0} y={0} width={wide} height={room.h} />
                </clipPath>
                <linearGradient id="ms-spline-under" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor={ACCENT} stopOpacity={0.2} />
                  <stop offset="1" stopColor={ACCENT} stopOpacity={0} />
                </linearGradient>
              </defs>
              {levels.map((v) => (
                <g key={v}>
                  <line x1={LEFT} x2={room.w} y1={Y(v)} y2={Y(v)} stroke="#fff" strokeOpacity={Math.abs(v) < 1e-9 ? 0.16 : 0.06} />
                  {Y(v) > RULER + 8 && Y(v) < room.h - 3 && (
                    <text x={LEFT - 7} y={Y(v) + 3.5} textAnchor="end">
                      {count ? said(v) : v % 1 ? '' : v + 1}
                    </text>
                  )}
                </g>
              ))}
              <g transform={`translate(${LEFT} 0)`} clipPath="url(#ms-spline-clip)">
                {tracks.map((p, n) =>
                  p === track || speed
                    ? null
                    : lines.get(p.path)!.map((v, c) => {
                        const [a, b] = [Math.min(...v), Math.max(...v)];
                        const y = (q: number) => RULER + 14 + (1 - (b - a < 1e-9 ? 0.5 : (q - a) / (b - a))) * (tall - 30);
                        return (
                          <g key={p.path + c}>
                            <path d={draw(v, y)} fill="none" stroke={DOTS[n % DOTS.length]} strokeOpacity={0.24} strokeWidth={1.25} />
                            <path d={draw(v, y)} fill="none" stroke="transparent" strokeWidth={9} onPointerDown={(e) => { e.stopPropagation(); onPick({ path: p.path }); }}>
                              <title>{nicePath(p.path, layer)}: click to pick it</title>
                            </path>
                          </g>
                        );
                      }),
                )}
                {shown.length === 1 && <path d={`${draw(shown[0], Y)}L${X(comp.duration)} ${room.h}L${X(0)} ${room.h}Z`} fill="url(#ms-spline-under)" />}
                {shown.map((v, c) => (
                  <path key={c} d={draw(v, Y)} fill="none" stroke={speed ? '#5fd6c4' : colorOf(c)} strokeWidth={2} strokeLinejoin="round" />
                ))}
                <line x1={X(t)} x2={X(t)} y1={RULER} y2={room.h} stroke="#e5484d" />
                {!speed &&
                  shown.map((v, c) => {
                    const y = Y(count ? part(shownValue, c) : v[Math.round((clamp(t, 0, comp.duration) / comp.duration) * STEPS)]);
                    return Number.isFinite(y) && <circle key={c} cx={X(t)} cy={y} r={3} fill="#e5484d" />;
                  })}
                {handled &&
                  ([0, 1] as const).map((side) => {
                    const [a, b] = [keys[leg], keys[leg + 1]];
                    const [va, vb] = [part(a.v, main), part(b.v, main)];
                    const [hx, hy] = [X(toComp(a.t + bend[side * 2] * (b.t - a.t))), Y(va + bend[side * 2 + 1] * (vb - va))];
                    const k = side ? b : a;
                    return (
                      <g key={side}>
                        <line x1={X(toComp(k.t))} y1={Y(part(k.v, main))} x2={hx} y2={hy} stroke="#ffd27a" strokeOpacity={0.8} />
                        <circle cx={hx} cy={hy} r={4} fill="#1b1c20" stroke="#ffd27a" strokeWidth={1.5} />
                        <circle cx={hx} cy={hy} r={11} fill="transparent" style={{ cursor: 'grab' }} data-handle={side} onPointerDown={(e) => dragHandle(e, side, main)}>
                          <title>Drag to shape the ease</title>
                        </circle>
                      </g>
                    );
                  })}
                {keys.map((k, n) =>
                  Array.from({ length: Math.max(1, count) }, (_, c) => {
                    const x = X(toComp(k.t));
                    const y = speed ? room.h - 9 : Y(count ? part(k.v, c) : n);
                    if (speed && c) return null;
                    const on = n === lead;
                    return (
                      <g key={`${k.t} ${c}`}>
                        <rect x={x - 4} y={y - 4} width={8} height={8} rx={1} transform={`rotate(45 ${x} ${y})`} fill={on ? '#fff' : speed ? '#5fd6c4' : colorOf(c)} stroke={on ? colorOf(c) : '#0c0d0f'} strokeWidth={on ? 2 : 1} />
                        <rect x={x - 9} y={y - 9} width={18} height={18} fill="transparent" style={{ cursor: 'move' }} data-key={`${n}.${c}`} onPointerDown={(e) => dragKey(e, n, c)} onDoubleClick={(e) => e.stopPropagation()} onContextMenu={(e) => { e.preventDefault(); commit([{ op: 'unkey', layer: layer.id, path: track!.path, t: k.t }]); }}>
                          <title>{`${timeSaid(toComp(k.t), comp.fps, comp.duration)}${count ? ` · ${count > 1 ? `${AXES[c]} ` : ''}${fmt(part(k.v, c))}` : ''}\nDrag it · Shift: one way only · right-click takes it off`}</title>
                        </rect>
                      </g>
                    );
                  }),
                )}
              </g>
              <rect x={0} y={0} width={room.w} height={RULER} className="ms-spline-top" />
            </svg>
            <div className="ms-ruler" style={{ left: LEFT, height: RULER }} aria-hidden="true">
              <Ticks duration={comp.duration} fps={comp.fps} width={span} timeX={X} />
              <u style={{ left: X(t) }} />
            </div>
          </div>
          {keys.length > 1 && (
            <EaseList
              ease={ease}
              onEase={setEase}
              length={(keys[leg + 1].t - keys[leg].t) * Math.abs(stretch)}
              longest={((keys[leg + 2]?.t ?? Math.max(toKey(comp.duration), keys[leg + 1].t)) - keys[leg].t) * Math.abs(stretch) - (keys[leg + 2] ? 1 / comp.fps : 0)}
              onLength={(s) => {
                const gap = 1 / comp.fps / Math.abs(stretch);
                const to = clamp(keys[leg].t + s / Math.abs(stretch), keys[leg].t + gap, (keys[leg + 2]?.t ?? Infinity) - gap);
                commit([{ op: 'moveKey', layer: layer.id, path: track!.path, t: keys[leg + 1].t, to }]);
                if (lead === leg + 1) onPick({ path: track!.path, t: to });
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
};
