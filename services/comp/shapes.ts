/**
 * Shape layers, the After Effects way: in each group, paths are gathered top
 * to bottom; a fill or stroke paints every path above it (its nested groups'
 * too); modifiers (trim, round corners, zig zag, repeater...) change every path
 * above them. Lower items are drawn behind higher ones.
 */
import type { BlendMode, PathData, ShapeItem, ShapeTransform } from './model.ts';
import { cssColor, numAt, propAt, vecAt, type PropCtx } from './value.ts';
import { ellipsePath, mapPath, pucker, rectPath, roundCorners, starPath, tracePath, trimPaths, twistPath, wigglePath, zigzag } from './path.ts';
import { borrowCanvas as makeCanvas, canvasBlend, returnCanvas, type Ctx2D } from './canvas.ts';

type Aff = [number, number, number, number, number, number];
const ID: Aff = [1, 0, 0, 1, 0, 0];
const mulA = (m: Aff, n: Aff): Aff => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];
const applyA = (m: Aff, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const scaleOf = (m: Aff) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;

/** An affine of a shape group's (or the repeater's) transform. */
export const shapeAffine = (o: { anchor: number[]; position: number[]; scale: number[]; rotation: number; skew?: number; skewAxis?: number }): Aff => {
  const r = (o.rotation * Math.PI) / 180;
  let m: Aff = [1, 0, 0, 1, o.position[0], o.position[1]];
  m = mulA(m, [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]);
  if (o.skew) {
    const ax = ((o.skewAxis ?? 0) * Math.PI) / 180;
    const k = Math.tan((-o.skew * Math.PI) / 180);
    m = mulA(m, [Math.cos(ax), Math.sin(ax), -Math.sin(ax), Math.cos(ax), 0, 0]);
    m = mulA(m, [1, 0, k, 1, 0, 0]);
    m = mulA(m, [Math.cos(-ax), Math.sin(-ax), -Math.sin(-ax), Math.cos(-ax), 0, 0]);
  }
  m = mulA(m, [o.scale[0] / 100, 0, 0, o.scale[1] / 100, 0, 0]);
  return mulA(m, [1, 0, 0, 1, -o.anchor[0], -o.anchor[1]]);
};

interface Geo {
  /** In layer space. */
  path: PathData;
  /** Offset path amount (pixels), painted as a wider or narrower fill. */
  grow?: number;
  /** A merged group of paths. */
  merge?: { mode: 'add' | 'subtract' | 'intersect' | 'exclude'; parts: Geo[] };
}
interface Op {
  item: Extract<ShapeItem, { ty: 'fill' | 'stroke' | 'gfill' | 'gstroke' }>;
  geos: Geo[];
  /** The fill's group matrix (gradient points and stroke width are in it). */
  m: Aff;
  opacity: number;
}

const evalGroup = (items: ShapeItem[], m: Aff, opacity: number, pc: PropCtx, seed: number): { geos: Geo[]; ops: Op[] } => {
  let geos: Geo[] = [];
  let ops: Op[] = [];
  const asPath = (p: PathData) => mapPath(p, (x, y) => applyA(m, x, y));
  items.forEach((it, k) => {
    switch (it.ty) {
      case 'group': {
        if (it.hidden) return;
        const tr = shapeTransformAt(it.transform, pc);
        const child = evalGroup(it.items ?? [], mulA(m, shapeAffine(tr)), opacity * (tr.opacity / 100), pc, seed * 31 + k);
        geos = geos.concat(child.geos);
        ops = ops.concat(child.ops);
        return;
      }
      case 'rect': {
        const [w, h] = vecAt(it.size, [100, 100], pc);
        const [x, y] = vecAt(it.position, [0, 0], pc);
        geos.push({ path: asPath(rectPath(x, y, w, h, numAt(it.roundness, 0, pc), it.reverse)) });
        return;
      }
      case 'ellipse': {
        const [w, h] = vecAt(it.size, [100, 100], pc);
        const [x, y] = vecAt(it.position, [0, 0], pc);
        geos.push({ path: asPath(ellipsePath(x, y, w, h, it.reverse)) });
        return;
      }
      case 'star': {
        const [x, y] = vecAt(it.position, [0, 0], pc);
        geos.push({
          path: asPath(
            starPath({
              kind: it.kind ?? 'star',
              points: numAt(it.points, 5, pc),
              cx: x,
              cy: y,
              rotation: numAt(it.rotation, 0, pc),
              inner: numAt(it.innerRadius, 25, pc),
              outer: numAt(it.outerRadius, 50, pc),
              innerRound: numAt(it.innerRoundness, 0, pc),
              outerRound: numAt(it.outerRoundness, 0, pc),
            })
          ),
        });
        return;
      }
      case 'path': {
        const p = propAt(it.path, { v: [], i: [], o: [], c: false }, pc);
        if (p?.v?.length) geos.push({ path: asPath(p) });
        return;
      }
      case 'fill':
      case 'stroke':
      case 'gfill':
      case 'gstroke':
        ops.push({ item: it, geos: [...geos], m, opacity });
        return;
      case 'trim': {
        const plain = geos.filter((g) => !g.merge);
        const cut = trimPaths(
          plain.map((g) => g.path),
          numAt(it.start, 0, pc),
          numAt(it.end, 100, pc),
          numAt(it.offset, 0, pc),
          it.mode === 'together' ? 'together' : 'individual'
        );
        geos = [...geos.filter((g) => g.merge), ...cut.map((path) => ({ path }))];
        return;
      }
      case 'round': {
        const r = numAt(it.radius, 0, pc) * scaleOf(m);
        geos = geos.map((g) => (g.merge ? g : { ...g, path: roundCorners(g.path, r) }));
        return;
      }
      case 'zigzag': {
        const s = numAt(it.size, 10, pc) * scaleOf(m);
        const n = numAt(it.ridges, 5, pc);
        geos = geos.map((g) => (g.merge ? g : { ...g, path: zigzag(g.path, s, n, Boolean(it.smooth)) }));
        return;
      }
      case 'pucker': {
        const a = numAt(it.amount, 0, pc);
        geos = geos.map((g) => (g.merge ? g : { ...g, path: pucker(g.path, a) }));
        return;
      }
      case 'wiggle': {
        const s = numAt(it.size, 10, pc) * scaleOf(m);
        const d = numAt(it.detail, 3, pc);
        const sp = numAt(it.speed, 2, pc);
        geos = geos.map((g, j) => (g.merge ? g : { ...g, path: wigglePath(g.path, s, d, pc.t, sp, (it.seed ?? seed) + j) }));
        return;
      }
      case 'twist': {
        const a = numAt(it.angle, 0, pc);
        const [cx, cy] = applyA(m, ...(vecAt(it.center, [0, 0], pc) as [number, number]));
        geos = geos.map((g) => (g.merge ? g : { ...g, path: twistPath(g.path, a, cx, cy) }));
        return;
      }
      case 'offset': {
        const a = numAt(it.amount, 0, pc) * scaleOf(m);
        geos = geos.map((g) => ({ ...g, grow: (g.grow ?? 0) + a }));
        return;
      }
      case 'merge': {
        if (geos.length) geos = [{ path: geos[0].path, merge: { mode: it.mode ?? 'add', parts: geos } }];
        return;
      }
      case 'repeater': {
        const copies = Math.max(0, Math.min(500, Math.round(numAt(it.copies, 3, pc))));
        const off = numAt(it.offset, 0, pc);
        const tr = it.transform ?? {};
        const anchor = vecAt(tr.anchor, [0, 0], pc);
        const pos = vecAt(tr.position, [100, 0], pc);
        const sc = vecAt(tr.scale, [100, 100], pc);
        const rot = numAt(tr.rotation, 0, pc);
        const so = numAt(tr.startOpacity, 100, pc) / 100;
        const eo = numAt(tr.endOpacity, 100, pc) / 100;
        // The step in the group's space, put in layer space.
        const inv = invertA(m);
        const stepAt = (n: number): Aff => {
          const one = shapeAffine({
            anchor,
            position: [anchor[0] + pos[0] * n, anchor[1] + pos[1] * n],
            scale: [100 * Math.pow(sc[0] / 100, n), 100 * Math.pow(sc[1] / 100, n)],
            rotation: rot * n,
          });
          return mulA(m, mulA(one, inv));
        };
        const newGeos: Geo[] = [];
        let newOps: Op[] = [];
        const order = Array.from({ length: copies }, (_, j) => j);
        for (const j of order) {
          const s = stepAt(j + off);
          const op = copies > 1 ? so + ((eo - so) * j) / (copies - 1) : so;
          const mapG = (g: Geo): Geo => ({ ...g, path: mapPath(g.path, (x, y) => applyA(s, x, y)), ...(g.merge ? { merge: { ...g.merge, parts: g.merge.parts.map(mapG) } } : {}) });
          newGeos.push(...geos.map(mapG));
          const copyOps = ops.map((o) => ({ ...o, geos: o.geos.map(mapG), m: mulA(s, o.m), opacity: o.opacity * op }));
          // Ops are listed top first: "above" puts later copies on top.
          newOps = it.composite === 'below' ? [...newOps, ...copyOps] : [...copyOps, ...newOps];
        }
        geos = newGeos;
        ops = newOps;
        return;
      }
    }
  });
  return { geos, ops };
};

const invertA = ([a, b, c, d, e, f]: Aff): Aff => {
  const det = a * d - b * c || 1e-12;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
};

export const shapeTransformAt = (tr: ShapeTransform | undefined, pc: PropCtx) => ({
  anchor: vecAt(tr?.anchor, [0, 0], pc),
  position: vecAt(tr?.position, [0, 0], pc),
  scale: vecAt(tr?.scale, [100, 100], pc),
  rotation: numAt(tr?.rotation, 0, pc),
  opacity: numAt(tr?.opacity, 100, pc),
  skew: numAt(tr?.skew, 0, pc),
  skewAxis: numAt(tr?.skewAxis, 0, pc),
});

const traceGeos = (ctx: Ctx2D, geos: Geo[]) => {
  ctx.beginPath();
  for (const g of geos) if (!g.merge) tracePath(ctx, g.path);
};

const styleOf = (ctx: Ctx2D, op: Op, pc: PropCtx): string | CanvasGradient => {
  const it = op.item;
  if (it.ty === 'fill' || it.ty === 'stroke') return cssColor(propAt(it.color, '#ffffff', pc), 1);
  const [sx, sy] = applyA(op.m, ...(vecAt(it.start, [0, 0], pc) as [number, number]));
  const [ex, ey] = applyA(op.m, ...(vecAt(it.end, [100, 0], pc) as [number, number]));
  const g = it.kind === 'radial' ? ctx.createRadialGradient(sx, sy, 0, sx, sy, Math.hypot(ex - sx, ey - sy) || 1) : ctx.createLinearGradient(sx, sy, ex, ey);
  const stops = propAt(it.stops, [[0, '#ffffff'], [1, '#000000']] as [number, string][], pc) ?? [];
  for (const [o, c] of stops) g.addColorStop(Math.min(1, Math.max(0, Number(o) || 0)), cssColor(c));
  return g;
};

/** Paints a merged group: the parts combined on a canvas of their own, then filled through it. */
const paintMerged = (ctx: Ctx2D, g: Geo, paint: (c: Ctx2D) => void, w: number, h: number) => {
  const m = g.merge!;
  const tmp = makeCanvas(w, h);
  if (!tmp) return;
  const t = tmp.ctx;
  t.setTransform(ctx.getTransform());
  const OPS: Record<string, GlobalCompositeOperation> = { add: 'source-over', subtract: 'destination-out', intersect: 'destination-in', exclude: 'xor' };
  m.parts.forEach((p, k) => {
    t.globalCompositeOperation = k === 0 ? 'source-over' : OPS[m.mode];
    t.beginPath();
    tracePath(t, p.path);
    t.fillStyle = '#000';
    t.fill();
  });
  t.globalCompositeOperation = 'source-in';
  paint(t);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(tmp.canvas as CanvasImageSource, 0, 0);
  ctx.restore();
  returnCanvas(tmp);
};

/**
 * Draws a shape layer's items on ctx (already in the layer's space); w×h is
 * the canvas size (for merged paths).
 */
export const drawShapes = (ctx: Ctx2D, items: ShapeItem[], pc: PropCtx, w: number, h: number, seed = 1) => {
  const { ops } = evalGroup(items, ID, 1, pc, seed);
  // Lowest first: the first in the list is on top.
  for (let k = ops.length - 1; k >= 0; k--) {
    const op = ops[k];
    const it = op.item;
    const opacity = op.opacity * (numAt(it.opacity, 100, pc) / 100);
    if (opacity <= 0 || !op.geos.length) continue;
    ctx.save();
    ctx.globalAlpha *= opacity;
    ctx.globalCompositeOperation = canvasBlend((it as { blend?: BlendMode }).blend);
    const style = styleOf(ctx, op, pc);
    const stroke = it.ty === 'stroke' || it.ty === 'gstroke';
    if (stroke) {
      const s = it as Extract<ShapeItem, { ty: 'stroke' | 'gstroke' }>;
      ctx.lineWidth = Math.max(0, numAt(s.width, 2, pc) * scaleOf(op.m));
      ctx.lineCap = s.cap ?? 'round';
      ctx.lineJoin = s.join ?? 'round';
      if (s.ty === 'stroke') {
        ctx.miterLimit = s.miter ?? 4;
        if (s.dashes?.length) {
          ctx.setLineDash(s.dashes.map((d) => Math.max(0, numAt(d, 0, pc) * scaleOf(op.m))));
          ctx.lineDashOffset = numAt(s.dashOffset, 0, pc) * scaleOf(op.m);
        }
      }
      ctx.strokeStyle = style;
      if (ctx.lineWidth > 0) {
        traceGeos(ctx, op.geos);
        ctx.stroke();
        for (const g of op.geos) if (g.merge) paintMerged(ctx, g, (c) => {
          c.strokeStyle = style;
          c.lineWidth = ctx.lineWidth;
          for (const p of g.merge!.parts) {
            c.beginPath();
            tracePath(c, p.path);
            c.stroke();
          }
        }, w, h);
      }
    } else {
      const rule = ((it as { rule?: CanvasFillRule }).rule ?? 'nonzero') as CanvasFillRule;
      ctx.fillStyle = style;
      const plain = op.geos.filter((g) => !g.merge);
      const grown = plain.filter((g) => g.grow);
      traceGeos(ctx, plain.filter((g) => !g.grow));
      ctx.fill(rule);
      for (const g of grown) {
        ctx.beginPath();
        tracePath(ctx, g.path);
        if (g.grow! > 0) {
          ctx.fill(rule);
          ctx.lineWidth = g.grow! * 2;
          ctx.lineJoin = 'round';
          ctx.strokeStyle = style;
          ctx.stroke();
        } else {
          // Shrunk: filled, then its edge taken away.
          const tmp = makeCanvas(w, h);
          if (!tmp) continue;
          tmp.ctx.setTransform(ctx.getTransform());
          tmp.ctx.beginPath();
          tracePath(tmp.ctx, g.path);
          tmp.ctx.fillStyle = style;
          tmp.ctx.fill(rule);
          tmp.ctx.globalCompositeOperation = 'destination-out';
          tmp.ctx.lineWidth = -g.grow! * 2;
          tmp.ctx.lineJoin = 'round';
          tmp.ctx.stroke();
          ctx.save();
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.drawImage(tmp.canvas as CanvasImageSource, 0, 0);
          ctx.restore();
          returnCanvas(tmp);
        }
      }
      for (const g of op.geos) if (g.merge) paintMerged(ctx, g, (c) => {
        c.fillStyle = style;
        c.fillRect(-1e5, -1e5, 2e5, 2e5);
      }, w, h);
    }
    ctx.restore();
  }
};

/** Every path of a shape layer, in layer space (for bounds and picking). */
export const shapePaths = (items: ShapeItem[], pc: PropCtx): PathData[] => {
  const { geos, ops } = evalGroup(items, ID, 1, pc, 1);
  const all = ops.flatMap((o) => o.geos);
  return (all.length ? all : geos).flatMap((g) => (g.merge ? g.merge.parts.map((p) => p.path) : [g.path]));
};
