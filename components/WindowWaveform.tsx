import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { computePeaks, coversRange, drawCentreLine, drawPeaks, wantsDetail, type Peaks, type WaveAudio } from '../services/waveform';
import { drawTogether, sizeChanged } from './drawTogether';
import { mutedOf, shadeOf, timelineClipOf, tintOf } from './lineColors';

export type PeakData = Peaks;

/** Full-resolution peaks of a whole buffer, once; drawn a window at a time. */
export const usePeaks = (buffer: WaveAudio | null | undefined): PeakData | null =>
  useMemo(() => {
    if (!buffer || buffer.length / buffer.sampleRate <= 0) return null;
    try {
      return computePeaks(buffer);
    } catch {
      return null;
    }
  }, [buffer]);

/** A stretch of the track drawn in its own colour; `faded` draws it dimmed. With `look="clips"` the colour must be a hex. */
export type WaveSpan = { from: number; to: number; color: string; faded?: boolean };

/**
 * A lane's waveform for [from, from + span]: in each span's colour, and
 * outside every span in the canvas's text colour. It fills its (positioned)
 * parent and lets clicks through. `look="clips"` draws each span as a video
 * editor's clip: a solid body in its colour with a pale, crisp waveform.
 */
export const WindowWaveform: React.FC<{
  data: PeakData | null;
  from: number;
  span: number;
  spans: WaveSpan[];
  className: string;
  look?: 'bars' | 'clips';
  /** With `look="clips"`: Video edit's quiet DaVinci colours and square corners. */
  muted?: boolean;
  /** With `look="clips"`: drawn as the dub's clips are (a dark body in the colour, the wave in it at full strength), so both lanes match. */
  bright?: boolean;
  /** With `look="clips"`: Audio edit's and Video edit's clips (`timelineClipOf`), with a darker band at the foot for the name. */
  band?: boolean;
  /** Off on a thin track: the clips' colours without the band, so the wave has the room. */
  foot?: boolean;
}> = ({ data, from, span, spans, className, look = 'bars', muted = false, bright = false, band = false, foot = true }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState(0);
  /** Zoomed in past the finest blocks of audio held as peaks: the samples on screen, read from its file. */
  const [detail, setDetail] = useState<PeakData | null>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const observer = new ResizeObserver(() => sizeChanged(canvas) && setSize((n) => n + 1));
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);
  // Drawn before the frame is painted: the canvas moves with `from` and must
  // never show the stretch it held before for a frame.
  useLayoutEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    return drawTogether(canvas, (w, h) => {
      if (!w || !h) return;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      if (!data || data.seconds <= 0 || span <= 0) return;
      let peaks = data;
      if (wantsDetail(data, from, from + span, w * dpr)) {
        if (coversRange(detail, from, from + span)) peaks = detail;
        else void data.detail?.(from - span, from + 2 * span).then((d) => d && setDetail(d)).catch(() => {});
      }
      const gapColor = getComputedStyle(canvas).color;
      if (look === 'clips') {
        drawClips(ctx, peaks, from, span, spans, gapColor, w, h, dpr, muted, bright, band, foot);
        return;
      }
      // Silence leaves the lane blank but for a faint centre guide, as in DaVinci.
      drawCentreLine(ctx, { x: 0, y: 2, w, h: h - 4, color: gapColor });
      drawPeaks(ctx, peaks, {
        x: 0,
        y: 2,
        w,
        h: h - 4,
        from,
        to: from + span,
        style: (t) => {
          const line = spans.find((s) => t >= s.from && t < s.to);
          return line ? { color: line.color, alpha: line.faded ? 0.35 : 1 } : { color: gapColor };
        },
      });
    });
  }, [data, detail, from, span, spans, size, look, muted, bright, band, foot]);
  return <canvas ref={ref} aria-hidden="true" className={`absolute inset-0 w-full h-full pointer-events-none ${className}`} />;
};

/** Clip bodies, guides and pale waveforms for `look="clips"`; between clips, the wave in `gapColor`. */
/** The name band along a clip's foot in Video edit, as the dub's clips have it. */
const BAND_PX = 16;

const drawClips = (ctx: CanvasRenderingContext2D, data: PeakData, from: number, span: number, spans: WaveSpan[], gapColor: string, w: number, h: number, dpr: number, muted = false, bright = false, band = false, foot = true) => {
  const to = from + span;
  const x = (t: number) => ((t - from) / span) * w;
  const top = 3;
  const height = h - 6 - (band && foot ? BAND_PX : 0);
  const mid = top + height / 2;
  const hair = 1 / dpr;
  const snap = (y: number) => Math.round(y * dpr) / dpr;
  drawPeaks(ctx, data, { x: 0, y: top, w, h: height, from, to, style: gapColor });
  for (const s of spans) {
    if (s.to <= from || s.from >= to) continue;
    const a = Math.round(x(s.from) * dpr) / dpr;
    const b = Math.round(x(s.to) * dpr) / dpr;
    const clip = timelineClipOf(s.color);
    ctx.save();
    ctx.globalAlpha = s.faded ? 0.35 : 1;
    ctx.beginPath();
    ctx.roundRect(a, 1, b - a, h - 2, muted || bright ? 1 : 3);
    ctx.fillStyle = band ? clip.body : bright ? shadeOf(s.color, 0.26) : muted ? mutedOf(s.color, 0.46) : shadeOf(s.color, 0.5);
    ctx.fill();
    ctx.strokeStyle = muted || bright ? 'rgba(0,0,0,0.7)' : shadeOf(s.color, 0.3);
    ctx.lineWidth = hair;
    ctx.stroke();
    ctx.clip();
    if (band && foot) {
      ctx.fillStyle = clip.band;
      ctx.fillRect(a, h - 1 - BAND_PX, b - a, BAND_PX);
    }
    drawCentreLine(ctx, { x: a, y: top, w: b - a, h: height, color: tintOf(s.color, 0.6, 0.45) });
    ctx.fillStyle = tintOf(s.color, 0.6, 0.22);
    ctx.fillRect(a, snap(mid - height / 4), b - a, hair);
    ctx.fillRect(a, snap(mid + height / 4), b - a, hair);
    drawPeaks(ctx, data, { x: a, y: top, w: b - a, h: height, from: from + (a / w) * span, to: from + (b / w) * span, style: band ? clip.wave : bright ? s.color : muted ? tintOf(s.color, 0.62, 0.92) : tintOf(s.color, 0.82) });
    ctx.restore();
  }
};
