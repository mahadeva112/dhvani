/*
 * Shapes drawn with a text or a caption (MotionCaption's Deco): an accent bar,
 * a line, a panel, corner frames, a dot, a meter, a light across the letters
 * and cinema bars; and a backdrop behind the text (a colour, a gradient or a
 * picture) and a picture beside it (a logo, a face). They sit round the text's
 * own block, so they follow its size, place and animation; each shape comes
 * in on its own timing and they leave in turn as the text ends. The preview
 * and the MP4 both draw with these, so what is seen is what is made.
 * Lengths are in letter heights (em).
 */

export type DecoKind = 'bar' | 'line' | 'panel' | 'frame' | 'dot' | 'meter' | 'sweep' | 'letterbox';
export type DecoIn = 'none' | 'fade' | 'grow' | 'wipe' | 'pop' | 'slide';
export type DecoSide = 'left' | 'right' | 'above' | 'below';

export interface ShadeDeco {
  kind: DecoKind;
  color: string;
  opacity?: number;
  side?: DecoSide;
  /** Thickness (bar, line, frame, meter) or diameter (dot), in em. */
  size?: number;
  /** Room between the text and the shape, in em; gapX for a panel's or frame's sides. */
  gap?: number;
  gapX?: number;
  /** A line's length (share of the text's width), a frame corner's length (em), a meter's fill (0–1), cinema bars' height (share of the picture). */
  amount?: number;
  /** A panel's corners, in em. */
  round?: number;
  /** Degrees a panel leans. */
  skew?: number;
  /** A line round a panel. */
  border?: string;
  borderWidth?: number;
  /** Moved from its place, in em (x right, y down). */
  dx?: number;
  dy?: number;
  in?: DecoIn;
  /** When it starts coming in, and how long that takes (ms from the text's start). */
  delay?: number;
  ms?: number;
}

export type BackdropMode = 'solid' | 'gradient' | 'image';

/** A backdrop behind the text: a plate round its block (never the whole picture). */
export interface ShadeBackdrop {
  on: boolean;
  mode: BackdropMode;
  color: string;
  color2: string;
  /** As CSS: 90 runs left to right. */
  angle: number;
  opacity: number;
  /** A picture, as a data URL. */
  src: string;
  fit: 'cover' | 'contain';
  /** Room round the text, in em. */
  padX: number;
  padY: number;
  round: number;
}

/** A picture beside the text (a logo, a face), as a data URL. */
export interface ShadePicture {
  on: boolean;
  src: string;
  /** Its height, in em. */
  size: number;
  place: 'left' | 'right' | 'above';
  /** Round (a face in a circle) or as it is. */
  round: boolean;
}

export const DECO_KINDS: { id: DecoKind; label: string; hint: string }[] = [
  { id: 'bar', label: 'Bar', hint: 'An upright bar beside the text' },
  { id: 'line', label: 'Line', hint: 'A line under or over the text' },
  { id: 'panel', label: 'Panel', hint: 'A plate behind the text' },
  { id: 'frame', label: 'Frame', hint: 'Corner marks round the text' },
  { id: 'dot', label: 'Dot', hint: 'A round dot beside the text' },
  { id: 'meter', label: 'Meter', hint: 'A bar under the text that fills' },
  { id: 'sweep', label: 'Sweep', hint: 'A light that runs across the letters once' },
  { id: 'letterbox', label: 'Letterbox', hint: 'Black bars at the top and bottom of the picture' },
];

/** How each shape comes in when it is first added. */
export const DECO_DEFAULT_IN: Record<DecoKind, DecoIn> = {
  bar: 'grow',
  line: 'grow',
  panel: 'wipe',
  frame: 'pop',
  dot: 'pop',
  meter: 'fade',
  sweep: 'none',
  letterbox: 'grow',
};

/** A new shape of a kind, as MotionCaption's templates start them. */
export const newDeco = (kind: DecoKind, color = '#818cf8'): ShadeDeco => {
  switch (kind) {
    case 'bar':
      return { kind, color, side: 'left', size: 0.14, gap: 0.35, in: 'grow', delay: 0, ms: 700 };
    case 'line':
      return { kind, color, side: 'below', size: 0.07, gap: 0.25, amount: 0.6, in: 'grow', delay: 350, ms: 800 };
    case 'panel':
      return { kind, color: '#141628', opacity: 0.9, gap: 0.3, round: 0.1, in: 'wipe', delay: 0, ms: 700 };
    case 'frame':
      return { kind, color, size: 0.07, gap: 0.45, amount: 0.7, in: 'pop', delay: 0, ms: 800 };
    case 'dot':
      return { kind, color, side: 'left', size: 0.5, gap: 0.4, in: 'pop', delay: 300, ms: 550 };
    case 'meter':
      return { kind, color, size: 0.22, gap: 0.35, amount: 0.72, in: 'fade', delay: 300, ms: 1200 };
    case 'sweep':
      return { kind, color: '#ffffff', opacity: 0.9, in: 'none', delay: 900, ms: 1100 };
    case 'letterbox':
      return { kind, color: '#000000', amount: 0.11, in: 'grow', delay: 0, ms: 700 };
  }
};

export const DEFAULT_BACKDROP: ShadeBackdrop = {
  on: true,
  mode: 'gradient',
  color: '#141628',
  color2: '#3a1f17',
  angle: 90,
  opacity: 0.92,
  src: '',
  fit: 'cover',
  padX: 0.6,
  padY: 0.35,
  round: 0.12,
};

export const DEFAULT_PICTURE: ShadePicture = { on: true, src: '', size: 1.8, place: 'left', round: false };

/* ---------- made safe on load ---------- */

const HEX = /^#[0-9a-f]{6}$/i;
const num = (v: unknown, lo: number, hi: number): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : undefined);
const col = (v: unknown, fallback: string) => (typeof v === 'string' && HEX.test(v) ? v.toLowerCase() : fallback);
const pick = <T extends string>(v: unknown, list: readonly T[]): T | undefined => (list.includes(v as T) ? (v as T) : undefined);
const image = (v: unknown) => (typeof v === 'string' && v.startsWith('data:image/') ? v : '');
const KINDS = ['bar', 'line', 'panel', 'frame', 'dot', 'meter', 'sweep', 'letterbox'] as const;

export const normalizeDecos = (raw: unknown): ShadeDeco[] | undefined => {
  if (!Array.isArray(raw)) return undefined;
  const out: ShadeDeco[] = [];
  for (const r of raw.slice(0, 8)) {
    if (!r || typeof r !== 'object') continue;
    const d = r as Record<string, unknown>;
    const kind = pick(d.kind, KINDS);
    if (!kind) continue;
    const x: ShadeDeco = { kind, color: col(d.color, '#ffffff') };
    const o = num(d.opacity, 0, 1);
    if (o !== undefined) x.opacity = o;
    const side = pick(d.side, ['left', 'right', 'above', 'below'] as const);
    if (side) x.side = side;
    for (const [k, lo, hi] of [
      ['size', 0, 5],
      ['gap', -3, 5],
      ['gapX', -3, 5],
      ['amount', 0, 5],
      ['round', 0, 3],
      ['skew', -45, 45],
      ['borderWidth', 0, 1],
      ['dx', -10, 10],
      ['dy', -10, 10],
      ['delay', 0, 20000],
      ['ms', 0, 10000],
    ] as const) {
      const v = num(d[k], lo, hi);
      if (v !== undefined) (x as unknown as Record<string, number>)[k] = v;
    }
    if (typeof d.border === 'string' && HEX.test(d.border)) x.border = d.border.toLowerCase();
    const how = pick(d.in, ['none', 'fade', 'grow', 'wipe', 'pop', 'slide'] as const);
    if (how) x.in = how;
    out.push(x);
  }
  return out.length ? out : undefined;
};

export const normalizeBackdrop = (raw: unknown): ShadeBackdrop | undefined => {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const d = DEFAULT_BACKDROP;
  return {
    on: r.on === true,
    mode: pick(r.mode, ['solid', 'gradient', 'image'] as const) ?? d.mode,
    color: col(r.color, d.color),
    color2: col(r.color2, d.color2),
    angle: num(r.angle, 0, 360) ?? d.angle,
    opacity: num(r.opacity, 0, 1) ?? d.opacity,
    src: image(r.src),
    fit: r.fit === 'contain' ? 'contain' : 'cover',
    padX: num(r.padX, -1, 5) ?? d.padX,
    padY: num(r.padY, -1, 5) ?? d.padY,
    round: num(r.round, 0, 3) ?? d.round,
  };
};

export const normalizePicture = (raw: unknown): ShadePicture | undefined => {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  return {
    on: r.on === true,
    src: image(r.src),
    size: num(r.size, 0.3, 8) ?? DEFAULT_PICTURE.size,
    place: pick(r.place, ['left', 'right', 'above'] as const) ?? 'left',
    round: r.round === true,
  };
};

/* ---------- timing ---------- */

const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
/** A long soft ease-out: quick to start, then a slow glide into place. */
const easeOut = (t: number) => 1 - (1 - t) ** 4;
const easeInOut = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
/** A gentle overshoot, just enough to feel alive. */
const backOut = (t: number) => 1 + 2.1 * (t - 1) ** 3 + 1.1 * (t - 1) ** 2;
/** How long a shape takes to leave, and how far apart shapes leave (the last one in leaves first). */
const LEAVE_MS = 450;
const LEAVE_STEP = 70;

/** How far in a shape is at ms: 0 before it starts, 1 once in (a pop overshoots a little). */
export const decoIn = (d: ShadeDeco, ms: number): number => {
  if ((d.in ?? 'fade') === 'none') return 1;
  const from = d.delay ?? 0;
  const dur = d.ms ?? 450;
  const t = dur > 0 ? clamp01((ms - from) / dur) : ms >= from ? 1 : 0;
  return d.in === 'pop' ? (t >= 1 ? 1 : backOut(t)) : easeOut(t);
};

/** How much of shape i (of n) is still there as the text ends: 1 until it starts to leave, 0 once gone. */
export const decoLeave = (i: number, n: number, ms: number, durMs: number): number => {
  if (!durMs) return 1;
  const end = durMs - 60 - Math.min(i, n - 1) * LEAVE_STEP;
  return 1 - easeInOut(clamp01((ms - (end - LEAVE_MS)) / LEAVE_MS));
};

/** The stretches (ms from the start) in which any shape moves, for drawing an MP4 a frame at a time there. */
export const decoSpans = (decos: ShadeDeco[] | undefined, durMs: number): [number, number][] => {
  if (!decos?.length) return [];
  const spans: [number, number][] = [];
  decos.forEach((d, i) => {
    if (d.kind === 'sweep') {
      spans.push([d.delay ?? 500, (d.delay ?? 500) + (d.ms ?? 900)]);
      return;
    }
    if (d.kind === 'letterbox') {
      if ((d.in ?? 'grow') !== 'none') spans.push([d.delay ?? 0, (d.delay ?? 0) + (d.ms ?? 450)]);
      spans.push([durMs - 600, durMs]);
      return;
    }
    if ((d.in ?? 'fade') !== 'none') spans.push([d.delay ?? 0, (d.delay ?? 0) + (d.ms ?? 450)]);
    const end = durMs - 60 - Math.min(i, decos.length - 1) * LEAVE_STEP;
    spans.push([end - LEAVE_MS, end]);
  });
  return spans.map(([a, b]) => [Math.max(0, a), Math.min(durMs, b)] as [number, number]).filter(([a, b]) => b > a);
};

/** A key for how the shapes look at ms: the same key, the same picture; 30 steps a second while they move. */
export const decoFrameKey = (decos: ShadeDeco[] | undefined, ms: number, durMs: number): string => {
  if (!decos?.length) return '';
  const spans = decoSpans(decos, durMs);
  let still = 0;
  for (const [a, b] of spans.sort((x, y) => x[0] - y[0])) {
    if (ms >= a && ms <= b) return `d${Math.round(ms / (1000 / 30))}`;
    if (ms > b) still++;
  }
  return `ds${still}`;
};

/* ---------- pictures ---------- */

const pictures = new Map<string, HTMLImageElement>();
/** Sent on the window when a picture has loaded (the same event clean plates send), so a paused preview draws it. */
const LOADED = 'dhvani:plate-loaded';
const pictureOf = (src: string): HTMLImageElement | null => {
  if (!src || typeof Image === 'undefined') return null;
  let img = pictures.get(src);
  if (!img) {
    img = new Image();
    img.onload = () => window.dispatchEvent(new Event(LOADED));
    img.src = src;
    pictures.set(src, img);
  }
  return img.complete && img.naturalWidth > 0 ? img : null;
};
/** Waits until these pictures are loaded (before an MP4 is drawn). */
export const loadPictures = (srcs: string[]) =>
  Promise.all(
    srcs.filter(Boolean).map((src) => {
      if (pictureOf(src)) return Promise.resolve();
      return pictures.get(src)?.decode().catch(() => undefined) ?? Promise.resolve();
    })
  ).then(() => undefined);
/** The pictures a look draws. */
export const shadePictures = (shade: { backdrop?: ShadeBackdrop; picture?: ShadePicture } | undefined): string[] => [
  ...(shade?.backdrop?.on && shade.backdrop.mode === 'image' && shade.backdrop.src ? [shade.backdrop.src] : []),
  ...(shade?.picture?.on && shade.picture.src ? [shade.picture.src] : []),
];

/* ---------- drawing ---------- */

const rgba = (hex: string, a: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
};

const roundRectPath = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) => {
  const rr = Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2));
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, rr);
  else ctx.rect(x, y, w, h);
};

/** A picture fitted into a box: filling it (cut) or whole inside it. */
const drawFitted = (ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number, fit: 'cover' | 'contain') => {
  const s = fit === 'cover' ? Math.max(w / img.naturalWidth, h / img.naturalHeight) : Math.min(w / img.naturalWidth, h / img.naturalHeight);
  const dw = img.naturalWidth * s;
  const dh = img.naturalHeight * s;
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
};

/** The text's own block, in px: where its letters are. */
export interface DecoBlock {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Draws a backdrop behind the block. */
export const paintBackdrop = (ctx: CanvasRenderingContext2D, b: ShadeBackdrop | undefined, block: DecoBlock, em: number) => {
  if (!b?.on || b.opacity <= 0) return;
  const x = block.x - b.padX * em;
  const y = block.y - b.padY * em;
  const w = block.w + b.padX * em * 2;
  const h = block.h + b.padY * em * 2;
  ctx.save();
  ctx.globalAlpha *= b.opacity;
  roundRectPath(ctx, x, y, w, h, b.round * em);
  if (b.mode === 'image') {
    const img = pictureOf(b.src);
    ctx.clip();
    if (img) drawFitted(ctx, img, x, y, w, h, b.fit);
    else {
      ctx.fillStyle = b.color;
      ctx.fillRect(x, y, w, h);
    }
  } else if (b.mode === 'gradient') {
    const a = ((b.angle - 90) * Math.PI) / 180;
    const cx = x + w / 2;
    const cy = y + h / 2;
    const half = (Math.abs(Math.cos(a)) * w + Math.abs(Math.sin(a)) * h) / 2;
    const g = ctx.createLinearGradient(cx - Math.cos(a) * half, cy - Math.sin(a) * half, cx + Math.cos(a) * half, cy + Math.sin(a) * half);
    g.addColorStop(0, b.color);
    g.addColorStop(1, b.color2);
    ctx.fillStyle = g;
    ctx.fill();
  } else {
    ctx.fillStyle = b.color;
    ctx.fill();
  }
  ctx.restore();
};

/** Draws a picture beside the block. */
export const paintPicture = (ctx: CanvasRenderingContext2D, p: ShadePicture | undefined, block: DecoBlock, em: number) => {
  if (!p?.on || !p.src) return;
  const img = pictureOf(p.src);
  if (!img) return;
  const h = p.size * em;
  const w = p.round ? h : (img.naturalWidth / Math.max(1, img.naturalHeight)) * h;
  const gap = em * 0.35;
  const x = p.place === 'left' ? block.x - gap - w : p.place === 'right' ? block.x + block.w + gap : block.x + block.w / 2 - w / 2;
  const y = p.place === 'above' ? block.y - gap - h : block.y + block.h / 2 - h / 2;
  ctx.save();
  if (p.round) {
    ctx.beginPath();
    ctx.arc(x + w / 2, y + h / 2, h / 2, 0, Math.PI * 2);
    ctx.clip();
    drawFitted(ctx, img, x, y, w, h, 'cover');
  } else ctx.drawImage(img, x, y, w, h);
  ctx.restore();
};

/** Cinema bars over the whole picture: they close in, and open again over the text's last 600 ms. */
export const paintLetterbox = (ctx: CanvasRenderingContext2D, decos: ShadeDeco[] | undefined, ms: number, durMs: number, width: number, height: number) => {
  const d = decos?.find((x) => x.kind === 'letterbox');
  if (!d) return;
  const out = easeInOut(clamp01((durMs - ms) / 600));
  const h = (d.amount ?? 0.1) * height * Math.min(decoIn({ ...d, in: d.in === 'none' ? 'none' : 'grow' }, ms), out);
  if (h <= 0.5) return;
  ctx.save();
  ctx.fillStyle = rgba(d.color, d.opacity ?? 1);
  ctx.fillRect(0, 0, width, h);
  ctx.fillRect(0, height - h, width, h);
  ctx.restore();
};

/** Shapes that sit round the block, under the letters (align: where a line starts). */
export const paintDecoBack = (
  ctx: CanvasRenderingContext2D,
  decos: ShadeDeco[] | undefined,
  block: DecoBlock,
  em: number,
  ms: number,
  durMs: number,
  align: 'left' | 'center' | 'right' = 'center'
) => {
  if (!decos?.length) return;
  decos.forEach((d, i) => {
    if (d.kind === 'sweep' || d.kind === 'letterbox') return;
    const p = Math.min(decoIn(d, ms), decoLeave(i, decos.length, ms, durMs));
    if (p <= 0.001) return;
    const how = d.in ?? DECO_DEFAULT_IN[d.kind];
    const g = (d.gap ?? 0.35) * em;
    const s = (d.size ?? 0.12) * em;
    const right = d.side === 'right';
    const fill = rgba(d.color, d.opacity ?? 1);
    // The shape's own rectangle, and the point it grows or pops from.
    let r = { x: 0, y: 0, w: 0, h: 0 };
    let origin = { x: 0, y: 0 };
    let axis: 'x' | 'y' = 'x';
    switch (d.kind) {
      case 'bar':
        r = { x: right ? block.x + block.w + g : block.x - g - s, y: block.y, w: s, h: block.h };
        origin = { x: r.x + s / 2, y: r.y + r.h };
        axis = 'y';
        break;
      case 'line': {
        const len = (d.amount ?? 1) * block.w;
        const x = align === 'left' ? block.x : align === 'right' ? block.x + block.w - len : block.x + (block.w - len) / 2;
        r = { x, y: d.side === 'above' ? block.y - g - s : block.y + block.h + g, w: len, h: s };
        origin = { x: align === 'left' ? r.x : align === 'right' ? r.x + r.w : r.x + r.w / 2, y: r.y + s / 2 };
        break;
      }
      case 'panel':
      case 'frame': {
        const gx = (d.gapX ?? (d.gap ?? 0.35) * 1.5) * em;
        r = { x: block.x - gx, y: block.y - g, w: block.w + gx * 2, h: block.h + g * 2 };
        origin = d.kind === 'frame' ? { x: r.x + r.w / 2, y: r.y + r.h / 2 } : { x: right ? r.x + r.w : r.x, y: r.y + r.h / 2 };
        break;
      }
      case 'dot': {
        const dia = (d.size ?? 0.5) * em;
        r = { x: right ? block.x + block.w + g : block.x - g - dia, y: block.y + block.h / 2 - dia / 2, w: dia, h: dia };
        origin = { x: r.x + dia / 2, y: r.y + dia / 2 };
        break;
      }
      case 'meter':
        r = { x: block.x, y: block.y + block.h + g, w: block.w, h: s };
        origin = { x: r.x, y: r.y };
        break;
    }
    if (d.dx || d.dy) {
      r = { ...r, x: r.x + (d.dx ?? 0) * em, y: r.y + (d.dy ?? 0) * em };
      origin = { x: origin.x + (d.dx ?? 0) * em, y: origin.y + (d.dy ?? 0) * em };
    }
    ctx.save();
    // The way in.
    if (d.kind !== 'meter') {
      if (how === 'fade') ctx.globalAlpha *= clamp01(p);
      else if (how === 'grow' || how === 'pop') {
        ctx.globalAlpha *= clamp01(p * (how === 'pop' ? 2 : 2.5));
        ctx.translate(origin.x, origin.y);
        if (how === 'pop') ctx.scale(Math.max(0.0001, p), Math.max(0.0001, p));
        else if (axis === 'y') ctx.scale(1, Math.max(0.0001, p));
        else ctx.scale(Math.max(0.0001, p), 1);
        ctx.translate(-origin.x, -origin.y);
      } else if (how === 'slide') {
        ctx.globalAlpha *= clamp01(p * 1.5);
        ctx.translate((p - 1) * 1.4 * em, 0);
      } else if (how === 'wipe') {
        // A soft edge that runs across, so the wipe has no hard line.
        const a = clamp01(p);
        ctx.beginPath();
        if (right) ctx.rect(r.x + r.w * (1 - a) - 2, r.y - em, r.w * a + 4, r.h + em * 2);
        else ctx.rect(r.x - 2, r.y - em, r.w * a + 4, r.h + em * 2);
        ctx.clip();
      }
    }
    switch (d.kind) {
      case 'bar':
      case 'line':
        ctx.fillStyle = fill;
        roundRectPath(ctx, r.x, r.y, r.w, r.h, Math.min(r.w, r.h) / 2);
        ctx.fill();
        break;
      case 'panel': {
        if (d.skew) {
          const cx = r.x + r.w / 2;
          const cy = r.y + r.h / 2;
          ctx.translate(cx, cy);
          ctx.transform(1, 0, Math.tan((-d.skew * Math.PI) / 180), 1, 0, 0);
          ctx.translate(-cx, -cy);
        }
        ctx.fillStyle = fill;
        roundRectPath(ctx, r.x, r.y, r.w, r.h, (d.round ?? 0) * em);
        ctx.fill();
        if (d.border) {
          const bw = (d.borderWidth ?? 0.06) * em;
          ctx.strokeStyle = rgba(d.border, 0.9);
          ctx.lineWidth = bw;
          roundRectPath(ctx, r.x + bw / 2, r.y + bw / 2, r.w - bw, r.h - bw, Math.max(0, (d.round ?? 0) * em - bw / 2));
          ctx.stroke();
        }
        break;
      }
      case 'frame': {
        const L = (d.amount ?? 0.6) * em;
        const t = s;
        ctx.fillStyle = fill;
        const corners: [number, number, number, number][] = [
          [r.x, r.y, 1, 1],
          [r.x + r.w, r.y, -1, 1],
          [r.x, r.y + r.h, 1, -1],
          [r.x + r.w, r.y + r.h, -1, -1],
        ];
        for (const [x, y, sx, sy] of corners) {
          ctx.fillRect(sx > 0 ? x : x - L, sy > 0 ? y : y - t, L, t);
          ctx.fillRect(sx > 0 ? x : x - t, sy > 0 ? y : y - L, t, L);
        }
        break;
      }
      case 'dot':
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.arc(r.x + r.w / 2, r.y + r.h / 2, r.w / 2, 0, Math.PI * 2);
        ctx.fill();
        break;
      case 'meter': {
        // The track shows first, then fills over the same time.
        const q = clamp01(p);
        ctx.globalAlpha *= clamp01(q * 3);
        ctx.fillStyle = rgba(d.color, 0.25 * (d.opacity ?? 1));
        roundRectPath(ctx, r.x, r.y, r.w, r.h, r.h / 2);
        ctx.fill();
        ctx.fillStyle = fill;
        roundRectPath(ctx, r.x, r.y, r.w * (d.amount ?? 0.7) * q, r.h, r.h / 2);
        ctx.fill();
        break;
      }
    }
    ctx.restore();
  });
};

/** The light running across the letters, drawn over them (only where something is already drawn in the block). */
export const paintSweep = (ctx: CanvasRenderingContext2D, decos: ShadeDeco[] | undefined, block: DecoBlock, em: number, ms: number) => {
  const d = decos?.find((x) => x.kind === 'sweep');
  if (!d) return;
  const from = d.delay ?? 500;
  const dur = d.ms ?? 900;
  const t = (ms - from) / dur;
  if (t <= 0 || t >= 1) return;
  const pad = em * 0.3;
  const x0 = block.x - pad;
  const w = block.w + pad * 2;
  const mid = x0 + w * (-0.25 + 1.5 * easeInOut(t));
  const band = w * 0.18;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, block.y - pad, w, block.h + pad * 2);
  ctx.clip();
  ctx.globalCompositeOperation = 'source-atop';
  const g = ctx.createLinearGradient(mid - band, 0, mid + band, 0);
  g.addColorStop(0, rgba(d.color, 0));
  g.addColorStop(0.5, rgba(d.color, d.opacity ?? 0.85));
  g.addColorStop(1, rgba(d.color, 0));
  ctx.fillStyle = g;
  ctx.fillRect(mid - band, block.y - pad, band * 2, block.h + pad * 2);
  ctx.restore();
};
