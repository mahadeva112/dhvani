/*
 * The fine look of a text or a caption, set in the Inspector as Resolve's
 * Text+ is: weight, italic, case, spacing, line breaks, and the shading
 * layers (fill gradient, stroke, shadow, glow, box). Every field is optional:
 * one left out keeps the drawing the text or caption had before it, so a
 * project made before these settings looks exactly as it did. Lengths are in
 * letter heights (em), so a look stays the same at any size and picture.
 */

import { normalizeBackdrop, normalizeDecos, normalizePicture, type ShadeBackdrop, type ShadeDeco, type ShadePicture } from './textDeco.ts';

export type TextCase = 'as' | 'upper' | 'lower' | 'title';
export type TextAlign = 'left' | 'center' | 'right';
/** keep: the line breaks as typed; 1: never break; 2: up to two, even; auto: as many as the width needs. */
export type TextLines = 'keep' | '1' | '2' | 'auto';
/** One box per line, one round the whole text, or a band across the whole picture. */
export type BoxCover = 'line' | 'block' | 'strip';

export interface ShadeGradient {
  on: boolean;
  /** The colour the letters run to, from the fill colour. */
  color: string;
  /** As CSS: 180 runs top to bottom, 90 left to right. */
  angle: number;
}

export interface ShadeStroke {
  on: boolean;
  /** How far the line reaches past the letters' edge, in em. */
  width: number;
  color: string;
  /** Only outside the letters, which keep their full weight; off, it is centred on the edge and eats into them. */
  outside: boolean;
  opacity: number;
  /** A soft edge, 0–1. */
  soft: number;
  /** A second line round the first. */
  second: boolean;
  width2: number;
  color2: string;
}

export interface ShadeShadow {
  on: boolean;
  /** In em. */
  blur: number;
  /** How far it falls from the letters, in em. */
  distance: number;
  /** Which way it falls, in degrees: 90 straight down, 45 down and right. */
  angle: number;
  opacity: number;
  color: string;
}

export interface ShadeGlow {
  on: boolean;
  /** How far it spreads, in em. */
  size: number;
  /** 0–1. */
  strength: number;
  color: string;
}

export interface ShadeBox {
  on: boolean;
  color: string;
  opacity: number;
  /** Corner roundness, in em. */
  round: number;
  /** Room at the sides, and above and below, in em. */
  padX: number;
  padY: number;
  cover: BoxCover;
  /** One box per line only: round the letters as they are drawn, so every script sits in its middle (Hindi and Bengali reach up, Tamil down); padY is then from the letters' own edge. */
  ink?: boolean;
  /** A line round the box, in em (0 for none). */
  border: number;
  borderColor: string;
}

export interface TextShade {
  /** 300 light … 900 black. */
  weight?: number;
  italic?: boolean;
  underline?: boolean;
  textCase?: TextCase;
  align?: TextAlign;
  /** Extra room between letters, in em. */
  tracking?: number;
  /** Line height against the letter height. */
  lineHeight?: number;
  /** Extra room between words, in em. */
  wordSpacing?: number;
  lines?: TextLines;
  /** The widest a line may be, as a share of the picture's width. */
  maxWidth?: number;
  /** The whole text's opacity, 0–1. */
  opacity?: number;
  gradient?: ShadeGradient;
  stroke?: ShadeStroke;
  shadow?: ShadeShadow;
  glow?: ShadeGlow;
  box?: ShadeBox;
  /** Shapes round the text (bar, line, panel, frame, dot, meter, light sweep, cinema bars). */
  deco?: ShadeDeco[];
  /** A plate behind the text: a colour, a gradient or a picture. */
  backdrop?: ShadeBackdrop;
  /** A picture beside the text. */
  picture?: ShadePicture;
}

/** Every layer as it is now: the text's own, else how it was drawn before. */
export interface ShadeLayers {
  gradient: ShadeGradient;
  stroke: ShadeStroke;
  shadow: ShadeShadow;
  glow: ShadeGlow;
  box: ShadeBox;
}

export const WEIGHTS: [number, string][] = [
  [300, 'Light'],
  [400, 'Regular'],
  [500, 'Medium'],
  [700, 'Bold'],
  [800, 'Extra'],
  [900, 'Black'],
];

const HEX = /^#[0-9a-f]{6}$/i;
const num = (v: unknown, lo: number, hi: number): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : undefined);
const col = (v: unknown, fallback: string) => (typeof v === 'string' && HEX.test(v) ? v.toLowerCase() : fallback);
const pick = <T extends string>(v: unknown, list: readonly T[]): T | undefined => (list.includes(v as T) ? (v as T) : undefined);
const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/** A saved look made safe: unknown fields dropped, numbers in range; undefined when nothing is set. */
export const normalizeShade = (raw: unknown): TextShade | undefined => {
  const r = obj(raw);
  if (!r) return undefined;
  const s: TextShade = {};
  const w = num(r.weight, 100, 900);
  if (w !== undefined) s.weight = Math.round(w / 100) * 100;
  if (typeof r.italic === 'boolean') s.italic = r.italic;
  if (typeof r.underline === 'boolean') s.underline = r.underline;
  s.textCase = pick(r.textCase, ['as', 'upper', 'lower', 'title'] as const);
  s.align = pick(r.align, ['left', 'center', 'right'] as const);
  s.tracking = num(r.tracking, -0.2, 1);
  s.lineHeight = num(r.lineHeight, 0.5, 3);
  s.wordSpacing = num(r.wordSpacing, -0.5, 2);
  s.lines = pick(r.lines, ['keep', '1', '2', 'auto'] as const);
  s.maxWidth = num(r.maxWidth, 0.1, 1);
  s.opacity = num(r.opacity, 0, 1);
  const g = obj(r.gradient);
  if (g) s.gradient = { on: g.on === true, color: col(g.color, '#f97316'), angle: num(g.angle, 0, 360) ?? 180 };
  const st = obj(r.stroke);
  if (st)
    s.stroke = {
      on: st.on === true,
      width: num(st.width, 0, 0.5) ?? 0.06,
      color: col(st.color, '#000000'),
      outside: st.outside !== false,
      opacity: num(st.opacity, 0, 1) ?? 1,
      soft: num(st.soft, 0, 1) ?? 0,
      second: st.second === true,
      width2: num(st.width2, 0, 0.5) ?? 0.05,
      color2: col(st.color2, '#ffffff'),
    };
  const sh = obj(r.shadow);
  if (sh)
    s.shadow = {
      on: sh.on === true,
      blur: num(sh.blur, 0, 2) ?? 0.15,
      distance: num(sh.distance, 0, 1) ?? 0.06,
      angle: num(sh.angle, 0, 360) ?? 90,
      opacity: num(sh.opacity, 0, 1) ?? 0.6,
      color: col(sh.color, '#000000'),
    };
  const gl = obj(r.glow);
  if (gl) s.glow = { on: gl.on === true, size: num(gl.size, 0, 3) ?? 0.4, strength: num(gl.strength, 0, 1) ?? 1, color: col(gl.color, '#ffffff') };
  const b = obj(r.box);
  if (b)
    s.box = {
      on: b.on === true,
      color: col(b.color, '#000000'),
      opacity: num(b.opacity, 0, 1) ?? 0.6,
      round: num(b.round, 0, 2) ?? 0.15,
      padX: num(b.padX, -0.5, 4) ?? 0.35,
      padY: num(b.padY, -0.5, 3) ?? 0.12,
      cover: pick(b.cover, ['line', 'block', 'strip'] as const) ?? 'line',
      ...(b.ink === true && { ink: true }),
      border: num(b.border, 0, 0.5) ?? 0,
      borderColor: col(b.borderColor, '#ffffff'),
    };
  s.deco = normalizeDecos(r.deco);
  s.backdrop = normalizeBackdrop(r.backdrop);
  s.picture = normalizePicture(r.picture);
  for (const k of Object.keys(s) as (keyof TextShade)[]) if (s[k] === undefined) delete s[k];
  return Object.keys(s).length ? s : undefined;
};

/** Whether the look draws its own stroke, shadow or glow (over how it was drawn before). */
export const ownsLetterLayers = (s: TextShade | undefined) => Boolean(s && (s.stroke || s.shadow || s.glow));

/* ---------- text ---------- */

export const applyCase = (text: string, c: TextCase | undefined) =>
  c === 'upper' ? text.toUpperCase() : c === 'lower' ? text.toLowerCase() : c === 'title' ? text.replace(/(^|\s)(\p{Ll})/gu, (_, a: string, b: string) => a + b.toUpperCase()) : text;

/**
 * The text's lines for its Line breaks: as typed, one line, up to two of even
 * width, or as many as fit `maxPx`. `measure` gives a text's width.
 */
export const wrapLines = (text: string, mode: TextLines | undefined, maxPx: number, measure: (s: string) => number): string[] => {
  if (!mode || mode === 'keep') return text.split('\n');
  const words = text.split(/\s+/).filter(Boolean);
  const joined = words.join(' ');
  if (mode === '1' || words.length < 2) return [joined];
  if (mode === '2') {
    if (measure(joined) <= maxPx) return [joined];
    let best = 1;
    let bestW = Infinity;
    for (let k = 1; k < words.length; k++) {
      const w = Math.max(measure(words.slice(0, k).join(' ')), measure(words.slice(k).join(' ')));
      if (w < bestW) {
        bestW = w;
        best = k;
      }
    }
    return [words.slice(0, best).join(' '), words.slice(best).join(' ')];
  }
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (line && measure(next) > maxPx) {
      lines.push(line);
      line = w;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
};

const spacingCtx = (ctx: CanvasRenderingContext2D) => ctx as CanvasRenderingContext2D & { letterSpacing?: string; wordSpacing?: string };

/** Indian scripts (Devanagari to Sinhala), Arabic, Thai: letters that join or carry vowel signs. */
const JOINED_SCRIPT = /[\u0900-\u0DFF\u0600-\u06FF\u0750-\u077F\u0E00-\u0E7F\uA8E0-\uA8FF]/;
/** True for text in a script whose letters join (a headline, matras, conjuncts): spacing its letters breaks them apart. */
export const joinedScript = (text: string | undefined | null) => Boolean(text && JOINED_SCRIPT.test(text));

const graphemeCount = (text: string) => {
  const Seg = (Intl as unknown as { Segmenter?: new (l?: string, o?: { granularity: string }) => { segment: (s: string) => Iterable<unknown> } }).Segmenter;
  return Seg ? [...new Seg(undefined, { granularity: 'grapheme' }).segment(text)].length : Array.from(text).length;
};

/**
 * The spacing a text is drawn with. Letter spacing in Hindi, Bangla, Tamil…
 * breaks the headline and pulls matras off their letters (user, 2026-12-19),
 * so for those scripts the room the letters would have had goes between the
 * words instead (as much per word as its letters would have spread), and
 * squeezing (negative spacing) is left out. Latin text is spaced as asked.
 */
export const spacingFor = (text: string | undefined | null, letterPx: number, wordPx = 0): { letterPx: number; wordPx: number } => {
  if (!letterPx || !joinedScript(text)) return { letterPx, wordPx };
  if (letterPx < 0) return { letterPx: 0, wordPx };
  const words = String(text).trim().split(/\s+/).filter(Boolean);
  const letters = graphemeCount(words.join(''));
  const perWord = words.length > 0 ? letters / words.length : 1;
  return { letterPx: 0, wordPx: wordPx + letterPx * perWord };
};

/** Room between letters and between words, in px, where the canvas can do it; with `text`, kept whole in joined scripts (spacingFor). */
export const setTextSpacing = (ctx: CanvasRenderingContext2D, letterPx: number, wordPx = 0, text?: string | null) => {
  ({ letterPx, wordPx } = text === undefined ? { letterPx, wordPx } : spacingFor(text, letterPx, wordPx));
  const c = spacingCtx(ctx);
  if ('letterSpacing' in c) c.letterSpacing = `${letterPx}px`;
  if ('wordSpacing' in c) c.wordSpacing = `${wordPx}px`;
};

/* ---------- painting ---------- */

export const rgbaOf = (hex: string, alpha: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${Math.max(0, Math.min(1, alpha))})`;
};

/** The run's box at x, y for the canvas's alignment and the given baseline. */
export const runBox = (ctx: CanvasRenderingContext2D, text: string, x: number, y: number, fontPx: number, baseline: 'middle' | 'alphabetic') => {
  const w = ctx.measureText(text).width;
  const left = ctx.textAlign === 'center' ? x - w / 2 : ctx.textAlign === 'right' || ctx.textAlign === 'end' ? x - w : x;
  const top = baseline === 'middle' ? y - fontPx * 0.5 : y - fontPx * 0.85;
  return { left, top, w, h: fontPx };
};

/** A fill running from `from` to `to` across the box, at a CSS angle. */
export const gradientFill = (ctx: CanvasRenderingContext2D, box: { left: number; top: number; w: number; h: number }, from: string, to: string, angle: number) => {
  const a = ((angle - 90) * Math.PI) / 180;
  const cx = box.left + box.w / 2;
  const cy = box.top + box.h / 2;
  const half = (Math.abs(box.w * Math.cos(a)) + Math.abs(box.h * Math.sin(a))) / 2;
  const g = ctx.createLinearGradient(cx - Math.cos(a) * half, cy - Math.sin(a) * half, cx + Math.cos(a) * half, cy + Math.sin(a) * half);
  g.addColorStop(0, from);
  g.addColorStop(1, to);
  return g;
};

const withFilter = (ctx: CanvasRenderingContext2D, blurPx: number) => {
  if (blurPx < 0.3) return;
  const was = ctx.filter && ctx.filter !== 'none' ? `${ctx.filter} ` : '';
  ctx.filter = `${was}blur(${blurPx.toFixed(2)}px)`;
};

/** The letters and their outside stroke, as one shape in one colour. */
const silhouette = (ctx: CanvasRenderingContext2D, text: string, x: number, y: number, fontPx: number, l: ShadeLayers, color: string) => {
  ctx.fillStyle = color;
  if (l.stroke.on && l.stroke.outside) {
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2 * fontPx * (l.stroke.width + (l.stroke.second ? l.stroke.width2 : 0));
    ctx.strokeText(text, x, y);
  }
  ctx.fillText(text, x, y);
};

/**
 * What goes under a run of letters: the glow, the shadow, then the second and
 * the outside stroke. Drawn before the letters' own fill.
 */
export const paintUnder = (ctx: CanvasRenderingContext2D, text: string, x: number, y: number, fontPx: number, l: ShadeLayers) => {
  if (l.glow.on && l.glow.strength > 0) {
    ctx.save();
    withFilter(ctx, l.glow.size * fontPx * 0.5);
    ctx.globalAlpha *= l.glow.strength;
    for (let k = 0; k < 2; k++) silhouette(ctx, text, x, y, fontPx, l, l.glow.color);
    ctx.restore();
  }
  if (l.shadow.on && l.shadow.opacity > 0) {
    ctx.save();
    withFilter(ctx, l.shadow.blur * fontPx * 0.5);
    ctx.globalAlpha *= l.shadow.opacity;
    const a = (l.shadow.angle * Math.PI) / 180;
    silhouette(ctx, text, x + Math.cos(a) * l.shadow.distance * fontPx, y + Math.sin(a) * l.shadow.distance * fontPx, fontPx, l, l.shadow.color);
    ctx.restore();
  }
  const st = l.stroke;
  if (st.on && st.opacity > 0) {
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    ctx.globalAlpha *= st.opacity;
    withFilter(ctx, st.soft * st.width * fontPx);
    if (st.second && st.width2 > 0) {
      ctx.strokeStyle = st.color2;
      ctx.lineWidth = 2 * fontPx * (st.width + st.width2);
      ctx.strokeText(text, x, y);
    }
    if (st.outside && st.width > 0) {
      ctx.strokeStyle = st.color;
      ctx.lineWidth = 2 * fontPx * st.width;
      ctx.strokeText(text, x, y);
    }
    ctx.restore();
  }
};

/** What goes over the letters: a stroke centred on their edge. */
export const paintOver = (ctx: CanvasRenderingContext2D, text: string, x: number, y: number, fontPx: number, l: ShadeLayers) => {
  const st = l.stroke;
  if (!st.on || st.outside || st.width <= 0 || st.opacity <= 0) return;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;
  ctx.globalAlpha *= st.opacity;
  withFilter(ctx, st.soft * st.width * fontPx);
  ctx.strokeStyle = st.color;
  ctx.lineWidth = 2 * fontPx * st.width;
  ctx.strokeText(text, x, y);
  ctx.restore();
};

/** A line under the run, from `left` for `w`, below its baseline. */
export const paintUnderline = (ctx: CanvasRenderingContext2D, left: number, w: number, baselineY: number, fontPx: number, fill: string | CanvasGradient) => {
  ctx.save();
  ctx.fillStyle = fill;
  ctx.fillRect(left, baselineY + fontPx * 0.1, w, Math.max(1, fontPx * 0.06));
  ctx.restore();
};

/** A box with its fill, corners and border. */
export const paintBox = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fontPx: number, b: ShadeBox) => {
  if (!b.on || w <= 0 || h <= 0) return;
  ctx.save();
  const r = Math.min(b.round * fontPx, h / 2, w / 2);
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function' && r > 0) ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
  if (b.opacity > 0) {
    ctx.fillStyle = rgbaOf(b.color, b.opacity);
    ctx.fill();
  }
  if (b.border > 0) {
    ctx.lineWidth = b.border * fontPx;
    ctx.strokeStyle = b.borderColor;
    ctx.stroke();
  }
  ctx.restore();
};
