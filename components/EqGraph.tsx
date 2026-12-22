import React, { useRef } from 'react';
import { EQ_BANDS, EQ_MAX_DB, eqGainAt } from '../server/lib/soundMix.js';

/*
 * The EQ of a track, drawn as what it does (server/lib/soundMix.js, the same
 * filters the preview and the MP4 use): a point per band, dragged up or down.
 */

const LOW = 40;
const HIGH = 16000;
const xOf = (hz: number) => (Math.log(hz / LOW) / Math.log(HIGH / LOW)) * 100;
/** The points stay clear of the top and bottom edge. */
const yOf = (db: number) => 50 - (db / EQ_MAX_DB) * 42;
const FLAT = EQ_BANDS.map(() => 0);

export const EqGraph: React.FC<{ value?: number[]; onChange: (eq: number[] | undefined) => void; label: string; tall?: boolean }> = ({ value, onChange, label, tall }) => {
  const box = useRef<HTMLDivElement>(null);
  const eq = value ?? FLAT;
  const set = (i: number, db: number) => {
    const next = eq.map((v, n) => (n === i ? Math.round(Math.max(-EQ_MAX_DB, Math.min(EQ_MAX_DB, db)) * 2) / 2 : v));
    onChange(next.some(Boolean) ? next : undefined);
  };
  let curve = '';
  for (let x = 0; x <= 100; x += 1) curve += `${x ? 'L' : 'M'}${x} ${yOf(eqGainAt(eq, LOW * (HIGH / LOW) ** (x / 100))).toFixed(2)}`;
  return (
    <div ref={box} role="group" aria-label={label} className={`relative rounded-[3px] bg-[#0c0d0f] border border-black overflow-hidden touch-none ${tall ? 'flex-1 min-h-[96px]' : 'h-[112px]'}`}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" className="absolute inset-0 w-full h-full">
        <path d={`M0 ${yOf(12)}H100M0 ${yOf(6)}H100M0 ${yOf(-6)}H100M0 ${yOf(-12)}H100`} stroke="#ffffff10" vectorEffect="non-scaling-stroke" />
        <path d="M0 50H100" stroke="#ffffff2e" vectorEffect="non-scaling-stroke" />
        <path d={curve} fill="none" stroke="var(--color-indigo-400)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      </svg>
      {EQ_BANDS.map((band: { hz: number; label: string }, i: number) => (
        <React.Fragment key={band.hz}>
          <span aria-hidden="true" className="absolute bottom-[2px] -translate-x-1/2 text-[10px] leading-3 font-mono text-slate-500 pointer-events-none" style={{ left: `${xOf(band.hz)}%` }}>
            {band.label}
          </span>
          <button
            type="button"
            role="slider"
            aria-label={`${band.label} Hz`}
            aria-orientation="vertical"
            aria-valuemin={-EQ_MAX_DB}
            aria-valuemax={EQ_MAX_DB}
            aria-valuenow={eq[i]}
            aria-valuetext={`${eq[i]} dB`}
            title={`${band.label} Hz · ${eq[i] > 0 ? '+' : ''}${eq[i].toFixed(1)} dB · double-click for 0`}
            onPointerDown={(e) => {
              e.preventDefault();
              e.currentTarget.focus();
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              if (!e.currentTarget.hasPointerCapture(e.pointerId) || !box.current) return;
              const r = box.current.getBoundingClientRect();
              set(i, ((50 - ((e.clientY - r.top) / r.height) * 100) / 42) * EQ_MAX_DB);
            }}
            onDoubleClick={() => set(i, 0)}
            onKeyDown={(e) => {
              const by = e.key === 'ArrowUp' ? 0.5 : e.key === 'ArrowDown' ? -0.5 : 0;
              if (!by && e.key !== 'Home') return;
              e.preventDefault();
              e.stopPropagation();
              set(i, by ? eq[i] + by : 0);
            }}
            className={`absolute w-3 h-3 -translate-x-1/2 -translate-y-1/2 rounded-full cursor-ns-resize shadow-[0_0_0_1px_rgba(0,0,0,0.6)] ${eq[i] ? 'bg-indigo-300' : 'bg-slate-200'} hover:bg-white`}
            style={{ left: `${xOf(band.hz)}%`, top: `${yOf(eq[i])}%` }}
          />
        </React.Fragment>
      ))}
    </div>
  );
};
