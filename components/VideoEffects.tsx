import React, { useEffect, useImperativeHandle, useRef } from 'react';
import { useLiveFrame } from './useLiveTime';
import type { ReviewClock } from './ReviewVideoPanel';
import type { Effect } from '../services/comp/model';
import { drawBehind, drawMasks } from '../services/clipMaskDraw';
import type { V1Backdrop } from '../services/v1Fx';
import { masksMove, type PathMask } from '../services/clipMasks';
import { drawEffects, effectsMove } from '../services/videoEffects';
import { drawJoin, type Join, type JoinMoment } from '../services/joins';
import { watchHeld } from '../services/joinStills';

/*
 * Motion's effects on the video in the preview: the frame on screen drawn
 * again on a canvas laid exactly over it, with the effects on it. The MP4 has
 * the same frames through the same code (services/videoEffectPass.ts).
 */

export interface EffectSpan {
  start: number;
  end: number;
  effects: Effect[];
  /** Their clock at `start`. */
  from: number;
  /** A clip's masks, on its picture before its effects, with their own clock at `start` and how fast its file plays. */
  masks?: PathMask[];
  masksFrom?: number;
  speed?: number;
  /** V1's: what shows outside its masks. */
  bg?: V1Backdrop;
  /** A transition of both pictures over this stretch, drawn last: the other picture is `held`, null until it is read. */
  join?: { join: Join; at: (t: number) => JoinMoment; held: (w: number, h: number) => CanvasImageSource | null };
}
type Picture = HTMLVideoElement | HTMLImageElement;
type FrameVideo = HTMLVideoElement & { requestVideoFrameCallback?: (cb: (now: number, meta: { mediaTime: number }) => void) => number };

const isVideo = (p: Picture): p is HTMLVideoElement => p instanceof HTMLVideoElement;
const sizeOf = (p: Picture) => (isVideo(p) ? { w: p.videoWidth, h: p.videoHeight } : { w: p.naturalWidth, h: p.naturalHeight });

/** Slower than this a picture while playing, it is drawn smaller; paused it is always whole. */
const SLOW_MS = 24;
const LEAST = 0.35;

export interface VideoEffectsHandle {
  /** The canvas, while effects are on it: for what is drawn from the video's own picture after them. */
  picture: () => HTMLCanvasElement | null;
}

export const VideoEffects = React.forwardRef<
  VideoEffectsHandle,
  {
    spans: EffectSpan[];
    clock: ReviewClock;
    /** The video or picture on screen these go over. */
    video: () => Picture | null;
    /** The moment of its file V1 shows at a time (its masks go by the frame on screen). */
    moment?: (t: number) => number | null;
    /** A picture shown over the video now (a Smooth Cut's frame), taken instead of it. */
    over?: () => CanvasImageSource | null;
    /** Laid as the video is (a clip's size, place and crop), and see-through where the effects leave it so; else over all of the box, on black. */
    follow?: boolean;
  }
>(({ spans, clock, video, over, moment, follow = false }, handle) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const time = useRef(clock.currentTime);
  const watched = useRef<{ video: Picture; stop: () => void } | null>(null);
  /** What was drawn last: the frame, the size, the effects and their moment. */
  const last = useRef('');
  const frame = useRef(0);
  const scale = useRef(1);
  const cost = useRef(0);
  const hidden = useRef<Picture | null>(null);
  /** The moment of its file the frame on screen is. */
  const media = useRef<number | null>(null);
  useImperativeHandle(handle, () => ({ picture: () => (ref.current?.style.visibility === 'visible' ? ref.current : null) }), []);

  /** The video itself is not seen while its effects are: a part they made clear would show it. */
  const cover = (p: Picture | null) => {
    if (hidden.current === p) return;
    if (hidden.current) hidden.current.style.opacity = '';
    if (p) p.style.opacity = '0';
    hidden.current = p;
  };

  const draw = (t: number) => {
    time.current = t;
    const canvas = ref.current;
    if (!canvas) return;
    const p = video();
    watch(p);
    const on = spans.find((s) => t >= s.start && t < s.end);
    // The other picture of a transition soon to come is read ahead of it.
    for (const s of spans) if (s.join && s.start > t && s.start - t < 5) s.join.held(2, 2);
    const size = p ? sizeOf(p) : null;
    const hide = () => {
      canvas.style.visibility = 'hidden';
      last.current = '';
      cover(null);
    };
    if (!on || !p || !size?.w || p.style.visibility === 'hidden' || (isVideo(p) && p.readyState < 2)) return hide();
    // Its place and colours go with it every time; its picture only when there is another.
    if (follow) for (const k of ['width', 'aspectRatio', 'transform', 'clipPath', 'maskImage', 'maskSize'] as const) if (canvas.style[k] !== p.style[k]) canvas.style[k] = p.style[k];
    if (canvas.style.filter !== p.style.filter) canvas.style.filter = p.style.filter;
    // Between two frames the one before stays.
    if (isVideo(p) && p.seeking) return;
    const playing = clock.isPlaying;
    if (!playing) scale.current = 1;
    const wide = Math.min(size.w, Math.max(2, (p.offsetWidth || 640) * Math.min(2, window.devicePixelRatio || 1))) * scale.current;
    const w = Math.max(2, Math.round(wide));
    const h = Math.max(2, Math.round((wide * size.h) / size.w));
    const own = on.from + t - on.start;
    // The masks go by the frame on screen, which may be one off the clock while it plays: one stuck to a thing would shake against it.
    const clocked = (on.masksFrom ?? 0) + t - on.start;
    const now = playing && media.current !== null && moment ? moment(t) : null;
    const shownAt = !playing || media.current === null ? clocked : on.speed ? media.current / on.speed + 0.004 : now !== null ? clocked + media.current + 0.004 - now : clocked;
    const masked = Math.abs(shownAt - clocked) < 0.2 ? shownAt : clocked;
    const source = over?.() ?? p;
    const joined = on.join?.at(t);
    const held = on.join?.held(w, h) ?? null;
    // Nothing else on it, and the other picture not read yet: the cut as it is.
    if (on.join && !held && !on.effects.length && !on.masks) return hide();
    const key = `${joined ? `${joined.after}${joined.progress.toFixed(4)}${held ? 'h' : ''}${on.join!.join.made.id}${JSON.stringify(on.join!.join.p ?? '')}` : ''}|${w}x${h}|${isVideo(p) ? `${frame.current}|${playing ? '' : p.currentTime}` : ''}|${source === p ? '' : Math.round(t * 60)}|${effectsMove(on.effects) ? Math.round(own * 60) : ''}|${masksMove(on.masks) ? Math.round(masked * 120) : ''}`;
    if (key === last.current) return;
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const began = performance.now();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.filter = 'none';
    ctx.globalCompositeOperation = 'copy';
    ctx.drawImage(source, 0, 0, w, h);
    ctx.globalCompositeOperation = 'source-over';
    if (on.masks) drawMasks({ canvas, ctx }, on.masks, masked);
    drawEffects({ canvas, ctx }, on.effects, own);
    if (on.masks && on.bg)
      drawBehind({ canvas, ctx }, on.bg, () => {
        last.current = '';
        drawNow.current(time.current);
      });
    if (on.join && joined && held) drawJoin({ canvas, ctx }, held, on.join.join, joined);
    last.current = key;
    canvas.style.visibility = 'visible';
    cover(p);
    if (!playing) return;
    cost.current = cost.current * 0.8 + (performance.now() - began) * 0.2;
    if (cost.current > SLOW_MS && scale.current > LEAST) {
      scale.current = Math.max(LEAST, scale.current * 0.8);
      cost.current = 0;
    }
  };
  const drawNow = useRef(draw);
  drawNow.current = draw;
  const clockNow = useRef<() => number>(() => 0);
  clockNow.current = () => clock.getLiveTime?.() ?? clock.currentTime;

  /** Hears each frame the video puts on screen. */
  const watch = (p: Picture | null) => {
    if (watched.current?.video === p) return;
    watched.current?.stop();
    watched.current = null;
    media.current = null;
    if (!p) return;
    let gone = false;
    const landed = () => {
      frame.current++;
      drawNow.current(time.current);
    };
    const events = isVideo(p) ? ['seeked', 'loadeddata'] : ['load'];
    events.forEach((e) => p.addEventListener(e, landed));
    const tick = (_now?: number, meta?: { mediaTime: number }) => {
      if (gone) return;
      media.current = meta?.mediaTime ?? null;
      landed();
      (p as FrameVideo).requestVideoFrameCallback!(tick);
    };
    if (isVideo(p)) (p as FrameVideo).requestVideoFrameCallback?.(tick);
    watched.current = {
      video: p,
      stop: () => {
        gone = true;
        events.forEach((e) => p.removeEventListener(e, landed));
      },
    };
  };
  useEffect(
    () => () => {
      watched.current?.stop();
      watched.current = null;
      if (hidden.current) hidden.current.style.opacity = '';
      hidden.current = null;
    },
    []
  );
  useLiveFrame(clock.currentTime, clock.isPlaying, clock.getLiveTime, (t) => drawNow.current(t));
  // Another effect or setting while paused shows at once.
  useEffect(() => {
    last.current = '';
    drawNow.current(clock.getLiveTime?.() ?? clock.currentTime);
  }, [spans, clock.isPlaying]);
  // The other picture of a transition has been read.
  useEffect(
    () =>
      watchHeld(() => {
        last.current = '';
        drawNow.current(clockNow.current());
      }),
    []
  );
  useEffect(() => {
    const box = ref.current?.parentElement;
    if (!box) return;
    const observer = new ResizeObserver(() => drawNow.current(time.current));
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  return (
    <canvas
      ref={ref}
      data-video-effects=""
      aria-hidden="true"
      className={follow ? 'block max-w-none [grid-area:1/1] pointer-events-none' : 'absolute inset-0 w-full h-full rounded-[inherit] pointer-events-none bg-black'}
      style={{ visibility: 'hidden' }}
    />
  );
});
VideoEffects.displayName = 'VideoEffects';
