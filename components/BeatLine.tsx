import React from 'react';
import type { BeatMark } from '../services/musicBeats';
import type { TimelineZoom } from './TimelineControls';

/** Marks nearer than this would run together: then only the bars', then every second bar's and so on. */
const NEAR_PX = 6;

/** The music's beats at the foot of the ruler: a short line each, a longer one where a bar opens. */
export const BeatLine: React.FC<{ marks: BeatMark[]; zoom: TimelineZoom; ahead: number; behind: number; /** The render cache's line is under them. */ low?: boolean }> = ({ marks, zoom, ahead, behind, low = false }) => {
  const { windowStart, windowSeconds } = zoom;
  const width = typeof window === 'undefined' ? 1200 : window.innerWidth * 0.8;
  const px = (list: BeatMark[]) => (list.length < 2 ? Infinity : ((list[list.length - 1].t - list[0].t) / (list.length - 1) / windowSeconds) * width);
  const near = marks.filter((m) => m.t > windowStart - behind && m.t < windowStart + windowSeconds + ahead);
  const bars = near.filter((m) => m.bar);
  const every = Math.max(1, Math.ceil(NEAR_PX / Math.max(0.01, px(bars))));
  const shown = px(near) >= NEAR_PX ? near : bars.filter((_, n) => n % every === 0);
  return (
    <div ref={zoom.strip} data-beats="" className="absolute inset-0 pointer-events-none">
      {shown.map((m) => (
        <span key={m.t} data-bar={m.bar || undefined} className={`absolute w-px -ml-px ${low ? 'bottom-[3px]' : 'bottom-0'} ${m.bar ? 'h-[10px] bg-indigo-300' : 'h-[5px] bg-indigo-400'}`} style={{ left: `${((m.t - windowStart) / windowSeconds) * 100}%` }} />
      ))}
    </div>
  );
};
