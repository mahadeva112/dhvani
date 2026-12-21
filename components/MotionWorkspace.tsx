import React, { useState } from 'react';
import { Eye, EyeOff, Layers, Monitor, Move, Palette, RotateCcw, Trash2 } from 'lucide-react';
import { EFFECT_TYPES, type Comp, type Layer, type Effect, layerId } from '../services/comp/model.ts';
import type { CompOp } from '../services/comp/ops.ts';
import { propAt, isKeyed, isExpr } from '../services/comp/value.ts';

export const clamp = (x: number, min: number, max: number) => Math.max(min, Math.min(max, x));
export function drag(e: React.PointerEvent, move: (x: number, y: number) => void) {
  e.preventDefault();
  e.stopPropagation();
  const run = (v: PointerEvent) => move(v.clientX - e.clientX, v.clientY - e.clientY);
  const end = () => {
    window.removeEventListener('pointermove', run);
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
  };
  window.addEventListener('pointermove', run);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
}
export function clock(t: number, fps: number) {
  const frames = Math.round(t * fps),
    f = Math.round(fps),
    s = Math.floor(frames / f);
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60, frames % f].map((x) => String(x).padStart(2, '0')).join(':');
}
export function splitOps(comp: Comp, l: Layer, t: number): CompOp[] {
  const at = Math.round(t * comp.fps) / comp.fps;
  if (at <= (l.in ?? 0) || at >= (l.out ?? comp.duration) || l.locked) return [];
  return [
    { op: 'set', layer: l.id, path: 'out', value: at },
    { op: 'addLayer', index: comp.layers.indexOf(l), layer: { ...l, id: layerId(), in: at, name: (l.name || l.id) + ' B' } },
  ];
}
type Panel = { l: Layer; commit: (ops: CompOp[]) => void; local: number };
export function Nodes({ l, commit }: Panel) {
  const [from, source] = useState(-1);
  const effects = l.effects ?? [];
  const write = (path: string, value: unknown) => commit([{ op: 'set', layer: l.id, path, value }]);
  const move = (i: number) => {
    if (from < 0 || i === from) return;
    const list = effects.slice();
    list.splice(i, 0, ...list.splice(from, 1));
    write('effects', list);
    source(-1);
  };
  const add = (type: Effect['type']) => {
    if (EFFECT_TYPES.includes(type)) write('effects', [...effects, { type, p: {} }]);
  };
  return (
    <div
      className="ms-nodes"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => add(e.dataTransfer.getData('application/x-motion-effect') as Effect['type'])}
    >
      <div className="ms-line">
        <select aria-label="Add effect node" value="" onChange={(e) => add(e.target.value as Effect['type'])}>
          <option value="">+ Effect node</option>
          {EFFECT_TYPES.map((f) => (
            <option key={f}>{f}</option>
          ))}
        </select>
        Drag effects to change processing order
      </div>
      <div className="ms-flow">
        <article>
          <strong>
            <Layers />
            {l.name || l.id}
          </strong>
          <span>{l.type}</span>
        </article>
        <article>
          <strong>
            <Move />
            Transform
          </strong>
          <button onClick={() => write('skipTransform', !l.skipTransform)}>
            {l.skipTransform ? <EyeOff /> : <Eye />}
            {l.skipTransform ? 'Bypassed' : 'Enabled'}
          </button>
        </article>
        {effects.map((fx, i) => (
          <article
            draggable
            key={i}
            onDragStart={(e) => {
              source(i);
              e.dataTransfer.setData('text/plain', fx.type);
            }}
            onDragEnd={() => source(-1)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => move(i)}
          >
            <strong>
              <Palette />
              {fx.name || fx.type}
            </strong>
            <div className="ms-line">
              <button onClick={() => write('effects.' + i + '.enabled', fx.enabled === false)}>
                {fx.enabled === false ? <EyeOff /> : <Eye />}
                {fx.enabled === false ? 'Bypassed' : 'Enabled'}
              </button>
              <button
                title="Delete node"
                onClick={() =>
                  write(
                    'effects',
                    effects.filter((_, j) => j !== i),
                  )
                }
              >
                <Trash2 />
              </button>
            </div>
          </article>
        ))}
        <article>
          <strong>
            <Monitor />
            Output
          </strong>
          <button onClick={() => write('hidden', !l.hidden)}>
            {l.hidden ? <EyeOff /> : <Eye />}
            {l.hidden ? 'Hidden' : 'Visible'}
          </button>
        </article>
      </div>
    </div>
  );
}
const controls = [
  ['primaryGrade', 'lift', 'Lift', 100],
  ['primaryGrade', 'gamma', 'Gamma', 100],
  ['primaryGrade', 'gain', 'Gain', 100],
  ['primaryGrade', 'temperature', 'Temperature', 100],
  ['primaryGrade', 'tint', 'Tint', 100],
  ['primaryGrade', 'shadows', 'Shadows', 100],
  ['primaryGrade', 'highlights', 'Highlights', 100],
  ['primaryGrade', 'vibrance', 'Vibrance', 100],
  ['brightnessContrast', 'brightness', 'Exposure', 100],
  ['brightnessContrast', 'contrast', 'Contrast', 100],
  ['hueSaturation', 'saturation', 'Saturation', 100],
  ['hueSaturation', 'hue', 'Hue', 180],
] as const;
export function Grade({ l, commit, local }: Panel) {
  return (
    <div className="ms-grade">
      {controls.map(([type, key, label, r]) => {
        const effects = l.effects ?? [],
          i = effects.findIndex((e) => e.type === type && e.name === 'Grade · ' + type);
        const fx = effects[i],
          p = fx?.p?.[key],
          v = Number(propAt(p, 0, { t: local })),
          path = 'effects.' + i + '.p.' + key;
        const set = (n: number) => {
          const value = clamp(Math.round(n), -r, r);
          if (i < 0)
            return commit([{ op: 'set', layer: l.id, path: 'effects', value: [...effects, { type, name: 'Grade · ' + type, p: { [key]: value } }] }]);
          const ops: CompOp[] = fx.enabled === false ? [{ op: 'set', layer: l.id, path: 'effects.' + i + '.enabled', value: true }] : [];
          commit([...ops, isKeyed(p) ? { op: 'key', layer: l.id, path, t: local, v: value } : { op: 'set', layer: l.id, path, value }]);
        };
        return (
          <div key={key}>
            <button title="Reset" onClick={() => set(0)} disabled={isExpr(p)}>
              {label} <RotateCcw />
            </button>
            <div
              className="ms-wheel"
              onPointerDown={(e) => {
                if (isExpr(p)) return;
                const b = e.currentTarget.getBoundingClientRect(),
                  a = e.clientX - b.left;
                set(((2 * a) / b.width - 1) * r);
                drag(e, (x) => set(((2 * (a + x)) / b.width - 1) * r));
              }}
            >
              <i style={{ left: 50 + (v / r) * 45 + '%' }} />
            </div>
            <input aria-label={label} type="range" min={-r} max={r} value={v} disabled={isExpr(p)} onChange={(e) => set(+e.target.value)} />
            <output>{Math.round(v)}</output>
          </div>
        );
      })}
    </div>
  );
}
