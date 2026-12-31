import { packLut, type CubeLut } from './colourTools.ts';
import { cleanKey, keyMath, keyPixel } from '../server/lib/pictureTools.js';
import { FINE_TABLE, gridOf, runGrade, runMath, TABLE } from './gradeBake.ts';
import { gradeMath, lookDef, normalizeGrade, normalizeLooks, type GradeWindow, type LookGrade, type LookId, type LookKey, type LookMath, type VideoLook } from './videoLooks.ts';

/*
 * A look as a graph of nodes, as Resolve's Color page (Studio step 3,
 * 2026-12-30). Each node is a whole grade of its own (wheels, curves, a LUT,
 * one colour changed), on all of the picture or on a part of it: a picked
 * colour, a window. Nodes follow each other, or go side by side into a mixer:
 * a parallel one adds what each changed, a layer one lays each over the last.
 *
 * What the preview and the MP4 run is worked out here once (`compileGraph`):
 * a short list of steps, each a table and perhaps a mask. As much as can be is
 * put in one table, so a graph with no window is one table however many nodes.
 */

/** The part of the picture's colours a node works on, and how softly it ends. */
export interface ColourPick {
  /** Its place round the wheel, and how far either side; 180 is any. */
  hue: number;
  range: number;
  /** How strong the colour is, and how light, 0–1: from, to. */
  sat: [number, number];
  light: [number, number];
  soft: number;
  /** All but it. */
  invert?: boolean;
}
export type NodeKind = 'node' | 'parallel' | 'layer';
export interface ColourNode {
  id: string;
  kind: NodeKind;
  name?: string;
  off?: boolean;
  /** Its place in the graph's picture, px. */
  x: number;
  y: number;
  look: LookId;
  strength: number;
  grade?: LookGrade;
  key?: LookKey;
  pick?: ColourPick;
  window?: GradeWindow;
}
/** `in` is the picture as it comes, `out` what is seen. A mixer's links are in the order they are laid. */
export interface ColourLink {
  from: string;
  to: string;
}
export interface ColourGraph {
  nodes: ColourNode[];
  links: ColourLink[];
}
export const IN = 'in';
export const OUT = 'out';
export const MAX_NODES = 24;
export const NODE_W = 92;
export const NODE_H = 74;
const STEP_X = 128;
const STEP_Y = 92;

const num = (v: unknown, lo: number, hi: number, none: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : none);
const r3 = (v: number) => Math.round(v * 1000) / 1000;
export const ANY_PICK: ColourPick = { hue: 0, range: 180, sat: [0, 1], light: [0, 1], soft: 0.15 };
export const cleanPick = (raw: unknown): ColourPick | undefined => {
  if (!raw || typeof raw !== 'object') return undefined;
  const p = raw as Partial<ColourPick>;
  const span = (v: unknown): [number, number] => {
    const [a, b] = Array.isArray(v) ? v : [0, 1];
    const lo = r3(num(a, 0, 1, 0));
    return [lo, r3(Math.max(lo, num(b, 0, 1, 1)))];
  };
  const out: ColourPick = { hue: Math.round(((num(p.hue, -720, 720, 0) % 360) + 360) % 360), range: Math.round(num(p.range, 1, 180, 180)), sat: span(p.sat), light: span(p.light), soft: r3(num(p.soft, 0, 1, 0.15)), ...(p.invert === true && { invert: true }) };
  const all = out.range === 180 && out.sat[0] === 0 && out.sat[1] === 1 && out.light[0] === 0 && out.light[1] === 1;
  return all && !out.invert ? undefined : out;
};

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / Math.max(1e-6, b - a)));
  return t * t * (3 - 2 * t);
};
/** How much of a colour (0–1 each) is in the pick. */
export const pickWeight = (p: ColourPick, r: number, g: number, b: number): number => {
  const hi = Math.max(r, g, b);
  const lo = Math.min(r, g, b);
  const d = hi - lo;
  let w = 1;
  if (p.range < 180) {
    // Greys have no place round the wheel.
    const hue = d === 0 ? 0 : (360 + 60 * (hi === r ? (g - b) / d : hi === g ? 2 + (b - r) / d : 4 + (r - g) / d)) % 360;
    const off = Math.abs(hue - p.hue);
    const far = Math.min(off, 360 - off);
    const soft = 4 + p.soft * 40;
    w = (1 - smooth(p.range - soft / 2, p.range + soft / 2, far)) * smooth(0.01, 0.05, d);
  }
  const between = (v: number, [from, to]: [number, number]) => {
    const soft = 0.01 + p.soft * 0.3;
    return (from <= 0 ? 1 : smooth(from - soft, from, v)) * (to >= 1 ? 1 : 1 - smooth(to, to + soft, v));
  };
  if (w > 0) w *= between(hi === 0 ? 0 : d / hi, p.sat) * between(0.2126 * r + 0.7152 * g + 0.0722 * b, p.light);
  return p.invert ? 1 - w : w;
};

/* ---------- Made safe, and made from what a look was ---------- */

/** What a node keeps of a look, through the look's own check. */
const nodeOf = (raw: Partial<ColourNode>, n: number): ColourNode | null => {
  const kind: NodeKind = raw.kind === 'parallel' || raw.kind === 'layer' ? raw.kind : 'node';
  if (typeof raw.id !== 'string' || !raw.id || raw.id === IN || raw.id === OUT) return null;
  const [look] = normalizeLooks([{ id: 'n', start: 0, end: 1, look: raw.look ?? 'grade', strength: raw.strength, grade: raw.grade, key: raw.key, window: raw.window }]);
  if (!look) return null;
  const pick = kind === 'node' ? cleanPick(raw.pick) : undefined;
  return {
    id: raw.id, kind, x: Math.round(num(raw.x, 0, 6000, 60 + n * STEP_X)), y: Math.round(num(raw.y, 0, 3000, 40)), look: look.look, strength: look.strength,
    ...(typeof raw.name === 'string' && raw.name.trim() && { name: raw.name.trim().slice(0, 24) }), ...(raw.off === true && { off: true }),
    ...(kind === 'node' && { ...(look.grade && { grade: look.grade }), ...(look.key && { key: look.key }), ...(look.window && { window: look.window }) }), ...(pick && { pick }),
  };
};

/** The node (or nodes, into a mixer) that `id` takes from, in order. */
export const inputsOf = (g: ColourGraph, id: string): string[] => g.links.filter((l) => l.to === id).map((l) => l.from);

/** Whether `from` can be reached going back from `to`: a link the other way would go round. */
const reaches = (links: ColourLink[], to: string, from: string, seen = new Set<string>()): boolean => {
  if (to === from) return true;
  if (seen.has(to)) return false;
  seen.add(to);
  return links.some((l) => l.to === to && reaches(links, l.from, from, seen));
};

/** A saved graph made safe: known nodes, one way in for each (any number into a mixer), nothing going round. Undefined with no node. */
export const cleanGraph = (raw: unknown): ColourGraph | undefined => {
  const g = raw as Partial<ColourGraph> | null | undefined;
  if (!g || !Array.isArray(g.nodes)) return undefined;
  const nodes: ColourNode[] = [];
  for (const [n, r] of g.nodes.slice(0, MAX_NODES).entries()) {
    const node = r && typeof r === 'object' ? nodeOf(r, n) : null;
    if (node && !nodes.some((x) => x.id === node.id)) nodes.push(node);
  }
  if (nodes.length === 0) return undefined;
  const kind = new Map(nodes.map((n) => [n.id, n.kind]));
  const links: ColourLink[] = [];
  for (const l of Array.isArray(g.links) ? g.links.slice(0, 200) : []) {
    if (!l || !(l.from === IN || kind.has(l.from)) || !(l.to === OUT || kind.has(l.to))) continue;
    const many = kind.get(l.to) === 'parallel' || kind.get(l.to) === 'layer';
    if (links.some((x) => x.to === l.to && (!many || x.from === l.from)) || reaches(links, l.from, l.to)) continue;
    links.push({ from: l.from, to: l.to });
  }
  return { nodes, links };
};

/** Whether a look is a graph of more than its own one grade. */
export const hasGraph = (look: Pick<VideoLook, 'graph'>): boolean => Boolean(look.graph?.nodes.length);

/** A look as a graph: its own, or what it is without one: itself as node 1, and the corrections laid after it. */
export const graphOf = (look: Pick<VideoLook, 'look' | 'strength' | 'grade' | 'key' | 'window' | 'nodes' | 'graph'>): ColourGraph => {
  if (look.graph) return look.graph;
  const first: ColourNode = { id: '1', kind: 'node', x: 60, y: 60, look: look.look, strength: 1, ...(look.grade && { grade: look.grade }), ...(look.key && { key: look.key }), ...(look.window && { window: look.window }) };
  const nodes = [first];
  const links: ColourLink[] = [{ from: IN, to: '1' }];
  let end = '1';
  // A correction beside the last ones goes into their mixer; the next in line starts after it.
  let fork = '1';
  let mixer: string | null = null;
  let row = 0;
  let x = first.x;
  for (const n of look.nodes ?? []) {
    const id = String(nodes.length + 1);
    const node: ColourNode = {
      id, kind: 'node', look: n.look, strength: n.strength, x: 0, y: 60, ...(n.bypass && { off: true }),
      ...(n.range < 180 && { pick: { ...ANY_PICK, hue: Math.round(n.hue) % 360, range: Math.round(n.range), soft: 0.2 } }),
    };
    if (n.parallel && nodes.length > 1) {
      if (!mixer) {
        mixer = `${id}m`;
        links.push({ from: end, to: mixer });
      }
      row += 1;
      nodes.push({ ...node, x, y: 60 + row * STEP_Y });
      links.push({ from: fork, to: id }, { from: id, to: mixer });
      continue;
    }
    if (mixer) {
      x += STEP_X;
      nodes.push({ id: mixer, kind: 'parallel', x, y: 60, look: 'grade', strength: 1 });
      end = mixer;
      mixer = null;
      row = 0;
    }
    x += STEP_X;
    nodes.push({ ...node, x });
    links.push({ from: end, to: id });
    fork = end;
    end = id;
  }
  if (mixer) {
    nodes.push({ id: mixer, kind: 'parallel', x: x + STEP_X, y: 60, look: 'grade', strength: 1 });
    end = mixer;
  }
  links.push({ from: end, to: OUT });
  return { nodes, links };
};

/** One node as a look by itself, so that every card of a look works on it. */
export const lookOfNode = (look: VideoLook, node: ColourNode): VideoLook => {
  const { nodes: _n, graph: _g, grade: _a, key: _k, window: _w, denoise: _d, noise: _z, only: _o, showOnly: _s, versions: _v, version: _i, ...rest } = look;
  return { ...rest, look: node.look, strength: node.strength, ...(node.grade && { grade: node.grade }), ...(node.key && { key: node.key }), ...(node.window && { window: node.window }) };
};
/** The look with that node's settings as `edited` has them. */
export const withNodeLook = (look: VideoLook, id: string, edited: VideoLook): VideoLook => {
  const graph = graphOf(look);
  const nodes = graph.nodes.map((n) => {
    if (n.id !== id) return n;
    const { grade: _g, key: _k, window: _w, ...rest } = n;
    return { ...rest, look: edited.look, strength: edited.strength, ...(edited.grade && { grade: edited.grade }), ...(edited.key && { key: edited.key }), ...(edited.window && { window: edited.window }) };
  });
  // Of the whole look: its sharpen, vignette and grain.
  return withGraph({ ...look, ...(edited.fx ? { fx: edited.fx } : { fx: undefined }) }, { ...graph, nodes });
};
/** The look with this graph: kept as a plain look while it is one node with nothing a plain look cannot hold. */
export const withGraph = (look: VideoLook, graph: ColourGraph): VideoLook => {
  const { nodes: _n, graph: _g, grade: _a, key: _k, window: _w, ...rest } = look;
  const [only] = graph.nodes;
  if (graph.nodes.length === 1 && only.kind === 'node' && !only.off && !only.pick && !only.name && graph.links.length === 2 && inputsOf(graph, OUT)[0] === only.id && inputsOf(graph, only.id)[0] === IN && only.strength === 1)
    return { ...rest, look: only.look, ...(only.grade && { grade: only.grade }), ...(only.key && { key: only.key }), ...(only.window && { window: only.window }) };
  // Without the graph (an older Dhvani), it is its first node.
  const first = graph.nodes.find((n) => n.kind === 'node') ?? only;
  return { ...rest, look: first?.look ?? 'grade', ...(first?.grade && { grade: first.grade }), graph };
};

/* ---------- Changing it ---------- */

let made = 0;
const freshId = (g: ColourGraph) => {
  let id = '';
  do id = `n${(++made).toString(36)}${g.nodes.length}`;
  while (g.nodes.some((n) => n.id === id));
  return id;
};
const free = (g: ColourGraph, x: number, y: number) => {
  let at = y;
  while (g.nodes.some((n) => Math.abs(n.x - x) < NODE_W && Math.abs(n.y - at) < NODE_H)) at += STEP_Y;
  return at;
};
const plain = (id: string, x: number, y: number, neutral: LookGrade): ColourNode => ({ id, kind: 'node', x, y, look: 'grade', strength: 1, grade: neutral });

/** A node after `after`: what took from that takes from it. Everything to its right makes room. */
export const addSerial = (g: ColourGraph, after: string, neutral: LookGrade, before = false): { graph: ColourGraph; id: string } | null => {
  if (g.nodes.length >= MAX_NODES) return null;
  const at = g.nodes.find((n) => n.id === after);
  if (!at) return null;
  const id = freshId(g);
  const x = before ? at.x : at.x + STEP_X;
  const nodes = g.nodes.map((n) => (n.x >= x - NODE_W / 2 && (n !== at || before) ? { ...n, x: n.x + STEP_X } : n));
  const links = before
    ? [...g.links.map((l) => (l.to === after ? { ...l, to: id } : l)), { from: id, to: after }]
    : [...g.links.map((l) => (l.from === after ? { ...l, from: id } : l)), { from: after, to: id }];
  return { graph: { nodes: [...nodes, plain(id, x, at.y, neutral)], links }, id };
};

/** A node beside `beside`, both into a mixer: the one it goes into already when that is of the kind, else a new one after it. */
export const addBeside = (g: ColourGraph, beside: string, kind: 'parallel' | 'layer', neutral: LookGrade): { graph: ColourGraph; id: string } | null => {
  const at = g.nodes.find((n) => n.id === beside);
  if (!at || at.kind !== 'node' || g.nodes.length + 2 > MAX_NODES) return null;
  const id = freshId(g);
  const from = inputsOf(g, beside)[0] ?? IN;
  const into = g.links.filter((l) => l.from === beside).map((l) => g.nodes.find((n) => n.id === l.to)).find((n) => n?.kind === kind);
  const node = plain(id, at.x, free(g, at.x, at.y + STEP_Y), neutral);
  if (into) return { graph: { nodes: [...g.nodes, node], links: [...g.links, { from, to: id }, { from: id, to: into.id }] }, id };
  const mixer = `${id}m`;
  const x = at.x + STEP_X;
  const nodes = g.nodes.map((n) => (n !== at && n.x >= x - NODE_W / 2 ? { ...n, x: n.x + STEP_X } : n));
  return {
    graph: { nodes: [...nodes, node, { id: mixer, kind, x, y: at.y, look: 'grade', strength: 1 }], links: [...g.links.map((l) => (l.from === beside ? { ...l, from: mixer } : l)), { from: beside, to: mixer }, { from, to: id }, { from: id, to: mixer }] },
    id,
  };
};

/** A node on all that `of` leaves (Resolve's Outside node): the same pick and window turned about, after it. */
export const addOutside = (g: ColourGraph, of: string, neutral: LookGrade): { graph: ColourGraph; id: string } | null => {
  const at = g.nodes.find((n) => n.id === of);
  if (!at || (!at.pick && !at.window)) return null;
  const made = addSerial(g, of, neutral);
  if (!made) return null;
  // Of a pick or a window alone; with both, of the window.
  const part = at.window ? { window: { ...at.window, outside: !at.window.outside || undefined } } : { pick: { ...at.pick!, invert: !at.pick!.invert || undefined } };
  return { ...made, graph: { ...made.graph, nodes: made.graph.nodes.map((n) => (n.id === made.id ? { ...n, ...part, name: 'Outside' } : n)) } };
};

/** Nodes taken out: what took from one takes from what it took from. A mixer with one thing left goes too. The last node stays. */
export const removeNodes = (g: ColourGraph, ids: ReadonlySet<string>): ColourGraph => {
  let { nodes, links } = g;
  const drop = (id: string) => {
    const from = links.find((l) => l.to === id)?.from ?? IN;
    // Into a mixer only when more of that way is left: straight from the fork it would be a way with nothing on it.
    const alone = from !== IN && links.filter((l) => l.from === from).length === 1;
    const next: ColourLink[] = [];
    for (const l of links) {
      if (l.to === id) continue;
      if (l.from === id && !alone && nodes.find((n) => n.id === l.to && n.kind !== 'node') && links.filter((x) => x.to === l.to).length > 1) continue;
      const link = l.from === id ? { ...l, from } : l;
      if (!next.some((x) => x.from === link.from && x.to === link.to)) next.push(link);
    }
    links = next;
    nodes = nodes.filter((n) => n.id !== id);
  };
  for (const id of ids) if (nodes.some((n) => n.id === id) && nodes.filter((n) => n.kind === 'node').length > (nodes.find((n) => n.id === id)!.kind === 'node' ? 1 : 0)) drop(id);
  for (let again = true; again; ) {
    again = false;
    for (const n of nodes) {
      if (n.kind === 'node') continue;
      if (links.filter((l) => l.to === n.id).length <= 1) {
        drop(n.id);
        again = true;
        break;
      }
    }
  }
  return { nodes, links };
};

/** `from`'s way out put on `to`: another way in goes, but into a mixer it is one more. Null when it would go round, or is there. */
export const connect = (g: ColourGraph, from: string, to: string): ColourGraph | null => {
  const many = g.nodes.find((n) => n.id === to)?.kind;
  if (from === to || from === OUT || to === IN || g.links.some((l) => l.from === from && l.to === to)) return null;
  const links = many === 'parallel' || many === 'layer' ? g.links : g.links.filter((l) => l.to !== to);
  if (reaches(links, from, to)) return null;
  return { ...g, links: [...links, { from, to }] };
};
export const disconnect = (g: ColourGraph, link: ColourLink): ColourGraph => ({ ...g, links: g.links.filter((l) => l.from !== link.from || l.to !== link.to) });

/** Every node in its place: in columns by how far from the picture it is, one under another where side by side. */
export const tidyGraph = (g: ColourGraph): ColourGraph => {
  const depth = new Map<string, number>([[IN, 0]]);
  const of = (id: string): number => {
    const known = depth.get(id);
    if (known !== undefined) return known;
    depth.set(id, 0);
    const d = 1 + Math.max(0, ...inputsOf(g, id).map(of));
    depth.set(id, d);
    return d;
  };
  const rows = new Map<number, number>();
  const nodes = [...g.nodes].sort((a, b) => of(a.id) - of(b.id) || a.y - b.y).map((n) => {
    const d = of(n.id);
    const row = rows.get(d) ?? 0;
    rows.set(d, row + 1);
    return { ...n, x: 60 + (d - 1) * STEP_X, y: 40 + row * STEP_Y };
  });
  return { ...g, nodes: g.nodes.map((n) => nodes.find((x) => x.id === n.id)!) };
};

/* ---------- What is run ---------- */

/** Colours in, colours out, in place. */
type Run = (buf: Float32Array) => void;
/** A value on the way: a function of one of the pictures made so far (0 is the one that comes in), as a table of any size. */
interface Value {
  reg: number;
  /** A picked colour is in it: its table is finer. */
  fine: boolean;
  /** What it is made of, by its nodes; the same words are the same table. '' is the picture as it is. */
  key: string;
  make: (size: number) => Float32Array;
}

const words = new WeakMap<ColourNode, string>();
/** What a node does, in words: the same for a node saved and read again, so what was not touched is not worked out again while a wheel is dragged. */
const wordsOf = (n: ColourNode): string => {
  let text = words.get(n);
  if (text === undefined) {
    // A LUT's table by its length and a sum of it.
    text = JSON.stringify([n.look, n.strength, n.grade, n.key, n.pick], (k, v) => {
      if (k !== 'data' || typeof v !== 'string') return v;
      let sum = 7;
      for (let i = 0; i < v.length; i++) sum = (sum * 31 + v.charCodeAt(i)) | 0;
      return `${v.length}:${sum}`;
    });
    words.set(n, text);
  }
  return text;
};
const tables = new Map<string, CubeLut>();
const tableOf = (v: Pick<Value, 'key' | 'make'>, size: number): CubeLut => {
  const name = `${size}|${v.key}`;
  let table = tables.get(name);
  if (table) tables.delete(name);
  else table = { name: 'Grade', size, data: v.key === '' ? gridOf(size) : v.make(size) };
  tables.set(name, table);
  if (tables.size > 64) tables.delete(tables.keys().next().value!);
  return table;
};
export interface Part {
  reg: number;
  /** Read through this table; none: as it is. */
  lut?: CubeLut;
}
export type GradeStep =
  /** `b` laid over `a` where the weight (a table giving grey) and the window say. */
  | { kind: 'merge'; a: Part; b: Part; weight?: Part; window?: GradeWindow; amount?: number }
  /** What each of `of` changed of `base`, added up. */
  | { kind: 'add'; base: Part; of: Part[] };

const runAll = (runs: Run[], buf: Float32Array) => {
  for (const run of runs) run(buf);
};

/** What a node does to the colours it works on, its strength and picked colour with it but not its pick or window. */
const wholeRun = (n: ColourNode): Run[] => {
  if (n.off || n.strength <= 0) return [];
  const def = lookDef(n.look);
  const grade = n.look === 'grade' ? normalizeGrade(n.grade) : null;
  const math: LookMath = grade ? gradeMath(grade) : { matrix: def.matrix, slope: def.slope, intercept: def.intercept, gamma: [1, 1, 1] };
  const key = cleanKey(n.key);
  const picked = key ? keyMath({ ...key, show: undefined }, 1) : null;
  const s = Math.min(1, n.strength);
  return [
    (buf) => {
      const was = s < 1 ? buf.slice() : null;
      if (grade) runGrade(grade, math, buf);
      else runMath(math, buf);
      if (picked)
        for (let i = 0; i < buf.length; i += 3) {
          const [r, g, b] = keyPixel(picked, buf[i], buf[i + 1], buf[i + 2]);
          buf[i] = r;
          buf[i + 1] = g;
          buf[i + 2] = b;
        }
      if (was) for (let i = 0; i < buf.length; i++) buf[i] = was[i] + s * (buf[i] - was[i]);
    },
  ];
};
/** The same, only as much as each colour is in the node's pick. */
const pickedRun = (n: ColourNode): Run[] => {
  const runs = wholeRun(n);
  const pick = n.pick;
  if (!pick || runs.length === 0) return runs;
  return [
    (buf) => {
      const was = buf.slice();
      runAll(runs, buf);
      for (let i = 0; i < buf.length; i += 3) {
        const w = pickWeight(pick, was[i], was[i + 1], was[i + 2]);
        for (let c = 0; c < 3; c++) buf[i + c] = was[i + c] + w * (buf[i + c] - was[i + c]);
      }
    },
  ];
};
const weightRun = (p: ColourPick): Run => (buf) => {
  for (let i = 0; i < buf.length; i += 3) buf[i] = buf[i + 1] = buf[i + 2] = pickWeight(p, buf[i], buf[i + 1], buf[i + 2]);
};

/** The steps a graph takes, over the picture 0; each makes the next picture. None: it is as it comes. */
export const compileGraph = (graph: ColourGraph, strength = 1, { windows = true, upTo = OUT }: { windows?: boolean; upTo?: string } = {}): GradeStep[] => {
  const steps: GradeStep[] = [];
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const known = new Map<string, Value>([[IN, { reg: 0, fine: false, key: '', make: gridOf }]]);
  /** `v` with more done to it. */
  const then = (v: Value, runs: Run[], key: string, fine = false): Value => ({
    reg: v.reg,
    fine: v.fine || fine,
    key: `${v.key}>${key}`,
    make: (size) => {
      const data = tableOf(v, size).data.slice();
      runAll(runs, data);
      return data;
    },
  });
  const part = (v: Value): Part => (v.key === '' ? { reg: v.reg } : { reg: v.reg, lut: tableOf(v, v.fine ? FINE_TABLE : TABLE) });
  const step = (s: GradeStep): Value => {
    steps.push(s);
    return { reg: steps.length, fine: false, key: '', make: gridOf };
  };
  /** Where the ways into a mixer part: the nearest picture all of them come from. */
  const forkOf = (ids: string[]): string => {
    const back = (id: string): string[] => {
      const line: string[] = [];
      const seen = new Set<string>();
      let level = [id];
      while (level.length > 0) {
        const next: string[] = [];
        for (const x of level) if (!seen.has(x)) (seen.add(x), line.push(x), next.push(...inputsOf(graph, x)));
        level = next;
      }
      return line;
    };
    const lines = ids.map((id) => new Set([...back(id), IN]));
    return back(ids[0]).concat(IN).find((x) => lines.every((l) => l.has(x))) ?? IN;
  };
  const valueOf = (id: string, trail: ReadonlySet<string> = new Set()): Value => {
    const have = known.get(id);
    if (have) return have;
    const node = byId.get(id);
    if (!node || trail.has(id)) return known.get(IN)!;
    const below = new Set([...trail, id]);
    const from = inputsOf(graph, id);
    let out: Value;
    if (node.kind === 'node') {
      const v = from.length > 0 ? valueOf(from[0], below) : known.get(IN)!;
      const runs = pickedRun(node);
      if (runs.length === 0) out = v;
      else {
        const done = then(v, runs, wordsOf(node), Boolean(node.pick || node.key));
        out = !node.window || !windows ? done : step({ kind: 'merge', a: part(v), b: part(done), window: node.window });
      }
    } else if (from.length === 0) out = known.get(IN)!;
    else if (node.off) out = valueOf(from[0], below);
    else if (node.kind === 'parallel') {
      const values = from.map((x) => valueOf(x, below));
      if (values.length === 1) out = values[0];
      else {
        const base = valueOf(forkOf(from), below);
        if (values.every((v) => v.reg === base.reg))
          out = {
            reg: base.reg,
            fine: values.some((v) => v.fine),
            key: `(${base.key}+${values.map((v) => v.key).join('+')})`,
            make: (size) => {
              const start = tableOf(base, size).data;
              const total = start.slice();
              for (const v of values) {
                const one = tableOf(v, size).data;
                for (let i = 0; i < total.length; i++) total[i] += one[i] - start[i];
              }
              for (let i = 0; i < total.length; i++) total[i] = Math.min(1, Math.max(0, total[i]));
              return total;
            },
          };
        else out = step({ kind: 'add', base: part(base), of: values.map(part) });
      }
    } else {
      out = valueOf(from[0], below);
      for (const id2 of from.slice(1)) {
        const top = byId.get(id2);
        const pick = top?.kind === 'node' && !top.off ? top.pick : undefined;
        const window = windows && top?.kind === 'node' && !top.off ? top.window : undefined;
        if (!pick && !window) {
          // Nothing leaves a part of it out: it covers what is under it.
          out = valueOf(id2, below);
          continue;
        }
        const v = valueOf(inputsOf(graph, id2)[0] ?? IN, below);
        const under = out;
        const n = wordsOf(top!);
        const whole = then(v, wholeRun(top!), `${n}w`);
        if (!window && v.reg === under.reg)
          out = {
            reg: v.reg,
            fine: true,
            key: `[${under.key}/${whole.key}]`,
            make: (size) => {
              const out = tableOf(under, size).data.slice();
              const over = tableOf(whole, size).data;
              const w = tableOf(v, size).data;
              for (let i = 0; i < out.length; i += 3) {
                const k = pickWeight(pick!, w[i], w[i + 1], w[i + 2]);
                for (let c = 0; c < 3; c++) out[i + c] += k * (over[i + c] - out[i + c]);
              }
              return out;
            },
          };
        else out = step({ kind: 'merge', a: part(under), b: part(whole), ...(pick && { weight: part(then(v, [weightRun(pick)], `${n}p`, true)) }), ...(window && { window }) });
      }
    }
    known.set(id, out);
    return out;
  };
  const end = upTo === OUT ? inputsOf(graph, OUT)[0] : upTo;
  const last = end === undefined ? known.get(IN)! : valueOf(end);
  const s = Math.min(1, Math.max(0, strength));
  if (s <= 0) return [];
  if (last.reg === 0 && last.key === '') return [];
  if (s < 1 && last.reg !== 0) steps.push({ kind: 'merge', a: { reg: 0 }, b: part(last), amount: s });
  else if (last.key !== '') {
    const mixed: Value = s === 1 ? last : {
      ...last,
      key: `${last.key}*${s}`,
      make: (size) => {
        const data = gridOf(size);
        const done = tableOf(last, size).data;
        for (let i = 0; i < data.length; i++) data[i] += s * (done[i] - data[i]);
        return data;
      },
    };
    steps.push({ kind: 'merge', a: { reg: last.reg }, b: part(mixed) });
  } else if (last.reg !== steps.length) steps.push({ kind: 'merge', a: { reg: last.reg }, b: { reg: last.reg } });
  return steps;
};

/** Whether the steps are one table over all of the picture. */
export const oneTable = (steps: GradeStep[]): CubeLut | null => {
  const [s] = steps;
  return steps.length === 1 && s.kind === 'merge' && !s.window && !s.weight && s.amount === undefined && s.b.reg === 0 && s.b.lut ? s.b.lut : null;
};

const graphs = new WeakMap<ColourGraph, Map<string, GradeStep[]>>();
/** A look's own graph as steps, worked out once for as long as it is the same. */
export const graphSteps = (graph: ColourGraph, strength: number, windows = true): GradeStep[] => {
  const kept = graphs.get(graph) ?? new Map<string, GradeStep[]>();
  graphs.set(graph, kept);
  const key = `${strength}|${windows}`;
  let steps = kept.get(key);
  if (!steps) {
    steps = compileGraph(graph, strength, { windows });
    if (kept.size > 4) kept.clear();
    kept.set(key, steps);
  }
  return steps;
};

/** A graph on all of the picture as one packed table, for everything that shows a look small or by an SVG filter; its windows count as the whole picture. */
export const graphTable = (graph: ColourGraph, strength: number) => {
  const steps = graphSteps(graph, strength, false);
  const table = oneTable(steps);
  return table ? packLut(table) : null;
};
