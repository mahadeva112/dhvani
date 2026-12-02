/*
 * Video edit's own text over the picture (titles, names, a word that matters):
 * each a block of text with an effect, a place and its own coming in and
 * going. The preview and the MP4 draw it with drawTextItem, so both show the
 * same. Indian scripts are shaped by the browser, and a typewriter never
 * breaks a conjunct: it types whole letters (graphemes).
 */

export type TextEffect = 'plain' | 'gold' | 'neon' | 'outline' | 'shadow' | 'box' | 'glow' | 'extrude';
export type TextIn = 'none' | 'fade' | 'pop' | 'slide' | 'typewriter';
export type TextOut = 'none' | 'fade';

export interface TextItem {
  id: string;
  text: string;
  /** On the dub's clock, in seconds. */
  start: number;
  end: number;
  /** The block's centre, 0–1 across and down the picture. */
  x: number;
  y: number;
  /** Text height, in % of the picture's height. */
  size: number;
  font: string;
  bold: boolean;
  color: string;
  /** The effect's second colour: the glow, the box, the shadow, the depth. */
  accent: string;
  effect: TextEffect;
  animIn: TextIn;
  animOut: TextOut;
  animSeconds: number;
}

export const TEXT_EFFECTS: { id: TextEffect; label: string; color: string; accent: string }[] = [
  { id: 'plain', label: 'Plain', color: '#ffffff', accent: '#000000' },
  { id: 'gold', label: 'Gold', color: '#ffffff', accent: '#3c1e00' },
  { id: 'neon', label: 'Neon', color: '#ffffff', accent: '#ec4899' },
  { id: 'outline', label: 'Outline', color: '#ffffff', accent: '#ffffff' },
  { id: 'shadow', label: 'Shadow', color: '#ffffff', accent: '#7c3aed' },
  { id: 'box', label: 'Box', color: '#111111', accent: '#fde047' },
  { id: 'glow', label: 'Glow', color: '#ffffff', accent: '#ffffff' },
  { id: 'extrude', label: '3D', color: '#fef3c7', accent: '#92400e' },
];

export const TEXT_INS: { id: TextIn; label: string }[] = [
  { id: 'none', label: 'None' },
  { id: 'fade', label: 'Fade' },
  { id: 'pop', label: 'Pop' },
  { id: 'slide', label: 'Slide up' },
  { id: 'typewriter', label: 'Typewriter' },
];

const HEX = /^#[0-9a-f]{6}$/i;
const num = (v: unknown, lo: number, hi: number, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback);

/** A new text at `at`, three seconds long (shorter near the end), a title near the top. */
export const newTextItem = (at: number, total: number, id = `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`): TextItem => {
  const start = Math.max(0, Math.min(at, Math.max(0, total - 0.5)));
  return {
    id,
    text: 'Your title',
    start,
    end: Math.min(total > start ? total : start + 3, start + 3),
    x: 0.5,
    y: 0.2,
    size: 8,
    font: 'Nirmala UI',
    bold: true,
    color: '#ffffff',
    accent: '#3c1e00',
    effect: 'gold',
    animIn: 'pop',
    animOut: 'fade',
    animSeconds: 0.4,
  };
};

/** Saved texts made whole: broken ones left out, every field in range. */
export const normalizeTextItems = (raw: unknown): TextItem[] => {
  if (!Array.isArray(raw)) return [];
  const effects = new Set(TEXT_EFFECTS.map((e) => e.id));
  const ins = new Set(TEXT_INS.map((e) => e.id));
  return raw
    .filter((r): r is Partial<TextItem> => Boolean(r) && typeof r === 'object' && typeof (r as TextItem).id === 'string')
    .map((r) => {
      const start = num(r.start, 0, 1e6, 0);
      return {
        id: String(r.id),
        text: typeof r.text === 'string' ? r.text : '',
        start,
        end: Math.max(start + 0.2, num(r.end, 0, 1e6, start + 3)),
        x: num(r.x, 0, 1, 0.5),
        y: num(r.y, 0, 1, 0.2),
        size: num(r.size, 2, 30, 8),
        font: typeof r.font === 'string' && r.font.trim() ? r.font : 'Nirmala UI',
        bold: typeof r.bold === 'boolean' ? r.bold : true,
        color: typeof r.color === 'string' && HEX.test(r.color) ? r.color : '#ffffff',
        accent: typeof r.accent === 'string' && HEX.test(r.accent) ? r.accent : '#000000',
        effect: effects.has(r.effect as TextEffect) ? (r.effect as TextEffect) : 'plain',
        animIn: ins.has(r.animIn as TextIn) ? (r.animIn as TextIn) : 'none',
        animOut: (r.animOut === 'fade' ? 'fade' : 'none') as TextOut,
        animSeconds: num(r.animSeconds, 0.1, 1.5, 0.4),
      };
    })
    .sort((a, b) => a.start - b.start);
};

/** Where a text is in coming in (0 → 1) and going (0 → 1) at `t`; each takes animSeconds, at most half its length. */
export const textMotion = (item: Pick<TextItem, 'start' | 'end' | 'animIn' | 'animOut' | 'animSeconds'>, t: number) => {
  const d = Math.max(0.01, Math.min(item.animSeconds, (item.end - item.start) / 2));
  const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
  return {
    inShare: item.animIn === 'none' ? 1 : clamp01((t - item.start) / d),
    outShare: item.animOut === 'fade' ? clamp01((t - (item.end - d)) / d) : 0,
  };
};

/** Whole letters, so a typewriter never splits a conjunct or a vowel sign from its letter. */
export const graphemes = (text: string): string[] => {
  const Seg = (Intl as unknown as { Segmenter?: new (l?: string, o?: { granularity: string }) => { segment: (s: string) => Iterable<{ segment: string }> } }).Segmenter;
  if (Seg) return [...new Seg(undefined, { granularity: 'grapheme' }).segment(text)].map((s) => s.segment);
  return Array.from(text);
};

/** The text a typewriter shows at `share` of its coming in: whole letters, the rest still to come. */
export const typedText = (text: string, share: number) => {
  const letters = graphemes(text);
  return letters.slice(0, Math.round(Math.min(1, Math.max(0, share)) * letters.length)).join('');
};

const easeOut = (x: number) => 1 - (1 - x) ** 3;
const easeOutBack = (x: number) => 1 + 2.4 * (x - 1) ** 3 + 1.4 * (x - 1) ** 2;

const fontOf = (item: TextItem, px: number) =>
  `${item.bold ? 800 : 500} ${Math.max(1, Math.round(px))}px "${item.font.replace(/"/g, '')}", "Nirmala UI", "Noto Sans Devanagari", "Noto Sans Bengali", "Noto Sans", sans-serif`;

/**
 * Draws a text item on `ctx` over a `width` × `height` picture, at its motion.
 * Returns the block's box (for picking it on the preview), or null when
 * nothing shows.
 */
export const drawTextItem = (
  ctx: CanvasRenderingContext2D,
  item: TextItem,
  width: number,
  height: number,
  motion = { inShare: 1, outShare: 0 }
): { x: number; y: number; w: number; h: number } | null => {
  // A text wider than the picture (a narrow 9:16 frame) is drawn smaller until it fits.
  ctx.save();
  ctx.font = fontOf(item, (item.size / 100) * height);
  const natural = Math.max(1, ...item.text.split('\n').map((l) => ctx.measureText(l).width));
  ctx.restore();
  const fontPx = (item.size / 100) * height * Math.max(0.4, Math.min(1, (width * 0.92) / natural));
  let alpha = 1;
  let scale = 1;
  let drop = 0;
  let text = item.text;
  if (item.animIn === 'fade') alpha *= easeOut(motion.inShare);
  else if (item.animIn === 'pop') {
    scale = 0.6 + 0.4 * easeOutBack(motion.inShare);
    alpha *= Math.min(1, motion.inShare * 2.5);
  } else if (item.animIn === 'slide') {
    drop = (1 - easeOut(motion.inShare)) * fontPx * 0.9;
    alpha *= easeOut(motion.inShare);
  } else if (item.animIn === 'typewriter') text = typedText(item.text, motion.inShare);
  if (item.animOut === 'fade') alpha *= 1 - motion.outShare;

  ctx.save();
  ctx.font = fontOf(item, fontPx);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // Measured on the whole text, so a typewriter's block keeps its place as it types.
  const fullLines = item.text.split('\n');
  const lines = text.split('\n');
  const lineHeight = fontPx * 1.2;
  const blockW = Math.max(1, ...fullLines.map((l) => ctx.measureText(l).width));
  const blockH = fullLines.length * lineHeight;
  const cx = item.x * width;
  const cy = item.y * height;
  const box = { x: cx - blockW / 2, y: cy - blockH / 2, w: blockW, h: blockH };
  if (alpha <= 0.001 || !text.trim()) {
    ctx.restore();
    return box;
  }
  ctx.globalAlpha = alpha;
  ctx.translate(cx, cy + drop);
  ctx.scale(scale, scale);
  ctx.translate(-cx, -cy);
  const yOf = (n: number) => cy - blockH / 2 + lineHeight * (n + 0.5);
  // A line typed part way starts where its whole would, so letters don't slide as they come.
  const xOf = (line: string, n: number) => {
    if (item.animIn !== 'typewriter') return cx;
    const whole = ctx.measureText(fullLines[n] ?? line).width;
    return cx - whole / 2 + ctx.measureText(line).width / 2;
  };

  if (item.effect === 'box') {
    ctx.save();
    ctx.fillStyle = item.accent;
    const padX = fontPx * 0.35;
    const padY = fontPx * 0.12;
    if (typeof ctx.roundRect === 'function') {
      ctx.beginPath();
      ctx.roundRect(box.x - padX, box.y - padY, box.w + padX * 2, box.h + padY * 2, fontPx * 0.15);
      ctx.fill();
    } else ctx.fillRect(box.x - padX, box.y - padY, box.w + padX * 2, box.h + padY * 2);
    ctx.restore();
  }

  lines.forEach((line, n) => {
    const x = xOf(line, n);
    const y = yOf(n);
    ctx.save();
    switch (item.effect) {
      case 'gold': {
        const g = ctx.createLinearGradient(0, y - fontPx / 2, 0, y + fontPx / 2);
        g.addColorStop(0, '#fff7c2');
        g.addColorStop(0.55, '#f5b83d');
        g.addColorStop(1, '#b7741a');
        ctx.shadowColor = 'rgba(0,0,0,0.6)';
        ctx.shadowBlur = fontPx * 0.15;
        ctx.shadowOffsetY = fontPx * 0.05;
        ctx.lineJoin = 'round';
        ctx.lineWidth = fontPx * 0.05;
        ctx.strokeStyle = item.accent;
        ctx.strokeText(line, x, y);
        ctx.shadowColor = 'transparent';
        ctx.fillStyle = g;
        ctx.fillText(line, x, y);
        break;
      }
      case 'neon': {
        ctx.fillStyle = item.color;
        ctx.shadowColor = item.accent;
        for (const blur of [0.9, 0.5, 0.2]) {
          ctx.shadowBlur = fontPx * blur;
          ctx.fillText(line, x, y);
        }
        break;
      }
      case 'outline': {
        ctx.lineJoin = 'round';
        ctx.lineWidth = Math.max(1.5, fontPx * 0.06);
        ctx.strokeStyle = item.accent;
        ctx.strokeText(line, x, y);
        break;
      }
      case 'shadow': {
        ctx.fillStyle = item.accent;
        ctx.fillText(line, x + fontPx * 0.07, y + fontPx * 0.07);
        ctx.fillStyle = item.color;
        ctx.fillText(line, x, y);
        break;
      }
      case 'glow': {
        ctx.shadowColor = item.accent;
        ctx.shadowBlur = fontPx * 0.4;
        ctx.fillStyle = item.color;
        ctx.fillText(line, x, y);
        break;
      }
      case 'extrude': {
        ctx.fillStyle = item.accent;
        const depth = Math.max(2, Math.round(fontPx * 0.07));
        for (let k = depth; k > 0; k--) ctx.fillText(line, x + k, y + k);
        ctx.fillStyle = item.color;
        ctx.fillText(line, x, y);
        break;
      }
      default: {
        ctx.shadowColor = 'rgba(0,0,0,0.55)';
        ctx.shadowBlur = fontPx * 0.12;
        ctx.fillStyle = item.color;
        ctx.fillText(line, x, y);
      }
    }
    ctx.restore();
  });
  ctx.restore();
  return box;
};
