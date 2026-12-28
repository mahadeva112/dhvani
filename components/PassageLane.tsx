import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { leastPassage, nearness, passageIds, passageRuns, passageSeams, usualLine, type Run, type Span } from '../services/farView';
import { drawCentreLine, drawPeaks, type Peaks } from '../services/waveform';
import { drawTogether, sizeChanged } from './drawTogether';
import { clipColoursOf, mixHex, type TrackTone } from './lineColors';

/** Under this many px, what lies between two clips is too narrow to see as a gap. */
const GAP_PX = 3;

/** The width of `ref`'s element, kept as it changes; 0 until it is there. */
const useWidthOf = (ref: React.RefObject<HTMLElement | null>) => {
  const [width, setWidth] = useState(0);
  const watched = useRef<HTMLElement | null>(null);
  const observer = useRef<ResizeObserver | null>(null);
  // Every draw: the element can come later than the component (the lanes wait for the dub).
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === watched.current) return;
    observer.current?.disconnect();
    watched.current = el;
    if (!el) return;
    setWidth(el.clientWidth);
    observer.current = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.current.observe(el);
  });
  useEffect(
    () => () => {
      observer.current?.disconnect();
      watched.current = null;
    },
    []
  );
  return width;
};

export type FarView = {
  /** 0 from afar to 1 near, where every line is drawn by itself (services/farView.ts). */
  near: number;
  /** Too far out for a line to be seen by itself: lines are joined, and none is trimmed or dragged. */
  far: boolean;
  /** The passage of line `index` at this zoom; what is no line (a negative index) is one of its own. */
  passageOf: (index: number) => number;
  /** The least pause that shows as a gap (s). */
  gap: number;
};

/** How the timeline draws its lines at this zoom, the same for every lane on it. `lines` are the original's, by their index. */
export const useFarView = (lines: Span[], windowSeconds: number, lanes: React.RefObject<HTMLElement | null>): FarView => {
  const width = useWidthOf(lanes);
  const usual = useMemo(() => usualLine(lines), [lines]);
  const seams = useMemo(() => passageSeams(lines), [lines]);
  const near = nearness(usual, windowSeconds, width);
  const least = leastPassage(near, windowSeconds, width);
  const ids = useMemo(() => passageIds(seams, least), [seams, least]);
  const passageOf = useCallback((index: number) => ids[index] ?? -1 - Math.abs(index), [ids]);
  const gap = width > 0 ? (GAP_PX * windowSeconds) / width : 0;
  return useMemo(() => ({ near, far: near < 1, passageOf, gap }), [near, passageOf, gap]);
};

/** A line, or a part of one, on a lane seen from afar. */
export type PassagePart = Span & {
  /** Its line's own colour; null keeps the track's (Clip colours: DaVinci green, or by speaker). */
  hue: string | null;
  /** Its line's index, for its passage. */
  line: number;
  /** In place of the lane's: a clip of the original among the dub's. */
  tone?: TrackTone;
  /** Muted, or left out by a line being pointed at: drawn faint. */
  faint?: boolean;
  /** With a sound of its own: where in it the part starts, how fast it plays, and its level at a time (s) into the part. */
  sound?: { data: Peaks | null; at: number; rate: number; gain?: (t: number) => number };
};

const kindOf = (p: PassagePart) => `${p.tone?.wave ?? ''}${p.faint ? '|faint' : ''}`;

/** The clips a lane shows: its parts joined by passage. */
export const passageClips = <T extends PassagePart>(parts: T[], view: FarView): Run<T>[] => passageRuns<T>(parts, (p) => view.passageOf(p.line), view.gap, kindOf);

/**
 * A lane's lines as clips for [from, from + span]: each passage one body in
 * the track's colour with its wave in two layers, the peaks pale and the
 * average bright, turning into each line's own colours as `view.near` goes to 1.
 * `data` is the lane's own sound; parts with a `sound` draw that instead.
 */
export const PassageLane: React.FC<{
  parts: PassagePart[];
  view: FarView;
  tone: TrackTone;
  from: number;
  span: number;
  data?: Peaks | null;
  /** The lane's sound outside every line. */
  gapColor?: string;
  /** Room at a clip's foot for its name (px), once lines stand by themselves. */
  band?: number;
  /** Drawn quieter: the original beside the dub. */
  quiet?: number;
  className?: string;
  style?: React.CSSProperties;
}> = React.memo(({ parts, view, tone, from, span, data = null, gapColor, band = 0, quiet = 1, className = 'inset-0 w-full h-full', style }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState(0);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const observer = new ResizeObserver(() => sizeChanged(canvas) && setSize((n) => n + 1));
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);
  const clips = useMemo(() => passageClips(parts, view), [parts, view]);
  const { near } = view;
  // Before the frame is painted: the canvas moves with `from` and must never show the stretch it held before.
  useLayoutEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    return drawTogether(canvas, (w, h) => {
      if (!w || !h || span <= 0) return;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const x = (t: number) => ((t - from) / span) * w;
      const foot = band * near;
      const top = 3;
      const height = h - 6 - foot;
      if (height <= 0) return;
      if (data && gapColor) drawPeaks(ctx, data, { x: 0, y: top, w, h: height, from, to: from + span, style: gapColor });
      /** The wave's two layers over [a, b) seconds of the lane, `at` its place in the sound. */
      const wave = (sound: Peaks | null, a: number, b: number, at: number, rate: number, colour: string, gain?: (t: number) => number) => {
        const [t0, t1] = [Math.max(a, from), Math.min(b, from + span)];
        if (!sound || t1 <= t0) return;
        const o = { x: x(t0), y: top, w: x(t1) - x(t0), h: height, from: at + (t0 - a) * rate, to: at + (t1 - a) * rate, ...(gain && { gain: (t: number) => gain((t - at) / rate) }) };
        drawPeaks(ctx, sound, { ...o, style: () => ({ color: colour, alpha: quiet * (0.36 + 0.64 * near) }) });
        if (near < 1) drawPeaks(ctx, sound, { ...o, mean: true, style: () => ({ color: colour, alpha: quiet }) });
      };
      clips.forEach((clip, k) => {
        if (clip.to < from || clip.from > from + span) return;
        const next = clips[k + 1];
        const a = Math.round(x(clip.from) * dpr) / dpr;
        // Two px between passages, so each stands by itself; near, the lines' own pauses do that.
        const end = next && view.far ? Math.min(x(clip.to), x(next.from) - 2 * (1 - near)) : x(clip.to);
        const b = Math.max(a + 1, Math.round(end * dpr) / dpr);
        const { hue, tone: ownTone = tone, faint } = clip.items[0];
        const own = hue ? clipColoursOf(hue) : null;
        ctx.save();
        ctx.globalAlpha = faint ? 0.35 : 1;
        ctx.beginPath();
        ctx.roundRect(a, 1, b - a, h - 2, Math.min(4 - 3 * near, (b - a) / 2));
        ctx.fillStyle = own ? mixHex(ownTone.body, own.body, near) : ownTone.body;
        ctx.fill();
        ctx.clip();
        if (foot > 0) {
          ctx.fillStyle = own ? own.band : 'rgba(0,0,0,0.25)';
          ctx.save();
          ctx.globalAlpha *= near;
          ctx.fillRect(a, h - 1 - foot, b - a, foot);
          ctx.restore();
        }
        drawCentreLine(ctx, { x: a, y: top, w: b - a, h: height, color: 'rgba(255,255,255,0.14)' });
        let last = clip.from;
        clip.items.forEach((part, i) => {
          const colour = part.hue ? mixHex(ownTone.wave, clipColoursOf(part.hue).wave, near) : ownTone.wave;
          if (part.sound) return wave(part.sound.data, part.from, part.to, part.sound.at, part.sound.rate, colour, part.sound.gain);
          // The lane's own sound goes on through the short pauses between a passage's lines.
          const until = i < clip.items.length - 1 ? Math.max(last, clip.items[i + 1].from) : clip.to;
          wave(data, last, until, last, 1, colour);
          last = until;
        });
        ctx.restore();
      });
    });
  }, [clips, data, from, span, size, tone, near, view.far, gapColor, band, quiet]);
  return <canvas ref={ref} aria-hidden="true" className={`absolute pointer-events-none ${className}`} style={style} />;
});
