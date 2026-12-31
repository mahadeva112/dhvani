import React, { useEffect, useRef, useState } from 'react';
import { Columns2, X } from 'lucide-react';
import { lookPixel } from '../services/colourTools';
import { lookAt, lookMath, type VideoLook } from '../services/videoLooks';
import { Select } from './Select';

/*
 * Scopes (pack 7; Parade and two at once, Studio step 3), as Resolve's: Parade
 * (red, green and blue side by side), Waveform (the three over each other),
 * Vectorscope (hue and strength) and Histogram. They read V1's picture at the
 * playhead, small, as it is seen: from the graphics card's own picture when
 * that draws the looks, else through the look's sums.
 */

export type ScopeKind = 'parade' | 'waveform' | 'vector' | 'histogram';
const KINDS: { id: ScopeKind; label: string }[] = [
  { id: 'parade', label: 'Parade' },
  { id: 'waveform', label: 'Waveform' },
  { id: 'vector', label: 'Vectorscope' },
  { id: 'histogram', label: 'Histogram' },
];
const W = 240;
const H = 135;
const kept = (key: string, none: ScopeKind): ScopeKind => {
  try {
    const v = localStorage.getItem(key);
    return KINDS.some((k) => k.id === v) ? (v as ScopeKind) : none;
  } catch {
    return none;
  }
};
const keep = (key: string, v: string) => {
  try {
    localStorage.setItem(key, v);
  } catch {
    // Kept for this window only.
  }
};
const INK = [[235, 72, 66], [66, 200, 92], [84, 128, 255]];

/** One scope of `px` (0–255, W by H, red green blue and see-through) on a canvas. */
export const drawScope = (ctx: CanvasRenderingContext2D, kind: ScopeKind, px: Uint8ClampedArray) => {
  const { width: cw, height: ch } = ctx.canvas;
  const img = ctx.createImageData(cw, ch);
  const acc = new Float32Array(cw * ch * 3);
  if (kind === 'histogram') {
    const bins = [0, 1, 2].map(() => new Float32Array(cw));
    for (let i = 0; i < px.length; i += 4) for (let c = 0; c < 3; c++) bins[c][Math.min(cw - 1, Math.floor((px[i + c] / 256) * cw))]++;
    // Smoothed a little: a small picture leaves holes between levels.
    const soft = bins.map((b) => b.map((_, x) => (b[Math.max(0, x - 1)] + 2 * b[x] + b[Math.min(cw - 1, x + 1)]) / 4));
    const most = Math.max(1, ...soft.map((b) => [...b].sort((p, q) => p - q)[Math.floor(cw * 0.995)]));
    for (let c = 0; c < 3; c++) for (let x = 0; x < cw; x++) for (let y = ch - Math.min(ch, Math.round((soft[c][x] / most) * (ch - 4))); y < ch; y++) for (let k = 0; k < 3; k++) acc[(y * cw + x) * 3 + k] += INK[c][k] * 0.62;
  } else if (kind === 'vector') {
    const r = Math.min(cw, ch) / 2 - 3;
    for (let i = 0; i < px.length; i += 4) {
      const [red, green, blue] = [px[i] / 255, px[i + 1] / 255, px[i + 2] / 255];
      const x = Math.round(cw / 2 + (-0.1146 * red - 0.3854 * green + 0.5 * blue) * 2 * r);
      const y = Math.round(ch / 2 - (0.5 * red - 0.4542 * green - 0.0458 * blue) * 2 * r);
      if (x < 0 || y < 0 || x >= cw || y >= ch) continue;
      const o = (y * cw + x) * 3;
      acc[o] += 26 + red * 70;
      acc[o + 1] += 26 + green * 70;
      acc[o + 2] += 26 + blue * 70;
    }
  } else {
    const third = cw / 3;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        for (let c = 0; c < 3; c++) {
          const col = kind === 'parade' ? Math.floor(c * third + 2 + (x / W) * (third - 4)) : Math.floor((x / W) * cw);
          const row = Math.round((1 - px[i + c] / 255) * (ch - 1));
          const o = (row * cw + col) * 3;
          for (let k = 0; k < 3; k++) acc[o + k] += INK[c][k] * (kind === 'parade' ? 0.3 : 0.22);
        }
      }
  }
  for (let i = 0; i < cw * ch; i++) {
    for (let k = 0; k < 3; k++) img.data[i * 4 + k] = Math.min(255, acc[i * 3 + k]);
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  const path = (draw: () => void) => {
    ctx.beginPath();
    draw();
    ctx.stroke();
  };
  if (kind === 'vector') {
    const r = Math.min(cw, ch) / 2 - 3;
    path(() => ctx.arc(cw / 2, ch / 2, r, 0, Math.PI * 2));
    path(() => (ctx.moveTo(cw / 2 - r, ch / 2 + 0.5), ctx.lineTo(cw / 2 + r, ch / 2 + 0.5), ctx.moveTo(cw / 2 + 0.5, ch / 2 - r), ctx.lineTo(cw / 2 + 0.5, ch / 2 + r)));
    // Where skin of any shade lies.
    ctx.strokeStyle = 'rgba(251,191,36,0.45)';
    path(() => (ctx.moveTo(cw / 2, ch / 2), ctx.lineTo(cw / 2 + Math.cos((-123 * Math.PI) / 180) * r, ch / 2 + Math.sin((-123 * Math.PI) / 180) * r)));
  } else if (kind === 'histogram') for (const s of [0.25, 0.5, 0.75]) path(() => (ctx.moveTo(Math.round(s * cw) + 0.5, 0), ctx.lineTo(Math.round(s * cw) + 0.5, ch)));
  else {
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.font = '9px sans-serif';
    for (const s of [0, 25, 50, 75, 100]) {
      const y = Math.min(ch - 0.5, Math.round((1 - s / 100) * (ch - 1)) + 0.5);
      path(() => (ctx.moveTo(0, y), ctx.lineTo(cw, y)));
      ctx.fillText(String(s), 2, Math.min(ch - 2, Math.max(8, y - 2)));
    }
    if (kind === 'parade') for (const c of [1, 2]) path(() => (ctx.moveTo(Math.round((c * cw) / 3) + 0.5, 0), ctx.lineTo(Math.round((c * cw) / 3) + 0.5, ch)));
  }
};

export const ColourScopes: React.FC<{
  /** V1's video element (the program's picture). */
  video: () => HTMLVideoElement | null;
  looks: VideoLook[];
  time: () => number;
  onClose: () => void;
  /** In the wide Colour panel: fills its column, with no box or close of its own. */
  embedded?: boolean;
}> = ({ video, looks, time, onClose, embedded = false }) => {
  const [kinds, setKinds] = useState<ScopeKind[]>(() => [kept('dhvani.scopes', 'parade'), kept('dhvani.scopes2', 'vector')]);
  const [two, setTwo] = useState(() => {
    try {
      return embedded && localStorage.getItem('dhvani.scopesTwo') !== '0';
    } catch {
      return embedded;
    }
  });
  const canvases = useRef<(HTMLCanvasElement | null)[]>([]);
  const looksRef = useRef(looks);
  looksRef.current = looks;
  const shown = two && embedded ? [0, 1] : [0];
  const pick = (n: number, kind: ScopeKind) => {
    keep(n ? 'dhvani.scopes2' : 'dhvani.scopes', kind);
    setKinds((was) => was.map((k, i) => (i === n ? kind : k)));
  };
  useEffect(() => {
    const grab = document.createElement('canvas');
    grab.width = W;
    grab.height = H;
    const gctx = grab.getContext('2d', { willReadFrequently: true });
    let last = '';
    let lastLooks: VideoLook[] | undefined;
    // The look is changed a moment before the graphics card's picture is: read once more after it.
    let again = 0;
    const draw = () => {
      const v = video();
      if (!v || !gctx || v.readyState < 2) return;
      let near: HTMLElement | null = v.parentElement;
      while (near && !near.querySelector('canvas[data-grade-picture]')) near = near.parentElement;
      const card = near?.querySelector<HTMLCanvasElement>('canvas[data-grade-picture]');
      const graded = card?.style.visibility === 'visible' ? card : null;
      const t = time();
      const sizes = shown.map((n) => canvases.current[n]).map((c) => (c ? `${c.clientWidth}x${c.clientHeight}` : ''));
      // Drawn again only when the frame, the look or the scope's size changed.
      const key = `${v.currentTime}|${Boolean(graded)}|${sizes.join()}`;
      if (key === last && looksRef.current === lastLooks) {
        if (again === 0) return;
        again -= 1;
      } else again = 2;
      last = key;
      lastLooks = looksRef.current;
      gctx.drawImage(graded ?? v, 0, 0, W, H);
      let data: Uint8ClampedArray;
      try {
        data = gctx.getImageData(0, 0, W, H).data;
      } catch {
        return;
      }
      const look = graded ? null : lookAt(looksRef.current, t);
      if (look && look.strength > 0) {
        const px = lookPixel(lookMath(look));
        for (let i = 0; i < data.length; i += 4) {
          const [r, g, b] = px(data[i] / 255, data[i + 1] / 255, data[i + 2] / 255);
          data[i] = r * 255;
          data[i + 1] = g * 255;
          data[i + 2] = b * 255;
        }
      }
      for (const n of shown) {
        const c = canvases.current[n];
        if (!c || !c.clientWidth) continue;
        const [w, h] = [Math.min(520, c.clientWidth), Math.min(360, Math.max(60, c.clientHeight))];
        if (c.width !== w || c.height !== h) Object.assign(c, { width: w, height: h });
        const ctx = c.getContext('2d');
        if (ctx) drawScope(ctx, kinds[n], data);
      }
    };
    draw();
    const timer = window.setInterval(draw, 120);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kinds, two, video, time]);
  const tool = 'w-6 h-6 rounded grid place-items-center text-slate-400 hover:text-white cursor-default';
  return (
    <div className={embedded ? 'h-full min-h-0 flex gap-2' : 'absolute right-2 bottom-2 z-30 w-[288px] rounded-lg border border-white/10 bg-[#101115]/95 shadow-xl shadow-black/60 pointer-events-auto'} onPointerDown={(e) => !embedded && e.stopPropagation()}>
      {shown.map((n) => (
        <div key={n} className="flex-1 min-w-0 min-h-0 flex flex-col">
          <div className="h-7 px-1 flex items-center gap-1">
            <Select quiet size="sm" ariaLabel={n ? 'Second scope' : 'Scope'} value={kinds[n]} onChange={(v) => pick(n, v as ScopeKind)} options={KINDS.map((k) => ({ value: k.id, label: k.label }))} />
            <span className="flex-1" />
            {embedded && n === shown.length - 1 && (
              <button type="button" aria-pressed={two} onClick={() => { keep('dhvani.scopesTwo', two ? '0' : '1'); setTwo(!two); }} title={two ? 'One scope, larger' : 'Two scopes side by side'} aria-label="Two scopes" className={`${tool} ${two ? 'text-indigo-300' : ''}`}>
                <Columns2 className="w-3.5 h-3.5" />
              </button>
            )}
            {!embedded && (
              <button type="button" onClick={onClose} aria-label="Close the scopes" className={tool}>
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
          <canvas ref={(el) => void (canvases.current[n] = el)} aria-label={KINDS.find((k) => k.id === kinds[n])?.label} className={`block bg-black rounded ${embedded ? 'flex-1 min-h-0 w-full' : 'mx-1.5 mb-1.5 h-[140px]'}`} style={embedded ? undefined : { width: 'calc(100% - 12px)' }} />
        </div>
      ))}
      {!embedded && <p className="px-2 pb-1.5 text-[10px] text-slate-500">V1 at the playhead, through its look (clips and texts not counted).</p>}
    </div>
  );
};
