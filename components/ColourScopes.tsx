import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { lookPixel } from '../services/colourTools';
import { lookAt, lookMath, type VideoLook } from '../services/videoLooks';

/*
 * Scopes (pack 7), as Resolve's: Waveform (brightness across the picture),
 * Vectorscope (hue and saturation) and Histogram (R, G, B). They read V1's
 * picture at the playhead, small, through the look there (the same sums the
 * MP4 runs, the LUT exactly), a few times a second while it plays.
 */

type Kind = 'waveform' | 'vector' | 'histogram';
const KINDS: { id: Kind; label: string }[] = [
  { id: 'waveform', label: 'Waveform' },
  { id: 'vector', label: 'Vector' },
  { id: 'histogram', label: 'Histogram' },
];
const W = 160;
const H = 90;

export const ColourScopes: React.FC<{
  /** V1's video element (the program's picture). */
  video: () => HTMLVideoElement | null;
  looks: VideoLook[];
  time: () => number;
  onClose: () => void;
  /** In the wide Colour panel: fills its column, with no box or close of its own. */
  embedded?: boolean;
}> = ({ video, looks, time, onClose, embedded = false }) => {
  const [kind, setKind] = useState<Kind>(() => (localStorage.getItem('dhvani.scopes') as Kind) || 'waveform');
  const canvas = useRef<HTMLCanvasElement>(null);
  const looksRef = useRef(looks);
  looksRef.current = looks;
  useEffect(() => {
    try {
      localStorage.setItem('dhvani.scopes', kind);
    } catch {
      // Kept for this window only.
    }
  }, [kind]);
  useEffect(() => {
    const grab = document.createElement('canvas');
    grab.width = W;
    grab.height = H;
    const gctx = grab.getContext('2d', { willReadFrequently: true });
    let lastTime = -1;
    let lastLook: VideoLook | null | undefined;
    const draw = () => {
      const v = video();
      const out = canvas.current;
      const ctx = out?.getContext('2d');
      if (!v || !out || !ctx || !gctx || v.readyState < 2) return;
      const t = time();
      const look = lookAt(looksRef.current, t);
      // Drawn again only when the frame or the look changed (a look edited is a new object).
      if (v.currentTime === lastTime && look === lastLook) return;
      lastTime = v.currentTime;
      lastLook = look;
      gctx.drawImage(v, 0, 0, W, H);
      let data: Uint8ClampedArray;
      try {
        data = gctx.getImageData(0, 0, W, H).data;
      } catch {
        return;
      }
      const px = look && look.strength > 0 ? lookPixel(lookMath(look)) : null;
      const cw = out.width;
      const ch = out.height;
      const img = ctx.createImageData(cw, ch);
      const acc = new Float32Array(cw * ch * 3);
      const hist = [new Uint32Array(64), new Uint32Array(64), new Uint32Array(64)];
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          const i = (y * W + x) * 4;
          let r = data[i] / 255;
          let g = data[i + 1] / 255;
          let b = data[i + 2] / 255;
          if (px) [r, g, b] = px(r, g, b);
          if (kind === 'waveform') {
            // Each channel's level in its own colour, stacked as one waveform.
            const col = Math.min(cw - 1, Math.floor((x / W) * cw));
            for (let c = 0; c < 3; c++) {
              const v2 = [r, g, b][c];
              const row = Math.min(ch - 1, Math.max(0, Math.round((1 - v2) * (ch - 1))));
              acc[(row * cw + col) * 3 + c] += 1;
            }
          } else if (kind === 'vector') {
            const cb = -0.1146 * r - 0.3854 * g + 0.5 * b;
            const cr = 0.5 * r - 0.4542 * g - 0.0458 * b;
            const col = Math.round(cw / 2 + cb * cw * 0.95);
            const row = Math.round(ch / 2 - cr * ch * 0.95);
            if (col >= 0 && col < cw && row >= 0 && row < ch) for (let c = 0; c < 3; c++) acc[(row * cw + col) * 3 + c] += [r, g, b][c] * 2 + 0.6;
          } else {
            hist[0][Math.min(63, Math.floor(r * 64))]++;
            hist[1][Math.min(63, Math.floor(g * 64))]++;
            hist[2][Math.min(63, Math.floor(b * 64))]++;
          }
        }
      if (kind === 'histogram') {
        const most = Math.max(1, ...hist.flatMap((h) => [...h]));
        for (let c = 0; c < 3; c++)
          for (let bin = 0; bin < 64; bin++) {
            const tall = Math.round((hist[c][bin] / most) * (ch - 2));
            const x0 = Math.floor((bin / 64) * cw);
            const x1 = Math.floor(((bin + 1) / 64) * cw);
            for (let x = x0; x < x1; x++) for (let y = ch - tall; y < ch; y++) acc[(y * cw + x) * 3 + c] += 1;
          }
      }
      const gain = kind === 'histogram' ? 120 : kind === 'vector' ? 40 : 30;
      for (let i = 0; i < cw * ch; i++) {
        img.data[i * 4] = Math.min(255, acc[i * 3] * gain);
        img.data[i * 4 + 1] = Math.min(255, acc[i * 3 + 1] * gain);
        img.data[i * 4 + 2] = Math.min(255, acc[i * 3 + 2] * gain);
        img.data[i * 4 + 3] = 255;
      }
      ctx.putImageData(img, 0, 0);
      // Guides: 0 / 50 / 100 % on the waveform; the circle and skin-tone line on the vectorscope.
      ctx.strokeStyle = 'rgba(255,255,255,0.18)';
      ctx.lineWidth = 1;
      if (kind === 'waveform') {
        for (const share of [0, 0.25, 0.5, 0.75, 1]) {
          const y = Math.round(share * (ch - 1)) + 0.5;
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(cw, y);
          ctx.stroke();
        }
      } else if (kind === 'vector') {
        ctx.beginPath();
        ctx.ellipse(cw / 2, ch / 2, cw * 0.475, ch * 0.475, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(251,191,36,0.35)';
        ctx.beginPath();
        ctx.moveTo(cw / 2, ch / 2);
        // The skin-tone line, about 123° on a vectorscope.
        ctx.lineTo(cw / 2 + Math.cos((-123 * Math.PI) / 180) * cw * 0.475, ch / 2 + Math.sin((-123 * Math.PI) / 180) * ch * 0.475);
        ctx.stroke();
      }
    };
    draw();
    const timer = window.setInterval(draw, 160);
    return () => window.clearInterval(timer);
  }, [kind, video, time]);
  return (
    <div className={embedded ? 'h-full min-h-0 flex flex-col' : 'absolute right-2 bottom-2 z-30 w-[268px] rounded-lg border border-white/10 bg-[#101115]/95 shadow-xl shadow-black/60 pointer-events-auto'} role="group" aria-label="Scopes">
      <div className="h-7 px-1.5 flex items-center gap-1">
        {KINDS.map((k) => (
          <button
            key={k.id}
            type="button"
            aria-pressed={kind === k.id}
            onClick={() => setKind(k.id)}
            className={`h-5 px-1.5 rounded text-[10.5px] cursor-default ${kind === k.id ? 'bg-white/15 text-white' : 'text-slate-400 hover:text-slate-200'}`}
          >
            {k.label}
          </button>
        ))}
        <span className="flex-1" />
        {!embedded && (
          <button type="button" onClick={onClose} aria-label="Close the scopes" className="w-5 h-5 rounded grid place-items-center text-slate-400 hover:text-white cursor-default">
            <X className="w-3 h-3" />
          </button>
        )}
      </div>
      <canvas ref={canvas} width={256} height={kind === 'vector' ? 160 : 128} className={embedded ? 'flex-1 min-h-0 w-full rounded bg-black' : 'block mx-1.5 mb-1.5 rounded bg-black'} style={embedded ? { objectFit: kind === 'vector' ? 'contain' : 'fill' } : { width: 256, height: kind === 'vector' ? 160 : 128 }} aria-label={`${kind} of the picture at the playhead`} />
      {!embedded && <p className="px-2 pb-1.5 text-[10px] text-slate-500">V1 at the playhead, through its look (clips and texts not counted).</p>}
    </div>
  );
};
