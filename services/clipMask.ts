/**
 * A clip's mask (Clip inspector): only part of its picture shows, an ellipse
 * or a rectangle with a soft edge, or everything but that part (invert). In
 * shares of the clip's own picture, before it is placed; the preview draws it
 * as a CSS mask and the MP4 as an alpha mask (server/lib/videoExport.js
 * maskFilter), the same shape.
 */
export interface ClipMask {
  shape: 'ellipse' | 'rect';
  /** Its middle, 0–1 across and down the clip's picture. */
  x: number;
  y: number;
  /** Its width and height, shares of the clip's picture. */
  w: number;
  h: number;
  /** How soft its edge is: the share of its size that fades (0 sharp – 0.5 very soft). */
  feather: number;
  /** Show everything but the shape. */
  invert?: boolean;
}

export const DEFAULT_MASK: ClipMask = { shape: 'ellipse', x: 0.5, y: 0.5, w: 0.7, h: 0.7, feather: 0.15 };

const n = (v: unknown, lo: number, hi: number, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback);

export const normalizeMask = (raw: unknown): ClipMask | undefined => {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Partial<ClipMask>;
  if (r.shape !== 'ellipse' && r.shape !== 'rect') return undefined;
  return {
    shape: r.shape,
    x: n(r.x, -0.5, 1.5, 0.5),
    y: n(r.y, -0.5, 1.5, 0.5),
    w: n(r.w, 0.02, 3, 0.7),
    h: n(r.h, 0.02, 3, 0.7),
    feather: n(r.feather, 0, 0.5, 0.15),
    ...(r.invert === true && { invert: true }),
  };
};

/** How much of the clip shows at (u, v) in its picture (0–1 each): 1 inside the mask, 0 outside, soft between. */
export const maskAlpha = (m: ClipMask, u: number, v: number): number => {
  const f = Math.max(0.001, m.feather);
  let a: number;
  if (m.shape === 'ellipse') {
    const d = Math.hypot((u - m.x) / (m.w / 2), (v - m.y) / (m.h / 2));
    a = Math.min(1, Math.max(0, (1 - d) / f));
  } else {
    const dx = 1 - Math.abs(u - m.x) / (m.w / 2);
    const dy = 1 - Math.abs(v - m.y) / (m.h / 2);
    a = Math.min(1, Math.max(0, Math.min(dx, dy) / f));
  }
  return m.invert ? 1 - a : a;
};

/** The preview's mask pictures, by mask: drawn once from maskAlpha, the same numbers as the MP4. */
const pictures = new Map<string, string>();

/** The preview's CSS mask for the element showing the clip's picture (a small picture of maskAlpha, stretched over it). */
export const maskCss = (m: ClipMask | undefined | null): { maskImage: string; maskSize: string } => {
  if (!m || typeof document === 'undefined') return { maskImage: '', maskSize: '' };
  const key = JSON.stringify(m);
  let url = pictures.get(key);
  if (!url) {
    const size = 128;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    if (!ctx) return { maskImage: '', maskSize: '' };
    const img = ctx.createImageData(size, size);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const a = maskAlpha(m, (x + 0.5) / size, (y + 0.5) / size);
        const i = (y * size + x) * 4;
        img.data[i + 3] = Math.round(a * 255);
      }
    }
    ctx.putImageData(img, 0, 0);
    url = c.toDataURL('image/png');
    if (pictures.size > 50) pictures.clear();
    pictures.set(key, url);
  }
  return { maskImage: `url(${url})`, maskSize: '100% 100%' };
};
