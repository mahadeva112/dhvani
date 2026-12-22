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

export type DecoKind = 'bar' | 'line' | 'panel' | 'frame' | 'dot' | 'meter' | 'sweep' | 'letterbox' | 'path' | 'particles';
/** What a particle field is made of. */
export type ParticleFx = 'sparkle' | 'snow' | 'confetti' | 'embers' | 'dust' | 'bubbles' | 'hearts' | 'petals';
export const PARTICLE_FX: { id: ParticleFx; label: string }[] = [
  { id: 'sparkle', label: 'Sparkles' },
  { id: 'snow', label: 'Snow' },
  { id: 'confetti', label: 'Confetti' },
  { id: 'embers', label: 'Embers' },
  { id: 'dust', label: 'Dust in light' },
  { id: 'bubbles', label: 'Bubbles' },
  { id: 'hearts', label: 'Hearts' },
  { id: 'petals', label: 'Petals' },
];
/** draw: a drawn shape's line is drawn on along its length, as a pen would (then its fill shows). */
export type DecoIn = 'none' | 'fade' | 'grow' | 'wipe' | 'pop' | 'slide' | 'draw';
/** over: on top of the text's block, its middle on the block's middle. */
export type DecoSide = 'left' | 'right' | 'above' | 'below' | 'over';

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
  /**
   * A drawn shape (kind path): an SVG path (`d`), the box its numbers are in
   * (vw × vh), drawn `size` em tall; its line `line` em wide (0: none) and
   * filled when `fill`. A ready one by `shape` id (SHAPES), or the user's own.
   */
  path?: string;
  vw?: number;
  vh?: number;
  line?: number;
  fill?: boolean;
  shape?: string;
  /** Particles (kind particles): what they are; `amount` how many (0.2-5, 1 about sixty), `size` how big (1 as made), over the whole picture. */
  fx?: ParticleFx;
  /** When it starts coming in, and how long that takes (ms from the text's start). */
  delay?: number;
  ms?: number;
  /** Kept but not drawn (the eye in the Inspector). */
  hidden?: boolean;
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
  /**
   * Gradient: how much of each end shows (0 clear, 1 as it is), so a shade
   * can fade out to nothing (a dark band under captions that melts into the
   * picture). Unset is 1.
   */
  opacity1?: number;
  opacity2?: number;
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
  { id: 'path', label: 'Drawn shape', hint: 'A shape of your own (an SVG path) or a ready one, drawn on like a pen' },
  { id: 'particles', label: 'Particles', hint: 'Sparkles, snow, confetti, embers, dust, bubbles, hearts or petals over the whole picture while the text shows' },
];

/**
 * Ready drawn shapes: SVG paths in a 100-high box. Swoosh and underline go
 * under a word; the speed line runs off a title (as a film logo's barrel
 * line does); circle and arrow point at things; star, heart and burst are
 * accents.
 */
export const SHAPES: { id: string; label: string; vw: number; vh: number; d: string; fill?: boolean }[] = [
  { id: 'speed', label: 'Speed line', vw: 600, vh: 100, d: 'M0 50 L600 50 M120 20 L600 20 M240 80 L600 80' },
  { id: 'swoosh', label: 'Swoosh', vw: 400, vh: 100, d: 'M10 70 C120 20 260 20 390 40' },
  { id: 'underline', label: 'Scribble underline', vw: 400, vh: 100, d: 'M10 60 C100 40 200 75 390 45 M40 80 C150 65 260 85 370 70' },
  { id: 'circle', label: 'Hand circle', vw: 200, vh: 100, d: 'M100 8 C170 6 196 40 190 58 C182 86 130 96 90 94 C40 92 6 74 8 48 C10 22 50 8 112 12' },
  { id: 'arrow', label: 'Arrow', vw: 200, vh: 100, d: 'M10 70 C60 30 120 30 180 50 M150 25 L182 50 L150 78' },
  { id: 'bracket', label: 'Corner brackets', vw: 200, vh: 100, d: 'M30 10 L10 10 L10 30 M170 10 L190 10 L190 30 M10 70 L10 90 L30 90 M190 70 L190 90 L170 90' },
  { id: 'star', label: 'Star', vw: 100, vh: 100, d: 'M50 5 L61 38 L96 38 L68 58 L79 92 L50 71 L21 92 L32 58 L4 38 L39 38 Z', fill: true },
  { id: 'heart', label: 'Heart', vw: 100, vh: 100, d: 'M50 88 C20 66 4 48 4 30 C4 14 16 4 30 4 C40 4 47 10 50 18 C53 10 60 4 70 4 C84 4 96 14 96 30 C96 48 80 66 50 88 Z', fill: true },
  { id: 'burst', label: 'Burst', vw: 100, vh: 100, d: 'M50 2 L58 30 L84 12 L70 40 L98 50 L70 60 L84 88 L58 70 L50 98 L42 70 L16 88 L30 60 L2 50 L30 40 L16 12 L42 30 Z', fill: true },
  { id: 'sparkle', label: 'Sparkle', vw: 100, vh: 100, d: 'M50 0 C54 34 66 46 100 50 C66 54 54 66 50 100 C46 66 34 54 0 50 C34 46 46 34 50 0 Z', fill: true },
];

/** A drawn shape from SHAPES (or a path of the user's own when `id` is not one). */
export const shapeDeco = (id: string, color = '#ffffff'): ShadeDeco => {
  const s = SHAPES.find((x) => x.id === id) ?? SHAPES[0];
  return { kind: 'path', color, shape: s.id, path: s.d, vw: s.vw, vh: s.vh, fill: Boolean(s.fill), line: s.fill ? 0 : 0.08, size: s.fill ? 1.2 : 0.8, side: s.id === 'speed' ? 'right' : s.fill ? 'left' : 'below', gap: 0.2, in: 'draw', delay: 150, ms: 600 };
};

/**
 * The first path of an SVG file, as a drawn shape: its `d` (all paths joined),
 * the viewBox's width and height. Null when it has no path. (Rects, circles
 * and polygons are not read: convert them to paths first.)
 */
export const shapeFromSvg = (svg: string): Pick<ShadeDeco, 'path' | 'vw' | 'vh'> | null => {
  const ds = [...svg.matchAll(/<path\b[^>]*\sd\s*=\s*"([^"]+)"/gi)].map((m) => m[1].trim()).filter(Boolean);
  if (ds.length === 0) return null;
  const box = /viewBox\s*=\s*"([^"]+)"/i.exec(svg)?.[1].trim().split(/[\s,]+/).map(Number);
  const w = Number(/\bwidth\s*=\s*"([\d.]+)/i.exec(svg)?.[1]);
  const h = Number(/\bheight\s*=\s*"([\d.]+)/i.exec(svg)?.[1]);
  const vw = box && box.length === 4 && box[2] > 0 ? box[2] : w > 0 ? w : 100;
  const vh = box && box.length === 4 && box[3] > 0 ? box[3] : h > 0 ? h : 100;
  const path = ds.join(' ');
  return path.length <= 20000 ? { path, vw, vh } : null;
};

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
  path: 'draw',
  particles: 'fade',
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
    case 'path':
      return shapeDeco('speed', color);
    case 'particles':
      return { kind, color: '#ffe8a3', fx: 'sparkle', amount: 1, size: 1, in: 'fade', delay: 0, ms: 600 };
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
const KINDS = ['bar', 'line', 'panel', 'frame', 'dot', 'meter', 'sweep', 'letterbox', 'path', 'particles'] as const;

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
    const side = pick(d.side, ['left', 'right', 'above', 'below', 'over'] as const);
    if (side) x.side = side;
    for (const [k, lo, hi] of [
      ['size', 0, 20],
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
    const how = pick(d.in, ['none', 'fade', 'grow', 'wipe', 'pop', 'slide', 'draw'] as const);
    if (how) x.in = how;
    if (kind === 'particles') x.fx = pick(d.fx, PARTICLE_FX.map((f) => f.id)) ?? 'sparkle';
    if (d.hidden === true) x.hidden = true;
    if (kind === 'path') {
      // Path data only: commands and numbers (no script can ride in on it). A ready shape's id alone brings its path.
      const ready = typeof d.path !== 'string' ? SHAPES.find((sh) => sh.id === d.shape) : undefined;
      const path = ready ? ready.d : d.path;
      if (typeof path !== 'string' || !/^[MmLlHhVvCcSsQqTtAaZz0-9eE.,+\-\s]{1,20000}$/.test(path)) continue;
      x.path = path.trim();
      x.vw = ready ? ready.vw : num(d.vw, 1, 100000) ?? 100;
      x.vh = ready ? ready.vh : num(d.vh, 1, 100000) ?? 100;
      if (ready && d.fill === undefined && ready.fill) x.fill = true;
      const line = num(d.line, 0, 1);
      if (line !== undefined) x.line = line;
      if (d.fill === true) x.fill = true;
      if (typeof d.shape === 'string' && d.shape.length <= 80) x.shape = d.shape;
    }
    out.push(x);
  }
  return out.length ? out : undefined;
};

/** #rrggbbaa as its colour and its alpha (0-1); a plain colour has no alpha. */
const HEX_ALPHA = /^#([0-9a-f]{6})([0-9a-f]{2})$/i;
const splitAlpha = (v: unknown): { color?: string; alpha?: number } => {
  if (typeof v !== 'string') return {};
  if (v.trim().toLowerCase() === 'transparent') return { alpha: 0 };
  const m = HEX_ALPHA.exec(v.trim());
  return m ? { color: `#${m[1].toLowerCase()}`, alpha: parseInt(m[2], 16) / 255 } : {};
};

export const normalizeBackdrop = (raw: unknown): ShadeBackdrop | undefined => {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const d = DEFAULT_BACKDROP;
  // A colour with alpha (#rrggbbaa, or "transparent") becomes the colour and that end's opacity.
  const a1 = splitAlpha(r.color);
  const a2 = splitAlpha(r.color2);
  const color = a1.color ?? col(r.color, d.color);
  const color2 = a2.color ?? (a2.alpha === 0 && !HEX.test(String(r.color2)) ? color : col(r.color2, d.color2));
  const opacity1 = num(r.opacity1, 0, 1) ?? a1.alpha;
  const opacity2 = num(r.opacity2, 0, 1) ?? a2.alpha;
  return {
    on: r.on === true,
    mode: pick(r.mode, ['solid', 'gradient', 'image'] as const) ?? d.mode,
    color,
    color2,
    ...(opacity1 !== undefined && opacity1 < 1 && { opacity1 }),
    ...(opacity2 !== undefined && opacity2 < 1 && { opacity2 }),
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
    // Particles move the whole time.
    if (d.kind === 'particles') {
      spans.push([0, durMs]);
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
    if (ms >= a && ms <= b) return `d${Math.floor(ms / (1000 / 30) + 1e-3)}`;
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

/** A #rrggbb colour at `alpha` (0-1), as canvas takes it. */
export const withAlpha = (hex: string, alpha: number) => {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m || alpha >= 1) return hex;
  return `rgba(${parseInt(m[1], 16)},${parseInt(m[2], 16)},${parseInt(m[3], 16)},${Math.max(0, alpha).toFixed(3)})`;
};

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
    g.addColorStop(0, withAlpha(b.color, b.opacity1 ?? 1));
    g.addColorStop(1, withAlpha(b.color2, b.opacity2 ?? 1));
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
  const d = decos?.find((x) => x.kind === 'letterbox' && !x.hidden);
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

/** A number from 0 to 1 for particle `i`'s trait `k`: the same every frame, so the field moves smoothly and the MP4 matches the preview. */
const hash = (i: number, k: number) => {
  const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

/**
 * A particle field over the whole picture at `ms` (from the text's start):
 * each particle drifts on its own path, wraps round the picture, twinkles or
 * turns as its kind does; it fades in as the shape comes in and out as the
 * text ends.
 */
export const paintParticles = (ctx: CanvasRenderingContext2D, decos: ShadeDeco[] | undefined, ms: number, durMs: number, width: number, height: number) => {
  for (const d of decos ?? []) {
    if (d.kind !== 'particles' || d.hidden) continue;
    const fade = Math.min(decoIn(d, ms), easeInOut(clamp01((durMs - ms) / 500)));
    if (fade <= 0.001) continue;
    const fx = d.fx ?? 'sparkle';
    const n = Math.round(60 * Math.min(5, Math.max(0.2, d.amount ?? 1)));
    const unit = Math.min(width, height) * 0.02 * Math.min(5, Math.max(0.2, d.size ?? 1));
    const t = ms / 1000;
    ctx.save();
    for (let i = 0; i < n; i++) {
      const r = (k: number) => hash(i, k);
      const big = 0.5 + r(1);
      // Speeds in picture heights a second: snow and petals fall, embers and bubbles rise, the rest drift.
      const vy = fx === 'snow' ? 0.06 + 0.05 * r(2) : fx === 'petals' || fx === 'confetti' ? 0.1 + 0.08 * r(2) : fx === 'embers' ? -(0.08 + 0.1 * r(2)) : fx === 'bubbles' || fx === 'hearts' ? -(0.05 + 0.06 * r(2)) : (r(2) - 0.5) * 0.03;
      const sway = (fx === 'dust' || fx === 'sparkle' ? 0.01 : 0.03) * Math.sin(t * (0.6 + r(3)) * 2 + r(4) * 6.28);
      const x = (((r(5) + sway + (fx === 'dust' ? 0.01 * t * (r(6) - 0.5) : 0)) % 1) + 1) % 1;
      const y = (((r(7) + vy * t) % 1) + 1) % 1;
      const px = x * width;
      const py = y * height;
      const twinkle = fx === 'sparkle' ? 0.5 + 0.5 * Math.sin(t * (3 + 4 * r(8)) + r(9) * 6.28) : fx === 'dust' ? 0.35 + 0.35 * Math.sin(t * (1 + r(8)) + r(9) * 6.28) : 1;
      const a = fade * (d.opacity ?? 1) * twinkle * (fx === 'embers' ? 0.6 + 0.4 * (1 - y) : 1);
      if (a <= 0.01) continue;
      ctx.globalAlpha = Math.min(1, a);
      const size = unit * big;
      const hue = fx === 'confetti' ? ['#f43f5e', '#facc15', '#22c55e', '#3b82f6', '#a855f7', '#f97316'][Math.floor(r(10) * 6)] : d.color;
      ctx.fillStyle = hue;
      ctx.strokeStyle = hue;
      ctx.save();
      ctx.translate(px, py);
      switch (fx) {
        case 'sparkle': {
          // A four-pointed star with a soft glow.
          ctx.shadowColor = hue;
          ctx.shadowBlur = size * 1.5;
          ctx.beginPath();
          for (let k = 0; k < 8; k++) {
            const rr = k % 2 === 0 ? size : size * 0.22;
            const ang = (k * Math.PI) / 4;
            ctx.lineTo(Math.cos(ang) * rr, Math.sin(ang) * rr);
          }
          ctx.closePath();
          ctx.fill();
          break;
        }
        case 'snow':
        case 'dust':
        case 'embers':
          ctx.shadowColor = hue;
          ctx.shadowBlur = fx === 'embers' ? size * 2 : size;
          ctx.beginPath();
          ctx.arc(0, 0, size * (fx === 'dust' ? 0.25 : fx === 'embers' ? 0.3 : 0.45), 0, Math.PI * 2);
          ctx.fill();
          break;
        case 'bubbles':
          ctx.lineWidth = Math.max(1, size * 0.12);
          ctx.beginPath();
          ctx.arc(0, 0, size * 0.8, 0, Math.PI * 2);
          ctx.stroke();
          break;
        case 'confetti':
        case 'petals': {
          ctx.rotate(t * (1 + 3 * r(11)) + r(12) * 6.28);
          // A tumbling piece: its width turns as it flips.
          ctx.scale(Math.cos(t * (2 + 3 * r(13))) || 0.05, 1);
          if (fx === 'confetti') ctx.fillRect(-size * 0.5, -size * 0.25, size, size * 0.5);
          else {
            ctx.beginPath();
            ctx.ellipse(0, 0, size * 0.7, size * 0.35, 0, 0, Math.PI * 2);
            ctx.fill();
          }
          break;
        }
        case 'hearts': {
          const s = size * 0.9;
          ctx.beginPath();
          ctx.moveTo(0, s * 0.35);
          ctx.bezierCurveTo(-s, -s * 0.3, -s * 0.4, -s, 0, -s * 0.45);
          ctx.bezierCurveTo(s * 0.4, -s, s, -s * 0.3, 0, s * 0.35);
          ctx.fill();
          break;
        }
      }
      ctx.restore();
    }
    ctx.restore();
  }
};

/** Shapes that sit round the block, under the letters (align: where a line starts). */
/** Where a shape sits round the text's block (px), the point it grows or pops from, and which way a bar grows. */
export const decoRect = (d: ShadeDeco, block: DecoBlock, em: number, align: 'left' | 'center' | 'right' = 'center') => {
  const g = (d.gap ?? 0.35) * em;
  const s = (d.size ?? 0.12) * em;
  const right = d.side === 'right';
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
    case 'path': {
      const h = (d.size ?? 0.8) * em;
      const w = (h * (d.vw ?? 100)) / (d.vh ?? 100);
      const cx = block.x + block.w / 2 - w / 2;
      const cy = block.y + block.h / 2 - h / 2;
      const side = d.side ?? 'right';
      r =
        side === 'right' ? { x: block.x + block.w + g, y: cy, w, h }
        : side === 'left' ? { x: block.x - g - w, y: cy, w, h }
        : side === 'above' ? { x: cx, y: block.y - g - h, w, h }
        : side === 'below' ? { x: cx, y: block.y + block.h + g, w, h }
        : { x: cx, y: cy, w, h };
      origin = { x: side === 'right' ? r.x : side === 'left' ? r.x + w : r.x + w / 2, y: r.y + h / 2 };
      break;
    }
  }
  if (d.dx || d.dy) {
    r = { ...r, x: r.x + (d.dx ?? 0) * em, y: r.y + (d.dy ?? 0) * em };
    origin = { x: origin.x + (d.dx ?? 0) * em, y: origin.y + (d.dy ?? 0) * em };
  }
  return { r, origin, axis };
};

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
    if (d.hidden || d.kind === 'sweep' || d.kind === 'letterbox' || d.kind === 'particles') return;
    const p = Math.min(decoIn(d, ms), decoLeave(i, decos.length, ms, durMs));
    if (p <= 0.001) return;
    const how = d.in ?? DECO_DEFAULT_IN[d.kind];
    const right = d.side === 'right';
    const fill = rgba(d.color, d.opacity ?? 1);
    const { r, origin, axis } = decoRect(d, block, em, align);
    const s = (d.size ?? 0.12) * em;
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
      case 'path':
        paintPath(ctx, d, r, em, how === 'draw' ? clamp01(p) : 1);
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

/** A path's length in its own units (the browser measures it), kept; null where nothing can measure (tests). */
const pathLengths = new Map<string, number | null>();
export const pathLength = (d: string): number | null => {
  if (pathLengths.has(d)) return pathLengths.get(d)!;
  let length: number | null = null;
  try {
    if (typeof document !== 'undefined') {
      const el = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      el.setAttribute('d', d);
      length = el.getTotalLength() || null;
    }
  } catch {
    length = null;
  }
  pathLengths.set(d, length);
  return length;
};

/**
 * A drawn shape in its box `r`: its line drawn on along its length up to
 * `drawn` (0–1), its fill fading in over the last third.
 */
const paintPath = (ctx: CanvasRenderingContext2D, d: ShadeDeco, r: { x: number; y: number; w: number; h: number }, em: number, drawn: number) => {
  if (!d.path || typeof Path2D === 'undefined') return;
  const k = r.w / (d.vw ?? 100);
  const shape = new Path2D(d.path);
  const fill = rgba(d.color, d.opacity ?? 1);
  ctx.translate(r.x, r.y);
  ctx.scale(k, k);
  // A filled shape with no line of its own gets a thin one while it is drawn on.
  const lineEm = d.line ?? (d.fill ? 0 : 0.08);
  const width = (Math.max(lineEm, drawn < 1 && d.fill ? 0.04 : 0) * em) / k;
  if (d.fill) {
    const a = drawn >= 1 ? 1 : clamp01((drawn - 0.6) / 0.4);
    if (a > 0) {
      ctx.save();
      ctx.globalAlpha *= a;
      ctx.fillStyle = fill;
      ctx.fill(shape);
      ctx.restore();
    }
  }
  if (width > 0 && (lineEm > 0 || drawn < 1)) {
    ctx.strokeStyle = fill;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (drawn >= 1) {
      ctx.stroke(shape);
      return;
    }
    // Drawn on stroke by stroke, in order, each over its share of the whole length (a pen lifts between them).
    const strokes = subPaths(d.path);
    const lengths = strokes.map((sp) => pathLength(sp));
    if (lengths.some((l) => !l)) {
      ctx.globalAlpha *= drawn;
      ctx.stroke(shape);
      return;
    }
    const total = (lengths as number[]).reduce((a, b) => a + b, 0);
    let left = total * drawn;
    strokes.forEach((sp, n) => {
      const len = lengths[n] as number;
      const show = Math.max(0, Math.min(len, left));
      left -= len;
      if (show <= 0) return;
      ctx.setLineDash([len, len]);
      ctx.lineDashOffset = len - show;
      ctx.stroke(new Path2D(sp));
    });
    ctx.setLineDash([]);
  }
};

/** A path's strokes (each from a move-to). A relative move-to after the first keeps the path whole: it needs the stroke before it. */
export const subPaths = (d: string): string[] => {
  const parts = d.trim().split(/(?=M)/).map((x) => x.trim()).filter(Boolean);
  return parts.length > 1 && !/m/.test(d.slice(1)) ? parts : [d];
};

/** The light running across the letters, drawn over them (only where something is already drawn in the block). */
export const paintSweep = (ctx: CanvasRenderingContext2D, decos: ShadeDeco[] | undefined, block: DecoBlock, em: number, ms: number) => {
  const d = decos?.find((x) => x.kind === 'sweep' && !x.hidden);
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


/** One part of a text that can be picked on its own on the Viewer: a shape (by its place in the list), its box, backdrop or picture. */
export type TextPartKey = 'box' | 'backdrop' | 'picture' | `deco:${number}`;

/** A part's place on the picture (px, before the text is turned), what it is called, and the unit its shapes are drawn in. */
export interface TextPartRect {
  key: TextPartKey;
  label: string;
  rect: DecoBlock;
  /** Whether it lies round the text (a box, a panel): picked by its edge, so a click on the letters still picks the text. */
  round: boolean;
  /** Whether it can be dragged to a new place on the picture (its Move across and Move down). */
  movable: boolean;
}

/** Where a text's parts are, from its block (where its letters are) and the unit its shapes are drawn in. */
export const textPartRects = (
  shade: { deco?: ShadeDeco[]; backdrop?: ShadeBackdrop; picture?: ShadePicture; box?: { on: boolean; padX: number; padY: number; cover?: string } } | undefined,
  block: DecoBlock,
  em: number,
  width: number,
  framed: boolean,
  align: 'left' | 'center' | 'right' = 'center'
): TextPartRect[] => {
  if (!shade) return [];
  const out: TextPartRect[] = [];
  const b = shade.backdrop;
  if (b?.on) out.push({ key: 'backdrop', label: 'Backdrop', round: true, movable: false, rect: { x: block.x - b.padX * em, y: block.y - b.padY * em, w: block.w + b.padX * em * 2, h: block.h + b.padY * em * 2 } });
  const box = shade.box;
  if (box?.on) {
    const px = framed ? 0 : box.padX * em;
    const py = framed ? 0 : box.padY * em;
    const rect = box.cover === 'strip' ? { x: 0, y: block.y - py, w: width, h: block.h + py * 2 } : { x: block.x - px, y: block.y - py, w: block.w + px * 2, h: block.h + py * 2 };
    out.push({ key: 'box', label: 'Box', round: true, movable: false, rect });
  }
  (shade.deco ?? []).forEach((d, i) => {
    if (d.hidden || d.kind === 'sweep' || d.kind === 'letterbox' || d.kind === 'particles') return;
    const { r } = decoRect(d, block, em, align);
    const round = d.kind === 'panel' || d.kind === 'frame' || (d.kind === 'path' && d.side === 'over');
    out.push({ key: `deco:${i}`, label: d.shape?.startsWith('icon:') ? 'Icon' : DECO_KINDS.find((k) => k.id === d.kind)?.label ?? d.kind, round, movable: true, rect: r });
  });
  const p = shade.picture;
  if (p?.on && p.src) {
    const img = pictureOf(p.src);
    const h = p.size * em;
    const w = p.round || !img ? h : (img.naturalWidth / Math.max(1, img.naturalHeight)) * h;
    const gap = em * 0.35;
    const x = p.place === 'left' ? block.x - gap - w : p.place === 'right' ? block.x + block.w + gap : block.x + block.w / 2 - w / 2;
    const y = p.place === 'above' ? block.y - gap - h : block.y + block.h / 2 - h / 2;
    out.push({ key: 'picture', label: 'Picture', round: false, movable: false, rect: { x, y, w, h } });
  }
  return out;
};
