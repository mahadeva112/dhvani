/**
 * An SVG drawing as layers that can each be moved and recoloured: every shape
 * in it a shape layer about its own middle, hung on one null that carries the
 * whole drawing. Read without a browser, so an AI app's tools open one too.
 * What cannot be a layer (a blur, a pattern, a picture from elsewhere) is
 * named, never lost without a word.
 */
import type { Layer, Mask, PathData, ShapeItem } from './model.ts';
import { ellipsePath, mapPath, pathBounds, polyPath, rectPath, svgPath } from './path.ts';

// ---- The file ----------------------------------------------------------------

interface El {
  tag: string;
  at: Record<string, string>;
  kids: El[];
  text: string;
}
const ENT: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'", nbsp: '\u00a0' };
const plainText = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (all, e: string) => (e[0] === '#' ? String.fromCodePoint(Math.min(0x10ffff, (e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) || 32)) : ENT[e] ?? all));
const LONGEST = 5_000_000;
const DEEPEST = 60;
/** The elements of an XML file, enough of XML for a drawing; null when it is none. */
const readXml = (src: string): El | null => {
  const root: El = { tag: '', at: {}, kids: [], text: '' };
  const open = [root];
  const tag = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE(?:[^>[]|\[[\s\S]*?\])*>|<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/gi;
  for (const m of src.matchAll(tag)) {
    const top = open[open.length - 1];
    if (m[1] !== undefined) top.text += m[1];
    else if (m[6] !== undefined) top.text += plainText(m[6]);
    else if (m[3]) {
      const name = m[3].replace(/^svg:/, '');
      if (m[2]) {
        const n = open.map((e) => e.tag).lastIndexOf(name);
        if (n > 0) open.length = n;
      } else {
        const el: El = { tag: name, at: {}, kids: [], text: '' };
        for (const a of m[4].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) el.at[a[1]] = plainText(a[2] ?? a[3]);
        top.kids.push(el);
        if (!m[5] && open.length < DEEPEST) open.push(el);
      }
    }
  }
  return root.kids.find((e) => e.tag === 'svg') ?? null;
};

// ---- Styles ------------------------------------------------------------------

const NAMED: Record<string, string> = {
  black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00', orange: '#ffa500', purple: '#800080', pink: '#ffc0cb', gray: '#808080', grey: '#808080', silver: '#c0c0c0', maroon: '#800000', olive: '#808000', lime: '#00ff00', teal: '#008080',
  aqua: '#00ffff', cyan: '#00ffff', navy: '#000080', fuchsia: '#ff00ff', magenta: '#ff00ff', gold: '#ffd700', brown: '#a52a2a', tomato: '#ff6347', coral: '#ff7f50', salmon: '#fa8072', crimson: '#dc143c', indigo: '#4b0082', violet: '#ee82ee', khaki: '#f0e68c', beige: '#f5f5dc', ivory: '#fffff0', tan: '#d2b48c',
  chocolate: '#d2691e', turquoise: '#40e0d0', orchid: '#da70d6', plum: '#dda0dd', lavender: '#e6e6fa', skyblue: '#87ceeb', steelblue: '#4682b4', royalblue: '#4169e1', dodgerblue: '#1e90ff', slategray: '#708090', darkgray: '#a9a9a9', lightgray: '#d3d3d3', dimgray: '#696969', whitesmoke: '#f5f5f5',
  darkblue: '#00008b', darkgreen: '#006400', darkred: '#8b0000', darkorange: '#ff8c00', forestgreen: '#228b22', seagreen: '#2e8b57', limegreen: '#32cd32', hotpink: '#ff69b4', firebrick: '#b22222', goldenrod: '#daa520', midnightblue: '#191970', rebeccapurple: '#663399',
};
const hex = (n: number) => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, '0');
/** A CSS colour as "#rrggbb" and how much it covers (0-1); null for none, undefined when it cannot be read. */
const colorOf = (raw: string, current: string): { color: string; alpha: number } | null | undefined => {
  const s = raw.trim().toLowerCase();
  if (!s || s === 'none' || s === 'transparent') return null;
  if (s === 'currentcolor') return { color: current, alpha: 1 };
  if (NAMED[s]) return { color: NAMED[s], alpha: 1 };
  let m = /^#([0-9a-f]{3,8})$/.exec(s);
  if (m) {
    const full = m[1].length < 6 ? [...m[1]].map((x) => x + x).join('') : m[1];
    if (full.length !== 6 && full.length !== 8) return undefined;
    return { color: `#${full.slice(0, 6)}`, alpha: full.length === 8 ? parseInt(full.slice(6), 16) / 255 : 1 };
  }
  const nums = [...s.matchAll(/(-?[\d.]+)(%?)/g)].map((x) => [Number(x[1]), x[2] === '%'] as const);
  m = /^(rgb|hsl)a?\(/.exec(s);
  if (!m || nums.length < 3) return undefined;
  const alpha = nums[3] ? (nums[3][1] ? nums[3][0] / 100 : nums[3][0]) : 1;
  if (m[1] === 'rgb') return { color: `#${nums.slice(0, 3).map(([v, pct]) => hex(pct ? v * 2.55 : v)).join('')}`, alpha };
  const [h, sat, l] = [nums[0][0], nums[1][0] / 100, nums[2][0] / 100];
  const f = (n: number) => { const k = (n + h / 30) % 12; return 255 * (l - sat * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))); };
  return { color: `#${[0, 8, 4].map((n) => hex(f(n))).join('')}`, alpha };
};
const declarations = (css: string): Record<string, string> => Object.fromEntries(css.split(';').flatMap((d) => { const n = d.indexOf(':'); return n > 0 ? [[d.slice(0, n).trim().toLowerCase(), d.slice(n + 1).replace(/!important/i, '').trim()]] : []; }));
interface Rule {
  tag?: string;
  id?: string;
  classes: string[];
  weight: number;
  set: Record<string, string>;
}
/** A <style>'s plain rules (a tag, a class, an id, or those together); `odd` when it has others. */
const rulesOf = (css: string): { rules: Rule[]; odd: boolean } => {
  const rules: Rule[] = [];
  let odd = false;
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@(?:charset|import)[^;]*;/gi, '');
  for (const m of clean.matchAll(/([^{}]+)\{([^{}]*)\}/g))
    for (const sel of m[1].split(',').map((s) => s.trim())) {
      const p = /^([\w-]+|\*)?(#[\w-]+)?((?:\.[\w-]+)*)$/.exec(sel);
      if (!p || !sel) {
        odd = true;
        continue;
      }
      const classes = p[3].split('.').filter(Boolean);
      rules.push({ ...(p[1] && p[1] !== '*' ? { tag: p[1] } : {}), ...(p[2] ? { id: p[2].slice(1) } : {}), classes, weight: (p[2] ? 100 : 0) + classes.length * 10 + (p[1] ? 1 : 0), set: declarations(m[2]) });
    }
  return { rules: rules.map((r, n) => ({ r, n })).sort((a, b) => a.r.weight - b.r.weight || a.n - b.n).map(({ r }) => r), odd };
};
const INHERITED = ['fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'stroke-dasharray', 'stroke-dashoffset', 'color', 'visibility', 'font-family', 'font-size', 'font-weight', 'font-style', 'text-anchor', 'clip-rule'];
const OWN = ['opacity', 'display', 'clip-path', 'mask', 'filter', 'stop-color', 'stop-opacity', 'mix-blend-mode'];
type Look = Record<string, string>;
const lookOf = (el: El, from: Look, rules: Rule[]): Look => {
  const own: Look = {};
  for (const k of [...INHERITED, ...OWN]) if (el.at[k] !== undefined) own[k] = el.at[k];
  const classes = (el.at.class ?? '').split(/\s+/);
  for (const r of rules) if ((!r.tag || r.tag === el.tag) && (!r.id || r.id === el.at.id) && r.classes.every((c) => classes.includes(c))) Object.assign(own, r.set);
  if (el.at.style) Object.assign(own, declarations(el.at.style));
  const out: Look = {};
  for (const k of INHERITED) {
    const v = own[k] === 'inherit' ? undefined : own[k];
    if ((v ?? from[k]) !== undefined) out[k] = v ?? from[k];
  }
  for (const k of OWN) if (own[k] !== undefined) out[k] = own[k];
  return out;
};

// ---- Places ------------------------------------------------------------------

type M = [number, number, number, number, number, number];
const ID: M = [1, 0, 0, 1, 0, 0];
const mul = (a: M, b: M): M => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
const put = (m: M, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const grown = (m: M) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
const matrixOf = (s: string | undefined): M => {
  let m = ID;
  for (const t of (s ?? '').matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const n = (t[2].match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number);
    const [a = 0, b, c] = n;
    const r = (a * Math.PI) / 180;
    if (t[1] === 'matrix' && n.length === 6) m = mul(m, n as M);
    else if (t[1] === 'translate') m = mul(m, [1, 0, 0, 1, a, b ?? 0]);
    else if (t[1] === 'scale') m = mul(m, [a, 0, 0, b ?? a, 0, 0]);
    else if (t[1] === 'rotate') m = mul(mul(mul(m, [1, 0, 0, 1, b ?? 0, c ?? 0]), [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]), [1, 0, 0, 1, -(b ?? 0), -(c ?? 0)]);
    else if (t[1] === 'skewX') m = mul(m, [1, 0, Math.tan(r), 1, 0, 0]);
    else if (t[1] === 'skewY') m = mul(m, [1, Math.tan(r), 0, 1, 0, 0]);
  }
  return m.every(Number.isFinite) ? m : ID;
};
const UNIT: Record<string, number> = { px: 1, pt: 4 / 3, pc: 16, mm: 96 / 25.4, cm: 96 / 2.54, in: 96, em: 16, rem: 16 };
/** A length in the drawing's own units; a share of `whole` when it is in per cent. */
const len = (s: string | undefined, whole: number, d = 0): number => {
  const m = /^\s*([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)\s*(%|[a-z]*)/i.exec(s ?? '');
  if (!m) return d;
  return Number(m[1]) * (m[2] === '%' ? whole / 100 : UNIT[m[2].toLowerCase()] ?? 1);
};
const pairs = (s: string | undefined): [number, number][] => {
  const n = ((s ?? '').match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number);
  return Array.from({ length: Math.floor(n.length / 2) }, (_, k) => [n[k * 2], n[k * 2 + 1]]);
};

// ---- The drawing ---------------------------------------------------------------

interface Leaf {
  name: string;
  /** The groups it is in, outermost first: many shapes are put together by them. */
  groups: { name: string; id: number; /** Put there by a <use>, whose name says more than the part's own. */ used?: boolean }[];
  /** In the drawing's own units, its transforms already in. */
  paths: PathData[];
  paint: ShapeItem[];
  clip?: { paths: PathData[]; rule: string };
  text?: { words: string; size: number; font: string; weight: number; italic: boolean; fill: string; justify: 'left' | 'center' | 'right'; x: number; y: number };
  picture?: { src: string; x: number; y: number; w: number; h: number };
  opacity: number;
}
export interface SvgDrawing {
  /** Top first: the drawing's parts, then the null that carries them all. */
  layers: Layer[];
  /** How many of them are parts of the drawing. */
  parts: number;
  /** What was in the file and is not in the layers, in words. */
  left: string[];
}
const MOST_LEAVES = 4000;
const DRAWN = ['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'image'];
const round = (x: number) => Math.round(x * 1000) / 1000;

/**
 * The layers of an SVG file, at most `size` big (the box it is fitted in) with
 * its middle at `at`, both in comp pixels. Null when the text is no SVG or has
 * nothing to draw. Shapes past `most` are put together by their groups.
 */
export const svgToLayers = (src: string, o: { size: [number, number]; at: [number, number]; name?: string; id?: string; most?: number }): SvgDrawing | null => {
  if (src.length > LONGEST) throw new Error('This SVG is over 5 MB: bring it in as a picture.');
  const svg = readXml(src);
  if (!svg) return null;
  const left = new Set<string>();
  const byId = new Map<string, El>();
  let css = '';
  const walk = (el: El) => {
    if (el.at.id && !byId.has(el.at.id)) byId.set(el.at.id, el);
    if (el.tag === 'style') css += `\n${el.text}`;
    el.kids.forEach(walk);
  };
  walk(svg);
  const { rules, odd } = rulesOf(css);
  if (odd) left.add('some of its style rules (only plain ones are read)');
  const box = pairs(svg.at.viewBox).flat();
  const [vx, vy, vw, vh] = box.length === 4 && box[2] > 0 && box[3] > 0 ? box : [0, 0, len(svg.at.width, 300, 300), len(svg.at.height, 150, 150)];
  const linkOf = (el: El) => byId.get((el.at.href ?? el.at['xlink:href'] ?? '').trim().replace(/^#/, ''));
  const urlOf = (s: string | undefined) => { const m = /url\(\s*['"]?#([^'")]+)['"]?\s*\)/.exec(s ?? ''); return m ? byId.get(m[1]) : undefined; };

  const outline = (el: El): PathData[] => {
    const n = (k: string, whole: number, d = 0) => len(el.at[k], whole, d);
    switch (el.tag) {
      case 'path':
        return svgPath(el.at.d ?? '').filter((p) => p.v.length > 1);
      case 'rect': {
        const [w, h] = [n('width', vw), n('height', vh)];
        const [rx, ry] = [el.at.rx ?? el.at.ry, el.at.ry ?? el.at.rx].map((v, k) => Math.min(len(v, k ? vh : vw), (k ? h : w) / 2));
        if (!(w > 0 && h > 0)) return [];
        const [x, y] = [n('x', vw), n('y', vh)];
        if (!rx || !ry) return [rectPath(x + w / 2, y + h / 2, w, h)];
        // Corners not as wide as high: a round one, squeezed.
        const k = ry / rx;
        return [mapPath(rectPath(x + w / 2, (y + h / 2) / k, w, h / k, rx), (a, b) => [a, b * k])];
      }
      case 'circle': {
        const r = n('r', Math.hypot(vw, vh) / Math.SQRT2);
        return r > 0 ? [ellipsePath(n('cx', vw), n('cy', vh), r * 2, r * 2)] : [];
      }
      case 'ellipse': {
        const [rx, ry] = [n('rx', vw), n('ry', vh)];
        return rx > 0 && ry > 0 ? [ellipsePath(n('cx', vw), n('cy', vh), rx * 2, ry * 2)] : [];
      }
      case 'line':
        return [polyPath([[n('x1', vw), n('y1', vh)], [n('x2', vw), n('y2', vh)]], false)];
      case 'polyline':
      case 'polygon': {
        const p = pairs(el.at.points);
        return p.length > 1 ? [polyPath(p, el.tag === 'polygon')] : [];
      }
    }
    return [];
  };
  const alphaed = (color: string, alpha: number) => (alpha >= 0.999 ? color : color + hex(alpha * 255));
  /** A gradient as our fill, its places in the drawing's units. */
  const gradient = (el: El, m: M, bounds: ReturnType<typeof pathBounds>, stroke: number | null, opacity: number, current: string): ShapeItem | null => {
    const chain = [el];
    for (let next = linkOf(el); next && !chain.includes(next) && chain.length < 8; next = linkOf(next)) chain.push(next);
    const read = (k: string) => chain.find((c) => c.at[k] !== undefined)?.at[k];
    const stops = (chain.find((c) => c.kids.some((k) => k.tag === 'stop'))?.kids ?? []).filter((k) => k.tag === 'stop').map((k): [number, string] => {
      const look = lookOf(k, {}, rules);
      const c = colorOf(look['stop-color'] ?? '#000000', current);
      const offset = Math.min(1, Math.max(0, /%/.test(k.at.offset ?? '') ? parseFloat(k.at.offset) / 100 : parseFloat(k.at.offset ?? '0') || 0));
      return [offset, alphaed(c?.color ?? '#000000', (c ? c.alpha : 0) * Number(look['stop-opacity'] ?? 1))];
    });
    if (!stops.length) return null;
    const user = read('gradientUnits') === 'userSpaceOnUse';
    const place = mul(user ? m : [bounds.w || 1, 0, 0, bounds.h || 1, bounds.x, bounds.y], matrixOf(read('gradientTransform')));
    const [ww, wh] = user ? [vw, vh] : [1, 1];
    const n = (k: string, whole: number, d: string) => len(read(k) ?? d, whole);
    if (read('spreadMethod') && read('spreadMethod') !== 'pad') left.add('a repeating gradient (drawn once)');
    const radial = el.tag === 'radialGradient';
    const from = radial ? put(place, n('cx', ww, '50%'), n('cy', wh, '50%')) : put(place, n('x1', ww, '0%'), n('y1', wh, '0%'));
    // A round one in a box that is not square is an oval: here a circle as big between.
    const to: [number, number] = radial ? [from[0] + n('r', Math.hypot(ww, wh) / Math.SQRT2, '50%') * grown(place), from[1]] : put(place, n('x2', ww, '100%'), n('y2', wh, '0%'));
    return { ty: stroke === null ? 'gfill' : 'gstroke', kind: radial ? 'radial' : 'linear', start: from.map(round), end: to.map(round), stops: stops.length === 1 ? [stops[0], [1, stops[0][1]]] : stops, ...(opacity < 0.999 ? { opacity: round(opacity * 100) } : {}), ...(stroke === null ? {} : { width: stroke }) } as ShapeItem;
  };

  const leaves: Leaf[] = [];
  let groupId = 0;
  const nameOf = (el: El) => (el.at['inkscape:label'] || el.kids.find((k) => k.tag === 'title')?.text.trim() || el.at['data-name'] || el.at.id || '').replace(/_x([0-9A-F]{2})_/g, (_, h) => String.fromCharCode(parseInt(h, 16))).slice(0, 60);
  const visit = (el: El, m0: M, from: Look, groups: Leaf['groups'], opacity: number, clip: Leaf['clip'], using: El[]) => {
    if (leaves.length >= MOST_LEAVES) return void left.add(`every shape after the first ${MOST_LEAVES}`);
    const look = lookOf(el, from, rules);
    if (look.display === 'none') return;
    const m = mul(m0, matrixOf(el.at.transform));
    const seen = opacity * Math.min(1, Math.max(0, look.opacity === undefined ? 1 : len(look.opacity, 1, 1)));
    if (look.filter && look.filter !== 'none') left.add('a filter (a blur or a shadow): the shape is there without it');
    if (look.mask && look.mask !== 'none') left.add('a mask: the shape is there uncut');
    if (look['mix-blend-mode'] && look['mix-blend-mode'] !== 'normal') left.add('a blend mode');
    let cut = clip;
    const hole = urlOf(look['clip-path']);
    if (hole?.tag === 'clipPath') {
      const at = mul(m, matrixOf(hole.at.transform));
      const paths = hole.kids.flatMap((k) => { const shape = k.tag === 'use' ? linkOf(k) : k; return shape ? outline(shape).map((p) => mapPath(p, (x, y) => put(mul(at, matrixOf(k.at.transform)), x, y))) : []; });
      if (hole.at.clipPathUnits === 'objectBoundingBox' || (clip && paths.length)) left.add('a clip inside a clip');
      if (paths.length && hole.at.clipPathUnits !== 'objectBoundingBox') cut = { paths, rule: 'nonzero' };
    }
    if (['g', 'a', 'svg', 'symbol', 'switch'].includes(el.tag)) {
      const inner = el.tag === 'svg' && el !== svg ? mul(m, [1, 0, 0, 1, len(el.at.x, vw), len(el.at.y, vh)]) : m;
      const own = el === svg ? groups : [...groups, { name: nameOf(el), id: ++groupId }];
      for (const k of el.tag === 'switch' ? el.kids.slice(-1) : el.kids) visit(k, inner, look, own, seen, cut, using);
      return;
    }
    if (el.tag === 'use') {
      const what = linkOf(el);
      if (!what) return void left.add('a part used from another file');
      if (using.includes(what) || using.length > 8) return;
      return visit(what, mul(m, [1, 0, 0, 1, len(el.at.x, vw), len(el.at.y, vh)]), look, [...groups, { name: nameOf(el) || nameOf(what), id: ++groupId, used: true }], seen, cut, [...using, what]);
    }
    if (el.tag === 'foreignObject') return void left.add('a piece of web page');
    if (!DRAWN.includes(el.tag) || look.visibility === 'hidden' || look.visibility === 'collapse' || seen <= 0.001) return;
    const holder = groups[groups.length - 1];
    const base = { name: (holder?.used && holder.name) || nameOf(el), groups, opacity: seen, ...(cut ? { clip: cut } : {}) };
    const current = colorOf(look.color ?? '#000000', '#000000')?.color ?? '#000000';
    if (el.tag === 'image') {
      const file = el.at.href ?? el.at['xlink:href'] ?? '';
      if (!/^data:image\/[\w.+-]+;base64,/.test(file)) return void left.add('a picture kept in another file');
      const [w, h] = [len(el.at.width, vw), len(el.at.height, vh)];
      const [x, y] = put(m, len(el.at.x, vw), len(el.at.y, vh));
      if (w > 0 && h > 0) leaves.push({ ...base, name: base.name || 'Picture', paths: [], paint: [], picture: { src: file, x, y, w: w * grown(m), h: h * grown(m) } });
      return;
    }
    if (el.tag === 'text') {
      const all = (e: El): string => (e.kids.length ? e.kids.map(all).join(' ') || e.text : e.text);
      const words = `${el.text.trim()} ${el.kids.map(all).join(' ')}`.replace(/\s+/g, ' ').trim();
      const first = el.kids.find((k) => k.tag === 'tspan');
      const inner = first ? lookOf(first, look, rules) : look;
      const [x, y] = put(m, len(el.at.x ?? first?.at.x, vw), len(el.at.y ?? first?.at.y, vh));
      const weight = inner['font-weight'] ?? '400';
      if (words) leaves.push({ ...base, name: base.name || words.slice(0, 30), paths: [], paint: [], text: { words, x, y, size: len(inner['font-size'], 16, 16) * grown(m), font: (inner['font-family'] ?? 'Montserrat').split(',')[0].replace(/['"]/g, '').trim(), weight: weight === 'bold' ? 700 : Number(weight) || 400, italic: /italic|oblique/.test(inner['font-style'] ?? ''), fill: colorOf(inner.fill ?? '#000000', current)?.color ?? '#000000', justify: inner['text-anchor'] === 'middle' ? 'center' : inner['text-anchor'] === 'end' ? 'right' : 'left' } });
      return;
    }
    const raw = outline(el);
    if (!raw.length) return;
    const paths = raw.map((p) => mapPath(p, (x, y) => put(m, x, y)));
    const bounds = pathBounds(raw);
    const paint: ShapeItem[] = [];
    const share = (k: string) => Math.min(1, Math.max(0, look[k] === undefined ? 1 : len(look[k], 1, 1)));
    const width = len(look['stroke-width'], Math.hypot(vw, vh) / Math.SQRT2, 1) * grown(m);
    for (const side of ['stroke', 'fill'] as const) {
      const said = look[side] ?? (side === 'fill' ? '#000000' : 'none');
      if (side === 'stroke' && !(width > 0)) continue;
      if (side === 'fill' && el.tag === 'line') continue;
      const line = side === 'stroke' ? { cap: (['round', 'square'].includes(look['stroke-linecap']) ? look['stroke-linecap'] : 'butt') as 'butt', join: (['round', 'bevel'].includes(look['stroke-linejoin']) ? look['stroke-linejoin'] : 'miter') as 'miter' } : {};
      const from = urlOf(said);
      if (from && /Gradient$/.test(from.tag)) {
        // Its box is the shape's own, before the transform it is under.
        const own = gradient(from, m, bounds, side === 'stroke' ? round(width) : null, share(`${side}-opacity`), current);
        const boxed = own && (own.ty === 'gfill' || own.ty === 'gstroke') && gradientUnits(from, linkOf) !== 'userSpaceOnUse';
        if (own && boxed) {
          const g = own as { start: number[]; end: number[]; kind?: string };
          const [s, e] = [put(m, g.start[0], g.start[1]), put(m, g.end[0], g.end[1])];
          Object.assign(g, { start: s.map(round), end: (g.kind === 'radial' ? [s[0] + Math.hypot(g.end[0] - g.start[0], g.end[1] - g.start[1]) * grown(m), s[1]] : e).map(round) });
        }
        if (own) paint.push({ ...own, ...line, ...(side === 'fill' ? { rule: look['fill-rule'] === 'evenodd' ? 'evenodd' : 'nonzero' } : {}) } as ShapeItem);
        continue;
      }
      if (/^\s*url\(/.test(said) && !from) left.add('a colour that points to nothing');
      else if (from) {
        left.add('a pattern fill');
        continue;
      }
      const c = colorOf(said.replace(/^\s*url\([^)]*\)\s*/, ''), current);
      if (c === undefined) left.add(`the colour "${said.slice(0, 30)}"`);
      const seenBy = share(`${side}-opacity`) * (c ? c.alpha : 0);
      if (!c || seenBy <= 0.001) continue;
      const faint = seenBy < 0.999 ? { opacity: round(seenBy * 100) } : {};
      if (side === 'fill') paint.push({ ty: 'fill', color: c.color, ...faint, ...(look['fill-rule'] === 'evenodd' ? { rule: 'evenodd' as const } : {}) });
      else {
        const dashes = pairs(`${look['stroke-dasharray'] ?? ''} `).flat();
        const list = /\d/.test(look['stroke-dasharray'] ?? '') ? (look['stroke-dasharray'].match(/[\d.]+/g) ?? []).map((x) => round(Number(x) * grown(m))) : dashes;
        paint.push({ ty: 'stroke', color: c.color, width: round(width), ...line, miter: Number(look['stroke-miterlimit']) || 4, ...faint, ...(list.some((x) => x > 0) ? { dashes: list, dashOffset: round(len(look['stroke-dashoffset'], 1) * grown(m)) } : {}) });
      }
    }
    if (paint.length) leaves.push({ ...base, paths, paint });
  };
  visit(svg, ID, {}, [], 1, undefined, [svg]);
  if (!leaves.length) return null;

  // ---- As layers ----
  const k = Math.min(o.size[0] / vw, o.size[1] / vh);
  const [cx, cy] = [vx + vw / 2, vy + vh / 2];
  const id = o.id ?? `svg${Date.now().toString(36)}`;
  const root = `${id}_all`;
  const most = Math.max(1, o.most ?? 60);
  /** The leaves as they become layers: one each, or those of a group together when there are too many. */
  let sets: Leaf[][] = leaves.map((l) => [l]);
  if (leaves.length > most) {
    const deepest = Math.max(...leaves.map((l) => l.groups.length));
    const by = (d: number) => {
      const out: Leaf[][] = [];
      let last: number | null = null;
      for (const l of leaves) {
        const g = l.groups[Math.min(d, l.groups.length) - 1]?.id ?? -1;
        const alone = l.text || l.picture || l.clip;
        if (!alone && last === g && out.length) out[out.length - 1].push(l);
        else out.push([l]);
        last = alone ? null : g;
      }
      return out;
    };
    sets = by(0);
    for (let d = 1; d <= deepest; d++) {
      const next = by(d);
      if (next.length > most) break;
      sets = next;
    }
  }
  if (sets.length > 400) throw new Error('This SVG has too many separate parts to be layers: bring it in as a picture.');
  const used = new Map<string, number>();
  const called = (want: string) => {
    const name = want || 'Shape';
    const n = (used.get(name) ?? 0) + 1;
    used.set(name, n);
    return n > 1 || !want ? `${name} ${n}` : name;
  };
  const layers = sets.map((set, n): Layer => {
    const l = set[0];
    const base = { id: `${id}_${n + 1}`, parent: root };
    if (l.picture) {
      const p = l.picture;
      return { ...base, type: 'image', name: called(l.name), image: { src: p.src, w: round(p.w * k), h: round(p.h * k) }, transform: { position: [round((p.x + p.w / 2 - cx) * k), round((p.y + p.h / 2 - cy) * k)], ...(l.opacity < 0.999 ? { opacity: round(l.opacity * 100) } : {}) } };
    }
    if (l.text) {
      const t = l.text;
      return { ...base, type: 'text', name: called(l.name), text: { text: t.words, font: t.font, size: round(t.size * k), weight: t.weight, ...(t.italic ? { italic: true } : {}), fill: t.fill, justify: t.justify }, transform: { position: [round((t.x - cx) * k), round((t.y - cy) * k)], ...(l.opacity < 0.999 ? { opacity: round(l.opacity * 100) } : {}) } };
    }
    const b = pathBounds(set.flatMap((x) => x.paths));
    const [mx, my] = [b.x + b.w / 2, b.y + b.h / 2];
    const own = (p: PathData): PathData => { const q = mapPath(p, (x, y) => [(x - mx) * k, (y - my) * k]); const tidy = (list: [number, number][]) => list.map(([x, y]) => [round(x), round(y)] as [number, number]); return { v: tidy(q.v), i: tidy(q.i), o: tidy(q.o), c: q.c }; };
    const paintOf = (it: ShapeItem): ShapeItem => {
      const at = (v: number[]) => [round((v[0] - mx) * k), round((v[1] - my) * k)];
      const g = it as { ty: string; start?: number[]; end?: number[]; width?: number; dashes?: number[]; dashOffset?: number };
      return { ...it, ...(g.start && g.end ? { start: at(g.start), end: at(g.end) } : {}), ...(g.width !== undefined ? { width: round(g.width * k) } : {}), ...(g.dashes ? { dashes: g.dashes.map((x) => round(x * k)), dashOffset: round((g.dashOffset ?? 0) * k) } : {}) } as ShapeItem;
    };
    const items = (x: Leaf): ShapeItem[] => [...x.paths.map((p): ShapeItem => ({ ty: 'path', path: own(p) })), ...x.paint.map(paintOf)];
    const alone = set.length === 1;
    const shared = alone ? undefined : [...l.groups].reverse().find((g) => g.name && set.every((x) => x.groups.some((y) => y.id === g.id)))?.name;
    const masks = l.clip && alone ? l.clip.paths.map((p, i): Mask => ({ name: `Clip ${i + 1}`, mode: 'add', path: own(p) })) : [];
    return {
      ...base,
      type: 'shape',
      name: called(alone ? l.name || l.groups[l.groups.length - 1]?.name || '' : shared ?? ''),
      shapes: alone ? items(l) : [...set].reverse().map((x) => ({ ty: 'group' as const, ...(x.name ? { name: x.name } : {}), items: items(x), ...(x.opacity < 0.999 ? { transform: { opacity: round(x.opacity * 100) } } : {}) })),
      ...(masks.length ? { masks } : {}),
      transform: { position: [round((mx - cx) * k), round((my - cy) * k)], ...(alone && l.opacity < 0.999 ? { opacity: round(l.opacity * 100) } : {}) },
    };
  });
  return {
    layers: [...layers.reverse(), { id: root, type: 'null', name: o.name || 'Drawing', transform: { position: [round(o.at[0]), round(o.at[1])] } }],
    parts: layers.length,
    left: [...left],
  };
};
const gradientUnits = (el: El, linkOf: (e: El) => El | undefined): string | undefined => {
  let at: El | undefined = el;
  for (let n = 0; at && n < 8; n++) {
    if (at.at.gradientUnits !== undefined) return at.at.gradientUnits;
    at = linkOf(at);
  }
  return undefined;
};
