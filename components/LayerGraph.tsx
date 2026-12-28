import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Box, Camera, Combine, Crosshair, Droplet, Group as GroupIcon, Image as ImageIcon, MonitorPlay, Move, PaintBucket, Palette, Shapes, Type } from 'lucide-react';
import { EffectsIcon } from './icons/railIcons';
import type { Comp, Layer } from '../services/comp/model.ts';
import type { CompOp } from '../services/comp/ops.ts';
import { effectName, nice } from './MotionParts';
import { PopupMenu, type MenuItem } from './VideoInsertLane';

/*
 * Motion's layers as DaVinci's Fusion page draws a composition: each layer a
 * chain (its source, its transform, its effects) that merges onto the main
 * line, and the line ends in MediaOut. It is the layers themselves, not a
 * second arrangement: a click picks what the Inspector and the left viewer
 * show. A node is dragged where it reads best; an effect let go on another
 * node goes in after it; a wire pulled from a node's right to another layer
 * makes it that one's matte, to a Merge or MediaOut puts it there in order.
 */

export type NodeKind = 'source' | 'transform' | 'effect' | 'merge' | 'out';
export interface GraphNode {
  id: string;
  kind: NodeKind;
  layer?: string;
  /** Which effect of its layer. */
  effect?: number;
  label: string;
  off?: boolean;
  col: number;
  row: number;
  color: string;
}
interface Wire {
  from: string;
  to: string;
  kind: 'line' | 'over' | 'matte';
}

const CELL_W = 136;
const CELL_H = 48;
const NODE_W = 114;
const NODE_H = 28;

/** Places the chains: the bottom layer starts the main line, each one above it merges onto it from its own row. */
export const layerGraph = (comp: Comp, colorOf: (l: Layer) => string): { nodes: GraphNode[]; wires: Wire[]; cols: number; rows: number } => {
  const nodes: GraphNode[] = [];
  const wires: Wire[] = [];
  const matteSources = new Set(comp.layers.filter((l) => l.matte).map((l) => l.matte!.layer));
  const taken = new Set<string>();
  const ends = new Map<string, string>();
  let col = 0;
  let line: string | null = null;
  let top = 0;
  const chainOf = (l: Layer): Omit<GraphNode, 'col' | 'row'>[] => [
    { id: l.id, kind: 'source', layer: l.id, label: l.name || nice(l.type), off: l.hidden, color: colorOf(l) },
    ...(l.type === 'adjustment' ? [] : [{ id: `${l.id}/t`, kind: 'transform' as const, layer: l.id, label: 'Transform', off: l.skipTransform, color: '#46505f' }]),
    ...(l.effects ?? []).map((e, k) => ({ id: `${l.id}/e${k}`, kind: 'effect' as const, layer: l.id, effect: k, label: effectName(e), off: e.enabled === false, color: '#6b5a33' })),
  ];
  const put = (chain: Omit<GraphNode, 'col' | 'row'>[], from: number, row: number) => {
    chain.forEach((n, k) => {
      nodes.push({ ...n, col: from + k, row });
      taken.add(`${from + k}/${row}`);
      if (k) wires.push({ from: chain[k - 1].id, to: n.id, kind: 'line' });
    });
    top = Math.max(top, row);
    return chain[chain.length - 1].id;
  };
  const free = (from: number, to: number, row: number) => {
    for (let c = from; c <= to; c++) if (taken.has(`${c}/${row}`)) return false;
    return true;
  };
  const drawn = [...comp.layers].reverse().filter((l) => l.type !== 'camera' && l.type !== 'null');
  for (const l of drawn) {
    const chain = chainOf(l);
    if (matteSources.has(l.id) && !l.showMatte) continue;
    // An adjustment layer works on everything under it: its nodes sit on the line itself.
    if (!line || l.type === 'adjustment') {
      const last = put(chain, col, 0);
      if (line) wires.push({ from: line, to: chain[0].id, kind: 'line' });
      col += chain.length;
      line = last;
      ends.set(l.id, last);
      continue;
    }
    const at = Math.max(col, chain.length - 1);
    let row = 1;
    while (!free(at - chain.length + 1, at, row)) row++;
    const last = put(chain, at - chain.length + 1, row);
    // The wire down to the merge keeps its column clear.
    for (let r = 1; r < row; r++) taken.add(`${at}/${r}`);
    const merge = `${l.id}/m`;
    nodes.push({ id: merge, kind: 'merge', layer: l.id, label: l.blend && l.blend !== 'normal' ? `Merge · ${nice(l.blend)}` : 'Merge', col: at, row: 0, color: '#3a6a5b' });
    taken.add(`${at}/0`);
    wires.push({ from: line, to: merge, kind: 'line' }, { from: last, to: merge, kind: 'over' });
    ends.set(l.id, last);
    line = merge;
    col = at + 1;
  }
  nodes.push({ id: 'out', kind: 'out', label: 'MediaOut', col, row: 0, color: '#345c96' });
  if (line) wires.push({ from: line, to: 'out', kind: 'line' });
  // Mattes, cameras and nulls join no line of their own: a row over the rest.
  let side = 0;
  const own = top + 1;
  for (const l of [...comp.layers].reverse()) {
    if (matteSources.has(l.id) && !l.showMatte && l.type !== 'camera' && l.type !== 'null') {
      const chain = chainOf(l);
      const last = put(chain, side, own);
      side += chain.length;
      for (const user of comp.layers) if (user.matte?.layer === l.id && ends.has(user.id)) wires.push({ from: last, to: ends.get(user.id)!, kind: 'matte' });
    } else if (l.type === 'camera' || l.type === 'null') {
      put([{ id: l.id, kind: 'source', layer: l.id, label: l.name || nice(l.type), off: l.hidden, color: colorOf(l) }], side, own);
      side += 1;
    }
  }
  return { nodes, wires, cols: Math.max(col + 1, side), rows: top + 1 };
};

/** What a node is, at a glance. */
const iconOf = (n: GraphNode, l: Layer | undefined) => {
  const Icon = n.kind === 'transform' ? Move : n.kind === 'merge' ? Combine : n.kind === 'out' ? MonitorPlay : n.kind === 'effect' ? EffectsIcon : !l ? null : l.text ? Type : l.camera ? Camera : l.model ? Box : l.image ? ImageIcon : l.particles ? Droplet : l.shapes ? Shapes : l.solid ? PaintBucket : l.precomp ? GroupIcon : l.type === 'adjustment' ? Palette : Crosshair;
  return Icon && <Icon aria-hidden="true" />;
};

export const LayerGraph: React.FC<{
  comp: Comp;
  picked: string | null;
  colorOf: (l: Layer) => string;
  commit: (ops: CompOp[]) => void;
  /** A node clicked: its layer picked, and the Inspector's tab for it. */
  onPick: (layer: string, part: 'source' | 'transform' | 'effect' | 'merge') => void;
  /** An effect of the engine's by its kind, or a made one: "made:" and its id. */
  onAddEffect: (effect: string, layer: Layer) => void;
  onDeleteLayer: (layer: Layer) => void;
  /** The node clicked last: the left viewer shows the picture up to it. */
  onView: (node: { layer?: string; kind: NodeKind; effect?: number }) => void;
  say: (text: string) => void;
}> = ({ comp, picked, colorOf, commit, onPick, onAddEffect, onDeleteLayer, onView, say }) => {
  const graph = useMemo(() => layerGraph(comp, colorOf), [comp, colorOf]);
  const layerOf = (n: GraphNode) => comp.layers.find((l) => l.id === n.layer);
  const [node, setNode] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; node: GraphNode } | null>(null);
  /** A node being moved, or a wire being pulled out of one, in the graph's own pixels. */
  const [move, setMove] = useState<{ id: string; x: number; y: number } | null>(null);
  const [pull, setPull] = useState<{ from: string; x: number; y: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const board = useRef<HTMLDivElement>(null);
  const places = comp.nodePlaces ?? {};
  const x = (n: GraphNode) => (move?.id === n.id ? move.x : places[n.id]?.[0] ?? 16 + n.col * CELL_W);
  const y = (n: GraphNode) => (move?.id === n.id ? move.y : places[n.id]?.[1] ?? 16 + (graph.rows - 1 - n.row) * CELL_H);
  // A layer picked elsewhere: its node comes into view, and no further.
  useEffect(() => {
    const tree = board.current?.closest<HTMLElement>('.ms-tree');
    const n = graph.nodes.find((q) => q.kind === 'source' && q.layer === picked);
    if (!tree || !n) return;
    const near = (at: number, size: number, from: number, room: number) => (at - 16 < from ? at - 16 : at + size + 16 > from + room ? at + size + 16 - room : from);
    tree.scrollLeft = near(x(n) * zoom, NODE_W * zoom, tree.scrollLeft, tree.clientWidth);
    tree.scrollTop = near(y(n) * zoom, NODE_H * zoom, tree.scrollTop, tree.clientHeight);
  }, [picked]); // eslint-disable-line react-hooks/exhaustive-deps
  /** The node under a point of the graph, but `not` itself. */
  const nodeAt = (px: number, py: number, not?: string) => graph.nodes.find((n) => n.id !== not && px >= x(n) - 6 && px <= x(n) + NODE_W + 6 && py >= y(n) - 6 && py <= y(n) + NODE_H + 6);
  const pointOf = (e: { clientX: number; clientY: number }) => {
    const box = board.current!.getBoundingClientRect();
    return { px: (e.clientX - box.left) / zoom, py: (e.clientY - box.top) / zoom };
  };
  /** Follows the pointer until it is let go; `end` gets whether it moved at all. */
  const follow = (e: React.PointerEvent, step: (px: number, py: number) => void, end: (moved: boolean, px: number, py: number) => void) => {
    const start = { x: e.clientX, y: e.clientY };
    let moved = false;
    const run = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 4) return;
      moved = true;
      const { px, py } = pointOf(ev);
      step(px, py);
    };
    const stop = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', run);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
      const { px, py } = pointOf(ev);
      end(moved, px, py);
    };
    window.addEventListener('pointermove', run);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
  };
  /** An effect let go on another node: after it, on that node's layer. */
  const dropEffect = (n: GraphNode, on: GraphNode) => {
    const from = layerOf(n);
    const target = layerOf(on);
    if (!from || !target || on.kind === 'merge' || on.kind === 'out' || target.type === 'camera' || target.type === 'null') return false;
    const effect = from.effects?.[n.effect!];
    if (!effect) return false;
    const rest = (from.effects ?? []).filter((_, k) => k !== n.effect);
    if (from === target) {
      let to = on.kind === 'effect' ? on.effect! + 1 : 0;
      if (n.effect! < to) to--;
      commit([{ op: 'set', layer: from.id, path: 'effects', value: [...rest.slice(0, to), effect, ...rest.slice(to)] }]);
      setNode(`${from.id}/e${to}`);
      return true;
    }
    const list = target.effects ?? [];
    const to = on.kind === 'effect' ? on.effect! + 1 : 0;
    commit([
      { op: 'set', layer: from.id, path: 'effects', value: rest },
      { op: 'set', layer: target.id, path: 'effects', value: [...list.slice(0, to), effect, ...list.slice(to)] },
    ]);
    return true;
  };
  /** A wire let go on a node. */
  const connect = (a: GraphNode, b: GraphNode) => {
    const from = layerOf(a);
    if (!from || a.kind === 'merge' || a.kind === 'out') return say('Pull the wire from a layer: from its name, its Transform or an effect.');
    if (from.type === 'camera' || from.type === 'null') return say('A camera or a null has no picture to join.');
    const rest = comp.layers.filter((l) => l !== from);
    if (b.kind === 'out') return commit([{ op: 'moveLayer', layer: from.id, index: 0 }]);
    const to = layerOf(b);
    if (!to || to === from) return;
    if (b.kind === 'merge') return commit([{ op: 'moveLayer', layer: from.id, index: rest.indexOf(to) + 1 }]);
    if (from.matte?.layer === to.id) return say('That one is already the matte of this one.');
    commit([{ op: 'set', layer: to.id, path: 'matte', value: { layer: from.id, mode: 'alpha' } }]);
    say(`${from.name || nice(from.type)} is now the matte of ${to.name || nice(to.type)}: only what is inside it shows. Click the blue wire to take it off.`);
  };
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const moveEffect = (l: Layer, from: number, to: number) => {
    const list = [...(l.effects ?? [])];
    if (to < 0 || to >= list.length || from === to) return;
    list.splice(to, 0, ...list.splice(from, 1));
    commit([{ op: 'set', layer: l.id, path: 'effects', value: list }]);
    setNode(`${l.id}/e${to}`);
  };
  const flip = (n: GraphNode) => {
    const l = layerOf(n);
    if (!l) return;
    if (n.kind === 'effect') commit([{ op: 'set', layer: l.id, path: `effects.${n.effect}.enabled`, value: n.off ? null : false }]);
    else if (n.kind === 'transform') commit([{ op: 'set', layer: l.id, path: 'skipTransform', value: n.off ? null : true }]);
    else commit([{ op: 'set', layer: l.id, path: 'hidden', value: !l.hidden }]);
  };
  const remove = (n: GraphNode) => {
    const l = layerOf(n);
    if (!l) return;
    if (n.kind === 'effect') commit([{ op: 'set', layer: l.id, path: 'effects', value: (l.effects ?? []).filter((_, k) => k !== n.effect) }]);
    else if (n.kind === 'source') onDeleteLayer(l);
  };
  const menuOf = (n: GraphNode): MenuItem[][] => {
    const l = layerOf(n);
    if (!l) return [];
    return [
      [{ label: n.off ? 'Turn on' : 'Turn off', on: () => flip(n), disabled: n.kind === 'merge' && l.locked }],
      ...(n.kind === 'effect'
        ? [[
            { label: 'Move earlier', on: () => moveEffect(l, n.effect!, n.effect! - 1), disabled: n.effect === 0 },
            { label: 'Move later', on: () => moveEffect(l, n.effect!, n.effect! + 1), disabled: n.effect === (l.effects?.length ?? 0) - 1 },
          ]]
        : []),
      ...(n.kind === 'effect' || n.kind === 'source' ? [[{ label: n.kind === 'effect' ? 'Delete this effect' : 'Delete this layer', shortcut: 'Del', on: () => remove(n), danger: true, disabled: l.locked }]] : []),
    ];
  };
  const far = graph.nodes.reduce((a, n) => [Math.max(a[0], x(n) + NODE_W), Math.max(a[1], y(n) + NODE_H)], [0, 0]);
  const pick = (n: GraphNode) => {
    setNode(n.id);
    if (n.layer && n.kind !== 'out') onPick(n.layer, n.kind);
    onView({ layer: n.layer, kind: n.kind, effect: n.effect });
  };
  return (
    <div
      className="ms-tree custom-scrollbar"
      title="Drag a node to move it · drag from its right edge to join it · Ctrl + wheel to zoom"
      ref={(el) => {
        if (!el || el.dataset.wheel) return;
        el.dataset.wheel = '1';
        // React listens to the wheel passively: a zoom has to stop the page's own.
        el.addEventListener('wheel', (e) => {
          if (!e.ctrlKey && !e.metaKey) return;
          e.preventDefault();
          setZoom((z) => Math.min(1.6, Math.max(0.5, Math.round((z + (e.deltaY < 0 ? 0.1 : -0.1)) * 10) / 10)));
        }, { passive: false });
      }}
    >
      <div ref={board} style={{ position: 'relative', width: far[0] + 48, height: far[1] + 24, zoom }}>
        <svg width="100%" height="100%" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
          {graph.wires.map((w) => {
            const a = byId.get(w.from);
            const b = byId.get(w.to);
            if (!a || !b) return null;
            const from = [x(a) + NODE_W, y(a) + NODE_H / 2];
            const above = w.kind !== 'line' && y(a) + NODE_H < y(b);
            const into = w.kind === 'line' ? [x(b), y(b) + NODE_H / 2] : above ? [x(b) + NODE_W / 2, y(b)] : [x(b) + NODE_W / 2, y(b) + (y(a) > y(b) ? NODE_H : 0)];
            const d =
              w.kind === 'over' && Math.abs(x(a) - x(b)) < 3 && above
                ? `M ${x(a) + NODE_W / 2} ${y(a) + NODE_H} V ${y(b)}`
                : Math.abs(from[1] - into[1]) < 2 && into[0] > from[0]
                  ? `M ${from[0]} ${from[1]} H ${into[0]}`
                  : w.kind === 'line'
                    ? `M ${from[0]} ${from[1]} C ${from[0] + 40} ${from[1]}, ${into[0] - 40} ${into[1]}, ${into[0]} ${into[1]}`
                    : `M ${from[0]} ${from[1]} C ${from[0] + 36} ${from[1]}, ${into[0]} ${into[1] + (above ? -30 : 30)}, ${into[0]} ${into[1]}`;
            const matte = w.kind === 'matte';
            return (
              <g key={`${w.from}>${w.to}`}>
                <path d={d} fill="none" strokeWidth={4} stroke="#0009" />
                <path d={d} fill="none" strokeWidth={1.75} strokeLinecap="round" stroke={matte ? '#6f9bff' : '#aeb2be'} strokeDasharray={matte ? '4 4' : undefined} />
                {matte && (
                  <path d={d} fill="none" stroke="transparent" strokeWidth={12} style={{ pointerEvents: 'stroke' }} onClick={() => commit([{ op: 'set', layer: b.layer!, path: 'matte', value: null }])}>
                    <title>Matte: click to take it off</title>
                  </path>
                )}
              </g>
            );
          })}
          {pull && byId.get(pull.from) && (
            <path d={`M ${x(byId.get(pull.from)!) + NODE_W} ${y(byId.get(pull.from)!) + NODE_H / 2} L ${pull.x} ${pull.y}`} fill="none" stroke="#8f9af5" strokeWidth={2} />
          )}
        </svg>
        {graph.nodes.map((n) => (
          <button
            key={n.id}
            type="button"
            className="ms-gnode"
            data-kind={n.kind}
            data-off={Boolean(n.off)}
            aria-pressed={n.layer !== undefined && n.layer === picked && (node === n.id || (n.kind === 'source' && !node?.startsWith(`${n.layer}/`)))}
            title={
              n.kind === 'out'
                ? 'What Video edit gets'
                : `${n.label}${n.off ? ' (off)' : ''}: click for its settings, right-click for more${n.kind === 'effect' ? ', let go on another node to put it after that one' : ''}`
            }
            style={{ left: x(n), top: y(n), width: NODE_W, height: NODE_H, ['--node' as string]: n.color }}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              const { px, py } = pointOf(e);
              if (n.kind !== 'out' && px > x(n) + NODE_W - 10) {
                // From its right edge: a wire.
                e.preventDefault();
                follow(e, (ax, ay) => setPull({ from: n.id, x: ax, y: ay }), (moved, ax, ay) => {
                  setPull(null);
                  const on = nodeAt(ax, ay, n.id);
                  if (moved && on) connect(n, on);
                });
                return;
              }
              const grab = [px - x(n), py - y(n)];
              follow(e, (ax, ay) => setMove({ id: n.id, x: Math.max(0, ax - grab[0]), y: Math.max(0, ay - grab[1]) }), (moved, ax, ay) => {
                setMove(null);
                if (!moved) return;
                const on = n.kind === 'effect' ? nodeAt(ax, ay, n.id) : undefined;
                if (on && dropEffect(n, on)) return;
                commit([{ op: 'comp', set: { nodePlaces: { ...places, [n.id]: [Math.round(Math.max(0, ax - grab[0])), Math.round(Math.max(0, ay - grab[1]))] } } }]);
              });
            }}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const l = layerOf(n);
              const type = e.dataTransfer.getData('application/x-motion-effect');
              if (l && type) onAddEffect(type, l);
            }}
            onClick={() => pick(n)}
            onDoubleClick={() => n.kind !== 'out' && n.kind !== 'merge' && flip(n)}
            onContextMenu={(e) => {
              e.preventDefault();
              if (n.kind === 'out') return;
              pick(n);
              setMenu({ x: e.clientX, y: e.clientY, node: n });
            }}
            onKeyDown={(e) => {
              if (e.key !== 'Delete' || n.kind !== 'effect') return;
              e.preventDefault();
              e.stopPropagation();
              remove(n);
            }}
          >
            {iconOf(n, layerOf(n))}
            <span>{n.label}</span>
          </button>
        ))}
      </div>
      {(Object.keys(places).length > 0 || zoom !== 1) && (
        <button type="button" className="ms-tab ms-tidy" title="Every node back in line, at its usual size" onClick={() => { setZoom(1); if (Object.keys(places).length) commit([{ op: 'comp', set: { nodePlaces: undefined } }]); }}>
          Tidy up
        </button>
      )}
      {menu && <PopupMenu x={menu.x} y={menu.y} title={menu.node.label} label={`${menu.node.label}: node menu`} groups={menuOf(menu.node)} onClose={() => setMenu(null)} />}
    </div>
  );
};
