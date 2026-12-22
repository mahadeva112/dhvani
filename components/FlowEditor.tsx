import { PlainSelect } from './PlainSelect';
import React, { useState } from 'react';
import { X } from 'lucide-react';
import { nice } from './MotionParts';
import {
  flowOrder,
  layerId,
  BLEND_MODES,
  EFFECT_TYPES,
  type Comp,
  type Flow,
  type FlowNode,
  type Layer,
  type EffectType,
} from '../services/comp/model.ts';
import { EFFECT_PARAMS } from '../services/comp/effects.ts';
export function FlowEditor({
  comp,
  layer,
  save,
}: {
  comp: Comp;
  layer: Layer;
  save: (f: Flow | undefined) => void;
}) {
  const [fx, setFx] = useState<EffectType>('glow'),
    [moving, move] = useState<FlowNode>();
  const f: Flow = comp.flow ?? { nodes: [{ id: 'in', kind: 'scene', x: 14, y: 10 }], out: 'in' };
  const nodes = f.nodes.map((n) => (moving?.id === n.id ? moving : n));
  const patch = (id: string, p: Partial<FlowNode>) => ({ ...f, nodes: f.nodes.map((n) => (n.id === id ? { ...n, ...p } : n)) });
  const label = (n: FlowNode) =>
    nodes.indexOf(n) + 1 + ' · ' + (n.effect ? nice(n.effect.type) : n.layer ? (comp.layers.find((l) => l.id === n.layer)?.name ?? 'Missing layer') : n.kind === 'scene' ? 'Every layer' : nice(n.kind));
  function add(kind: FlowNode['kind']) {
    const id = layerId(),
      n: FlowNode = { id, kind, x: 14 + 245 * (nodes.length % 4), y: 10 + 210 * Math.floor(nodes.length / 4) };
    if (kind === 'effect') {
      n.a = f.out;
      n.effect = { type: fx };
    }
    if (kind === 'layer') n.layer = layer.id;
    if (kind === 'matte') {
      n.a = f.out;
      n.b = nodes.find(x => x.id !== f.out)?.id ?? f.out;
      n.matteMode = 'alpha';
    }
    if (kind === 'merge') {
      n.a = nodes.find((x) => x.id !== f.out)?.id ?? f.out;
      n.b = f.out;
      n.blend = 'screen';
    }
    save({ nodes: [...nodes, n], out: id });
  }
  return (
    <div className="ms-flowbox">
      <div className="ms-line">
            <button type="button" className="ms-tab" disabled={nodes.length >= 16} onClick={() => add('layer')}>
              + Layer
            </button>
            <PlainSelect value={fx} onChange={(e) => setFx(e.target.value as EffectType)}>
              {EFFECT_TYPES.filter(t => t !== 'echo' && t !== 'posterizeTime').map((t) => (
                <option key={t} value={t}>
                  {nice(t)}
                </option>
              ))}
            </PlainSelect>
            <button type="button" className="ms-tab" disabled={nodes.length >= 16} onClick={() => add('effect')}>
              + Effect
            </button>
            <button type="button" className="ms-tab" disabled={nodes.length >= 16} onClick={() => add('merge')}>
              + Merge
            </button>
            <button type="button" className="ms-tab" disabled={nodes.length >= 16} onClick={() => add('matte')} title="A is the picture, B supplies the mask">+ Matte</button>
            <span className="flex-1" />
            <button type="button" className="ms-tab" onClick={() => save(undefined)}>Reset graph</button>
      </div>
        <div
          className="ms-graph custom-scrollbar"
        >
          <svg style={{position:'absolute',top:0,left:0,pointerEvents:'none'}} width={Math.max(...nodes.map((n) => n.x)) + 220} height={Math.max(...nodes.map((n) => n.y)) + 182}>
            {nodes.map((n) =>
              [n.a, n.b].map((id, i) => {
                const p = nodes.find((x) => x.id === id);
                if (!p) return null;
                const y = n.y + 48 + i * 25;
                return (
                  <path
                    key={n.id + i}
                    stroke={i ? '#5fcead' : '#8f9af5'}
                    fill="none"
                    strokeWidth="2"
                    d={['M', p.x + 185, p.y + 19, 'C', p.x + 230, p.y + 19, n.x - 40, y, n.x, y].join(' ')}
                  />
                );
              }),
            )}
          </svg>
          {nodes.map((n) => {
            const set = (p: Partial<FlowNode>) => save(patch(n.id, p));
            return (
              <article
                key={n.id}
                data-out={f.out === n.id}
                style={{ left: n.x, top: n.y }}
              >
                <div
                  className="ms-node-head"
                  onPointerDown={(e) => {
                    const x = e.clientX,
                      y = e.clientY;
                    const pos = (ev: PointerEvent) => ({ ...n, x: Math.max(0, n.x + ev.clientX - x), y: Math.max(0, n.y + ev.clientY - y) });
                    const drag = (ev: PointerEvent) => move(pos(ev));
                    window.addEventListener('pointermove', drag);
                    window.addEventListener(
                      'pointerup',
                      (ev) => {
                        window.removeEventListener('pointermove', drag);
                        move(undefined);
                        save(patch(n.id, pos(ev)));
                      },
                      { once: true },
                    );
                  }}
                >
                  {label(n)}
                </div>
                {(['a', 'b'] as const).map(
                  (k) =>
                    n[k] && (
                      <div key={k} className="ms-node-row">
                        <span>{k.toUpperCase()}</span>
                        <PlainSelect aria-label={`Input ${k.toUpperCase()}`} className="flex-1" value={n[k]} onChange={(e) => set({ [k]: e.target.value })}>
                          {nodes
                            .filter((p) => flowOrder(patch(n.id, { [k]: p.id })))
                            .map((p) => (
                              <option key={p.id} value={p.id}>
                                {label(p)}
                              </option>
                            ))}
                        </PlainSelect>
                      </div>
                    ),
                )}
                {n.kind === 'matte' && (
                  <PlainSelect aria-label="Matte channel" value={n.matteMode ?? 'alpha'} onChange={e => set({ matteMode: e.target.value as FlowNode['matteMode'] })}>
                    <option value="alpha">Alpha</option><option value="alphaInv">Inverse alpha</option>
                    <option value="luma">Luminance</option><option value="lumaInv">Inverse luminance</option>
                  </PlainSelect>
                )}
                {(n.kind === 'merge' || n.kind === 'matte') && <button type="button" className="ms-tab" onClick={() => set({ a: n.b, b: n.a })}>Swap A/B</button>}
                {n.kind === 'merge' && (
                  <PlainSelect value={n.blend} onChange={(e) => set({ blend: e.target.value as FlowNode['blend'] })}>
                    {BLEND_MODES.map((b) => (
                      <option key={b} value={b}>
                        {nice(b)}
                      </option>
                    ))}
                  </PlainSelect>
                )}
                {n.kind==='merge'&&<label className="ms-node-row">Mix <input className="flex-1 min-w-0" type="range" min="0" max="1" step=".01" value={n.opacity??1} onChange={e=>set({opacity:Number(e.target.value)})}/>{Math.round((n.opacity??1)*100)}%</label>}
                {n.effect &&
                  Object.entries(EFFECT_PARAMS[n.effect.type]).map(
                    ([k, v]) =>
                      (typeof v === 'number' || String(v).startsWith('#')) && (
                        <label key={k} className="ms-node-row">
                          <span className="flex-1">{nice(k)}</span>
                          <input
                            style={{ width: 60 }}
                            type={typeof v === 'number' ? 'number' : 'color'}
                            step="any"
                            value={String(n.effect!.p?.[k] ?? v)}
                            onChange={(e) =>
                              set({
                                effect: {
                                  ...n.effect!,
                                  p: { ...n.effect!.p, [k]: typeof v === 'number' ? Number(e.target.value) : e.target.value },
                                },
                              })
                            }
                          />
                        </label>
                      ),
                  )}
                <div className="ms-node-row">
                <button type="button" className="ms-tab" aria-pressed={f.out === n.id} title="What the picture shows" onClick={() => save({ ...f, out: n.id })}>
                  Output
                </button>
                {n.a && <button type="button" className="ms-tab" onClick={() => set({ disabled: !n.disabled })}>{n.disabled ? 'Turn on' : 'Turn off'}</button>}
                {nodes.length > 1 && n !== nodes[0] && (
                  <button
                    type="button"
                    className="ms-tab ml-auto"
                    aria-label="Remove this node"
                    title="Remove this node"
                    onClick={() => {
                      const to = n.a ?? nodes[0].id;
                      save({
                        out: f.out === n.id ? to : f.out,
                        nodes: nodes.filter((p) => p !== n).map((p) => ({ ...p, a: p.a === n.id ? to : p.a, b: p.b === n.id ? to : p.b })),
                      });
                    }}
                  >
                    <X />
                  </button>
                )}
                </div>
              </article>
            );
          })}
        </div>
    </div>
  );
}
