import React, { useCallback, useEffect, useRef, useState } from 'react';

/** One side of a comparison: its samples, and how loud to play them. */
export interface Side {
  samples: Float32Array;
  rate: number;
  gain: number;
}
export type Which = 'before' | 'after';

/** RMS of what is said in it, pauses left out, for playing two sounds as loud as each other. */
export const levelOf = (samples: Float32Array) => {
  let sum = 0;
  let count = 0;
  for (const s of samples) {
    if (Math.abs(s) < 0.01) continue;
    sum += s * s;
    count++;
  }
  return count > 0 ? Math.sqrt(sum / count) : 0;
};

/**
 * Plays a line (or a recording) before and after its voice was changed. Both
 * run at once and only one is heard, so changing between them never loses the
 * place. Stops when the sides change and when the window closes.
 */
export const usePlayer = (before: Side | null, after: Side | null, which: Which) => {
  const [playing, setPlaying] = useState(false);
  const [at, setAt] = useState(0);
  const context = useRef<AudioContext | null>(null);
  const run = useRef<{ nodes: AudioBufferSourceNode[]; gains: Partial<Record<Which, GainNode>>; started: number; from: number; frame: number } | null>(null);
  const heard = useRef(which);
  heard.current = which;
  const seconds = Math.max(before ? before.samples.length / before.rate : 0, after ? after.samples.length / after.rate : 0);
  const levels = { before: before?.gain ?? 0, after: after?.gain ?? 0 };
  const levelsRef = useRef(levels);
  levelsRef.current = levels;

  const stop = useCallback(() => {
    const now = run.current;
    run.current = null;
    if (now) {
      cancelAnimationFrame(now.frame);
      for (const node of now.nodes) {
        node.onended = null;
        node.stop();
      }
    }
    setPlaying(false);
  }, []);

  const play = useCallback(
    async (from = 0) => {
      stop();
      if (seconds <= 0) return;
      const ctx = (context.current ??= new AudioContext());
      await ctx.resume();
      const nodes: AudioBufferSourceNode[] = [];
      const gains: Partial<Record<Which, GainNode>> = {};
      const start = ctx.currentTime + 0.02;
      for (const [name, side] of [['before', before], ['after', after]] as const) {
        if (!side || side.samples.length === 0) continue;
        const buffer = ctx.createBuffer(1, side.samples.length, side.rate);
        buffer.copyToChannel(side.samples as Float32Array<ArrayBuffer>, 0);
        const node = ctx.createBufferSource();
        node.buffer = buffer;
        const gain = ctx.createGain();
        gain.gain.value = heard.current === name ? side.gain : 0;
        node.connect(gain).connect(ctx.destination);
        node.start(start, Math.min(from, buffer.duration));
        nodes.push(node);
        gains[name] = gain;
      }
      const tick = () => {
        const now = run.current;
        if (!now) return;
        const place = now.from + Math.max(0, ctx.currentTime - now.started);
        if (place >= seconds) {
          stop();
          setAt(0);
          return;
        }
        setAt(place);
        now.frame = requestAnimationFrame(tick);
      };
      run.current = { nodes, gains, started: start, from, frame: 0 };
      setPlaying(true);
      run.current.frame = requestAnimationFrame(tick);
    },
    [before, after, seconds, stop]
  );

  // Before or After, from the same moment, without a click.
  useEffect(() => {
    const now = run.current;
    const ctx = context.current;
    if (!now || !ctx) return;
    for (const name of ['before', 'after'] as const) now.gains[name]?.gain.setTargetAtTime(name === which ? levelsRef.current[name] : 0, ctx.currentTime, 0.005);
  }, [which]);

  useEffect(() => {
    setAt(0);
    return stop;
  }, [before, after, stop]);
  useEffect(
    () => () => {
      void context.current?.close();
      context.current = null;
    },
    []
  );

  return {
    playing,
    at,
    seconds,
    toggle: () => (playing ? stop() : void play(at)),
    stop,
    seek: (to: number) => {
      const place = Math.max(0, Math.min(seconds, to));
      setAt(place);
      if (playing) void play(place);
    },
  };
};

/** A sound's shape in bars, lit up to where it plays; a click plays from there. */
export const Wave: React.FC<{ side: Side | null; at: number; seconds: number; tone: 'before' | 'after'; onSeek: (seconds: number) => void; label: string; className?: string }> = ({ side, at, seconds, tone, onSeek, label, className = '' }) => {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const bars = React.useMemo(() => {
    const count = Math.floor(width / 3);
    if (!side || count < 1) return [];
    const size = side.samples.length / count;
    const step = Math.max(1, Math.floor(size / 200));
    const peaks = Array.from({ length: count }, (_, n) => {
      let peak = 0;
      for (let i = Math.floor(n * size); i < (n + 1) * size; i += step) peak = Math.max(peak, Math.abs(side.samples[i] ?? 0));
      return peak;
    });
    const top = Math.max(0.02, ...peaks);
    return peaks.map((p) => p / top);
  }, [side, width]);
  const lit = seconds > 0 ? Math.floor((at / seconds) * bars.length) : 0;
  useEffect(() => {
    const el = canvas.current;
    const g = el?.getContext('2d');
    if (!el || !g) return;
    const scale = window.devicePixelRatio || 1;
    const height = el.clientHeight;
    el.width = Math.round(width * scale);
    el.height = Math.round(height * scale);
    g.scale(scale, scale);
    const styles = getComputedStyle(el);
    const rest = styles.getPropertyValue(tone === 'after' ? '--color-indigo-400' : '--color-slate-500');
    const done = styles.getPropertyValue('--color-slate-100');
    bars.forEach((bar, n) => {
      const tall = Math.max(1.5, bar * (height - 2));
      g.fillStyle = n < lit ? done : rest;
      g.fillRect(n * 3, (height - tall) / 2, 2, tall);
    });
  }, [bars, lit, tone, width]);
  return (
    <canvas
      ref={canvas}
      role="slider"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={Math.round(seconds * 10) / 10}
      aria-valuenow={Math.round(at * 10) / 10}
      onClick={(e) => {
        const box = e.currentTarget.getBoundingClientRect();
        onSeek(((e.clientX - box.left) / box.width) * seconds);
      }}
      className={`block w-full ${className}`}
    />
  );
};
