import React, { useEffect, useRef } from 'react';
import { drawTextItem, textMotion, type TextItem } from '../services/textOverlay';

/*
 * A small card that draws one text (or ready-made title) with the very drawing
 * the preview and the MP4 use. Still, it shows the text as it sits; playing,
 * it runs the text from coming in to going, again and again, with a short
 * blank between turns.
 */

/** How long one turn of a playing card lasts: the text's own length and a short gap. */
const GAP = 0.45;

export const TextMotionCanvas: React.FC<{ item: TextItem; playing: boolean; className?: string }> = ({ item, playing, className }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const fit = () => {
      const ratio = window.devicePixelRatio || 1;
      const w = Math.max(1, Math.round(canvas.clientWidth * ratio));
      const h = Math.max(1, Math.round(canvas.clientHeight * ratio));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
    };
    const paint = (t: number | null) => {
      fit();
      // A plain dark card, a little lighter at the top: the text alone, crisp.
      const g = ctx.createRadialGradient(canvas.width / 2, 0, 0, canvas.width / 2, 0, canvas.width * 1.1);
      g.addColorStop(0, '#2a2c33');
      g.addColorStop(0.6, '#17181c');
      g.addColorStop(1, '#121316');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      if (t === null) drawTextItem(ctx, item, canvas.width, canvas.height, { inShare: 1, outShare: 0, loopPhase: 0 });
      else if (t < item.end) drawTextItem(ctx, item, canvas.width, canvas.height, textMotion(item, t));
    };
    if (!playing) {
      paint(null);
      const ro = new ResizeObserver(() => paint(null));
      ro.observe(canvas);
      return () => ro.disconnect();
    }
    const turn = item.end - item.start + GAP;
    const from = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      paint(item.start + (((now - from) / 1000) % turn));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [item, playing]);
  return <canvas ref={ref} className={className} aria-hidden="true" />;
};
