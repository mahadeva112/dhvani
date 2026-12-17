import React, { useEffect, useRef } from 'react';

/** The meters' floor: quieter than this is the bottom of the bar. */
const FLOOR_DB = -48;
/** Marks on the scale, as Resolve's. */
const SCALE = [0, -6, -12, -24, -48];
/** How long the peak line holds before it falls (ms), and how fast it falls (dB a second). */
const HOLD_MS = 1200;
const FALL_DB_PER_S = 18;

const toDb = (peak: number) => (peak > 0 ? 20 * Math.log10(peak) : -Infinity);
/** 0 at the floor, 1 at 0 dB. */
const heightOf = (db: number) => Math.max(0, Math.min(1, (db - FLOOR_DB) / -FLOOR_DB));

type PeakReader = (() => number) | undefined;

/**
 * Mock A (2026-12-17): the Mix meters right of Video edit's timeline, as
 * Resolve's. One bar for the original and one for the dub (with the clips'
 * sound played live), as the app hears them after the faders, each with a
 * held peak line; under them the loudest peak of the two in dBFS, red when it
 * reaches 0 (a clip). They only read the player: nothing is changed or
 * rendered.
 */
export const MixMeters: React.FC<{ source?: PeakReader; synth?: PeakReader; isPlaying: boolean }> = ({ source, synth, isPlaying }) => {
  const bars = useRef<(HTMLSpanElement | null)[]>([]);
  const holds = useRef<(HTMLSpanElement | null)[]>([]);
  const readout = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const readers = [source, synth];
    const shown = [0, 0];
    const held = [{ db: -Infinity, at: 0 }, { db: -Infinity, at: 0 }];
    let top = -Infinity;
    let frame = 0;
    let last = performance.now();
    const draw = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      readers.forEach((read, i) => {
        // A meter rises at once and falls smoothly, as a real one does.
        shown[i] = Math.max(isPlaying && read ? read() : 0, shown[i] * Math.pow(0.02, dt));
        const db = toDb(shown[i]);
        if (db >= held[i].db) held[i] = { db, at: now };
        else if (now - held[i].at > HOLD_MS) held[i].db -= FALL_DB_PER_S * dt;
        const bar = bars.current[i];
        if (bar) bar.style.transform = `scaleY(${heightOf(db)})`;
        const hold = holds.current[i];
        if (hold) {
          const h = heightOf(held[i].db);
          hold.style.bottom = `${h * 100}%`;
          hold.style.opacity = h > 0.01 ? '1' : '0';
          hold.style.backgroundColor = held[i].db > -0.1 ? '#f87171' : held[i].db > -6 ? '#fbbf24' : '#e2e8f0';
        }
      });
      if (isPlaying) top = Math.max(top, toDb(Math.max(...shown)));
      if (readout.current) {
        const heard = Math.max(held[0].db, held[1].db);
        readout.current.textContent = Number.isFinite(heard) && heard > FLOOR_DB ? heard.toFixed(1) : '−∞';
        readout.current.style.color = top > -0.1 ? '#f87171' : '';
      }
      if (isPlaying || shown.some((v) => v > 0.0005) || held.some((h) => h.db > FLOOR_DB)) frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [source, synth, isPlaying]);

  const bar = (i: number, label: string, title: string) => (
    <span className="relative flex-1 flex flex-col items-center gap-1 min-h-0" title={title}>
      <span className="relative w-full flex-1 min-h-0 bg-black/70 border border-black overflow-hidden">
        <span
          ref={(el) => {
            bars.current[i] = el;
          }}
          className="absolute inset-0 origin-bottom"
          style={{ transform: 'scaleY(0)', background: 'linear-gradient(0deg,#16a34a 0%,#22c55e 62%,#eab308 82%,#ef4444 97%)' }}
        />
        <span
          ref={(el) => {
            holds.current[i] = el;
          }}
          className="absolute inset-x-0 h-px opacity-0"
        />
      </span>
      <span className="text-[9px] leading-none text-slate-500">{label}</span>
    </span>
  );

  return (
    <aside aria-label="Mix meters" className="w-[52px] shrink-0 flex flex-col bg-slate-900 border-l border-black select-none">
      <div className="h-7 shrink-0 flex items-center justify-center bg-slate-950/60 border-b border-black text-[10px] font-semibold uppercase tracking-[0.06em] text-slate-400">Mix</div>
      <div className="relative flex-1 min-h-[60px] flex gap-[3px] pl-1.5 pr-3.5 pt-2 pb-1.5">
        {bar(0, 'O', 'The original, as you hear it')}
        {bar(1, 'D', 'The dub, as you hear it (with the clips’ own sound)')}
        {/* The scale beside the bars, in dB */}
        <span aria-hidden="true" className="absolute right-0.5 top-2 bottom-[19px] w-3">
          {SCALE.map((db) => (
            <span key={db} className="absolute right-0 text-[7.5px] leading-none text-slate-600 font-mono tabular-nums translate-y-1/2" style={{ bottom: `${heightOf(db) * 100}%` }}>
              {Math.abs(db)}
            </span>
          ))}
        </span>
      </div>
      <div className="shrink-0 border-t border-black py-1 text-center leading-tight" title="The loudest peak just now, in dB below full scale (red after anything reached 0)">
        <span ref={readout} className="block font-mono tabular-nums text-[10px] text-slate-300">−∞</span>
        <span className="block text-[8.5px] text-slate-600">dBFS</span>
      </div>
    </aside>
  );
};
