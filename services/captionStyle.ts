/*
 * How Video edit's captions look over the picture, and the one function that
 * draws them. The preview draws with it on a canvas over the video, and the
 * MP4 export draws every caption with it too, so what is seen is what is made.
 * Indian scripts are shaped by the browser's own text drawing.
 */

export type CaptionPlace = 'bottom' | 'middle' | 'top';
/** How a caption comes in: all at once, fading, popping up from smaller, sliding up, or a word at a time as the dub says them. */
export type CaptionIn = 'none' | 'fade' | 'pop' | 'slide' | 'words';
/** How a caption goes: at once, or fading. */
export type CaptionOut = 'none' | 'fade';
/** How heavy the letters are. */
export type CaptionWeight = 'regular' | 'bold' | 'black';
/** A shadow under the letters: soft, a hard offset copy, or a glow around them. */
export type CaptionShadow = 'none' | 'soft' | 'hard' | 'glow';
/** What is behind the text: nothing, a box round each line, or a strip across the whole picture. */
export type CaptionBackground = 'none' | 'box' | 'strip';

export interface CaptionStyle {
  /** The font's family; scripts it lacks fall back to the system's Indian fonts. */
  font: string;
  /** Text height, in % of the picture's height. */
  size: number;
  /** Kept with `weight`: bold is anything but regular. */
  bold: boolean;
  weight: CaptionWeight;
  color: string;
  /** Outline width, in px of a 1080-line picture (scaled with the picture); 0 for none. */
  outline: number;
  outlineColor: string;
  shadow: CaptionShadow;
  /** What is behind the text; `box` is kept with it (true for a box). */
  background: CaptionBackground;
  /** A box behind each line. */
  box: boolean;
  boxColor: string;
  /** The box's opacity, 0–1. */
  boxOpacity: number;
  place: CaptionPlace;
  /** Distance from the top or bottom edge, in % of the picture's height. */
  margin: number;
  /** The word being said is drawn in `highlightColor` (on the dub's word times). */
  highlight: boolean;
  highlightColor: string;
  /** The word being said is drawn a little larger too. */
  highlightPop: boolean;
  animIn: CaptionIn;
  animOut: CaptionOut;
  /** How long coming in and going take, in seconds (never more than half the caption). */
  animSeconds: number;
}

export const DEFAULT_CAPTION_STYLE: CaptionStyle = {
  font: 'Nirmala UI',
  size: 5.2,
  bold: true,
  weight: 'bold',
  color: '#ffffff',
  outline: 0,
  outlineColor: '#000000',
  shadow: 'none',
  background: 'box',
  box: true,
  boxColor: '#000000',
  boxOpacity: 0.6,
  place: 'bottom',
  margin: 7,
  highlight: false,
  highlightColor: '#fcd34d',
  highlightPop: false,
  animIn: 'none',
  animOut: 'none',
  animSeconds: 0.3,
};

/** Fonts offered for captions: ones found on most computers, each falling back to the system's Indian fonts. */
export const CAPTION_FONTS = ['Nirmala UI', 'Noto Sans', 'Segoe UI', 'Arial', 'Inter', 'Georgia'] as const;

/** Ready looks to start from; everything stays editable after. */
export const CAPTION_PRESETS: { id: string; label: string; style: Partial<CaptionStyle> }[] = [
  { id: 'box', label: 'Box', style: { background: 'box', box: true, boxColor: '#000000', boxOpacity: 0.6, outline: 0, shadow: 'none', color: '#ffffff', weight: 'bold', bold: true, highlight: false } },
  { id: 'clean', label: 'Clean', style: { background: 'none', box: false, outline: 3, outlineColor: '#000000', shadow: 'soft', color: '#ffffff', weight: 'bold', bold: true, highlight: false } },
  { id: 'yellow', label: 'Yellow', style: { background: 'none', box: false, outline: 4, outlineColor: '#000000', shadow: 'soft', color: '#fde047', weight: 'bold', bold: true, highlight: false } },
  { id: 'pop', label: 'Word pop', style: { background: 'none', box: false, outline: 4, outlineColor: '#000000', shadow: 'soft', color: '#ffffff', weight: 'black', bold: true, highlight: true, highlightColor: '#fcd34d', highlightPop: true } },
  { id: 'karaoke', label: 'Karaoke', style: { background: 'box', box: true, boxColor: '#000000', boxOpacity: 0.55, outline: 0, shadow: 'none', color: '#e5e7eb', weight: 'bold', bold: true, highlight: true, highlightColor: '#38bdf8', highlightPop: false } },
  { id: 'outline', label: 'Bold outline', style: { background: 'none', box: false, outline: 7, outlineColor: '#000000', shadow: 'hard', color: '#ffffff', weight: 'black', bold: true, highlight: false } },
  { id: 'news', label: 'News strip', style: { background: 'strip', box: false, boxColor: '#b91c1c', boxOpacity: 0.92, outline: 0, shadow: 'none', color: '#ffffff', weight: 'bold', bold: true, highlight: false } },
  { id: 'soft', label: 'Soft card', style: { background: 'box', box: true, boxColor: '#ffffff', boxOpacity: 0.88, outline: 0, shadow: 'none', color: '#111111', weight: 'bold', bold: true, highlight: false } },
];

const HEX = /^#[0-9a-f]{6}$/i;
const clampNum = (v: unknown, lo: number, hi: number, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;

/** A saved style made whole: missing or broken fields take the default, numbers stay in range. */
export const normalizeCaptionStyle = (raw: Partial<CaptionStyle> | null | undefined): CaptionStyle => {
  const d = DEFAULT_CAPTION_STYLE;
  const r = raw || {};
  const color = (v: unknown, fallback: string) => (typeof v === 'string' && HEX.test(v) ? v : fallback);
  // Styles saved before weight and background: bold and box say what they were.
  const weight: CaptionWeight =
    r.weight === 'regular' || r.weight === 'bold' || r.weight === 'black' ? r.weight : typeof r.bold === 'boolean' ? (r.bold ? 'bold' : 'regular') : d.weight;
  const background: CaptionBackground =
    r.background === 'none' || r.background === 'box' || r.background === 'strip' ? r.background : typeof r.box === 'boolean' ? (r.box ? 'box' : 'none') : d.background;
  return {
    font: typeof r.font === 'string' && r.font.trim() ? r.font.trim() : d.font,
    size: clampNum(r.size, 2, 15, d.size),
    bold: weight !== 'regular',
    weight,
    color: color(r.color, d.color),
    outline: clampNum(r.outline, 0, 12, d.outline),
    outlineColor: color(r.outlineColor, d.outlineColor),
    shadow: r.shadow === 'soft' || r.shadow === 'hard' || r.shadow === 'glow' || r.shadow === 'none' ? r.shadow : d.shadow,
    background,
    box: background === 'box',
    boxColor: color(r.boxColor, d.boxColor),
    boxOpacity: clampNum(r.boxOpacity, 0, 1, d.boxOpacity),
    place: r.place === 'top' || r.place === 'middle' || r.place === 'bottom' ? r.place : d.place,
    margin: clampNum(r.margin, 0, 40, d.margin),
    highlight: typeof r.highlight === 'boolean' ? r.highlight : d.highlight,
    highlightColor: color(r.highlightColor, d.highlightColor),
    highlightPop: typeof r.highlightPop === 'boolean' ? r.highlightPop : d.highlightPop,
    animIn: (['none', 'fade', 'pop', 'slide', 'words'] as const).includes(r.animIn as CaptionIn) ? (r.animIn as CaptionIn) : d.animIn,
    animOut: r.animOut === 'fade' || r.animOut === 'none' ? r.animOut : d.animOut,
    animSeconds: clampNum(r.animSeconds, 0.1, 1, d.animSeconds),
  };
};

/** Where a caption is in coming in and going: `inShare` 0 → 1 as it arrives, `outShare` 0 → 1 as it leaves. */
export interface CaptionMotion {
  inShare: number;
  outShare: number;
}

export const STILL: CaptionMotion = { inShare: 1, outShare: 0 };

/** The caption's motion at `t`: its coming in and going last animSeconds, at most half its length each. */
export const captionMotion = (style: CaptionStyle, cue: { start: number; end: number }, t: number): CaptionMotion => {
  const d = Math.max(0.01, Math.min(style.animSeconds, (cue.end - cue.start) / 2));
  const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
  const moves = style.animIn === 'fade' || style.animIn === 'pop' || style.animIn === 'slide';
  return {
    inShare: moves ? clamp01((t - cue.start) / d) : 1,
    outShare: style.animOut === 'fade' ? clamp01((t - (cue.end - d)) / d) : 0,
  };
};

/** The word being said is needed: to light it, or to bring the words in one by one. */
export const needsSaying = (style: CaptionStyle) => style.highlight || style.animIn === 'words';

const easeOut = (x: number) => 1 - (1 - x) ** 3;
/** Overshoots a little before it settles, as a pop does. */
const easeOutBack = (x: number) => 1 + 2.4 * (x - 1) ** 3 + 1.4 * (x - 1) ** 2;

/** The CSS font for a caption `px` tall: the chosen family, then fonts that carry Indian scripts. */
export const captionFont = (style: CaptionStyle, px: number) =>
  `${style.weight === 'black' ? 900 : style.weight === 'regular' ? 400 : style.bold ? 700 : 400} ${Math.max(1, Math.round(px))}px "${style.font.replace(/"/g, '')}", "Nirmala UI", "Noto Sans Devanagari", "Noto Sans Bengali", "Kohinoor Devanagari", "Noto Sans", sans-serif`;

/** One word placed on the picture, in px from its top left. */
export interface PlacedWord {
  text: string;
  x: number;
  /** The line's baseline. */
  y: number;
  width: number;
  /** Its place among all the caption's words, across its lines. */
  index: number;
}

export interface CaptionLayout {
  fontPx: number;
  lineHeight: number;
  words: PlacedWord[];
  /** Each line's box, behind its words. */
  boxes: { x: number; y: number; width: number; height: number }[];
}

/**
 * Where a caption's words go on a `width` × `height` picture: each line
 * centred, the block at the top, middle or bottom with the style's margin.
 * `measure` gives a text's drawn width at the layout's font size.
 */
export const layoutCaption = (text: string, style: CaptionStyle, width: number, height: number, measure: (text: string) => number): CaptionLayout => {
  const fontPx = (style.size / 100) * height;
  const lineHeight = fontPx * 1.3;
  const padX = fontPx * 0.35;
  const padY = fontPx * 0.12;
  const lines = text
    .split('\n')
    .map((line) => line.split(/\s+/).filter(Boolean))
    .filter((words) => words.length > 0);
  const space = measure(' ');
  const blockHeight = lines.length * lineHeight;
  const margin = (style.margin / 100) * height;
  const top = style.place === 'top' ? margin : style.place === 'middle' ? (height - blockHeight) / 2 : height - margin - blockHeight;
  const words: PlacedWord[] = [];
  const boxes: CaptionLayout['boxes'] = [];
  let index = 0;
  lines.forEach((line, n) => {
    const widths = line.map(measure);
    const lineWidth = widths.reduce((sum, w) => sum + w, 0) + space * (line.length - 1);
    let x = (width - lineWidth) / 2;
    const lineTop = top + n * lineHeight;
    // The baseline sits about four fifths down the line, as most scripts draw.
    const y = lineTop + (lineHeight + fontPx * 0.7) / 2;
    boxes.push({ x: x - padX, y: lineTop + padY / 2, width: lineWidth + padX * 2, height: lineHeight - padY });
    line.forEach((word, k) => {
      words.push({ text: word, x, y, width: widths[k], index: index++ });
      x += widths[k] + space;
    });
  });
  return { fontPx, lineHeight, words, boxes };
};

const rgba = (hex: string, alpha: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
};

/**
 * Draws a caption on `ctx` over a `width` × `height` picture, the word at
 * `sayingIndex` lit when the style highlights (-1 for none). The canvas is
 * not cleared first.
 */
export const drawCaption = (
  ctx: CanvasRenderingContext2D,
  text: string,
  style: CaptionStyle,
  width: number,
  height: number,
  sayingIndex = -1,
  motion: CaptionMotion = STILL
) => {
  // A caption wider than the picture (a narrow 9:16 frame) is drawn smaller until its longest line fits.
  ctx.save();
  ctx.font = captionFont(style, (style.size / 100) * height);
  const widest = Math.max(1, ...text.split('\n').map((line) => ctx.measureText(line).width));
  ctx.restore();
  const fit = Math.max(0.55, Math.min(1, (width * 0.9) / widest));
  if (fit < 1) style = { ...style, size: style.size * fit };
  const fontPx = (style.size / 100) * height;
  ctx.save();
  // Coming in and going: how see-through, how large and how far down the whole caption is now.
  let alpha = 1;
  let scale = 1;
  let drop = 0;
  if (style.animIn === 'fade') alpha *= easeOut(motion.inShare);
  else if (style.animIn === 'pop') {
    scale = 0.7 + 0.3 * easeOutBack(motion.inShare);
    alpha *= Math.min(1, motion.inShare * 2.5);
  } else if (style.animIn === 'slide') {
    drop = (1 - easeOut(motion.inShare)) * fontPx * 0.9;
    alpha *= easeOut(motion.inShare);
  }
  if (style.animOut === 'fade') alpha *= 1 - motion.outShare;
  if (alpha <= 0.001) {
    ctx.restore();
    return null;
  }
  ctx.globalAlpha = alpha;
  ctx.font = captionFont(style, fontPx);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  // A word drawn larger when said needs more room around it, or it runs into its neighbours.
  const grow = style.highlight && style.highlightPop;
  const layout = layoutCaption(text, style, width, height, (t) => ctx.measureText(t).width * (grow && t === ' ' ? 2.2 : 1));
  if (scale !== 1 || drop !== 0) {
    // About the block's own centre, so it grows in place.
    const top = layout.boxes[0]?.y ?? 0;
    const last = layout.boxes[layout.boxes.length - 1];
    const cy = last ? (top + last.y + last.height) / 2 : height / 2;
    ctx.translate(width / 2, cy + drop);
    ctx.scale(scale, scale);
    ctx.translate(-width / 2, -cy);
  }
  // A word at a time: only those the dub has begun to say.
  const shownUpTo = style.animIn === 'words' ? sayingIndex : Infinity;
  if (style.background === 'strip' && style.boxOpacity > 0 && shownUpTo >= 0 && layout.boxes.length > 0) {
    // One band across the whole picture behind every line.
    const top = layout.boxes[0].y;
    const last = layout.boxes[layout.boxes.length - 1];
    ctx.fillStyle = rgba(style.boxColor, style.boxOpacity);
    ctx.fillRect(0, top - fontPx * 0.15, width, last.y + last.height - top + fontPx * 0.3);
  }
  if (style.background === 'box' && style.boxOpacity > 0 && shownUpTo >= 0) {
    ctx.fillStyle = rgba(style.boxColor, style.boxOpacity);
    const r = fontPx * 0.18;
    for (const b of layout.boxes) {
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') ctx.roundRect(b.x, b.y, b.width, b.height, r);
      else ctx.rect(b.x, b.y, b.width, b.height);
      ctx.fill();
    }
  }
  const outline = (style.outline / 1080) * height;
  const lit = style.highlight ? sayingIndex : -1;
  for (const word of layout.words) {
    if (word.index > shownUpTo) continue;
    const saying = word.index === lit;
    ctx.save();
    if (saying && style.highlightPop) {
      // Grown about its own centre, so its neighbours stay where they are.
      const cx = word.x + word.width / 2;
      const cy = word.y - fontPx * 0.35;
      ctx.translate(cx, cy);
      ctx.scale(1.14, 1.14);
      ctx.translate(-cx, -cy);
    }
    if (style.shadow === 'hard') {
      // A solid copy down and to the right, under the outline and the letters.
      ctx.fillStyle = style.outline > 0 ? style.outlineColor : 'rgba(0,0,0,0.85)';
      ctx.fillText(word.text, word.x + fontPx * 0.07, word.y + fontPx * 0.07);
    }
    if (style.shadow === 'soft') {
      ctx.shadowColor = 'rgba(0,0,0,0.8)';
      ctx.shadowBlur = fontPx * 0.25;
      ctx.shadowOffsetY = fontPx * 0.05;
    } else if (style.shadow === 'glow') {
      ctx.shadowColor = saying ? style.highlightColor : style.color;
      ctx.shadowBlur = fontPx * 0.45;
    }
    if (outline > 0) {
      ctx.lineJoin = 'round';
      ctx.miterLimit = 2;
      ctx.lineWidth = outline * 2;
      ctx.strokeStyle = style.outlineColor;
      ctx.strokeText(word.text, word.x, word.y);
      // The letters themselves cast no second shadow over the outline.
      if (style.shadow === 'soft') ctx.shadowColor = 'transparent';
    }
    ctx.fillStyle = saying ? style.highlightColor : style.color;
    ctx.fillText(word.text, word.x, word.y);
    ctx.restore();
  }
  ctx.restore();
  return layout;
};
