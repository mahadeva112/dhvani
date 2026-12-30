import React, { useRef } from 'react';
import { RotateCcw } from 'lucide-react';
import { wheelColor, wheelPlace } from '../services/colourTools';
import { NEUTRAL_GRADE, type GradeWheel, type LookGrade } from '../services/videoLooks';
import { filled } from './rangeFill';

/*
 * Primaries as Resolve's colour wheels: Lift, Gamma, Gain and Offset. The
 * puck leans that part of the picture towards a colour (its angle the hue,
 * how far out the strength), the slider under it is its Master. The values
 * are the look's own (services/videoLooks.ts), so the MP4 needs nothing new.
 */

type WheelKey = 'lift' | 'gamma' | 'gain' | 'offset';
export const WHEELS: { key: WheelKey; label: string; min: number; max: number; none: number; hint: string }[] = [
  { key: 'lift', label: 'Lift', min: -0.5, max: 0.5, none: 0, hint: 'Shadows' },
  { key: 'gamma', label: 'Gamma', min: -1, max: 1, none: 0, hint: 'Mid-tones' },
  { key: 'gain', label: 'Gain', min: 0, max: 2, none: 1, hint: 'Highlights' },
  { key: 'offset', label: 'Offset', min: -0.5, max: 0.5, none: 0, hint: 'Everything' },
];

/** Red at the right, hues going round against the clock, as the ring is drawn. */
const RING = `conic-gradient(from 90deg, ${[0, 300, 240, 180, 120, 60, 0].map((h) => `color-mix(in srgb, ${wheelColor(h, 0.7)} 78%, #000)`).join(', ')})`;

export const wheelsChanged = (grade: LookGrade) => WHEELS.some((w) => grade[w.key].master !== w.none || grade[w.key].color !== '#ffffff');
export const neutralWheels = (grade: LookGrade): LookGrade => ({ ...grade, lift: NEUTRAL_GRADE.lift, gamma: NEUTRAL_GRADE.gamma, gain: NEUTRAL_GRADE.gain, offset: NEUTRAL_GRADE.offset });

const Wheel: React.FC<{ def: (typeof WHEELS)[number]; value: GradeWheel; onChange: (patch: Partial<GradeWheel>) => void }> = ({ def, value, onChange }) => {
  const ring = useRef<HTMLDivElement>(null);
  const { hue, sat } = wheelPlace(value.color);
  // The puck keeps its angle at the very middle, where a colour has none.
  const lastHue = useRef(hue);
  if (sat > 0) lastHue.current = hue;
  const rad = (hue * Math.PI) / 180;
  const changed = value.master !== def.none || value.color !== '#ffffff';
  const place = (clientX: number, clientY: number) => {
    const box = ring.current!.getBoundingClientRect();
    const x = (clientX - box.left) / box.width - 0.5;
    const y = 0.5 - (clientY - box.top) / box.height;
    // The puck runs to the ring's inner edge (0.4 of its width).
    onChange({ color: wheelColor(((Math.atan2(y, x) * 180) / Math.PI + 360) % 360, Math.hypot(x, y) / 0.4) });
  };
  return (
    <div className="flex flex-col items-center gap-1 min-w-0" data-changed={String(changed)}>
      <span className="w-full flex items-center justify-center gap-1 text-[11px] text-slate-300" title={def.hint}>
        <span className={changed ? 'text-white font-semibold' : ''}>{def.label}</span>
        <button
          type="button"
          onClick={() => onChange({ master: def.none, color: '#ffffff' })}
          tabIndex={changed ? 0 : -1}
          aria-hidden={!changed}
          title={`${def.label} back to none`}
          aria-label={`Reset ${def.label}`}
          className={`w-4 h-4 grid place-items-center text-slate-400 hover:text-white cursor-default ${changed ? '' : 'invisible'}`}
        >
          <RotateCcw className="w-2.5 h-2.5" />
        </button>
      </span>
      <div
        ref={ring}
        data-own-arrows=""
        role="slider"
        tabIndex={0}
        aria-label={`${def.label} colour`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(sat * 100)}
        aria-valuetext={sat === 0 ? 'none' : `${Math.round(hue)}°, ${Math.round(sat * 100)} %`}
        title={`${def.label} · ${def.hint}: drag towards a colour · double-click for none`}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.preventDefault();
          e.currentTarget.focus();
          e.currentTarget.setPointerCapture(e.pointerId);
          place(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) place(e.clientX, e.clientY);
        }}
        onDoubleClick={() => onChange({ color: '#ffffff' })}
        onKeyDown={(e) => {
          const step = { ArrowLeft: [-0.05, 0], ArrowRight: [0.05, 0], ArrowUp: [0, 0.05], ArrowDown: [0, -0.05] }[e.key];
          if (!step) return;
          e.preventDefault();
          e.stopPropagation();
          const x = Math.cos(rad) * sat + step[0];
          const y = Math.sin(rad) * sat + step[1];
          onChange({ color: wheelColor(((Math.atan2(y, x) * 180) / Math.PI + 360) % 360, Math.hypot(x, y)) });
        }}
        className="relative w-full max-w-[var(--wheel,104px)] aspect-square rounded-full touch-none cursor-crosshair focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
        style={{ background: `radial-gradient(circle closest-side, #17181b 0 86%, transparent 87%), ${RING}` }}
      >
        <span aria-hidden="true" className="absolute left-[8%] right-[8%] top-1/2 h-px bg-white/10" />
        <span aria-hidden="true" className="absolute top-[8%] bottom-[8%] left-1/2 w-px bg-white/10" />
        <span
          aria-hidden="true"
          className="absolute w-[10px] h-[10px] -ml-[5px] -mt-[5px] rounded-full border-[1.5px] border-white"
          style={{ left: `${50 + Math.cos(rad) * sat * 40}%`, top: `${50 - Math.sin(rad) * sat * 40}%`, background: sat > 0 ? value.color : 'transparent' }}
        />
      </div>
      <input
        type="range"
        min={def.min}
        max={def.max}
        step={0.01}
        value={value.master}
        style={filled(value.master, def.min, def.max)}
        onChange={(e) => onChange({ master: Number(e.target.value) })}
        onDoubleClick={() => onChange({ master: def.none })}
        aria-label={`${def.label} master`}
        title={`${def.label} master: lighter or darker · double-click for none`}
        className="w-full max-w-[calc(var(--wheel,104px)+16px)] h-[14px] accent-slate-300"
      />
      <span className="font-mono text-[11px] leading-none tabular-nums text-slate-400">{value.master.toFixed(2)}</span>
    </div>
  );
};

/** The four wheels: two by two in the Inspector, four across in the wide Colour panel. */
export const GradeWheels: React.FC<{ grade: LookGrade; onChange: (grade: LookGrade) => void; wide?: boolean; /** The Color page's: the wheels as large as its height allows. */ tall?: boolean }> = ({ grade, onChange, wide = false, tall = false }) => (
  <div className={`grid ${tall ? '[--wheel:clamp(104px,calc(28vh-128px),168px)]' : ''} ${wide ? 'grid-cols-4 gap-3' : 'grid-cols-2 gap-x-3 gap-y-3'}`}>
    {WHEELS.map((w) => (
      <Wheel key={w.key} def={w} value={grade[w.key]} onChange={(patch) => onChange({ ...grade, [w.key]: { ...grade[w.key], ...patch } })} />
    ))}
  </div>
);
