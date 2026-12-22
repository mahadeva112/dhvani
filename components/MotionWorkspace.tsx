import React from 'react';
import { InspectorRange } from './InspectorCard';
import { type Comp, type Layer, layerId } from '../services/comp/model.ts';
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
const GRADE_CARDS = [
  { title: 'Levels', keys: ['Lift', 'Gamma', 'Gain'] },
  { title: 'Balance', keys: ['Temperature', 'Tint', 'Hue', 'Saturation', 'Vibrance'] },
  { title: 'Tone', keys: ['Exposure', 'Contrast', 'Shadows', 'Highlights'] },
];
/** The picked layer's colour, in sliders; one on a keyed setting puts a key at the playhead. */
export function Grade({ l, commit, local }: Panel) {
  const row = ([type, key, label, r]: (typeof controls)[number]) => {
    const effects = l.effects ?? [],
      i = effects.findIndex((e) => e.type === type && e.name === 'Grade · ' + type);
    const fx = effects[i],
      p = fx?.p?.[key],
      v = Number(propAt(p, 0, { t: local })),
      path = 'effects.' + i + '.p.' + key;
    const set = (n: number) => {
      if (isExpr(p)) return;
      const value = clamp(Math.round(n), -r, r);
      if (i < 0)
        return commit([{ op: 'set', layer: l.id, path: 'effects', value: [...effects, { type, name: 'Grade · ' + type, p: { [key]: value } }] }]);
      const ops: CompOp[] = fx.enabled === false ? [{ op: 'set', layer: l.id, path: 'effects.' + i + '.enabled', value: true }] : [];
      commit([...ops, isKeyed(p) ? { op: 'key', layer: l.id, path, t: local, v: value } : { op: 'set', layer: l.id, path, value }]);
    };
    return <InspectorRange key={key} label={label} value={v} min={-r} max={r} step={1} shown={isExpr(p) ? 'ƒx' : String(Math.round(v))} onChange={set} def={0} />;
  };
  return (
    <div className="ms-grade">
      {GRADE_CARDS.map((card) => (
        <section key={card.title} className="ms-group">
          <div className="ms-group-head">
            <span>{card.title}</span>
          </div>
          <div className="ms-group-body">{card.keys.map((k) => row(controls.find((c) => c[2] === k)!))}</div>
        </section>
      ))}
    </div>
  );
}
