import React, { createContext, useEffect, useImperativeHandle, useRef } from 'react';
import { frameWidth } from './useFrameCanvas';
import { gradeGl, type GradePass, type Place } from '../services/gradeGl';

/**
 * What colours the clips over V1 while the graphics card draws the looks: the
 * passes at a time (a clip's own picture goes through them), and the page's
 * filter that comes near them, for what the card is not given. Null: all of
 * the picture is coloured at once, as it is laid.
 */
export interface GradeNow {
  passes: (t: number) => GradePass[] | null;
  filter: (t: number) => string;
  /** The frame's shape, wide over tall. */
  shape: [number, number];
  split: number;
}
export const GradeContext = createContext<GradeNow | null>(null);

export interface GradePictureHandle {
  /** The picture under it at this moment, through the passes; null hides it. */
  draw: (passes: GradePass[] | null, place: Place, dim: number, split: number, playing: boolean) => boolean;
  canvas: () => HTMLCanvasElement | null;
}

/** V1's picture as it stands on the page (its video and whatever is drawn over that) through the looks, laid exactly over it. */
export const GradePicture = React.forwardRef<GradePictureHandle, { box: () => HTMLElement | null }>(({ box }, handle) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const scratch = useRef<HTMLCanvasElement | null>(null);
  const last = useRef<Parameters<GradePictureHandle['draw']> | null>(null);
  const layered = useRef(false);
  const draw: GradePictureHandle['draw'] = (passes, place, dim, split, playing) => {
    last.current = [passes, place, dim, split, playing];
    const out = ref.current;
    const card = passes ? gradeGl() : null;
    const hide = () => {
      if (out && out.style.visibility !== 'hidden') out.style.visibility = 'hidden';
      return false;
    };
    if (!out || !passes || !card) return hide();
    const seen = [...(box()?.querySelectorAll<HTMLVideoElement | HTMLCanvasElement>('video, canvas') ?? [])].filter((el) => el !== out && el.checkVisibility({ visibilityProperty: true, opacityProperty: true }));
    const video = seen.find((el): el is HTMLVideoElement => el instanceof HTMLVideoElement);
    if (!video || !video.videoWidth) return hide();
    // Its frame is not there yet: what was drawn stays.
    if (video.readyState < 2) return out.style.visibility === 'visible';
    const w = frameWidth(out.width, playing ? out.getBoundingClientRect().width * (window.devicePixelRatio || 1) : video.videoWidth, video.videoWidth);
    const h = Math.max(1, Math.round((w * video.videoHeight) / video.videoWidth));
    let source: TexImageSource = video;
    layered.current = seen.length > 1;
    if (seen.length > 1) {
      // More is laid over the video (an effect, the person's own colours, a render): all of it, as the page has it.
      const s = (scratch.current ??= document.createElement('canvas'));
      if (s.width !== w || s.height !== h) Object.assign(s, { width: w, height: h });
      const ctx = s.getContext('2d');
      if (!ctx) return hide();
      ctx.filter = 'none';
      ctx.globalAlpha = 1;
      for (const el of seen) {
        const style = getComputedStyle(el);
        ctx.globalAlpha = Number(style.opacity) || 1;
        ctx.filter = style.filter && style.filter !== 'none' ? style.filter : 'none';
        // Each fills the video's own box.
        ctx.drawImage(el, 0, 0, w, h);
      }
      source = s;
    }
    if (out.width !== w || out.height !== h) {
      out.width = w;
      out.height = h;
    }
    const ctx = out.getContext('2d');
    if (!ctx || !card.draw(source, w, h, passes, { place, dim, split })) return hide();
    ctx.globalCompositeOperation = 'copy';
    ctx.drawImage(card.canvas, 0, 0);
    if (out.style.visibility !== 'visible') out.style.visibility = 'visible';
    return true;
  };
  useImperativeHandle(handle, () => ({ draw, canvas: () => (ref.current?.style.visibility === 'visible' ? ref.current : null) }));
  // Stopped, a frame can still land (a seek, a cut of the person made ready): it is drawn when it does.
  useEffect(() => {
    const el = box();
    if (!el) return;
    const again = () => last.current?.[0] && draw(...last.current);
    const soon = () => requestAnimationFrame(again);
    el.addEventListener('seeked', soon, true);
    el.addEventListener('loadeddata', soon, true);
    const timer = window.setInterval(() => {
      if (layered.current && last.current && !last.current[4]) again();
    }, 200);
    return () => {
      el.removeEventListener('seeked', soon, true);
      el.removeEventListener('loadeddata', soon, true);
      window.clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <canvas ref={ref} data-grade-picture="" aria-hidden="true" className="absolute inset-0 w-full h-full rounded-[inherit] pointer-events-none" style={{ visibility: 'hidden' }} />;
});
