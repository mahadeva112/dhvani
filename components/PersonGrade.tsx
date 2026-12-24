import React, { useEffect, useMemo, useRef, useState } from 'react';
import { LookFilters } from './LookPanels';
import { useLiveFrame } from './useLiveTime';
import type { ReviewClock } from './ReviewVideoPanel';
import { PERSON_EDGE, PERSON_GROW, personBlurSigma, type PersonPass } from '../services/personLook';
import { cutPerson, frameAt, loadPersonCutout, maskStoreFor, personCutoutNow, personPicture, type PersonMask } from '../services/personCutout';

/*
 * Looks on the person alone, on what is behind them, and the background
 * blur, over a video in the preview: the video's own frame drawn again on
 * two canvases laid exactly over it, what is behind first and the person cut
 * out of the same frame on top, each with its own colours. The MP4 does the
 * same with the same cut (server/lib/personFilters.js).
 */

type Pass = PersonPass & { id: string; start: number; end: number };
type FrameVideo = HTMLVideoElement & { requestVideoFrameCallback?: (cb: (now: number, meta: { mediaTime: number }) => void) => number; cancelVideoFrameCallback?: (id: number) => void };

const sized = (canvas: HTMLCanvasElement, w: number, h: number) => {
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  return canvas.getContext('2d');
};
let small: HTMLCanvasElement | null = null;

/** What is behind the person, blurred: they are taken out first, so their colours never spread into it. */
const drawBlurred = (ctx: CanvasRenderingContext2D, video: CanvasImageSource, hole: HTMLCanvasElement | null, blur: number) => {
  const { width, height } = ctx.canvas;
  // Soft anyway: half the size is as good, and four times as quick.
  const w = Math.max(2, Math.round(width / 2));
  const h = Math.max(2, Math.round(height / 2));
  small ??= document.createElement('canvas');
  const s = sized(small, w, h);
  if (!s) return;
  const soft = `blur(${Math.max(0.3, personBlurSigma(blur) * height).toFixed(2)}px)`;
  s.globalCompositeOperation = 'copy';
  s.drawImage(video, 0, 0, w, h);
  ctx.globalCompositeOperation = 'copy';
  ctx.filter = soft;
  // A little past the edges, which would otherwise fade to clear.
  const edge = personBlurSigma(blur) * height * 2;
  ctx.drawImage(small, -edge, -edge, width + edge * 2, height + edge * 2);
  ctx.globalCompositeOperation = 'source-over';
  if (hole) {
    s.globalCompositeOperation = 'destination-out';
    s.drawImage(hole, 0, 0, w, h);
    // Laid over itself until what is left round them is solid.
    for (let n = 0; n < 4; n++) ctx.drawImage(small, 0, 0, width, height);
    s.globalCompositeOperation = 'source-over';
  }
  ctx.filter = 'none';
};

export const PersonGrade: React.FC<{
  passes: Pass[];
  clock: ReviewClock;
  /** The video on screen these go over. */
  video: () => HTMLVideoElement | null;
  /** Its address: its frames' kept cuts are shared with the texts behind the person. Without one the cuts are this clip's own. */
  url?: string | null;
  /** Grows as cuts are made ahead of play. */
  version?: number;
  /** A picture shown over the video now (a Smooth Cut's frame), taken instead of it. */
  over?: () => CanvasImageSource | null;
  /** Laid as the video is (a clip's size, place and crop), not over all of the box. */
  follow?: boolean;
  aspect?: number;
}> = ({ passes, clock, video, over, url = null, version = 0, follow = false, aspect }) => {
  const prefix = useRef(`pg${Math.random().toString(36).slice(2, 8)}`).current;
  const back = useRef<HTMLCanvasElement>(null);
  const front = useRef<HTMLCanvasElement>(null);
  const cut = useRef<{ video: HTMLVideoElement; at: number; mask: PersonMask | null } | null>(null);
  const cost = useRef(0);
  const [ready, setReady] = useState(0);
  const defs = useMemo(() => passes.flatMap((p) => (p.math ? [{ id: `${prefix}-${p.id}`, math: p.math }] : [])), [passes, prefix]);
  const time = useRef(clock.currentTime);
  const watched = useRef<{ video: FrameVideo; stop: () => void } | null>(null);
  const shownAt = useRef<number | null>(null);

  /** The person in the frame on screen: kept already, else cut now. A slow computer keeps the last cut for every other frame. */
  const maskOf = (v: HTMLVideoElement, at: number, fresh: boolean): PersonMask | null | undefined => {
    const store = url ? maskStoreFor(url) : null;
    const n = store ? frameAt(at, store.fps) : -1;
    const kept = store?.maskFor(n);
    if (kept !== undefined && store) return kept;
    const last = cut.current?.video === v ? cut.current : null;
    if (last && Math.abs(last.at - at) < 1e-4) return last.mask;
    if (!fresh) return last?.mask;
    if (clock.isPlaying && cost.current > 28 && last) {
      cost.current = 0;
      return last.mask;
    }
    const cutter = personCutoutNow();
    if (!cutter) {
      void loadPersonCutout().then(() => setReady((k) => k + 1)).catch(() => undefined);
      return last?.mask;
    }
    const began = performance.now();
    const mask = cutPerson(cutter, v, v.videoWidth, v.videoHeight);
    cost.current = performance.now() - began;
    if (store) store.set(n, mask);
    cut.current = { video: v, at, mask: store ? (store.maskFor(n) ?? mask) : mask };
    return cut.current.mask;
  };

  const draw = (t: number, fresh = false) => {
    time.current = t;
    const b = back.current;
    const f = front.current;
    if (!b || !f) return;
    const v = video() as FrameVideo | null;
    watch(v);
    const now = passes.filter((p) => t >= p.start && t < p.end);
    const hide = () => {
      b.style.visibility = f.style.visibility = 'hidden';
    };
    if (!now.length || !v || v.readyState < 2 || !v.videoWidth || v.style.visibility === 'hidden') return hide();
    if (v.seeking) return;
    const paused = !clock.isPlaying;
    const at = shownAt.current ?? v.currentTime;
    const mask = maskOf(v, at, fresh || paused);
    // Not cut yet: the picture as it is, never the wrong side coloured.
    if (mask === undefined) return hide();
    const wide = Math.min(v.videoWidth, Math.max(2, Math.round((v.offsetWidth || 640) * Math.min(2, window.devicePixelRatio || 1))));
    const w = wide;
    const h = Math.max(2, Math.round((wide * v.videoHeight) / v.videoWidth));
    if (follow) {
      for (const c of [b, f]) {
        for (const k of ['width', 'aspectRatio', 'transform', 'clipPath', 'maskImage', 'maskSize'] as const) if (c.style[k] !== v.style[k]) c.style[k] = v.style[k];
      }
    }
    const picture = over?.() ?? v;
    const hole = mask ? personPicture(mask, PERSON_EDGE, PERSON_GROW) : null;
    const blur = Math.max(0, ...now.map((p) => p.blur));
    const show = now.find((p) => p.show);
    const coloursOf = (side: 'person' | 'background') =>
      [v.style.filter, ...now.filter((p) => p.math && p.only === side).map((p) => `url(#${prefix}-${p.id})`), show ? (show.only === side ? 'sepia(1) saturate(4) brightness(1.15)' : 'grayscale(1) brightness(.35)') : ''].filter((x) => x && x !== 'none').join(' ');
    const behind = blur > 0 || Boolean(show) || now.some((p) => p.only === 'background' && p.math);
    if (behind) {
      const ctx = sized(b, w, h);
      if (ctx) {
        if (blur > 0) drawBlurred(ctx, picture, hole, blur);
        else {
          ctx.globalCompositeOperation = 'copy';
          ctx.drawImage(picture, 0, 0, w, h);
        }
      }
      const css = coloursOf('background');
      if (b.style.filter !== css) b.style.filter = css;
    }
    b.style.visibility = behind ? 'visible' : 'hidden';
    const ctx = hole ? sized(f, w, h) : null;
    if (ctx && hole) {
      ctx.globalCompositeOperation = 'copy';
      ctx.drawImage(picture, 0, 0, w, h);
      ctx.globalCompositeOperation = 'destination-in';
      ctx.imageSmoothingQuality = paused ? 'high' : 'low';
      ctx.drawImage(hole, 0, 0, w, h);
      const css = coloursOf('person');
      if (f.style.filter !== css) f.style.filter = css;
    }
    f.style.visibility = ctx ? 'visible' : 'hidden';
  };
  const drawNow = useRef(draw);
  drawNow.current = draw;

  /** Draws with each frame the video presents, so the cut is of the very frame on screen. */
  const watch = (v: FrameVideo | null) => {
    if (watched.current?.video === v) return;
    watched.current?.stop();
    watched.current = null;
    shownAt.current = null;
    if (!v) return;
    let gone = false;
    const landed = () => {
      shownAt.current = null;
      drawNow.current(time.current, true);
    };
    v.addEventListener('seeked', landed);
    v.addEventListener('loadeddata', landed);
    const tick = (_now: number, meta: { mediaTime: number }) => {
      if (gone) return;
      shownAt.current = meta.mediaTime;
      drawNow.current(time.current, true);
      v.requestVideoFrameCallback!(tick);
    };
    v.requestVideoFrameCallback?.(tick);
    watched.current = {
      video: v,
      stop: () => {
        gone = true;
        v.removeEventListener('seeked', landed);
        v.removeEventListener('loadeddata', landed);
      },
    };
  };
  useEffect(
    () => () => {
      watched.current?.stop();
      watched.current = null;
    },
    []
  );
  // The clock moves which looks are on; a video that says its frames draws on those instead.
  useLiveFrame(clock.currentTime, clock.isPlaying, clock.getLiveTime, (t) => {
    time.current = t;
    if (!clock.isPlaying || !watched.current?.video.requestVideoFrameCallback || !passes.some((p) => t >= p.start && t < p.end)) draw(t);
  });
  useEffect(() => draw(clock.getLiveTime?.() ?? clock.currentTime, !clock.isPlaying), [passes, ready, version, clock.isPlaying]);
  useEffect(() => {
    const box = back.current?.parentElement;
    if (!box) return;
    const observer = new ResizeObserver(() => drawNow.current(time.current));
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  const place = follow ? 'block max-w-none [grid-area:1/1] pointer-events-none' : 'absolute inset-0 w-full h-full rounded-[inherit] pointer-events-none';
  return (
    <>
      {defs.length > 0 && <LookFilters defs={defs} aspect={aspect} />}
      <canvas ref={back} data-person="behind" aria-hidden="true" className={place} style={{ visibility: 'hidden' }} />
      <canvas ref={front} data-person="person" aria-hidden="true" className={place} style={{ visibility: 'hidden' }} />
    </>
  );
};
