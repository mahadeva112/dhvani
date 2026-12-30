import React, { useMemo } from 'react';
import type { CacheSpan } from '../services/renderCache';
import type { TimelineZoom } from './TimelineControls';

const SAID = { ready: 'Ready: it plays from a file made for it', making: 'Being made ready', todo: 'Heavy to play: it is made ready while you do nothing here' } as const;

/** The render cache on the ruler, as Resolve's: red where a heavy stretch is still to be made, blue where it plays from its file. Stretches of one kind side by side are one line. */
export const CacheLine: React.FC<{ spans: CacheSpan[]; zoom: TimelineZoom; ahead: number; behind: number }> = ({ spans, zoom, ahead, behind }) => {
  const lines = useMemo(() => {
    const out: CacheSpan[] = [];
    for (const s of [...spans].sort((a, b) => a.start - b.start)) {
      const last = out[out.length - 1];
      if (last && last.state === s.state && s.state !== 'making' && s.start <= last.end + 0.02) last.end = Math.max(last.end, s.end);
      else out.push({ ...s });
    }
    return out;
  }, [spans]);
  const { windowStart, windowSeconds } = zoom;
  const pct = (t: number) => ((t - windowStart) / windowSeconds) * 100;
  return (
    <div ref={zoom.strip} data-cache-line="" className="absolute inset-0 pointer-events-none">
      {lines
        .filter((s) => s.end > windowStart - behind && s.start < windowStart + windowSeconds + ahead)
        .map((s) => (
          <span key={`${s.start}-${s.state}`} data-state={s.state} title={SAID[s.state]} className={`absolute bottom-0 h-[3px] overflow-hidden ${s.state === 'ready' ? 'bg-indigo-400' : 'bg-[#a83d3d]'}`} style={{ left: `${pct(s.start)}%`, width: `${((s.end - s.start) / windowSeconds) * 100}%` }}>
            {s.state === 'making' && <span className="absolute inset-y-0 left-0 bg-indigo-400 transition-[width]" style={{ width: `${(s.share ?? 0) * 100}%` }} />}
          </span>
        ))}
    </div>
  );
};
