/*
 * The app's icons, fitted to the size they are shown at.
 *
 * Lucide draws on a 24 px grid; the app shows icons at 12, 14, 16 and 18 px, so
 * every line used to land between two pixels and blur. As a font's hinting does,
 * `fitIcon` moves the upright and level lines of a drawing (a quarter pixel at
 * most) so one edge of each sits on a whole pixel, and everything between them
 * goes along. The shapes that close also come back as `fills`, for the soft
 * inside the app draws in the icon's own colour.
 */

export type IconNode = readonly (readonly [string, Record<string, unknown>])[];

export type FittedIcon = {
  /** One path for each drawn part, in pixels of the asked size. */
  lines: string[];
  /** The closed parts, for the soft inside. */
  fills: string[];
};

type Seg =
  | { c: 'M'; x: number; y: number }
  | { c: 'L'; x: number; y: number }
  | { c: 'C'; x1: number; y1: number; x2: number; y2: number; x: number; y: number }
  | { c: 'Q'; x1: number; y1: number; x: number; y: number }
  | { c: 'A'; rx: number; ry: number; rot: number; large: number; sweep: number; x: number; y: number }
  | { c: 'Z' };

type Shape = { kind: 'path'; segs: Seg[] } | { kind: 'round'; cx: number; cy: number; rx: number; ry: number };

const ARGS: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

/** The numbers of a path's command; an arc's two flags may be written with nothing between them. */
const readNumbers = (text: string, arc: boolean): number[] => {
  const out: number[] = [];
  let i = 0;
  while (i < text.length) {
    if (/[\s,]/.test(text[i])) {
      i += 1;
      continue;
    }
    if (arc && (out.length % 7 === 3 || out.length % 7 === 4)) {
      out.push(Number(text[i]));
      i += 1;
      continue;
    }
    const m = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/i.exec(text.slice(i));
    if (!m) throw new Error(`Bad path near "${text.slice(i, i + 12)}"`);
    out.push(Number(m[0]));
    i += m[0].length;
  }
  return out;
};

/** A path's `d` with every command absolute, and H, V, S and T written out. */
export const parsePath = (d: string): Seg[] => {
  const segs: Seg[] = [];
  let x = 0;
  let y = 0;
  let sx = 0;
  let sy = 0;
  let px = 0;
  let py = 0;
  let last = '';
  for (const m of d.matchAll(/([MLHVCSQTAZ])([^MLHVCSQTAZ]*)/gi)) {
    let cmd = m[1].toUpperCase();
    const rel = m[1] !== cmd;
    const n = readNumbers(m[2], cmd === 'A');
    if (cmd === 'Z') {
      segs.push({ c: 'Z' });
      x = sx;
      y = sy;
      last = 'Z';
      continue;
    }
    const step = ARGS[cmd];
    for (let i = 0; i + step <= n.length; i += step) {
      const a = n.slice(i, i + step);
      const ox = rel ? x : 0;
      const oy = rel ? y : 0;
      if (cmd === 'M') {
        x = ox + a[0];
        y = oy + a[1];
        sx = x;
        sy = y;
        segs.push({ c: 'M', x, y });
        last = 'M';
        // More pairs after a move are lines.
        cmd = 'L';
        continue;
      }
      if (cmd === 'L' || cmd === 'H' || cmd === 'V') {
        if (cmd !== 'V') x = ox + a[0];
        if (cmd === 'V') y = oy + a[0];
        if (cmd === 'L') y = oy + a[1];
        segs.push({ c: 'L', x, y });
      } else if (cmd === 'C' || cmd === 'S') {
        const smooth = cmd === 'S';
        const x1 = smooth ? (last === 'C' || last === 'S' ? 2 * x - px : x) : ox + a[0];
        const y1 = smooth ? (last === 'C' || last === 'S' ? 2 * y - py : y) : oy + a[1];
        const at = smooth ? 0 : 2;
        px = ox + a[at];
        py = oy + a[at + 1];
        x = ox + a[at + 2];
        y = oy + a[at + 3];
        segs.push({ c: 'C', x1, y1, x2: px, y2: py, x, y });
      } else if (cmd === 'Q' || cmd === 'T') {
        const smooth = cmd === 'T';
        const x1: number = smooth ? (last === 'Q' || last === 'T' ? 2 * x - px : x) : ox + a[0];
        const y1: number = smooth ? (last === 'Q' || last === 'T' ? 2 * y - py : y) : oy + a[1];
        px = x1;
        py = y1;
        x = ox + a[smooth ? 0 : 2];
        y = oy + a[smooth ? 1 : 3];
        segs.push({ c: 'Q', x1, y1, x, y });
      } else {
        x = ox + a[5];
        y = oy + a[6];
        segs.push({ c: 'A', rx: Math.abs(a[0]), ry: Math.abs(a[1]), rot: a[2], large: a[3], sweep: a[4], x, y });
      }
      last = cmd;
    }
  }
  return segs;
};

const num = (v: unknown, or = 0) => (v === undefined || v === null || v === '' ? or : Number(v));

const toShape = ([tag, a]: IconNode[number]): Shape | null => {
  if (tag === 'path') return { kind: 'path', segs: parsePath(String(a.d ?? '')) };
  if (tag === 'circle') return { kind: 'round', cx: num(a.cx), cy: num(a.cy), rx: num(a.r), ry: num(a.r) };
  if (tag === 'ellipse') return { kind: 'round', cx: num(a.cx), cy: num(a.cy), rx: num(a.rx), ry: num(a.ry) };
  if (tag === 'line') return { kind: 'path', segs: [{ c: 'M', x: num(a.x1), y: num(a.y1) }, { c: 'L', x: num(a.x2), y: num(a.y2) }] };
  if (tag === 'polyline' || tag === 'polygon') {
    const n = String(a.points ?? '').trim().split(/[\s,]+/).map(Number);
    const segs: Seg[] = [];
    for (let i = 0; i + 1 < n.length; i += 2) segs.push({ c: i ? 'L' : 'M', x: n[i], y: n[i + 1] });
    if (tag === 'polygon') segs.push({ c: 'Z' });
    return { kind: 'path', segs };
  }
  if (tag === 'rect') {
    const x = num(a.x);
    const y = num(a.y);
    const w = num(a.width);
    const h = num(a.height);
    const r = Math.min(num(a.rx ?? a.ry), w / 2, h / 2);
    if (r <= 0) return { kind: 'path', segs: parsePath(`M${x} ${y}h${w}v${h}h${-w}z`) };
    return {
      kind: 'path',
      segs: parsePath(`M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}z`),
    };
  }
  return null;
};

/** Upright lines (x) or level lines (y) shorter than this, on the 24 px grid, are too small to matter. */
const MIN_LINE = 1.9;

/** Where a drawing's lines stand along one axis, on its own grid. */
const standsOf = (shapes: Shape[], axis: 'x' | 'y'): number[] => {
  const found: number[] = [];
  const add = (v: number) => {
    if (!found.some((f) => Math.abs(f - v) < 0.06)) found.push(v);
  };
  for (const s of shapes) {
    if (s.kind === 'round') {
      const c = axis === 'x' ? s.cx : s.cy;
      const r = axis === 'x' ? s.rx : s.ry;
      if (r >= 1.5) {
        add(c - r);
        add(c + r);
      }
      continue;
    }
    let x = 0;
    let y = 0;
    let sx = 0;
    let sy = 0;
    const line = (nx: number, ny: number) => {
      if (axis === 'x' && Math.abs(nx - x) < 0.02 && Math.abs(ny - y) >= MIN_LINE) add(x);
      if (axis === 'y' && Math.abs(ny - y) < 0.02 && Math.abs(nx - x) >= MIN_LINE) add(y);
    };
    for (const g of s.segs) {
      if (g.c === 'Z') {
        line(sx, sy);
        x = sx;
        y = sy;
        continue;
      }
      if (g.c === 'L') line(g.x, g.y);
      x = g.x;
      y = g.y;
      if (g.c === 'M') {
        sx = x;
        sy = y;
      }
    }
  }
  return found.sort((a, b) => a - b);
};

/** The nearest place, in pixels, where one edge of a line this wide sits on a whole pixel. `middle` picks the outer edge on a tie. */
export const snapLine = (p: number, width: number, middle: number): number => {
  const half = width / 2;
  const left = Math.round(p - half) + half;
  const right = Math.round(p + half) - half;
  const dl = Math.abs(left - p);
  const dr = Math.abs(right - p);
  if (Math.abs(dl - dr) < 0.01) return p <= middle ? left : right;
  return dl < dr ? left : right;
};

/** Pixels for a place on the drawing's grid: its lines go to whole pixels, all between them in step. */
const warpOf = (stands: number[], scale: number, width: number, middle: number) => {
  const from: number[] = [];
  const to: number[] = [];
  for (const v of stands) {
    const p = v * scale;
    const q = snapLine(p, width, middle);
    // Two lines never close up into one.
    if (to.length && q - to[to.length - 1] < 0.6 * (p - from[from.length - 1] * scale)) continue;
    from.push(v);
    to.push(q);
  }
  if (!from.length) return (v: number) => v * scale;
  return (v: number) => {
    if (v <= from[0]) return v * scale + (to[0] - from[0] * scale);
    const n = from.length - 1;
    if (v >= from[n]) return v * scale + (to[n] - from[n] * scale);
    let i = 0;
    while (v > from[i + 1]) i += 1;
    const t = (v - from[i]) / (from[i + 1] - from[i]);
    return to[i] + t * (to[i + 1] - to[i]);
  };
};

/** Drawn with slants and curves alone (an arrowhead, a tick, a cross): nothing of it can sit on whole pixels, so a thin line looks faint. */
export const isSlanted = (node: IconNode): boolean => {
  const shapes = node.map(toShape).filter((s): s is Shape => s !== null);
  return !standsOf(shapes, 'x').length && !standsOf(shapes, 'y').length;
};

const r3 = (v: number) => String(Math.round(v * 1000) / 1000);

/** A path's own pieces that close, each on its own (their own `z`, or an end that meets the start). */
const closedParts = (segs: Seg[]): Seg[][] => {
  const parts: Seg[][] = [];
  let part: Seg[] = [];
  const end = () => {
    const first = part[0];
    const last = part[part.length - 1];
    if (part.length > 2 && first?.c === 'M' && (last.c === 'Z' || (Math.abs(last.x - first.x) < 0.02 && Math.abs(last.y - first.y) < 0.02))) parts.push(part);
    part = [];
  };
  for (const g of segs) {
    if (g.c === 'M' && part.length) end();
    part.push(g);
    if (g.c === 'Z') end();
  }
  if (part.length) end();
  return parts;
};

/** Too small to hold a soft inside: a dot, or a gap no wider than its own line. */
const MIN_FILL = 4.4;
const boxOf = (segs: Seg[]) => {
  const xs = segs.flatMap((g) => (g.c === 'Z' ? [] : [g.x]));
  const ys = segs.flatMap((g) => (g.c === 'Z' ? [] : [g.y]));
  return { w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
};

export const fitIcon = (node: IconNode, size: number, strokeWidth: number, grid = 24): FittedIcon => {
  const shapes = node.map(toShape).filter((s): s is Shape => s !== null);
  const scale = size / grid;
  const fx = warpOf(standsOf(shapes, 'x'), scale, strokeWidth, size / 2);
  const fy = warpOf(standsOf(shapes, 'y'), scale, strokeWidth, size / 2);

  const write = (segs: Seg[]): string => {
    let x = 0;
    let y = 0;
    let out = '';
    for (const g of segs) {
      if (g.c === 'Z') {
        out += 'Z';
        continue;
      }
      const X = fx(g.x);
      const Y = fy(g.y);
      if (g.c === 'M' || g.c === 'L') out += `${g.c}${r3(X)} ${r3(Y)}`;
      else if (g.c === 'C') out += `C${r3(fx(g.x1))} ${r3(fy(g.y1))} ${r3(fx(g.x2))} ${r3(fy(g.y2))} ${r3(X)} ${r3(Y)}`;
      else if (g.c === 'Q') out += `Q${r3(fx(g.x1))} ${r3(fy(g.y1))} ${r3(X)} ${r3(Y)}`;
      else {
        const dx = Math.abs(g.x - x);
        const dy = Math.abs(g.y - y);
        // A rounded corner keeps meeting both its lines; any other arc keeps its own roundness.
        const corner = !g.large && Math.abs(dx - g.rx) < 0.05 && Math.abs(dy - g.ry) < 0.05;
        const rx = corner ? Math.abs(X - fx(x)) : g.rx * scale;
        const ry = corner ? Math.abs(Y - fy(y)) : g.ry * scale;
        out += `A${r3(rx)} ${r3(ry)} ${g.rot} ${g.large} ${g.sweep} ${r3(X)} ${r3(Y)}`;
      }
      x = g.x;
      y = g.y;
    }
    return out;
  };

  const lines: string[] = [];
  const fills: string[] = [];
  for (const s of shapes) {
    if (s.kind === 'path') {
      lines.push(write(s.segs));
      for (const part of closedParts(s.segs)) {
        const box = boxOf(part);
        if (box.w >= MIN_FILL && box.h >= MIN_FILL) fills.push(write(part));
      }
      continue;
    }
    let left = fx(s.cx - s.rx);
    let top = fy(s.cy - s.ry);
    let rx = (fx(s.cx + s.rx) - left) / 2;
    let ry = (fy(s.cy + s.ry) - top) / 2;
    if (s.rx === s.ry && rx !== ry) {
      // A circle stays a circle.
      const r = Math.min(rx, ry);
      left += rx - r;
      top += ry - r;
      rx = r;
      ry = r;
    }
    const d = `M${r3(left)} ${r3(top + ry)}a${r3(rx)} ${r3(ry)} 0 1 0 ${r3(2 * rx)} 0a${r3(rx)} ${r3(ry)} 0 1 0 ${r3(-2 * rx)} 0Z`;
    lines.push(d);
    if (2 * Math.min(s.rx, s.ry) >= MIN_FILL) fills.push(d);
  }
  return { lines, fills };
};
