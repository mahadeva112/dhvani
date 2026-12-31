import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CircleSlash2, Download, Eye, EyeOff, GitFork, LayoutGrid, Layers, MoreHorizontal, Pencil, Pipette, Plus, RotateCcw, Scan, SquarePlus, Trash2 } from 'lucide-react';
import { addBeside, addOutside, addSerial, compileGraph, connect, disconnect, graphOf, IN, MAX_NODES, NODE_H, NODE_W, oneTable, OUT, removeNodes, tidyGraph, withGraph, type ColourGraph, type ColourNode } from '../services/colourGraph';
import { cubeText } from '../services/colourTools';
import { gradeGl } from '../services/gradeGl';
import { NEUTRAL_GRADE, type VideoLook } from '../services/videoLooks';
import { useTakeKeys } from './firstKeys';
import { PopupMenu, type MenuItem } from './VideoInsertLane';

/*
 * A look's nodes (services/colourGraph.ts), as Resolve's node graph: each a
 * small picture of what it makes, joined from the picture on the left to what
 * is seen on the right. A click picks the node the wheels and the curves work
 * on; a drag moves it; a drag from its right side joins it to another.
 */

const PORT = 5;
const MIXER_W = 36;
const isNode = (n: ColourNode) => n.kind === 'node';
const wideOf = (n: ColourNode) => (isNode(n) ? NODE_W : MIXER_W);

/** What each node makes of the still, small; made a moment after the last change. */
const useThumbs = (graph: ColourGraph, still: string | null) => {
  const [pictures, setPictures] = useState<Record<string, string>>({});
  const image = useRef<{ url: string; img: HTMLImageElement } | null>(null);
  const first = useRef(true);
  useEffect(() => {
    if (!still) return;
    let left = false;
    const make = async () => {
      if (image.current?.url !== still) {
        const img = new Image();
        img.src = still;
        await img.decode().catch(() => undefined);
        if (left || !img.naturalWidth) return;
        image.current = { url: still, img };
      }
      const card = gradeGl();
      if (!card || !image.current) return;
      const out = document.createElement('canvas');
      out.width = NODE_W * 2;
      out.height = 104;
      const ctx = out.getContext('2d')!;
      const { img } = image.current;
      const w = Math.min(320, img.naturalWidth);
      const h = Math.max(1, Math.round((w * img.naturalHeight) / img.naturalWidth));
      const next: Record<string, string> = {};
      for (const n of graph.nodes) {
        if (left) return;
        if (!isNode(n)) continue;
        if (!card.draw(img, w, h, [{ steps: compileGraph(graph, 1, { upTo: n.id }), t: 0 }])) return;
        const k = Math.max(out.width / w, out.height / h);
        ctx.drawImage(card.canvas, (out.width - w * k) / 2, (out.height - h * k) / 2, w * k, h * k);
        next[n.id] = out.toDataURL('image/jpeg', 0.7);
        // The page goes on between two of them.
        await new Promise((done) => setTimeout(done));
      }
      if (!left) setPictures(next);
    };
    const timer = window.setTimeout(() => void make(), first.current ? 0 : 220);
    first.current = false;
    return () => {
      left = true;
      window.clearTimeout(timer);
    };
  }, [graph, still]);
  return pictures;
};

export const NodeGraph: React.FC<{
  look: VideoLook;
  picked: string;
  onPick: (id: string) => void;
  onChange: (look: VideoLook) => void;
  still: string | null;
  /** On the Color page: its keys (Alt + S, P, L, O) work wherever the pointer is. */
  keys?: boolean;
  height?: number;
}> = ({ look, picked, onPick, onChange, still, keys = false, height = 232 }) => {
  const graph = useMemo(() => graphOf(look), [look.graph, look.grade, look.key, look.window, look.nodes, look.look]);
  const box = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(380);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const read = () => setRoom(el.clientWidth);
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const pictures = useThumbs(graph, still);
  const [drag, setDrag] = useState<{ id: string; dx: number; dy: number } | null>(null);
  const [wire, setWire] = useState<{ from: string; x: number; y: number; to: string | null } | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; id: string | null } | null>(null);
  const [naming, setNaming] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);

  const width = Math.max(...graph.nodes.map((n) => n.x + wideOf(n))) + 60;
  const tall = Math.max(...graph.nodes.map((n) => n.y + NODE_H)) + 24;
  // All of it in sight, down to half its size; beyond that it scrolls.
  const scale = Math.min(1, Math.max(0.5, Math.min(room / width, (height - 40) / tall)));
  const mid = graph.nodes.find((n) => n.id === graph.links.find((l) => l.from === IN)?.to)?.y ?? 60;
  const at = (n: ColourNode) => (drag?.id === n.id ? { ...n, x: n.x + drag.dx, y: n.y + drag.dy } : n);
  const byId = new Map(graph.nodes.map((n) => [n.id, at(n)]));
  const outOf = (id: string) => (id === IN ? { x: 14, y: mid + 30 } : { x: byId.get(id)!.x + wideOf(byId.get(id)!), y: byId.get(id)!.y + 30 });
  const inOf = (id: string, n = 0, of = 1) => (id === OUT ? { x: Math.max(width - 14, room / scale - 14), y: mid + 30 } : { x: byId.get(id)!.x, y: byId.get(id)!.y + (of > 1 ? 14 + (n * 40) / Math.max(1, of - 1) : 30) });
  const curve = (a: { x: number; y: number }, b: { x: number; y: number }) => {
    const bend = Math.max(18, Math.abs(b.x - a.x) / 2);
    return `M${a.x} ${a.y}C${a.x + bend} ${a.y} ${b.x - bend} ${b.y} ${b.x} ${b.y}`;
  };

  const save = (next: ColourGraph) => onChange(withGraph(look, next));
  const now = graph.nodes.find((n) => n.id === picked) ?? graph.nodes.find(isNode)!;
  const take = (made: { graph: ColourGraph; id: string } | null) => {
    if (!made) return;
    save(made.graph);
    onPick(made.id);
  };
  /** The node new ones go beside: the picked one, or the last before the end. */
  const add = {
    serial: (id = now.id) => take(addSerial(graph, id, NEUTRAL_GRADE)),
    before: (id = now.id) => take(addSerial(graph, id, NEUTRAL_GRADE, true)),
    parallel: (id = now.id) => take(addBeside(graph, id, 'parallel', NEUTRAL_GRADE)),
    layer: (id = now.id) => take(addBeside(graph, id, 'layer', NEUTRAL_GRADE)),
    outside: (id = now.id) => take(addOutside(graph, id, NEUTRAL_GRADE)),
  };
  const remove = (id: string) => {
    const next = removeNodes(graph, new Set([id]));
    if (next.nodes.length === graph.nodes.length) return;
    save(next);
    if (!next.nodes.some((n) => n.id === picked)) onPick(next.nodes.filter(isNode).at(-1)!.id);
  };
  const change = (id: string, patch: Partial<ColourNode>) => save({ ...graph, nodes: graph.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n)) });
  const flip = (n: ColourNode) => change(n.id, { off: n.off ? undefined : true });

  useTakeKeys((e) => {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'TEXTAREA' || t.isContentEditable || (t.tagName === 'INPUT' && (t as HTMLInputElement).type !== 'range'))) return false;
    if (keys && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
      const how = { KeyS: add.serial, KeyP: add.parallel, KeyL: add.layer, KeyO: add.outside }[e.code];
      if (!how) return false;
      how();
      return true;
    }
    if (!box.current?.contains(document.activeElement) || e.ctrlKey || e.metaKey || e.altKey) return false;
    if (e.key === 'Delete' || e.key === 'Backspace') {
      if (link) {
        const [from, to] = link.split('>');
        save(disconnect(graph, { from, to }));
        setLink(null);
      } else remove(now.id);
      return true;
    }
    if (e.key.toLowerCase() === 'd') return flip(now), true;
    return false;
  });

  /** A press on a node: a click picks it, a drag moves it. */
  const press = (n: ColourNode) => (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    box.current?.focus({ preventScroll: true });
    setLink(null);
    if (isNode(n)) onPick(n.id);
    const [x0, y0] = [e.clientX, e.clientY];
    let moved = { dx: 0, dy: 0 };
    const move = (ev: PointerEvent) => {
      if (!moved.dx && !moved.dy && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return;
      moved = { dx: Math.max(30 - n.x, (ev.clientX - x0) / scale), dy: Math.max(4 - n.y, (ev.clientY - y0) / scale) };
      setDrag({ id: n.id, ...moved });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setDrag(null);
      if (moved.dx || moved.dy) change(n.id, { x: Math.round(n.x + moved.dx), y: Math.round(n.y + moved.dy) });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  /** From a way out: a line under the pointer, to the node it is let go on. */
  const pull = (from: string) => (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const world = (e.currentTarget.closest('[data-graph-world]') as HTMLElement).getBoundingClientRect();
    const target = (ev: PointerEvent) => (document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-graph-to]') as HTMLElement | null)?.dataset.graphTo ?? null;
    const move = (ev: PointerEvent) => {
      const to = target(ev);
      setWire({ from, x: (ev.clientX - world.left) / scale, y: (ev.clientY - world.top) / scale, to: to && connect(graph, from, to) ? to : null });
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setWire(null);
      const to = target(ev);
      const next = to ? connect(graph, from, to) : null;
      if (next) save(next);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const saveCube = () => {
    const table = oneTable(compileGraph(graph, look.strength, { windows: false }));
    if (!table) return;
    const url = URL.createObjectURL(new Blob([cubeText({ ...table, name: 'Dhvani grade' })], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'Dhvani grade.cube';
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const full = graph.nodes.length >= MAX_NODES;
  const menuNode = menu?.id ? graph.nodes.find((n) => n.id === menu.id) : undefined;
  const ofNode = (n: ColourNode): MenuItem[][] =>
    isNode(n)
      ? [
          [
            { label: 'Add after it', icon: SquarePlus, shortcut: 'Alt S', on: () => add.serial(n.id), disabled: full },
            { label: 'Add before it', icon: SquarePlus, on: () => add.before(n.id), disabled: full },
            { label: 'Add beside it, added up (parallel)', icon: GitFork, shortcut: 'Alt P', on: () => add.parallel(n.id), disabled: full },
            { label: 'Add over it (layer)', icon: Layers, shortcut: 'Alt L', on: () => add.layer(n.id), disabled: full },
            { label: 'Add for what is outside it', icon: CircleSlash2, shortcut: 'Alt O', on: () => add.outside(n.id), disabled: full || (!n.pick && !n.window) },
          ],
          [
            { label: n.off ? 'Turn it on' : 'Turn it off', icon: n.off ? Eye : EyeOff, shortcut: 'D', on: () => flip(n) },
            { label: 'Rename', icon: Pencil, on: () => setNaming(n.id) },
            { label: 'Start it again', icon: RotateCcw, on: () => save({ ...graph, nodes: graph.nodes.map((x) => (x.id === n.id ? { id: x.id, kind: 'node', x: x.x, y: x.y, look: 'grade', strength: 1, grade: NEUTRAL_GRADE, ...(x.name && { name: x.name }) } : x)) }) },
          ],
          [{ label: 'Delete', icon: Trash2, shortcut: 'Del', danger: true, on: () => remove(n.id), disabled: graph.nodes.filter(isNode).length < 2 }],
        ]
      : [
          [
            { label: 'Parallel: what each changed, added up', checked: n.kind === 'parallel', on: () => change(n.id, { kind: 'parallel' }) },
            { label: 'Layer: each over the last', checked: n.kind === 'layer', on: () => change(n.id, { kind: 'layer' }) },
          ],
        ];
  const ofGraph: MenuItem[][] = [
    [
      { label: 'Put the nodes in order', icon: LayoutGrid, on: () => save(tidyGraph(graph)) },
      { label: 'Save all of it as a .cube LUT…', icon: Download, on: saveCube },
    ],
  ];
  const tool = 'h-7 w-7 rounded-md grid place-items-center text-slate-400 hover:text-white hover:bg-white/10 disabled:opacity-30 cursor-default';
  return (
    <section aria-label="Nodes" className="shrink-0 flex flex-col border-b border-black bg-[#111215]" style={{ height }}>
      <div className="h-8 shrink-0 flex items-center gap-0.5 pl-3 pr-1.5">
        <span className="flex-1 min-w-0 truncate text-[12px] font-semibold text-slate-100">
          Nodes <span className="ml-1 font-normal text-slate-500 tabular-nums">{graph.nodes.filter(isNode).length}</span>
        </span>
        <button type="button" disabled={full} onClick={() => add.serial()} title="Add a node after the picked one (Alt + S)" aria-label="Add a node after the picked one" className={tool}><Plus className="w-4 h-4" /></button>
        <button type="button" disabled={full} onClick={() => add.parallel()} title="Beside the picked one, what both change added up (Alt + P)" aria-label="Add a parallel node" className={tool}><GitFork className="w-3.5 h-3.5" /></button>
        <button type="button" disabled={full} onClick={() => add.layer()} title="Over the picked one: it shows where its colour or window is (Alt + L)" aria-label="Add a layer node" className={tool}><Layers className="w-3.5 h-3.5" /></button>
        <button type="button" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMenu({ x: r.left, y: r.bottom + 4, id: null }); }} aria-haspopup="menu" title="Put in order, save as a LUT" aria-label="More for the nodes" className={tool}><MoreHorizontal className="w-4 h-4" /></button>
      </div>
      <div
        ref={box}
        tabIndex={0}
        className="relative flex-1 min-h-0 overflow-auto custom-scrollbar outline-none"
        style={{ backgroundImage: 'radial-gradient(rgba(255,255,255,.05) 1px, transparent 1px)', backgroundSize: '16px 16px' }}
        onPointerDown={(e) => {
          if (e.target === e.currentTarget || (e.target as HTMLElement).dataset.graphWorld !== undefined) setLink(null);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          const id = (e.target as HTMLElement).closest<HTMLElement>('[data-graph-node]')?.dataset.graphNode ?? null;
          if (id && byId.get(id)?.kind === 'node') onPick(id);
          setMenu({ x: e.clientX, y: e.clientY, id });
        }}
      >
        <div data-graph-world="" className="relative origin-top-left" style={{ width: Math.max(width, room / scale), height: tall, transform: `scale(${scale})` }}>
          <svg className="absolute inset-0 w-full h-full overflow-visible pointer-events-none" aria-hidden="true">
            {graph.links.map((l) => {
              const many = graph.links.filter((x) => x.to === l.to);
              const id = `${l.from}>${l.to}`;
              const d = curve(outOf(l.from), inOf(l.to, many.indexOf(l), many.length));
              return (
                <g key={id}>
                  <path d={d} fill="none" stroke={link === id ? '#a5b4fc' : '#6b7280'} strokeWidth={link === id ? 2.5 : 1.5} />
                  <path d={d} fill="none" stroke="transparent" strokeWidth={12} className="pointer-events-auto" onPointerDown={() => { box.current?.focus({ preventScroll: true }); setLink(id); }}>
                    <title>Click it and press Delete to take it off</title>
                  </path>
                </g>
              );
            })}
            {wire && <path d={curve(outOf(wire.from), wire.to ? inOf(wire.to) : wire)} fill="none" stroke={wire.to ? '#a5b4fc' : '#64748b'} strokeWidth={2} strokeDasharray={wire.to ? undefined : '4 4'} />}
          </svg>
          {/* The picture on the left, what is seen on the right */}
          <span onPointerDown={pull(IN)} title="The picture as it comes: drag from here to a node" className="absolute w-[14px] h-[14px] -ml-[7px] -mt-[7px] rounded-full bg-emerald-500 border-2 border-black cursor-crosshair touch-none" style={{ left: 14, top: mid + 30 }} />
          <span data-graph-to={OUT} title="What is seen: drag the last node here" className={`absolute w-[14px] h-[14px] -ml-[7px] -mt-[7px] rounded-full border-2 border-black ${wire?.to === OUT ? 'bg-indigo-300' : 'bg-emerald-500'}`} style={{ left: inOf(OUT).x, top: inOf(OUT).y }} />
          {graph.nodes.map((raw, n) => {
            const node = at(raw);
            const on = node.id === now.id;
            const many = graph.links.filter((l) => l.to === node.id).length;
            const out = <span onPointerDown={pull(node.id)} title="Drag to another node to join them" className="absolute rounded-full bg-slate-400 hover:bg-indigo-300 border border-black cursor-crosshair touch-none before:absolute before:-inset-2" style={{ width: PORT * 2, height: PORT * 2, right: -PORT, top: 30 - PORT }} />;
            const into = <span className={`absolute rounded-full border border-black ${wire?.to === node.id ? 'bg-indigo-300' : 'bg-slate-400'}`} style={{ width: PORT * 2, height: PORT * 2, left: -PORT, top: 30 - PORT }} />;
            if (!isNode(node))
              return (
                <div key={node.id} data-graph-node={node.id} data-graph-to={node.id} onPointerDown={press(raw)} title={`${node.kind === 'parallel' ? 'Parallel: what each changed, added up' : 'Layer: each over the last'} · ${many} ways in`} className={`absolute h-[60px] w-9 rounded-md border bg-slate-800 grid place-items-center text-slate-300 cursor-default touch-none ${wire?.to === node.id ? 'border-indigo-300' : 'border-slate-600'}`} style={{ left: node.x, top: node.y }}>
                  {node.kind === 'parallel' ? <GitFork className="w-4 h-4" /> : <Layers className="w-4 h-4" />}
                  <span className="absolute rounded-full bg-slate-400 border border-black cursor-crosshair touch-none" onPointerDown={pull(node.id)} style={{ width: PORT * 2, height: PORT * 2, right: -PORT, top: 30 - PORT }} />
                </div>
              );
            const number = graph.nodes.filter((x, i) => i <= n && isNode(x)).length;
            return (
              <div
                key={node.id}
                data-graph-node={node.id}
                data-graph-to={node.id}
                role="button"
                aria-pressed={on}
                aria-label={`Node ${number}${node.name ? `, ${node.name}` : ''}${node.off ? ', off' : ''}`}
                title={`Node ${number}${node.name ? ` · ${node.name}` : ''}\nClick to work on it · drag to move it · double-click its name to rename it`}
                onPointerDown={press(raw)}
                className={`absolute rounded-[5px] border-2 bg-slate-900 cursor-default touch-none select-none ${on ? 'border-indigo-400' : wire?.to === node.id ? 'border-indigo-300' : 'border-slate-700 hover:border-slate-500'}`}
                style={{ left: node.x, top: node.y, width: NODE_W, height: NODE_H }}
              >
                <span className={`block h-[52px] rounded-t-[3px] bg-slate-800 bg-cover bg-center ${node.off ? 'opacity-35 grayscale' : ''}`} style={pictures[node.id] ? { backgroundImage: `url(${pictures[node.id]})` } : undefined} />
                <span className="h-[18px] px-1 flex items-center gap-1 text-[10px] leading-none text-slate-300">
                  <button type="button" onPointerDown={(e) => e.stopPropagation()} onClick={() => flip(raw)} aria-pressed={!node.off} title={node.off ? 'Off: click to turn it on' : 'Turn it off'} className={`shrink-0 font-mono text-[10px] px-0.5 rounded-sm cursor-default ${node.off ? 'text-slate-500 line-through' : 'text-white hover:bg-white/10'}`}>{String(number).padStart(2, '0')}</button>
                  {naming === node.id ? (
                    <input
                      autoFocus
                      defaultValue={node.name ?? ''}
                      maxLength={24}
                      aria-label="Name of the node"
                      onPointerDown={(e) => e.stopPropagation()}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === 'Enter') e.currentTarget.blur();
                        if (e.key === 'Escape') setNaming(null);
                      }}
                      onBlur={(e) => {
                        if (naming === node.id) change(node.id, { name: e.currentTarget.value.trim() || undefined });
                        setNaming(null);
                      }}
                      className="flex-1 min-w-0 h-[15px] px-0.5 bg-black text-[10px] text-white outline-none border border-indigo-400 rounded-sm"
                    />
                  ) : (
                    <span className="flex-1 min-w-0 truncate" onDoubleClick={() => setNaming(node.id)}>{node.name ?? ''}</span>
                  )}
                  {node.pick && <Pipette className="shrink-0 w-2.5 h-2.5 text-slate-400" aria-label="Works on a picked colour" />}
                  {node.window && <Scan className="shrink-0 w-2.5 h-2.5 text-slate-400" aria-label="Works in a window" />}
                </span>
                {into}
                {out}
              </div>
            );
          })}
        </div>
      </div>
      {menu && <PopupMenu x={menu.x} y={menu.y} title={menuNode ? (isNode(menuNode) ? menuNode.name || 'Node' : 'Mixer') : 'Nodes'} label="Nodes: menu" groups={menuNode ? ofNode(menuNode) : ofGraph} onClose={() => setMenu(null)} />}
    </section>
  );
};
