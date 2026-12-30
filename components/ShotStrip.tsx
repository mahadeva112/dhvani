import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { shotAt, type Shot } from '../services/shots';
import { formatTimecode } from './TimelineControls';
import { useLiveFrame } from './useLiveTime';
import type { ReviewClock } from './ReviewVideoPanel';

/*
 * The Color page's strip (Resolve's clips): V1 shot by shot in place of the
 * timeline. A click goes to the shot and works on its look; a dot marks the
 * ones that have one.
 */

const TILE = 100;
const GAP = 8;
const STEP = TILE + GAP;
const PAD = 10;

export const ShotStrip: React.FC<{
  shots: Shot[];
  /** A still near a time of the timeline. */
  still: (t: number) => string | undefined;
  clock: ReviewClock;
  leadIn: number;
  onShot: (shot: Shot) => void;
}> = ({ shots, still, clock, leadIn, onShot }) => {
  const box = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ from: 0, count: 24 });
  const [current, setCurrent] = useState(() => shotAt(shots, clock.currentTime));
  useLiveFrame(clock.currentTime, clock.isPlaying, clock.getLiveTime, (t) => {
    const at = shotAt(shots, t);
    setCurrent((was) => (was === at ? was : at));
  });
  useLayoutEffect(() => setCurrent(shotAt(shots, clock.currentTime)), [shots, clock.currentTime]);
  // Only the shots in sight are drawn: an hour can have hundreds.
  const measure = () => {
    const el = box.current;
    if (!el) return;
    const from = Math.max(0, Math.floor((el.scrollLeft - PAD) / STEP) - 4);
    const count = Math.ceil(el.clientWidth / STEP) + 8;
    setView((was) => (was.from === from && was.count === count ? was : { from, count }));
  };
  useEffect(() => {
    measure();
    const watch = new ResizeObserver(measure);
    if (box.current) watch.observe(box.current);
    return () => watch.disconnect();
  }, []);
  // The shot being shown stays in sight.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const left = PAD + current * STEP;
    if (left < el.scrollLeft + STEP || left + STEP * 2 > el.scrollLeft + el.clientWidth) el.scrollTo({ left: Math.max(0, left - el.clientWidth / 2 + STEP / 2), behavior: clock.isPlaying ? 'auto' : 'smooth' });
  }, [current, clock.isPlaying]);
  return (
    <section aria-label="Shots" className="shrink-0 border-t border-black bg-slate-950">
      <div
        ref={box}
        onScroll={measure}
        onWheel={(e) => {
          if (box.current && Math.abs(e.deltaY) > Math.abs(e.deltaX)) box.current.scrollLeft += e.deltaY;
        }}
        className="overflow-x-auto overflow-y-hidden custom-scrollbar"
      >
        <div className="relative h-[72px]" style={{ width: PAD * 2 + shots.length * STEP - GAP }}>
          {shots.slice(view.from, view.from + view.count).map((shot, k) => {
            const n = view.from + k;
            const on = n === current;
            const src = still(shot.start + Math.min(1, (shot.end - shot.start) / 2));
            return (
              <button
                key={`${n}-${shot.start}`}
                type="button"
                aria-pressed={on}
                onClick={() => onShot(shot)}
                title={`Shot ${n + 1} · ${formatTimecode(shot.start + leadIn)} · ${(shot.end - shot.start).toFixed(1)} s · ${shot.look ? 'has a look' : 'no look yet'}`}
                className="absolute top-[7px] text-left cursor-default outline-none group"
                style={{ left: PAD + n * STEP, width: TILE }}
              >
                <span className={`relative block h-[44px] rounded-[3px] bg-slate-800 bg-cover bg-center ${on ? 'outline-2 outline-white' : 'outline-1 outline-transparent group-hover:outline-slate-500'} group-focus-visible:outline-indigo-400`} style={src ? { backgroundImage: `url(${src})` } : undefined}>
                  {shot.look && <span aria-hidden="true" className="absolute right-1 top-1 w-[7px] h-[7px] rounded-full bg-indigo-300 ring-1 ring-black/50" />}
                </span>
                <span className={`mt-1 flex justify-between font-mono text-[10px] leading-none tabular-nums ${on ? 'text-white' : 'text-slate-400'}`}>
                  <span>{String(n + 1).padStart(2, '0')}</span>
                  <span>{formatTimecode(shot.start + leadIn).slice(3)}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
};
