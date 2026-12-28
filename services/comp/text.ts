/**
 * Text layers: laid out character by character (graphemes, so Bangla and
 * Hindi clusters stay whole), then moved, grown, turned, faded, coloured and
 * spaced by Text Animators — each with range, wiggly or expression selectors
 * choosing how much each character, word or line takes — as in After Effects.
 */
import type { Color, PathData, RangeSelector, SelectorMode, TextAnimator, TextDoc, TextSelector, TextUnit } from './model.ts';
import { cssColor, mix, numAt, propAt, vecAt, bezierEase, type PropCtx } from './value.ts';
import { evaluate, baseLibrary, noise1, seeded, toNumber, isArray } from './expression.ts';
import { flatten, polyLength, pointAt } from './path.ts';
import type { Ctx2D } from './canvas.ts';
import { graphemes } from '../graphemes.ts';


export interface Glyph {
  ch: string;
  /** Left edge and baseline, in layer space, before any animator. */
  x: number;
  y: number;
  w: number;
  line: number;
  char: number;
  /** -1 for spaces. */
  charNoSpace: number;
  /** -1 for spaces. */
  word: number;
  space: boolean;
}
export interface Layout {
  glyphs: Glyph[];
  lines: { y: number; x0: number; w: number }[];
  size: number;
  font: string;
  totals: Record<TextUnit, number>;
  /** Box round the text, layer space. */
  box: { x: number; y: number; w: number; h: number };
}

export const fontCss = (doc: Pick<TextDoc, 'font' | 'weight' | 'italic'>, size: number) => {
  const fam = (doc.font ?? 'Montserrat').trim();
  const family = /[,"']/.test(fam) ? fam : `"${fam}"`;
  return `${doc.italic ? 'italic ' : ''}${doc.weight ?? 700} ${Math.max(1, size)}px ${family}, "Nirmala UI", sans-serif`;
};

const caps = (s: string, c: TextDoc['caps']) => (c === 'all' || c === 'small' ? s.toLocaleUpperCase() : s);

/** Lays the text out at layer time pc.t (tracking from animators is added later, per glyph). */
export const layoutText = (ctx: Ctx2D, doc: TextDoc, pc: PropCtx): Layout => {
  const size = Math.max(1, numAt(doc.size, 100, pc));
  const font = fontCss(doc, size);
  ctx.font = font;
  const tracking = (numAt(doc.tracking, 0, pc) / 1000) * size;
  const leading = numAt(doc.leading, size * 1.2, pc);
  const src = caps(String(propAt(doc.text, '', pc) ?? ''), doc.caps).replace(/\r/g, '');
  // Lines: by hand, then wrapped at the box width.
  let rows = src.split('\n');
  if (doc.box && doc.box.w > 0) {
    const wrapped: string[] = [];
    for (const row of rows) {
      const words = row.split(/(\s+)/);
      let cur = '';
      for (const w of words) {
        const next = cur + w;
        if (cur.trim() && ctx.measureText(next).width + tracking * graphemes(next).length > doc.box.w) {
          wrapped.push(cur.trimEnd());
          cur = w.trimStart();
        } else cur = next;
      }
      wrapped.push(cur);
    }
    rows = wrapped;
  }
  const glyphs: Glyph[] = [];
  const lines: Layout['lines'] = [];
  let char = 0;
  let charNoSpace = 0;
  let word = -1;
  let inWord = false;
  rows.forEach((row, li) => {
    const gs = graphemes(row);
    let prefix = '';
    const y = li * leading;
    const start = glyphs.length;
    gs.forEach((g, k) => {
      const x = ctx.measureText(prefix).width + tracking * k;
      const w = ctx.measureText(prefix + g).width - ctx.measureText(prefix).width;
      prefix += g;
      const space = /^\s+$/.test(g);
      if (!space && !inWord) word++;
      inWord = !space;
      glyphs.push({ ch: g, x, y, w, line: li, char: char++, charNoSpace: space ? -1 : charNoSpace++, word: space ? -1 : word, space });
    });
    inWord = false;
    const last = glyphs[glyphs.length - 1];
    const lw = glyphs.length > start && last ? last.x + last.w : 0;
    lines.push({ y, x0: 0, w: lw });
  });
  // Justify: about x = 0 (point text) or inside the box (paragraph text).
  const just = doc.justify ?? 'center';
  const boxW = doc.box?.w;
  lines.forEach((ln, li) => {
    const off = boxW ? (just === 'left' ? 0 : just === 'right' ? boxW - ln.w : (boxW - ln.w) / 2) : just === 'left' ? 0 : just === 'right' ? -ln.w : -ln.w / 2;
    ln.x0 = off;
    for (const g of glyphs) if (g.line === li) g.x += off;
  });
  if (doc.box) for (const g of glyphs) g.y += size * 0.8;
  if (doc.box) lines.forEach((ln) => (ln.y += size * 0.8));
  const x0 = Math.min(0, ...lines.map((l) => l.x0));
  const x1 = Math.max(0, ...lines.map((l) => l.x0 + l.w));
  const top = (lines[0]?.y ?? 0) - size * 0.8;
  const bottom = (lines[lines.length - 1]?.y ?? 0) + size * 0.25;
  return {
    glyphs,
    lines,
    size,
    font,
    totals: { chars: char, charsNoSpaces: charNoSpace, words: word + 1, lines: rows.length },
    box: { x: x0, y: top, w: x1 - x0, h: bottom - top },
  };
};

const unitOf = (g: Glyph, by: TextUnit) => (by === 'chars' ? g.char : by === 'charsNoSpaces' ? g.charNoSpace : by === 'words' ? g.word : g.line);

const shapeValue = (sel: RangeSelector, i: number, s: number, e: number, pc: PropCtx): number => {
  const shape = sel.shape ?? 'square';
  if (shape === 'square') {
    const lo = Math.max(i, s);
    const hi = Math.min(i + 1, e);
    const cover = Math.max(0, hi - lo);
    const smooth = numAt(sel.smoothness, 100, pc) / 100;
    return smooth >= 0.999 ? cover : cover >= 1 - 1e-9 ? 1 : cover > 0 ? cover * smooth + (cover >= 0.5 ? 1 - smooth : 0) : 0;
  }
  const c = i + 0.5;
  const span = e - s;
  if (span <= 1e-9) return shape === 'rampUp' ? (c >= s ? 1 : 0) : shape === 'rampDown' ? (c < s ? 1 : 0) : 0;
  const p = (c - s) / span;
  let v: number;
  switch (shape) {
    case 'rampUp':
      v = p <= 0 ? 0 : p >= 1 ? 1 : p;
      break;
    case 'rampDown':
      v = p <= 0 ? 1 : p >= 1 ? 0 : 1 - p;
      break;
    case 'triangle':
      v = p <= 0 || p >= 1 ? 0 : 1 - Math.abs(2 * p - 1);
      break;
    case 'round':
      v = p <= 0 || p >= 1 ? 0 : Math.sqrt(Math.max(0, 1 - (2 * p - 1) ** 2));
      break;
    default:
      v = p <= 0 || p >= 1 ? 0 : 0.5 - 0.5 * Math.cos(2 * Math.PI * p);
  }
  const hi = numAt(sel.easeHigh, 0, pc) / 100;
  const lo = numAt(sel.easeLow, 0, pc) / 100;
  if ((hi || lo) && v > 0 && v < 1) v = bezierEase([Math.max(0, lo), 0, 1 - Math.max(0, hi), 1], v);
  return v;
};

const shuffled = (n: number, seed: number) => {
  const r = seeded(seed + 101);
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

/** How much each unit of the text is selected by one selector: -1..1 per glyph. */
const selectorAmounts = (sel: TextSelector, lay: Layout, pc: PropCtx, seed: number): number[] => {
  const by: TextUnit = sel.basedOn ?? 'chars';
  const n = Math.max(1, lay.totals[by]);
  if (sel.type === 'range') {
    const pct = (sel.units ?? 'percent') === 'percent';
    const scale = pct ? n / 100 : 1;
    let s = numAt(sel.start, 0, pc) * scale;
    let e = numAt(sel.end, pct ? 100 : n, pc) * scale;
    const o = numAt(sel.offset, 0, pc) * scale;
    s += o;
    e += o;
    if (s > e) [s, e] = [e, s];
    const amount = numAt(sel.amount, 100, pc) / 100;
    const order = sel.randomize ? shuffled(n, sel.seed ?? seed) : null;
    return lay.glyphs.map((g) => {
      const u = unitOf(g, by);
      if (u < 0) return 0;
      const i = order ? order[u % n] : u;
      return shapeValue(sel, i, s, e, pc) * amount;
    });
  }
  if (sel.type === 'wiggly') {
    const max = numAt(sel.maxAmount, 100, pc) / 100;
    const min = numAt(sel.minAmount, -100, pc) / 100;
    const wps = numAt(sel.wigglesPerSecond, 2, pc);
    const corr = Math.min(1, Math.max(0, numAt(sel.correlation, 50, pc) / 100));
    const tp = numAt(sel.temporalPhase, 0, pc) / 360;
    const sp = numAt(sel.spatialPhase, 0, pc) / 360;
    return lay.glyphs.map((g) => {
      const u = unitOf(g, by);
      if (u < 0) return 0;
      const x = pc.t * wps + tp + u * (1 - corr) * 1.7 + sp;
      const z = (noise1(x, (sel.seed ?? seed) + (corr >= 1 ? 0 : u * 0)) + 1) / 2;
      return min + (max - min) * z;
    });
  }
  const time = pc.toComp ? pc.toComp(pc.t) : pc.t;
  const frame = Math.floor(time * (pc.fps ?? 30));
  let rnd = seeded(seed * 9973 + frame);
  const env = {
    ...baseLibrary(),
    ...(pc.env ?? {}),
    time,
    textTotal: n,
    selectorValue: [100, 100, 100],
    random: (a?: unknown, b?: unknown) => {
      const r = rnd();
      if (a === undefined) return r;
      if (b === undefined) return toNumber(a as never) * r;
      return toNumber(a as never) + (toNumber(b as never) - toNumber(a as never)) * r;
    },
    seedRandom: (s: unknown, timeless?: unknown) => {
      rnd = seeded(toNumber(s as never) * 7919 + 1 + (timeless ? 0 : frame));
      return undefined;
    },
  };
  return lay.glyphs.map((g) => {
    const u = unitOf(g, by);
    if (u < 0) return 0;
    try {
      const v = evaluate(sel.amount, { ...env, textIndex: u + 1 });
      return (isArray(v) ? toNumber(v[0]) : toNumber(v)) / 100;
    } catch (err) {
      pc.errors?.add(err instanceof Error ? err.message : String(err));
      return 0;
    }
  });
};

const combine = (mode: SelectorMode, acc: number, s: number) => {
  switch (mode) {
    case 'subtract':
      return acc * (1 - Math.max(0, s));
    case 'intersect':
      return acc * s;
    case 'min':
      return Math.min(acc, s);
    case 'max':
      return Math.max(acc, s);
    case 'difference':
      return Math.abs(acc - s);
    default:
      return Math.max(-1, Math.min(1, acc + s));
  }
};

/** How much one animator applies to each glyph (all of it when it has no selector). */
export const animatorAmounts = (an: TextAnimator, lay: Layout, pc: PropCtx, seed: number): number[] => {
  if (!an.selectors?.length) return lay.glyphs.map(() => 1);
  let acc: number[] | null = null;
  an.selectors.forEach((sel, k) => {
    const v = selectorAmounts(sel, lay, pc, seed * 17 + k);
    const mode = sel.mode ?? 'add';
    if (!acc) acc = v.map((x) => (mode === 'add' ? x : combine(mode, 1, x)));
    else acc = acc.map((a, i) => combine(mode, a, v[i]));
  });
  return acc ?? lay.glyphs.map(() => 1);
};

export interface GlyphPose {
  dx: number;
  dy: number;
  dz: number;
  ax: number;
  ay: number;
  sx: number;
  sy: number;
  rot: number;
  rotX: number;
  rotY: number;
  skew: number;
  skewAxis: number;
  opacity: number;
  fill: string;
  stroke: string;
  strokeWidth: number;
  track: number;
  blurX: number;
  blurY: number;
  lineDx: number;
  lineDy: number;
  charOffset: number;
}

/** Each glyph's pose after every animator. */
export const glyphPoses = (doc: TextDoc, lay: Layout, pc: PropCtx, seed = 1): GlyphPose[] => {
  const fill = String(propAt(doc.fill, '#ffffff' as Color, pc));
  const stroke = String(propAt(doc.stroke, '#000000' as Color, pc));
  const strokeWidth = doc.stroke ? numAt(doc.strokeWidth, 0, pc) : 0;
  const poses: GlyphPose[] = lay.glyphs.map(() => ({
    dx: 0,
    dy: 0,
    dz: 0,
    ax: 0,
    ay: 0,
    sx: 1,
    sy: 1,
    rot: 0,
    rotX: 0,
    rotY: 0,
    skew: 0,
    skewAxis: 0,
    opacity: 1,
    fill,
    stroke,
    strokeWidth,
    track: 0,
    blurX: 0,
    blurY: 0,
    lineDx: 0,
    lineDy: 0,
    charOffset: 0,
  }));
  (doc.animators ?? []).forEach((an, k) => {
    const amt = animatorAmounts(an, lay, pc, seed * 7 + k);
    const p = an.props ?? {};
    const pos = p.position !== undefined ? vecAt(p.position, [0, 0, 0], pc) : null;
    const anc = p.anchor !== undefined ? vecAt(p.anchor, [0, 0], pc) : null;
    const sc = p.scale !== undefined ? vecAt(p.scale, [100, 100], pc) : null;
    const rot = p.rotation !== undefined ? numAt(p.rotation, 0, pc) : null;
    const rx = p.rotationX !== undefined ? numAt(p.rotationX, 0, pc) : null;
    const ry = p.rotationY !== undefined ? numAt(p.rotationY, 0, pc) : null;
    const sk = p.skew !== undefined ? numAt(p.skew, 0, pc) : null;
    const ska = p.skewAxis !== undefined ? numAt(p.skewAxis, 0, pc) : null;
    const op = p.opacity !== undefined ? numAt(p.opacity, 100, pc) : null;
    const fl = p.fill !== undefined ? String(propAt(p.fill, fill, pc)) : null;
    const flo = numAt(p.fillOpacity, 100, pc) / 100;
    const st = p.stroke !== undefined ? String(propAt(p.stroke, stroke, pc)) : null;
    const sw = p.strokeWidth !== undefined ? numAt(p.strokeWidth, 0, pc) : null;
    const tr = p.tracking !== undefined ? numAt(p.tracking, 0, pc) : null;
    const bl = p.blur !== undefined ? vecAt(p.blur, [0, 0], pc) : null;
    const ls = p.lineSpacing !== undefined ? vecAt(p.lineSpacing, [0, 0], pc) : null;
    const co = p.characterOffset !== undefined ? numAt(p.characterOffset, 0, pc) : null;
    poses.forEach((g, i) => {
      const a = amt[i];
      if (!a) return;
      if (pos) {
        g.dx += pos[0] * a;
        g.dy += pos[1] * a;
        g.dz += (pos[2] ?? 0) * a;
      }
      if (anc) {
        g.ax += anc[0] * a;
        g.ay += anc[1] * a;
      }
      if (sc) {
        g.sx *= 1 + (sc[0] / 100 - 1) * a;
        g.sy *= 1 + (sc[1] / 100 - 1) * a;
      }
      if (rot !== null) g.rot += rot * a;
      if (rx !== null) g.rotX += rx * a;
      if (ry !== null) g.rotY += ry * a;
      if (sk !== null) g.skew += sk * a;
      if (ska !== null) g.skewAxis += ska * a;
      if (op !== null) g.opacity *= Math.max(0, 1 + (op / 100 - 1) * a);
      if (fl !== null) g.fill = String(mix(g.fill, fl, Math.max(0, Math.min(1, a * flo))));
      if (st !== null) g.stroke = String(mix(g.stroke, st, Math.max(0, Math.min(1, a))));
      if (sw !== null) g.strokeWidth += sw * a;
      if (tr !== null) g.track += ((tr / 1000) * lay.size) * a;
      if (bl) {
        g.blurX += bl[0] * a;
        g.blurY += (bl[1] ?? bl[0]) * a;
      }
      if (ls) {
        g.lineDx += ls[0] * a;
        g.lineDy += ls[1] * a;
      }
      if (co !== null) g.charOffset += co * a;
    });
  });
  return poses;
};

const offsetChar = (ch: string, by: number, seed: number) => {
  const n = Math.round(by);
  if (!n || /\s/.test(ch)) return ch;
  const code = ch.codePointAt(0) ?? 65;
  // Letters stay letters, digits stay digits; anything else moves through A-Z.
  const wrap = (base: number, count: number) => String.fromCodePoint(base + ((((code - base + n) % count) + count) % count));
  if (code >= 65 && code <= 90) return wrap(65, 26);
  if (code >= 97 && code <= 122) return wrap(97, 26);
  if (code >= 48 && code <= 57) return wrap(48, 10);
  const r = seeded(seed + code + n)();
  return String.fromCharCode(65 + Math.floor(r * 26));
};

/** The glyphs' places after tracking animators (each line spread about its justification). */
const placeGlyphs = (doc: TextDoc, lay: Layout, poses: GlyphPose[]) => {
  const just = doc.justify ?? 'center';
  const xs = lay.glyphs.map((g) => g.x);
  lay.lines.forEach((_, li) => {
    const idx = lay.glyphs.map((g, i) => (g.line === li ? i : -1)).filter((i) => i >= 0);
    if (!idx.length) return;
    let extra = 0;
    for (const i of idx) {
      xs[i] += extra;
      extra += poses[i].track;
    }
    // The space after the last glyph is not part of the line.
    extra -= poses[idx[idx.length - 1]].track;
    const shift = just === 'left' ? 0 : just === 'right' ? -extra : -extra / 2;
    for (const i of idx) xs[i] += shift;
  });
  return xs;
};

/**
 * Draws the text on ctx (in layer space). `pxScale` is device pixels per
 * layer pixel (for blur). `pathOf` gives the path to set the text on, if any.
 */
export const drawText = (ctx: Ctx2D, doc: TextDoc, pc: PropCtx, pxScale: number, pathOf?: () => PathData | null, seed = 1,
  projectGlyph?: (x: number, y: number, z: number, rx: number, ry: number) => void) => {
  const lay = layoutText(ctx, doc, pc);
  if (!lay.glyphs.length) return lay;
  const poses = glyphPoses(doc, lay, pc, seed);
  const xs = placeGlyphs(doc, lay, poses);
  const grouping = doc.anchorGrouping ?? 'chars';
  const ga = vecAt(doc.groupAlign, [0, 0], pc);
  // Anchors per word / line / all: the middle of each group's glyphs.
  const groupMid = new Map<string, [number, number]>();
  if (grouping !== 'chars') {
    const acc = new Map<string, [number, number, number]>();
    lay.glyphs.forEach((g, i) => {
      const key = grouping === 'words' ? `w${g.word}` : grouping === 'lines' ? `l${g.line}` : 'a';
      if (grouping === 'words' && g.word < 0) return;
      const a = acc.get(key) ?? [Infinity, -Infinity, g.y];
      a[0] = Math.min(a[0], xs[i]);
      a[1] = Math.max(a[1], xs[i] + g.w);
      acc.set(key, a);
    });
    for (const [k, [x0, x1, y]] of acc) groupMid.set(k, [(x0 + x1) / 2, y]);
  }
  const path = doc.path ? pathOf?.() ?? null : null;
  const flat = path ? flatten(path) : null;
  const pts = flat ? (flat.closed && flat.pts.length ? [...flat.pts, flat.pts[0]] : flat.pts) : null;
  const pathLen = pts ? polyLength(pts) : 0;
  const first = doc.path ? numAt(doc.path.first, 0, pc) : 0;
  const strokeOver = doc.strokeOver !== false;
  ctx.font = lay.font;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  if (doc.shadow) {
    ctx.shadowColor = cssColor(doc.shadow.color);
    ctx.shadowBlur = doc.shadow.blur * pxScale;
    ctx.shadowOffsetX = doc.shadow.x * pxScale;
    ctx.shadowOffsetY = doc.shadow.y * pxScale;
  }
  lay.glyphs.forEach((g, i) => {
    if (g.space) return;
    const p = poses[i];
    if (p.opacity <= 0.001 || p.sx === 0 || p.sy === 0) return;
    const ch = p.charOffset ? offsetChar(g.ch, p.charOffset, seed + i) : g.ch;
    const key = grouping === 'words' ? `w${g.word}` : grouping === 'lines' ? `l${g.line}` : 'a';
    const mid = grouping === 'chars' ? null : groupMid.get(key);
    // Its anchor: the middle of its baseline (or of its group), nudged by group alignment.
    let ax = (mid ? mid[0] : xs[i] + g.w / 2) + (ga[0] / 100) * lay.size + p.ax;
    let ay = (mid ? mid[1] : g.y) + (ga[1] / 100) * lay.size + p.ay;
    let angle = 0;
    if (pts && pathLen > 0) {
      // On a path: its distance along it is where its middle would be across.
      const along = doc.path?.reverse ? pathLen - (first + xs[i] + g.w / 2 - lay.lines[g.line].x0) : first + xs[i] + g.w / 2 - lay.lines[g.line].x0;
      const at = pointAt(pts, along);
      angle = doc.path?.perpendicular === false ? 0 : at.a + (doc.path?.reverse ? Math.PI : 0);
      ax = at.x;
      ay = at.y + g.line * (lay.lines[1]?.y ?? lay.size * 1.2) - 0;
    }
    ctx.save();
    ctx.translate(ax + p.dx + p.lineDx * g.line, ay + p.dy + p.lineDy * g.line);
    if (angle) ctx.rotate(angle);
    if (p.rot) ctx.rotate((p.rot * Math.PI) / 180);
    if (p.skew) {
      const axr = (p.skewAxis * Math.PI) / 180;
      ctx.rotate(axr);
      ctx.transform(1, 0, Math.tan((-p.skew * Math.PI) / 180), 1, 0, 0);
      ctx.rotate(-axr);
    }
    // A turn in depth, seen flat: it narrows as it turns.
    const sx = p.sx * (projectGlyph ? 1 : Math.cos((p.rotY * Math.PI) / 180));
    const sy = p.sy * (projectGlyph ? 1 : Math.cos((p.rotX * Math.PI) / 180));
    ctx.scale(Math.abs(sx) < 1e-4 ? 1e-4 : sx, Math.abs(sy) < 1e-4 ? 1e-4 : sy);
    ctx.globalAlpha *= Math.min(1, p.opacity);
    const blur = Math.max(p.blurX, p.blurY);
    const gx = pts ? -g.w / 2 : xs[i] - ax + (mid ? 0 : 0);
    const gy = pts ? 0 : g.y - ay;
    if (blur > 0.05) {
      // Only round the letter: a filter is worked out over all it may touch, the whole picture without this. Wide enough for any mark, stroke, shadow and the blur's own spread.
      const spread = (4 * blur) / Math.max(1e-3, Math.min(Math.abs(sx), Math.abs(sy))) + p.strokeWidth;
      if (!doc.shadow && Number.isFinite(spread)) {
        ctx.beginPath();
        ctx.rect(gx - lay.size * 1.5 - spread, gy - lay.size * 2.5 - spread, g.w + lay.size * 3 + 2 * spread, lay.size * 4 + 2 * spread);
        ctx.clip();
      }
      ctx.filter = `blur(${(blur * pxScale).toFixed(2)}px)`;
    }
    const fillIt = () => {
      ctx.fillStyle = cssColor(p.fill);
      ctx.fillText(ch, gx, gy);
    };
    const strokeIt = () => {
      if (p.strokeWidth <= 0) return;
      ctx.strokeStyle = cssColor(p.stroke);
      ctx.lineWidth = p.strokeWidth;
      ctx.lineJoin = 'round';
      ctx.strokeText(ch, gx, gy);
    };
    if (strokeOver) {
      fillIt();
      strokeIt();
    } else {
      strokeIt();
      fillIt();
    }
    ctx.restore();
    projectGlyph?.(ax + p.dx + p.lineDx * g.line, ay + p.dy + p.lineDy * g.line, p.dz, p.rotX, p.rotY);
  });
  return lay;
};
