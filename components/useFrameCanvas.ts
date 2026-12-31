import { useCallback, useEffect, useRef } from 'react';

/*
 * A video shown through a canvas. With two playing <video> elements in sight
 * Chrome slows the whole page to 30 pictures a second (it takes them for a
 * video call), whatever their size, and the playhead and the timeline with
 * them (measured 2026-12-30: 30, and 60 with one of them drawn like this).
 * So V1 alone stays a <video>; a clip over it plays hidden, and each frame it
 * hands on is drawn here, once.
 */

/** The canvas's width for a video `natural` wide shown `seen` pixels wide: sharp, never more than the file has, and not changed for a small difference. */
export const frameWidth = (now: number, seen: number, natural: number) => {
  const want = Math.min(natural, Math.max(64, Math.ceil(seen)));
  if (now > 0 && now <= natural && now >= Math.min(natural, want) && now <= want * 1.8) return now;
  return Math.min(natural, Math.ceil(want * 1.15));
};

/** `paint`: draws a frame (`w` by `h`) itself, coloured; false leaves it to the page. */
export const useFrameCanvas = (video: React.RefObject<HTMLVideoElement | null>, isPlaying: boolean, url: string | null, paint?: (ctx: CanvasRenderingContext2D, frame: HTMLVideoElement, w: number, h: number) => boolean) => {
  const painter = useRef(paint);
  painter.current = paint;
  const canvas = useRef<HTMLCanvasElement>(null);
  const playing = useRef(isPlaying);
  playing.current = isPlaying;
  const draw = useCallback(() => {
    const v = video.current;
    const c = canvas.current;
    if (!v || !c || v.readyState < 2 || !v.videoWidth) return;
    // Stopped, it is as sharp as the file: the viewer may be zoomed in on it.
    const seen = playing.current ? c.getBoundingClientRect().width * (window.devicePixelRatio || 1) : v.videoWidth;
    const w = frameWidth(c.width, seen, v.videoWidth);
    const h = Math.max(1, Math.round((w * v.videoHeight) / v.videoWidth));
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    const ctx = c.getContext('2d');
    if (!ctx) return;
    // A file with clear parts (a nested timeline) must not keep the frame before under it.
    ctx.clearRect(0, 0, w, h);
    ctx.imageSmoothingQuality = 'high';
    if (!painter.current?.(ctx, v, w, h)) ctx.drawImage(v, 0, 0, w, h);
  }, [video]);
  useEffect(() => {
    const v = video.current;
    if (!v || !url) return;
    let id = 0;
    const each = () => {
      draw();
      id = v.requestVideoFrameCallback(each);
    };
    id = v.requestVideoFrameCallback(each);
    // The frame a seek or a load lands on, should its callback have come before the canvas was there.
    v.addEventListener('seeked', draw);
    v.addEventListener('loadeddata', draw);
    draw();
    return () => {
      v.cancelVideoFrameCallback(id);
      v.removeEventListener('seeked', draw);
      v.removeEventListener('loadeddata', draw);
    };
  }, [video, url, draw]);
  useEffect(() => {
    if (!isPlaying) draw();
  }, [isPlaying, draw]);
  return { canvas, draw };
};
