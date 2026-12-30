import React, { useEffect, useRef, useState } from 'react';
import { METER_FLOOR, dbOf, liveLevels, loudnessLog, meterFall, meterPlace, type LevelsOut } from '../services/soundMonitor';

/*
 * Meters that move at every frame. What is heard comes from the player's own
 * sums thirty times a second (services/soundWorklet.ts); the bar rises at once
 * and falls by itself in between.
 */

const MARKS = [0, -5, -10, -15, -20, -30, -40, -50];
const HOLD_MS = 1400;

/** Runs `draw` at every frame while something sounds or still falls, and looks again a few times a second when nothing does. */
const useMeter = (count: number, read: (levels: LevelsOut) => number[], draw: (shown: number[], held: number[]) => void) => {
  const latest = useRef({ read, draw });
  latest.current = { read, draw };
  useEffect(() => {
    const shown = new Array<number>(count).fill(METER_FLOOR);
    const held = new Array<number>(count).fill(METER_FLOOR);
    const since = new Array<number>(count).fill(0);
    let last = performance.now();
    let frame = 0;
    let timer = 0;
    const tick = () => {
      const now = performance.now();
      const ms = Math.min(200, now - last);
      last = now;
      const peaks = latest.current.read(liveLevels.read(now));
      let still = true;
      for (let i = 0; i < count; i++) {
        const db = dbOf(peaks[i]);
        shown[i] = meterFall(shown[i], db, ms);
        if (db >= held[i]) {
          held[i] = db;
          since[i] = now;
        } else if (now - since[i] > HOLD_MS) held[i] = meterFall(held[i], db, ms);
        if (shown[i] > METER_FLOOR || held[i] > METER_FLOOR) still = false;
      }
      latest.current.draw(shown, held);
      if (still) timer = window.setTimeout(tick, 120);
      else frame = requestAnimationFrame(tick);
    };
    tick();
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [count]);
};

const FILL = 'linear-gradient(to top, #2f7d5c 0%, #4fb487 62%, #d9b04c 84%, #e0683f 96%, #e5484d 100%)';
/** One bar: the colours stay where they are, a cover comes down over them. */
const Bar = React.forwardRef<HTMLSpanElement, { className?: string }>(({ className = '' }, ref) => (
  <span ref={ref} className={`relative block overflow-hidden rounded-[1px] bg-[#0b0c0d] ${className}`}>
    <span aria-hidden="true" className="absolute inset-0" style={{ background: FILL }} />
    <span data-cover="" aria-hidden="true" className="absolute inset-0 bg-[#0b0c0d] origin-top" />
    <span data-held="" aria-hidden="true" className="absolute inset-0 translate-y-full"><span className="absolute inset-x-0 top-0 h-[2px] bg-slate-200" /></span>
  </span>
));
Bar.displayName = 'Bar';
const put = (bar: HTMLElement | null, shown: number, held: number) => {
  if (!bar) return;
  const cover = bar.querySelector<HTMLElement>('[data-cover]')!;
  const line = bar.querySelector<HTMLElement>('[data-held]')!;
  cover.style.transform = `scaleY(${(1 - meterPlace(shown)).toFixed(4)})`;
  line.style.transform = held > METER_FLOOR ? `translateY(${((1 - meterPlace(held)) * 100).toFixed(2)}%)` : 'translateY(100%)';
};

/** One track's bar, beside its fader. */
export const TrackMeter: React.FC<{ track: keyof LevelsOut['tracks']; className?: string }> = ({ track, className }) => {
  const bar = useRef<HTMLSpanElement>(null);
  useMeter(1, (l) => [l.tracks[track]], (shown, held) => put(bar.current, shown[0], held[0]));
  return <Bar ref={bar} className={className} />;
};

/** What is heard, left and right: the mixer's own strip. */
export const SideMeters: React.FC = () => {
  const left = useRef<HTMLSpanElement>(null);
  const right = useRef<HTMLSpanElement>(null);
  useMeter(2, (l) => l.sides, (shown, held) => {
    put(left.current, shown[0], held[0]);
    put(right.current, shown[1], held[1]);
  });
  return (
    <span className="vs-sides" title="What is heard now, left and right">
      <Bar ref={left} className="vs-bar" />
      <Bar ref={right} className="vs-bar" />
    </span>
  );
};

/** What is heard, left and right, with its loudness: always beside the timeline, as Resolve's. */
export const MainMeter: React.FC<{ onOpen: () => void }> = ({ onOpen }) => {
  const left = useRef<HTMLSpanElement>(null);
  const right = useRef<HTMLSpanElement>(null);
  const [over, setOver] = useState(false);
  const [now, setNow] = useState(-Infinity);
  useMeter(2, (l) => l.sides, (shown, held) => {
    put(left.current, shown[0], held[0]);
    put(right.current, shown[1], held[1]);
    if (Math.max(...held) >= -0.05) setOver(true);
  });
  useEffect(() => {
    const timer = window.setInterval(() => setNow(loudnessLog.now), 250);
    return () => window.clearInterval(timer);
  }, []);
  const loud = Number.isFinite(now) ? now.toFixed(1).replace('-', '−') : '−∞';
  return (
    <section aria-label="Meter" className="shrink-0 w-[58px] flex flex-col items-stretch border-l border-black bg-slate-900 py-1.5" onDoubleClick={onOpen}>
      <button
        type="button"
        onClick={() => setOver(false)}
        disabled={!over}
        title={over ? 'It went over 0 dB: the MP4 may crackle there. Click to clear' : 'Lights when it goes over 0 dB'}
        aria-label={over ? 'Over 0 dB: clear' : 'Not over 0 dB'}
        className={`self-end mr-2 w-[22px] h-[5px] mb-1 rounded-[1px] cursor-default ${over ? 'bg-rose-500' : 'bg-slate-800'}`}
      />
      <div className="flex-1 min-h-0 flex gap-[3px] pr-2 pl-1" title="What is heard now, as the MP4 will have it: left and right, dB · double-click for the mixer">
        <span aria-hidden="true" className="relative flex-1 font-mono text-[10px] leading-none text-slate-500 [container-type:size]">
          {MARKS.map((db) => (
            <span key={db} className={`absolute right-1 ${db === 0 ? '' : '-translate-y-1/2'} ${db % 10 ? '[@container_(max-height:170px)]:hidden' : ''} ${db === -30 || db === -50 ? '[@container_(max-height:120px)]:hidden' : ''}`} style={{ top: `${(1 - meterPlace(db)) * 100}%` }}>
              {String(db).replace('-', '')}
            </span>
          ))}
        </span>
        <Bar ref={left} className="w-[9px]" />
        <Bar ref={right} className="w-[9px]" />
      </div>
      <button type="button" onClick={onOpen} title="Loudness of the last three seconds, LUFS · click for the mixer" className="mt-1.5 flex flex-col items-center cursor-default text-slate-300 hover:text-white">
        <span className="font-mono text-[11px] leading-none tabular-nums">{loud}</span>
        <span className="text-[10px] leading-none mt-1 text-slate-500">LUFS</span>
      </button>
    </section>
  );
};
