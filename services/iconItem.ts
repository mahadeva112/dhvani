/*
 * An icon on the picture: a text item carrying an icon's shape in place of
 * letters (its words are only its name on the timeline). It is drawn as one
 * letter would be, so everything a text has works on it: size, colours,
 * shadow, glow, box, place, keyframes, and every animation. The shape is kept
 * in the project itself, so it needs no library to be drawn again.
 */

import { pathLength, subPaths, type ShadeDeco } from './textDeco.ts';
import { gradientFill, paintBox, type ShadeLayers } from './textShade.ts';

export interface TextIcon {
  /** Its name in the library ("phone"), or 'own' for a file of the user's. */
  id: string;
  name: string;
  /** Its lines and its filled parts, as SVG path data in a vw × vh box. */
  line?: string;
  solid?: string;
  vw: number;
  vh: number;
  /** How thick its lines are, in 24ths of its height (2 as made). */
  stroke: number;
}

/** An icon's height over the text size it is set by: size 12 is 24 % of the picture. */
export const ICON_SCALE = 2;
/** An icon's height over its "letter height", what its animations move it by: as a letter in its line. */
const LINE = 1.2;

const PATH = /^[MmLlHhVvCcSsQqTtAaZz0-9eE.,+\-\s]{1,40000}$/;
const clean = (v: unknown) => (typeof v === 'string' && PATH.test(v) && /^\s*[Mm]/.test(v) ? v.trim() : undefined);
const num = (v: unknown, lo: number, hi: number, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback);

/** A saved icon made safe: path data only (no script can ride in on it); undefined when there is nothing to draw. */
export const normalizeIcon = (raw: unknown): TextIcon | undefined => {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const line = clean(r.line);
  const solid = clean(r.solid);
  if (!line && !solid) return undefined;
  const id = typeof r.id === 'string' && r.id.length <= 80 ? r.id : 'own';
  return {
    id,
    name: typeof r.name === 'string' && r.name.trim() ? r.name.trim().slice(0, 60) : 'Icon',
    ...(line ? { line } : {}),
    ...(solid ? { solid } : {}),
    vw: num(r.vw, 1, 100000, 24),
    vh: num(r.vh, 1, 100000, 24),
    stroke: num(r.stroke, 0.25, 8, 2),
  };
};

/**
 * An SVG file as an icon: drawn as lines when the file itself only draws lines
 * (fill none, a stroke), else filled. Null when it has no path to draw.
 */
export const iconFromSvg = (svg: string, name: string): TextIcon | null => {
  const paths = [...svg.matchAll(/<path\b[^>]*>/gi)].map((m) => ({ d: /\sd\s*=\s*["']([^"']+)["']/i.exec(m[0])?.[1] ?? '', tag: m[0] })).filter((p) => p.d && !/\bd="M0 0h24v24H0z"/.test(p.tag));
  if (!paths.length) return null;
  const head = /<svg\b[^>]*>/i.exec(svg)?.[0] ?? '';
  const says = (tag: string, k: string) => new RegExp(`\\b${k}\\s*[=:]\\s*["']?\\s*([^"';>\\s]+)`, 'i').exec(tag)?.[1] ?? new RegExp(`\\b${k}\\s*[=:]\\s*["']?\\s*([^"';>\\s]+)`, 'i').exec(head)?.[1];
  const lines = paths.filter((p) => says(p.tag, 'stroke') && says(p.tag, 'stroke') !== 'none' && says(p.tag, 'fill') === 'none');
  const filled = paths.filter((p) => !lines.includes(p) && says(p.tag, 'fill') !== 'none');
  const box = /viewBox\s*=\s*["']([^"']+)["']/i.exec(head)?.[1].trim().split(/[\s,]+/).map(Number);
  const w = Number(/\bwidth\s*=\s*["']([\d.]+)/i.exec(head)?.[1]);
  const h = Number(/\bheight\s*=\s*["']([\d.]+)/i.exec(head)?.[1]);
  const [vw, vh] = box && box.length === 4 && box[2] > 0 && box[3] > 0 ? [box[2], box[3]] : w > 0 && h > 0 ? [w, h] : [24, 24];
  const width = Number(says(lines[0]?.tag ?? '', 'stroke-width'));
  return (
    normalizeIcon({
      id: 'own',
      name,
      line: lines.map((p) => p.d).join(' ') || undefined,
      solid: (filled.length || lines.length ? filled : paths).map((p) => p.d).join(' ') || undefined,
      vw,
      vh,
      stroke: width > 0 ? (width * 24) / vh : 2,
    }) ?? null
  );
};

/** An icon as a shape beside a text (its Decoration), that pops in with it. */
export const iconDeco = (icon: TextIcon, color: string, side: ShadeDeco['side'] = 'left'): ShadeDeco => {
  const size = 1.1;
  const filled = !icon.line;
  return { kind: 'path', color, shape: `icon:${icon.id}`, path: icon.line ?? icon.solid, vw: icon.vw, vh: icon.vh, fill: filled, line: filled ? 0 : (icon.stroke / 24) * size, size, side, gap: 0.35, in: 'pop', delay: 0, ms: 500 };
};
/** The icon a shape beside a text was made from ("Phone"), or null for any other shape. */
export const decoIconName = (d: Pick<ShadeDeco, 'shape'>): string | null => {
  if (!d.shape?.startsWith('icon:')) return null;
  const s = d.shape.slice(5).replace(/^(brand|mood)-/, '').replace(/-/g, ' ');
  return s === 'own' ? 'Your icon' : s ? s[0].toUpperCase() + s.slice(1) : 'Icon';
};

/** An icon's place and unit: how tall it is, and its letter height. */
export const iconBox = (icon: TextIcon, size: number, height: number) => {
  const h = (size / 100) * ICON_SCALE * height;
  return { w: (h * icon.vw) / icon.vh, h, em: h / LINE };
};

/** How its effect draws an icon, over the look's own layers. */
export type IconEffect = 'plain' | 'gold' | 'neon' | 'shadow' | 'box' | 'glow' | 'extrude' | 'gradient';
export const ICON_EFFECTS: IconEffect[] = ['plain', 'gold', 'neon', 'shadow', 'box', 'glow', 'extrude', 'gradient'];

/**
 * An icon drawn with its middle at cx, cy: box, glow, shadow, outline, then
 * itself in its colour, gradient or gold; `drawn` (0–1) of its lines as a pen
 * would draw them, its filled parts coming in as the pen ends.
 */
export const paintIcon = (
  ctx: CanvasRenderingContext2D,
  icon: TextIcon,
  look: { color: string; accent: string; effect: string; layers: ShadeLayers; glow: number; glowColor: string },
  cx: number,
  cy: number,
  box: { w: number; h: number; em: number },
  drawn = 1
) => {
  const { layers } = look;
  const x = cx - box.w / 2;
  const y = cy - box.h / 2;
  if (layers.box.on) {
    const px = layers.box.padX * box.em;
    const py = layers.box.padY * box.em;
    paintBox(ctx, x - px, y - py, box.w + px * 2, box.h + py * 2, box.em, layers.box);
  }
  if (typeof Path2D === 'undefined') return;
  const k = box.h / icon.vh;
  const width = (icon.stroke / 24) * icon.vh;
  const line = icon.line ? new Path2D(icon.line) : null;
  const solid = icon.solid ? new Path2D(icon.solid) : null;
  const filledShare = drawn >= 1 ? 1 : Math.max(0, (drawn - 0.6) / 0.4);
  /** The icon once, moved by dx, dy (px), in one colour, its lines `more` thicker (its own units). */
  const once = (style: string | CanvasGradient, dx = 0, dy = 0, more = 0) => {
    ctx.save();
    ctx.translate(x + dx, y + dy);
    ctx.scale(k, k);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = style;
    ctx.fillStyle = style;
    if (line) {
      ctx.lineWidth = width + more;
      if (drawn >= 1) ctx.stroke(line);
      else penStrokes(ctx, icon.line!, drawn);
    }
    if (solid) {
      if (drawn < 1) {
        // Filled only: its edge is drawn first, thin.
        ctx.lineWidth = icon.vh * 0.03 + more;
        penStrokes(ctx, icon.solid!, Math.min(1, drawn / 0.8));
      }
      if (filledShare > 0) {
        ctx.globalAlpha *= filledShare;
        ctx.fill(solid);
        if (more > 0) {
          ctx.lineWidth = more;
          ctx.stroke(solid);
        }
      }
    }
    ctx.restore();
  };
  const lit = (style: string, blur: number, times = 1) => {
    ctx.save();
    ctx.shadowColor = style;
    ctx.shadowBlur = blur;
    for (let n = 0; n < times; n++) once(look.color);
    ctx.restore();
  };
  if (look.glow > 0.01) lit(look.glowColor, box.em * 0.9 * Math.min(3, look.glow));
  if (layers.glow.on) lit(layers.glow.color, box.em * layers.glow.size * 1.2, Math.max(1, Math.round(layers.glow.strength * 2)));
  if (look.effect === 'neon') for (const b of [0.9, 0.5, 0.2]) lit(look.accent, box.em * b);
  if (look.effect === 'glow') lit(look.accent, box.em * 0.45, 2);
  if (layers.shadow.on) {
    const s = layers.shadow;
    const a = (s.angle * Math.PI) / 180;
    ctx.save();
    ctx.shadowColor = withOpacity(s.color, s.opacity);
    ctx.shadowBlur = s.blur * box.em;
    ctx.shadowOffsetX = Math.cos(a) * s.distance * box.em;
    ctx.shadowOffsetY = Math.sin(a) * s.distance * box.em;
    once(look.color);
    ctx.restore();
  }
  if (look.effect === 'shadow') once(look.accent, box.em * 0.07, box.em * 0.07);
  if (look.effect === 'extrude') for (let n = Math.max(2, Math.round(box.em * 0.09)); n > 0; n--) once(look.accent, n, n);
  // An outline round it, outermost first.
  if (layers.stroke.on) {
    const unit = (layers.stroke.width * box.em) / k;
    if (layers.stroke.second) once(layers.stroke.color2, 0, 0, (unit + (layers.stroke.width2 * box.em) / k) * 2);
    once(withOpacity(layers.stroke.color, layers.stroke.opacity), 0, 0, unit * 2);
  }
  // Gradients are made in the icon's own units: it is drawn scaled.
  const own = { left: 0, top: 0, w: icon.vw, h: icon.vh };
  let face: string | CanvasGradient = look.color;
  if (layers.gradient.on) face = gradientFill(ctx, own, look.color, layers.gradient.color, layers.gradient.angle);
  else if (look.effect === 'gradient') face = gradientFill(ctx, own, look.color, look.accent, 180);
  else if (look.effect === 'gold') {
    const g = ctx.createLinearGradient(0, 0, 0, icon.vh);
    g.addColorStop(0, '#fff7c2');
    g.addColorStop(0.55, '#f5b83d');
    g.addColorStop(1, '#b7741a');
    face = g;
  }
  once(face);
};

/** `share` of a path's strokes, one after another along their length, as a pen draws them. */
const penStrokes = (ctx: CanvasRenderingContext2D, d: string, share: number) => {
  if (share >= 1) return ctx.stroke(new Path2D(d));
  const strokes = subPaths(d);
  const lengths = strokes.map((s) => pathLength(s) ?? 0);
  let left = lengths.reduce((a, b) => a + b, 0) * Math.max(0, share);
  strokes.forEach((s, n) => {
    const show = Math.min(lengths[n], left);
    left -= lengths[n];
    if (show <= 0) return;
    ctx.setLineDash([show, lengths[n] + 1]);
    ctx.stroke(new Path2D(s));
  });
  ctx.setLineDash([]);
};
const withOpacity = (hex: string, a: number) => {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  return m ? `rgba(${parseInt(m[1], 16)},${parseInt(m[2], 16)},${parseInt(m[3], 16)},${a})` : hex;
};
