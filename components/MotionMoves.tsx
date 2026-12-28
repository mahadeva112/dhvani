import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PlainSelect } from './PlainSelect';
import { InspectorToggle } from './InspectorCard';
import { RowTail, type KeyControl } from './RowTail';
import { Group, NumIn, fmt, nice } from './MotionParts';
import { filled } from './rangeFill';
import { clamp, clock } from './MotionWorkspace';
import type { Comp, Cue, Ease, Key, Keyed, Layer, Moves, PathData, ShapeItem, Vec } from '../services/comp/model.ts';
import type { CompOp } from '../services/comp/ops.ts';
import { EASES, easeAt, isKeyed, isSpringy, propAt, sortKeys, valueOf } from '../services/comp/value.ts';
import { isBentWay, isPlace, wayPoints } from '../services/comp/motionPath.ts';
import { SHAPE_NAMES, namedShape, type ShapeName } from '../services/comp/shapeLibrary.ts';
import { pathBounds, tracePath } from '../services/comp/path.ts';
import { shapePaths } from '../services/comp/shapes.ts';
import { ORDERS, gapOf, hasMotion, paceOf, type Order } from '../services/comp/several.ts';
import { heardOf, shownWord, type SaidWordAt } from '../services/comp/heard.ts';
import { compTime } from '../services/comp/render.ts';
import { affine, invertAffine } from '../services/comp/mat.ts';

/*
 * Motion's newer hands (docs/motion-comp-engine.md): the way a layer takes
 * bent on the picture, a shape that turns into another, springs, several
 * layers one after another, and layers that move with the music and come in
 * on a word. Each changes the comp by the same operations the AI tools use.
 */

type Commit = (ops: CompOp[]) => void;
export interface Fold {
  open: Record<string, boolean>;
  setOpen: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
}

/** One settings row like the Inspector's others: its name, its control, then ◆ and ↺. */
export const Row: React.FC<{ label: string; tip?: string; changed?: boolean; keyed?: KeyControl | null; onReset?: () => void; resetTip?: string; tall?: boolean; children: React.ReactNode }> = ({ label, tip, changed = false, keyed, onReset, resetTip, tall, children }) => (
  <div className="ms-prop">
    <div data-tall={tall}>
      <span className="ms-prop-name" data-changed={changed} title={tip ?? label}>
        {label}
      </span>
      <span className="ms-value">{children}</span>
      <RowTail label={label} keyed={keyed} changed={changed} onReset={onReset} resetTip={resetTip} />
    </div>
  </div>
);
/** Two to five choices side by side. */
export function Choice<T extends string>({ label, value, options, onPick }: { label: string; value: T; options: readonly (readonly [T, string, string?])[]; onPick: (v: T) => void }) {
  return (
    <span role="group" aria-label={label} className="ms-choice">
      {options.map(([id, text, tip]) => (
        <button key={id} type="button" aria-pressed={id === value} title={tip} onClick={() => id !== value && onPick(id)}>
          {text}
        </button>
      ))}
    </span>
  );
}
export const Slide: React.FC<{ label: string; v: number; from: number; to: number; step: number; unit?: string; onV: (n: number) => void }> = ({ label, v, from, to, step, unit, onV }) => (
  <>
    <input type="range" style={filled(v, from, to)} aria-label={label} min={from} max={to} step={step} value={clamp(v, from, to)} onChange={(e) => onV(Number(e.target.value))} />
    <NumIn label={label} v={v} onV={onV} drag={step} />
    {unit && <span className="ms-unit">{unit}</span>}
  </>
);
export const TAIL = (label: string) => <RowTail label={label} />;

// ---- The way a layer takes -------------------------------------------------------

const wayOf = (l: Layer): Keyed<Vec> | null => {
  const p = l.transform?.position;
  return isKeyed(p) && p.k.length > 1 && p.k.every((k) => isPlace(k.v)) ? { ...p, k: sortKeys(p.k) } : null;
};

export const PathCard: React.FC<Fold & { layer: Layer; commit: Commit }> = ({ layer, commit, open, setOpen }) => {
  const way = wayOf(layer);
  const set = (path: string, value: unknown): CompOp => ({ op: 'set', layer: layer.id, path, value });
  if (!way)
    return (
      <Group open={open} setOpen={setOpen} id="way" label="Path" tail={TAIL('Path')}>
        <p>Give Position two keyframes or more. The way between them can then be bent here and on the picture.</p>
      </Group>
    );
  const bent = isBentWay(way.k);
  return (
    <Group open={open} setOpen={setOpen} id="way" label="Path" tail={TAIL('Path')}>
      <Row label="Line" changed={bent} onReset={() => commit([{ op: 'way', layer: layer.id, way: 'straight' }])}>
        <Choice
          label="Line"
          value={bent ? 'curved' : 'straight'}
          options={[['straight', 'Straight'], ['curved', 'Curved', 'One smooth way through every keyframe; bend it by the round handles on the picture']] as const}
          onPick={(way) => commit([{ op: 'way', layer: layer.id, way }])}
        />
      </Row>
      <Row label="Turn along it" tip="Faces the way it goes" changed={Boolean(layer.orient)} onReset={() => commit([set('orient', null), set('orientAngle', null)])}>
        <InspectorToggle label="Turn along it" on={Boolean(layer.orient)} onChange={(on) => commit([set('orient', on || null)])} />
      </Row>
      {layer.orient && (
        <Row label="Angle" tip="Which side of it goes first: 90 for a thing drawn pointing up" changed={Boolean(layer.orientAngle)} onReset={() => commit([set('orientAngle', null)])}>
          <Slide label="Angle" v={layer.orientAngle ?? 0} from={-180} to={180} step={1} unit="°" onV={(n) => commit([set('orientAngle', n || null)])} />
        </Row>
      )}
      {way.k.length > 2 && (
        <Row label="Speed" changed={Boolean(way.even)} onReset={() => commit([{ op: 'way', layer: layer.id, even: false }])}>
          <Choice
            label="Speed"
            value={way.even ? 'even' : 'keys'}
            options={[['keys', 'Key by key', 'Each keyframe is reached at its own time, with its own ease'], ['even', 'Even all the way', "One speed curve, the first keyframe's, from the first to the last"]] as const}
            onPick={(v) => commit([{ op: 'way', layer: layer.id, even: v === 'even' }])}
          />
        </Row>
      )}
      {bent && (
        <Row label="Bends">
          <button type="button" className="ms-tab ms-small" title="Every handle as Curved first made it" onClick={() => commit([{ op: 'way', layer: layer.id, way: 'curved' }])}>
            Smooth it again
          </button>
        </Row>
      )}
    </Group>
  );
};

/** The way on the picture: the line, a dot for every frame, and handles to bend it by. */
export const WayOverlay: React.FC<{ comp: Comp; layer: Layer; parent: number[] | null; k: number; at: number; onStart: () => void; onOps: (ops: CompOp[]) => void; onGo: (seconds: number) => void }> = ({ comp, layer, parent, k, at, onStart, onOps, onGo }) => {
  const way = wayOf(layer);
  const m = useMemo(() => (parent ? affine(parent as never) : [1, 0, 0, 1, 0, 0]), [parent]);
  const drawn = useMemo(() => {
    if (!way) return null;
    const first = way.k[0].t;
    const last = way.k[way.k.length - 1].t;
    const step = 1 / (comp.fps * Math.abs(layer.stretch || 1));
    const count = Math.min(600, Math.round((last - first) / step));
    return { line: wayPoints(way.k), dots: Array.from({ length: count + 1 }, (_, n) => valueOf(way, first + ((last - first) * n) / Math.max(1, count))) };
  }, [layer.transform?.position, layer.stretch, comp.fps]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!way || !drawn) return null;
  const on = ([x, y]: Vec): [number, number] => [(m[0] * x + m[2] * y + m[4]) * k, (m[1] * x + m[3] * y + m[5]) * k];
  const back = invertAffine(m as never);
  const under = (ev: React.PointerEvent): [number, number] => {
    const b = (ev.currentTarget as SVGElement).ownerSVGElement!.getBoundingClientRect();
    const [x, y] = [(ev.clientX - b.left) / k, (ev.clientY - b.top) / k];
    return [back[0] * x + back[2] * y + back[4], back[1] * x + back[3] * y + back[5]];
  };
  const round = (x: number) => Math.round(x * 10) / 10;
  const change = (n: number, patch: { v?: Vec; i?: Vec; o?: Vec }) => onOps([{ op: 'key', layer: layer.id, path: 'transform.position', t: way.k[n].t, ...patch }]);
  /** A handle pulled: the one across from it stays in line with it, so the way has no corner there; Alt moves it alone. */
  const pull = (n: number, side: 'i' | 'o', to: [number, number], alone: boolean) => {
    const key = way.k[n];
    const v = key.v.map((x, d) => (d < 2 ? round(to[d] - x) : (key[side]?.[d] ?? 0)));
    const other = side === 'i' ? 'o' : 'i';
    const across = key[other];
    const has = side === 'i' ? n < way.k.length - 1 : n > 0;
    const len = Math.hypot(v[0], v[1]) || 1;
    const keep = across ? Math.hypot(across[0], across[1]) : 0;
    change(n, { [side]: v, ...(has && !alone && keep > 0 ? { [other]: v.map((x, d) => (d < 2 ? round((-x / len) * keep) : (across?.[d] ?? 0))) } : {}) });
  };
  const hold = {
    onPointerDown: (ev: React.PointerEvent) => {
      ev.stopPropagation();
      ev.currentTarget.setPointerCapture(ev.pointerId);
      onStart();
    },
  };
  const held = (ev: React.PointerEvent) => ev.currentTarget.hasPointerCapture(ev.pointerId);
  const grab = { pointerEvents: 'all' as const, cursor: 'grab' };
  return (
    <g data-way="">
      <polyline points={drawn.line.map((p) => on(p).join(',')).join(' ')} fill="none" stroke="#8f9af5" strokeWidth={1.5} />
      {drawn.dots.map((p, n) => {
        const [x, y] = on(p);
        return <circle key={n} cx={x} cy={y} r={1.6} fill="#c9cffb" />;
      })}
      {way.k.map((key, n) => {
        const [x, y] = on(key.v);
        const here = Math.abs(key.t - at) < 0.5 / comp.fps;
        return (
          <g key={key.t}>
            {(['i', 'o'] as const).map((side) => {
              const h = key[side];
              if (!h || (!h[0] && !h[1]) || (side === 'i' ? n === 0 : n === way.k.length - 1)) return null;
              const [hx, hy] = on(key.v.map((v, d) => v + (h[d] ?? 0)));
              return (
                <g key={side}>
                  <line x1={x} y1={y} x2={hx} y2={hy} stroke="#ffffff99" />
                  <circle cx={hx} cy={hy} r={4.5} fill="#fff" />
                  <circle
                    cx={hx}
                    cy={hy}
                    r={11}
                    fill="transparent"
                    style={grab}
                    data-way-handle={`${side}${n}`}
                    {...hold}
                    onPointerMove={(ev) => held(ev) && pull(n, side, under(ev), ev.altKey)}
                    onDoubleClick={() => { onStart(); onOps([{ op: 'key', layer: layer.id, path: 'transform.position', t: key.t, [side]: null }]); }}
                  >
                    <title>Drag to bend the way · Alt: this side alone · double-click takes it off</title>
                  </circle>
                </g>
              );
            })}
            <rect x={x - 4.5} y={y - 4.5} width={9} height={9} fill={here ? '#fff' : '#5866e0'} stroke={here ? '#5866e0' : '#fff'} strokeWidth={1.5} />
            <rect
              x={x - 10}
              y={y - 10}
              width={20}
              height={20}
              fill="transparent"
              style={{ pointerEvents: 'all', cursor: 'move' }}
              data-way-key={n}
              onPointerDown={(ev) => {
                hold.onPointerDown(ev);
                onGo(compTime(layer, key.t));
              }}
              onPointerMove={(ev) => {
                if (!held(ev)) return;
                const to = under(ev);
                if (ev.altKey) pull(n, n === 0 ? 'o' : n === way.k.length - 1 ? 'i' : 'o', to, !key.i || !key.o);
                else change(n, { v: key.v.map((v, d) => (d < 2 ? round(to[d]) : v)) });
              }}
            >
              <title>Keyframe at {fmt(key.t)} s: drag to move it · Alt + drag pulls a handle out</title>
            </rect>
          </g>
        );
      })}
    </g>
  );
};

// ---- Shapes ------------------------------------------------------------------------

/** Where in a layer's contents its first outline is, and what it is now. */
export const outlineOf = (l: Layer): { path: string; item: ShapeItem } | null => {
  const walk = (items: ShapeItem[], base: string): { path: string; item: ShapeItem } | null => {
    for (const [n, it] of items.entries()) {
      if (['path', 'rect', 'ellipse', 'star'].includes(it.ty)) return { path: `${base}.${n}`, item: it };
      if (it.ty === 'group' && !it.hidden) {
        const inside = walk(it.items ?? [], `${base}.${n}.items`);
        if (inside) return inside;
      }
    }
    return null;
  };
  return l.shapes ? walk(l.shapes, 'shapes') : null;
};
const svgOf = (p: PathData): string => {
  const out: string[] = [];
  const f = (...n: number[]) => n.map((x) => Math.round(x * 100) / 100).join(' ');
  tracePath({ moveTo: (x, y) => out.push(`M${f(x, y)}`), lineTo: (x, y) => out.push(`L${f(x, y)}`), bezierCurveTo: (...n) => out.push(`C${f(...n)}`), closePath: () => out.push('Z') }, p);
  return out.join('');
};
const ICONS = new Map<ShapeName, string>();
const iconOf = (name: ShapeName) => {
  if (!ICONS.has(name)) ICONS.set(name, svgOf(namedShape(name, 20)));
  return ICONS.get(name)!;
};
const EMPTY: PathData = { v: [], i: [], o: [], c: false };

export const ShapeCard: React.FC<Fold & { comp: Comp; layer: Layer; at: number; commit: Commit; onGo: (seconds: number) => void }> = ({ comp, layer, at, commit, onGo, open, setOpen }) => {
  const found = outlineOf(layer);
  if (!found) return null;
  const { path, item } = found;
  const prop = item.ty === 'path' ? item.path : undefined;
  const keys: Key<PathData>[] = isKeyed(prop) ? sortKeys(prop.k) : [];
  const near = (t: number) => Math.abs(t - at) < 0.5 / comp.fps;
  const here = keys.findIndex((k) => near(k.t));
  const now: PathData = item.ty === 'path' ? propAt(prop, EMPTY, { t: at }) : (shapePaths([item], { t: at })[0] ?? EMPTY);
  const box = pathBounds([now]);
  const size = Math.max(box.w, box.h) || 300;
  const middle = [box.x + box.w / 2, box.y + box.h / 2].map((x) => Math.round(x * 10) / 10);
  const isNow = (name: ShapeName) => {
    const s = namedShape(name, size, middle);
    return s.v.length === now.v.length && s.v.every((q, n) => Math.hypot(q[0] - now.v[n][0], q[1] - now.v[n][1]) < size * 0.01 + 0.2);
  };
  const pick = (name: ShapeName) => {
    const v = namedShape(name, size, middle);
    if (item.ty !== 'path') return commit([{ op: 'set', layer: layer.id, path, value: { ty: 'path', path: v } }]);
    if (!keys.length) return commit([{ op: 'set', layer: layer.id, path: `${path}.path`, value: v }]);
    commit([{ op: 'key', layer: layer.id, path: `${path}.path`, t: here >= 0 ? keys[here].t : at, v, turn: 0, ...(here < 0 ? { e: EASES.easeInOut } : {}) }]);
  };
  const key: KeyControl = {
    state: !keys.length ? 'none' : here >= 0 ? 'on' : 'off',
    onToggle: () => {
      const to = `${path}.path`;
      if (here >= 0) return commit([{ op: 'unkey', layer: layer.id, path: to, t: keys[here].t }]);
      commit([
        ...(item.ty === 'path' ? [] : [{ op: 'set' as const, layer: layer.id, path, value: { ty: 'path', path: now } }]),
        { op: 'key', layer: layer.id, path: to, t: at, v: now, turn: 0, e: EASES.easeInOut },
      ]);
    },
    onPrev: (() => { const k = [...keys].reverse().find((x) => x.t < at - 0.5 / comp.fps); return k ? () => onGo(compTime(layer, k.t)) : null; })(),
    onNext: (() => { const k = keys.find((x) => x.t > at + 0.5 / comp.fps); return k ? () => onGo(compTime(layer, k.t)) : null; })(),
  };
  // The change the playhead is in, or the one from the keyframe it stands on.
  const from = keys.length > 1 ? clamp(keys.filter((k) => k.t <= at + 0.5 / comp.fps).length - 1, 0, keys.length - 2) : -1;
  const turn = from >= 0 ? (keys[from].turn ?? 0) : 0;
  const nameOf = (k: Key<PathData>) => {
    const b = pathBounds([k.v]);
    const n = SHAPE_NAMES.find((s) => { const q = namedShape(s, Math.max(b.w, b.h) || 1, [b.x + b.w / 2, b.y + b.h / 2]); return q.v.length === k.v.v.length && q.v.every((p, i) => Math.hypot(p[0] - k.v.v[i][0], p[1] - k.v.v[i][1]) < Math.max(b.w, b.h) * 0.01 + 0.2); });
    return n ? nice(n) : 'Drawn';
  };
  return (
    <Group open={open} setOpen={setOpen} id="shape" label="Shape" tail={TAIL('Shape')}>
      {keys.length > 0 && (
        <Row label="Keyframe">
          {keys.length <= 3 ? (
            <Choice label="Keyframe" value={here >= 0 ? String(here) : ''} options={keys.map((k, n) => [String(n), nameOf(k), `At ${clock(compTime(layer, k.t), comp.fps).slice(3)}: click to go there`] as const)} onPick={(n) => onGo(compTime(layer, keys[Number(n)].t))} />
          ) : (
            <PlainSelect aria-label="Keyframe" value={here >= 0 ? String(here) : ''} onChange={(e) => e.target.value && onGo(compTime(layer, keys[Number(e.target.value)].t))}>
              <option value="">Between keyframes</option>
              {keys.map((k, n) => (
                <option key={k.t} value={n}>
                  {clock(compTime(layer, k.t), comp.fps).slice(6)} {nameOf(k)}
                </option>
              ))}
            </PlainSelect>
          )}
        </Row>
      )}
      <Row label="Shape" keyed={key} tall>
        <span className="ms-shapes" role="group" aria-label="Shape">
          {SHAPE_NAMES.map((name) => (
            <button key={name} type="button" title={keys.length && here < 0 ? `${nice(name)}: a new keyframe here` : nice(name)} aria-label={nice(name)} aria-pressed={isNow(name)} onClick={() => pick(name)}>
              <svg viewBox="-13 -13 26 26" aria-hidden="true">
                <path d={iconOf(name)} />
              </svg>
            </button>
          ))}
        </span>
      </Row>
      {from >= 0 && (
        <Row label="Start point" tip="Where the next shape's outline begins: turn it when the change twists" changed={turn !== 0} onReset={() => commit([{ op: 'key', layer: layer.id, path: `${path}.path`, t: keys[from].t, turn: 0 }])}>
          <Slide label="Start point" v={turn} from={-50} to={50} step={1} unit="%" onV={(n) => commit([{ op: 'key', layer: layer.id, path: `${path}.path`, t: keys[from].t, turn: n }])} />
        </Row>
      )}
      <p>{keys.length > 1 ? 'Go to a time and pick a shape: it turns into it by then.' : keys.length ? 'Go to a later time and pick another shape: this one turns into it.' : 'For a shape that turns into another: ◆ keeps this one here, then go on in time and pick the next.'}</p>
    </Group>
  );
};

// ---- Eases, with springs -------------------------------------------------------------

const FIRST = ['linear', 'easeInOut', 'outCubic', 'outBack', 'spring', 'bounce'];
const LABELS: Record<string, string> = { linear: 'Straight', easeInOut: 'Ease in-out', outCubic: 'Ease out', outBack: 'Back', spring: 'Spring', bounce: 'Bounce', hold: 'Hold' };
const ALL = [...FIRST, ...Object.keys(EASES).filter((n) => !FIRST.includes(n))];
const mini = (e: Ease) => Array.from({ length: 33 }, (_, n) => `${(4 + n * 1.75).toFixed(1)},${(31 - 21 * (e === 'hold' ? (n === 32 ? 1 : 0) : easeAt(e, n / 32))).toFixed(1)}`).join(' ');
const isEase = (a: Ease | undefined, name: string) => {
  const e = EASES[name];
  if (isSpringy(a) || isSpringy(e)) return isSpringy(a) && isSpringy(e) && 'spring' in a === 'spring' in e;
  return JSON.stringify(a ?? 'linear') === JSON.stringify(e);
};

/** The ready eases as small curves to pick; over them a spring's own two sliders, and how long it takes. */
export const EaseList: React.FC<{
  ease: Ease | undefined;
  onEase: (e: Ease) => void;
  /** Seconds to the next keyframe, and how far that one may go. */
  length: number;
  longest: number;
  onLength: (s: number) => void;
}> = ({ ease, onEase, length, longest, onLength }) => {
  const springy = isSpringy(ease) ? ease : null;
  const count = springy ? ('spring' in springy ? springy.spring : springy.bounce) : 0;
  const set = (patch: { n?: number; strength?: number }) => {
    if (!springy) return;
    const n = Math.round(clamp(patch.n ?? count, 1, 12));
    const strength = clamp(patch.strength ?? springy.strength, 0, 100);
    onEase('spring' in springy ? { spring: n, strength } : { bounce: n, strength });
  };
  return (
    <div className="ms-ease-side custom-scrollbar">
      <div className="ms-ease-rows">
        {springy && (
          <>
            <label>
              <span>{'spring' in springy ? 'Swings' : 'Bounces'}</span>
              <Slide label={'spring' in springy ? 'Swings' : 'Bounces'} v={count} from={1} to={8} step={1} onV={(n) => set({ n })} />
            </label>
            <label>
              <span>Strength</span>
              <Slide label="Strength" v={springy.strength} from={0} to={100} step={1} onV={(strength) => set({ strength })} />
            </label>
          </>
        )}
        <label title="Seconds to the next keyframe">
          <span>Length</span>
          <Slide label="Length" v={Math.round(length * 100) / 100} from={0.05} to={Math.max(0.1, Math.round(longest * 100) / 100)} step={0.01} onV={onLength} />
        </label>
      </div>
      <div className="ms-eases" role="group" aria-label="Ease to the next keyframe">
        {ALL.map((n) => (
          <button key={n} type="button" aria-pressed={isEase(ease, n)} title={LABELS[n] ?? nice(n)} onClick={() => onEase(isEase(ease, n) && ease ? ease : EASES[n])}>
            <svg viewBox="0 0 64 40" aria-hidden="true">
              <polyline points={mini(EASES[n])} />
            </svg>
            {LABELS[n] ?? nice(n)}
          </button>
        ))}
      </div>
    </div>
  );
};

// ---- Several layers at once ------------------------------------------------------------

const ORDER_NAMES: Record<Order, string> = { first: 'First to last', last: 'Last to first', middle: 'From the middle', mixed: 'Mixed' };
export const SeveralCard: React.FC<Fold & { comp: Comp; layers: Layer[]; commit: Commit }> = ({ comp, layers, commit, open, setOpen }) => {
  const ids = layers.map((l) => l.id);
  const now = gapOf(comp, ids);
  const [order, setOrder] = useState<Order>(now.order ?? 'first');
  const shown = now.gap > 0 && now.order ? now.order : order;
  const pace = layers.every((l) => paceOf(l) === paceOf(layers[0])) ? paceOf(layers[0]) : null;
  const movers = layers.filter(hasMotion);
  const [as, setAs] = useState('');
  const from = movers.find((l) => l.id === as) ?? movers[0];
  const stagger = (gap: number, by = shown) => commit([{ op: 'stagger', layers: ids, gap: Math.round(clamp(gap, 0, 5) * 1000) / 1000, order: by }]);
  return (
    <>
      <Group open={open} setOpen={setOpen} id="stagger" label="One after another" tail={TAIL('One after another')}>
        <Row label="Gap" tip="Seconds between one layer coming in and the next" changed={now.gap > 0 || !now.order} onReset={() => stagger(0)} resetTip="All in together">
          <Slide label="Gap" v={now.gap} from={0} to={0.6} step={0.01} unit="s" onV={(n) => stagger(n)} />
        </Row>
        <Row label="Order">
          <PlainSelect
            aria-label="Order"
            value={shown}
            onChange={(e) => {
              const next = e.target.value as Order;
              setOrder(next);
              if (now.gap > 0 || !now.order) stagger(now.gap || 0.1, next);
            }}
          >
            {ORDERS.map((o) => (
              <option key={o} value={o}>
                {ORDER_NAMES[o]}
              </option>
            ))}
          </PlainSelect>
        </Row>
        <Row label="Speed" tip="Their own motion quicker or slower, from where each comes in" changed={pace !== 100} onReset={() => commit([{ op: 'speed', layers: ids, by: 100 }])}>
          <Slide label="Speed" v={pace ?? 100} from={25} to={300} step={5} unit="%" onV={(n) => commit([{ op: 'speed', layers: ids, by: clamp(n, 5, 2000) }])} />
        </Row>
      </Group>
      <Group open={open} setOpen={setOpen} id="same" label="Same motion" tail={TAIL('Same motion')}>
        {from ? (
          <>
            <Row label="As">
              <PlainSelect aria-label="As" value={from.id} onChange={(e) => setAs(e.target.value)}>
                {movers.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name || l.id}
                  </option>
                ))}
              </PlainSelect>
            </Row>
            <button type="button" className="ms-wide" title="The same keyframes on each, about its own place and size" onClick={() => commit([{ op: 'sameMotion', as: from.id, layers: ids.filter((x) => x !== from.id) }])}>
              Give it to the other {layers.length - 1}
            </button>
          </>
        ) : (
          <p>None of these moves yet: put keyframes on one, then give them to the rest here.</p>
        )}
      </Group>
      <p>Click one layer for its own settings.</p>
    </>
  );
};

// ---- With the music, the voice and the words ------------------------------------------------

export interface MotionHears {
  /** The words said over the comp, in its own seconds. */
  words: SaidWordAt[];
  /** Loudness 0-100, thirty times a second, or null when nothing sounds. */
  music: number[] | null;
  voice: number[] | null;
  beats: number[];
}
const CAN_HEAR: Layer['type'][] = ['text', 'shape', 'solid', 'image', 'model', 'null', 'precomp'];

export const SoundCards: React.FC<Fold & { comp: Comp; layer: Layer; hears: MotionHears | null; commit: Commit }> = ({ comp, layer, hears, commit, open, setOpen }) => {
  if (!CAN_HEAR.includes(layer.type)) return null;
  const music = Boolean(comp.soundtrack?.levels.length || hears?.music || comp.heard?.music);
  const voice = Boolean(hears?.voice || comp.heard?.voice);
  const m = layer.moves;
  const set = (patch: Partial<Moves> | null) => commit([{ op: 'set', layer: layer.id, path: 'moves', value: patch ? { to: music ? 'beat' : 'voice', what: 'size', amount: 25, ...m, ...patch } : null }]);
  const cue = layer.cue;
  const link = (patch: Partial<Cue> | null) => commit([{ op: 'set', layer: layer.id, path: 'cue', value: patch ? { ...cue, ...patch } : null }]);
  const words = hears?.words ?? [];
  return (
    <>
      <Group open={open} setOpen={setOpen} id="moves" label="Moves with the sound" tail={TAIL('Moves with the sound')}>
        {!music && !voice ? (
          <p>No sound under this yet: put music on the timeline in Video edit, or a soundtrack here from Audio.</p>
        ) : (
          <>
            <Row label="Listens to" changed={Boolean(m)} onReset={() => set(null)} resetTip="Moves with no sound">
              <Choice
                label="Listens to"
                value={m?.to ?? 'off'}
                options={[['off', 'Nothing'], ...(music ? ([['beat', 'Beat', "The music's beats"], ['music', 'Music', 'How loud the music is']] as const) : []), ...(voice ? ([['voice', 'Voice', 'How loud the voice is']] as const) : [])] as [Moves['to'] | 'off', string, string?][]}
                onPick={(to) => set(to === 'off' ? null : { to })}
              />
            </Row>
            {m && (
              <>
                <Row label="Changes" changed={m.what !== 'size'} onReset={() => set({ what: 'size' })}>
                  <Choice label="Changes" value={m.what} options={[['size', 'Size'], ['glow', 'Glow'], ['move', 'Up, down']] as const} onPick={(what) => set({ what })} />
                </Row>
                <Row label="Amount" changed={m.amount !== 25} onReset={() => set({ amount: 25 })}>
                  <Slide label="Amount" v={m.amount} from={0} to={100} step={1} unit="%" onV={(amount) => set({ amount: clamp(amount, 0, 100) })} />
                </Row>
                {m.to === 'beat' && (
                  <Row label="Settles in" tip="Seconds a beat takes to die away" changed={(m.settle ?? 0.35) !== 0.35} onReset={() => set({ settle: 0.35 })}>
                    <Slide label="Settles in" v={m.settle ?? 0.35} from={0.1} to={1} step={0.05} unit="s" onV={(settle) => set({ settle: clamp(settle, 0.05, 3) })} />
                  </Row>
                )}
              </>
            )}
          </>
        )}
      </Group>
      <Group open={open} setOpen={setOpen} id="cue" label="Comes in on a word" tail={TAIL('Comes in on a word')}>
        {!words.length && !cue ? (
          <p>No words are said over this.</p>
        ) : (
          <>
            <Row label="Word" tall changed={Boolean(cue)} onReset={() => link(null)} resetTip="Stays where it is, on no word">
              <span className="ms-said custom-scrollbar" role="group" aria-label="Word">
                {words.map((w) => (
                  <button key={`${w.line} ${w.word}`} type="button" aria-pressed={cue?.line === w.line && cue?.word === w.word} title={`Comes in at ${clock(Math.max(0, w.start), comp.fps).slice(3)}`} onClick={() => link({ text: w.text, line: w.line, word: w.word })}>
                    {w.text}
                  </button>
                ))}
                {!words.length && cue && <span className="text-slate-400">{cue.text}</span>}
              </span>
            </Row>
            {cue && (
              <Row label="Earlier by" changed={Boolean(cue.lead)} onReset={() => link({ lead: undefined })}>
                <Slide label="Earlier by" v={cue.lead ?? 0} from={0} to={1} step={0.05} unit="s" onV={(n) => link({ lead: clamp(n, -5, 5) || undefined })} />
              </Row>
            )}
            {cue && layer.text && (
              <Row label="Show the word" tip="The text is the word itself, and follows the script" changed={Boolean(cue.show)} onReset={() => link({ show: undefined })}>
                <InspectorToggle label="Show the word" on={Boolean(cue.show)} onChange={(on) => link({ show: on || undefined })} />
              </Row>
            )}
          </>
        )}
      </Group>
    </>
  );
};

/** The music and the words that are said, over the layers: a click on a word brings the picked layer in on it. */
export const SoundLanes: React.FC<{ comp: Comp; hears: MotionHears; layer: Layer | null; labelWidth: number; width: number; timeX: (s: number) => number; commit: Commit; onScrub: (e: React.PointerEvent) => void; onGo: (seconds: number) => void }> = ({ comp, hears, layer, labelWidth, width, timeX, commit, onScrub, onGo }) => {
  const music = comp.soundtrack ? null : hears.music;
  const beats = heardOf({ heard: { fps: 30, beats: hears.beats } })?.beats ?? [];
  const wave = useMemo(() => {
    if (!music) return '';
    const step = Math.max(1, Math.floor(music.length / 1600));
    return Array.from({ length: Math.ceil(music.length / step) }, (_, n) => { const v = Math.max(...music.slice(n * step, n * step + step)); return `M${n * step} ${100 - v}v${2 * v}`; }).join('');
  }, [music]);
  const free = layer && !layer.locked && CAN_HEAR.includes(layer.type);
  return (
    <>
      {music && (
        <div className="ms-track ms-sound">
          <div className="ms-label" style={{ width: labelWidth }}>
            <span className="ms-badge">A1</span>
            <b title="The music on the project's timeline under this title">Music</b>
          </div>
          <div className="ms-lane" style={{ width }} onPointerDown={onScrub}>
            <svg width={Math.min(width, timeX(music.length / 30)) - timeX(0)} style={{ marginLeft: timeX(0) }} height="100%" viewBox={`0 0 ${music.length} 200`} preserveAspectRatio="none" aria-hidden="true">
              <path stroke="#6fae8b" strokeWidth={Math.max(1, music.length / 1600)} d={wave} />
            </svg>
            {beats.filter((b) => b < comp.duration).map((b) => (
              <i key={b} className="ms-beat" style={{ left: timeX(b) }} />
            ))}
          </div>
        </div>
      )}
      {hears.words.length > 0 && (
        <div className="ms-track ms-sound">
          <div className="ms-label" style={{ width: labelWidth }}>
            <span className="ms-badge">W</span>
            <b title={free ? `Click a word: ${layer.name || layer.id} comes in on it` : 'The words that are said over this title'}>Words</b>
          </div>
          <div className="ms-lane" style={{ width }} onPointerDown={onScrub}>
            {hears.words.map((w) => {
              const on = Boolean(layer?.cue && layer.cue.line === w.line && layer.cue.word === w.word);
              const x = timeX(Math.max(0, w.start));
              const wide = Math.max(3, timeX(Math.min(comp.duration, w.end)) - x - 1);
              return (
                <button
                  key={`${w.line} ${w.word}`}
                  type="button"
                  className="ms-word"
                  aria-pressed={on}
                  style={{ left: x, width: wide }}
                  title={free ? (on ? `${shownWord(w.text)}: click to let the layer go` : `${shownWord(w.text)}: ${layer.name || layer.id} comes in on it`) : shownWord(w.text)}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => {
                    if (!free) return onGo(Math.max(0, w.start));
                    commit([{ op: 'set', layer: layer.id, path: 'cue', value: on ? null : { ...layer.cue, text: w.text, line: w.line, word: w.word } }]);
                  }}
                >
                  {wide > 16 && w.text}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
};
