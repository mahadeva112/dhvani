import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { SyncTake } from '../services/syncTakesService';

/** Peaks read of each take: more than any width of the retake window draws. */
const PEAKS = 480;
/** A bar and the gap after it, in pixels: whole ones, so bars stay sharp. */
const BAR = 2;
const STEP = 3;

/** The loudest sample in each of `bars` stretches, 0 to 1 of the loudest of all: read from the bank (a plain 44-byte WAV header). */
const readPeaks = async (bankBlob: Blob, start: number, length: number, float: boolean, bars = PEAKS) => {
  const bytes = float ? 4 : 2;
  const from = 44 + start * bytes;
  const buffer = await bankBlob.slice(from, from + length * bytes).arrayBuffer();
  const data = float ? new Float32Array(buffer) : new Int16Array(buffer);
  const full = float ? 1 : 32768;
  const peaks: number[] = [];
  for (let b = 0; b < bars; b++) {
    let top = 0;
    const end = Math.min(data.length, Math.floor(((b + 1) * data.length) / bars));
    for (let i = Math.floor((b * data.length) / bars); i < end; i++) top = Math.max(top, Math.abs(data[i]) / full);
    peaks.push(top);
  }
  const loudest = Math.max(...peaks, 1e-4);
  return peaks.map((p) => p / loudest);
};

/** The samples of a take its wave shows: all of it, or only what is said, from the first word to the end of the last. */
export const drawnSpan = (take: Pick<SyncTake, 'bankStart' | 'length' | 'lead' | 'speech' | 'cuts' | 'chunks'>, sampleRate: number, spoken: boolean) => {
  if (!spoken) return { start: take.bankStart, length: take.length };
  const lead = Math.min(take.length, Math.max(0, Math.round(take.lead * sampleRate)));
  // Sync's own take may have pauses cut out in the dub, so what is said ends later in its samples than `speech` says.
  const whole = take.cuts.length > 0 || Boolean(take.chunks?.length);
  const length = whole ? take.length - lead : Math.min(take.length - lead, Math.round(take.speech * sampleRate));
  return { start: take.bankStart + lead, length: Math.max(1, length) };
};

/** A stretch of the bank as peaks; the old ones stay until the new ones are read, so a wave never blinks out. */
export const usePeaks = (bankBlob: Blob | null | undefined, span: { start: number; length: number } | null, float: boolean) => {
  const [peaks, setPeaks] = useState<number[] | null>(null);
  useEffect(() => {
    if (!bankBlob || !span) return setPeaks(null);
    let live = true;
    readPeaks(bankBlob, span.start, span.length, float).then(
      (p) => live && setPeaks(p),
      () => {}
    );
    return () => {
      live = false;
    };
  }, [bankBlob, span?.start, span?.length, float]);
  return peaks;
};

const COLOURS = {
  quiet: { bar: '#747782', heard: '#dcdde1' },
  dub: { bar: '#8b97f0', heard: '#d3d9ff' },
  dim: { bar: '#5a5d66', heard: '#dcdde1' },
};

/**
 * A take's sound as thin bars, `share` of the width long, so takes drawn over
 * one another keep one time scale. `clock` says how much of it has been heard
 * while it plays, 0 to 1. `hot` lights the words picked in it.
 */
export const TakeWave: React.FC<{
  peaks: number[] | null;
  share?: number;
  tone?: keyof typeof COLOURS;
  hot?: { from: number; to: number } | null;
  clock?: (() => number) | null;
}> = ({ peaks, share = 1, tone = 'quiet', hot = null, clock = null }) => {
  const canvas = useRef<HTMLCanvasElement>(null);
  const clockNow = useRef(clock);
  clockNow.current = clock;
  const playing = clock !== null;

  useLayoutEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const draw = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      const k = window.devicePixelRatio || 1;
      if (el.width !== Math.round(w * k) || el.height !== Math.round(h * k)) {
        el.width = Math.round(w * k);
        el.height = Math.round(h * k);
      }
      const g = el.getContext('2d');
      if (!g) return;
      g.setTransform(k, 0, 0, k, 0, 0);
      g.clearRect(0, 0, w, h);
      if (!peaks || !w) return;
      const long = w * share;
      const heard = clockNow.current ? clockNow.current() * long : 0;
      for (let x = 0; x + BAR <= long; x += STEP) {
        // The loudest of the peaks this bar stands for, so none is skipped in a narrow lane.
        const a = Math.floor((x / long) * peaks.length);
        const b = Math.max(a + 1, Math.floor(((x + STEP) / long) * peaks.length));
        let top = 0;
        for (let i = a; i < b && i < peaks.length; i++) top = Math.max(top, peaks[i]);
        const tall = Math.max(1.5, top * h * 0.94);
        const at = (x + BAR / 2) / long;
        g.fillStyle = hot && at >= hot.from && at <= hot.to ? '#a5b4fc' : x < heard ? COLOURS[tone].heard : COLOURS[tone].bar;
        g.fillRect(x, (h - tall) / 2, BAR, tall);
      }
      if (clockNow.current) {
        g.fillStyle = '#ffffff';
        g.fillRect(Math.min(long, heard), 0, 1, h);
      }
    };
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(el);
    let frame = 0;
    const tick = () => {
      draw();
      frame = requestAnimationFrame(tick);
    };
    if (playing) frame = requestAnimationFrame(tick);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [peaks, share, tone, hot?.from, hot?.to, playing]);

  return <canvas ref={canvas} aria-hidden="true" className="absolute inset-0 w-full h-full" />;
};
