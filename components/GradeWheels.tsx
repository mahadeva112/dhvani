import React, { useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, RotateCcw } from 'lucide-react';
import { hdrChanged, isLow, LOG_WHEELS, logChanged, NEUTRAL_HDR, NEUTRAL_LOG, plainZone, ZONES, type HdrWheels, type HdrZone, type LogWheels, type ZoneId } from '../services/gradeBake';
import { wheelColor, wheelPlace } from '../services/colourTools';
import { mixChanged, warpChanged } from '../services/colourWarp';
import type { PickColour } from './PictureTools';
import { MixerPanel, WarperPanel, type ColoursUnder } from './WarpMix';
import { NEUTRAL_GRADE, type GradeWheel, type LookGrade } from '../services/videoLooks';
import { Knob } from './Knob';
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

const TALL = '[--wheel:clamp(96px,calc(28vh-128px),160px)]';

export const wheelsChanged = (grade: LookGrade) => WHEELS.some((w) => grade[w.key].master !== w.none || grade[w.key].color !== '#ffffff');
export const neutralWheels = (grade: LookGrade): LookGrade => ({ ...grade, lift: NEUTRAL_GRADE.lift, gamma: NEUTRAL_GRADE.gamma, gain: NEUTRAL_GRADE.gain, offset: NEUTRAL_GRADE.offset });

interface WheelDef {
  label: string;
  min: number;
  max: number;
  none: number;
  hint: string;
  /** What its slider is, for a screen reader and its tip. */
  master?: string;
  shown?: (v: number) => string;
}
const Wheel: React.FC<{ def: WheelDef; value: GradeWheel; onChange: (patch: Partial<GradeWheel>) => void; /** It does more than its puck and slider say. */ lit?: boolean; picked?: boolean; onPick?: () => void; onReset?: () => void }> = ({ def, value, onChange, lit = false, picked = false, onPick, onReset }) => {
  const ring = useRef<HTMLDivElement>(null);
  const { hue, sat } = wheelPlace(value.color);
  // The puck keeps its angle at the very middle, where a colour has none.
  const lastHue = useRef(hue);
  if (sat > 0) lastHue.current = hue;
  const rad = (hue * Math.PI) / 180;
  const changed = lit || value.master !== def.none || value.color !== '#ffffff';
  const master = def.master ?? 'master';
  const place = (clientX: number, clientY: number) => {
    const box = ring.current!.getBoundingClientRect();
    const x = (clientX - box.left) / box.width - 0.5;
    const y = 0.5 - (clientY - box.top) / box.height;
    // The puck runs to the ring's inner edge (0.4 of its width).
    onChange({ color: wheelColor(((Math.atan2(y, x) * 180) / Math.PI + 360) % 360, Math.hypot(x, y) / 0.4) });
  };
  return (
    <div className="flex flex-col items-center gap-1 min-w-0" data-changed={String(changed)} onPointerDownCapture={onPick} onFocusCapture={onPick}>
      <span className="w-full flex items-center justify-center gap-1 text-[11px] text-slate-300" title={def.hint}>
        <span className={`${changed ? 'text-white font-semibold' : ''} ${picked ? 'border-b border-indigo-400' : ''}`}>{def.label}</span>
        <button
          type="button"
          onClick={() => (onReset ? onReset() : onChange({ master: def.none, color: '#ffffff' }))}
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
        aria-label={`${def.label} ${master}`}
        title={`${def.label} ${master}: lighter or darker · double-click for none`}
        className="w-full max-w-[calc(var(--wheel,104px)+16px)] h-[14px] accent-slate-300"
      />
      <span className="font-mono text-[11px] leading-none tabular-nums text-slate-400">{def.shown ? def.shown(value.master) : value.master.toFixed(2)}</span>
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

/* ---------- Log and HDR ---------- */

export const WHEEL_IDS = ['primaries', 'log', 'hdr', 'mixer', 'warper'] as const;
export type WheelMode = (typeof WHEEL_IDS)[number];
export const WHEEL_MODES: { id: WheelMode; label: string; hint: string }[] = [
  { id: 'primaries', label: 'Primaries', hint: 'Lift, Gamma, Gain and Offset: each reaches into the others' },
  { id: 'log', label: 'Log', hint: 'Shadows, midtones and highlights each by themselves' },
  { id: 'hdr', label: 'HDR', hint: 'Zones by how light they are, in stops, as light itself changes' },
  { id: 'mixer', label: 'Mixer', hint: 'RGB Mixer: what red, green and blue are each made of, or a black and white picture' },
  { id: 'warper', label: 'Warper', hint: 'Color Warper: a net over all the colours, to pull one and leave the rest' },
];
/** Which modes of a grade do something. */
export const modeChanged = (grade: LookGrade, mode: WheelMode) => {
  switch (mode) {
    case 'log': return logChanged(grade.log);
    case 'hdr': return hdrChanged(grade.hdr);
    case 'mixer': return mixChanged(grade.mix);
    case 'warper': return warpChanged(grade.warp);
    default: return wheelsChanged(grade);
  }
};
export const resetMode = (grade: LookGrade, mode: WheelMode): LookGrade => {
  switch (mode) {
    case 'log': return { ...grade, log: undefined };
    case 'hdr': return { ...grade, hdr: undefined };
    case 'mixer': return { ...grade, mix: undefined };
    case 'warper': return { ...grade, warp: undefined };
    default: return neutralWheels(grade);
  }
};

const LOG_DEFS: Record<(typeof LOG_WHEELS)[number], WheelDef> = {
  shadow: { label: 'Shadow', min: -1, max: 1, none: 0, hint: 'Only what is under Low' },
  mid: { label: 'Midtone', min: -1, max: 1, none: 0, hint: 'Between Low and High' },
  high: { label: 'Highlight', min: -1, max: 1, none: 0, hint: 'Only what is over High' },
  offset: { label: 'Offset', min: -1, max: 1, none: 0, hint: 'Everything' },
};
const ZONE_NAMES: Record<ZoneId, [string, string]> = {
  black: ['Black', 'The deepest'], dark: ['Dark', 'Dark parts'], shadow: ['Shadow', 'Everything under a bright tone'],
  light: ['Light', 'Everything over a dark tone'], highlight: ['Highlight', 'Bright parts'], specular: ['Specular', 'Lamps and glints'],
};
const stops = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(2)}`;
const EXPOSURE = { min: -4, max: 4, none: 0, master: 'exposure', shown: stops };

const LogRow: React.FC<{ log: LogWheels; onChange: (log: LogWheels) => void; wide: boolean; tall: boolean }> = ({ log, onChange, wide, tall }) => (
  <div className={wide ? 'flex gap-4' : 'flex flex-col gap-3'}>
    <div className={`flex-1 min-w-0 grid ${tall ? TALL : ''} ${wide ? 'grid-cols-4 gap-3' : 'grid-cols-2 gap-3'}`}>
      {LOG_WHEELS.map((k) => (
        <Wheel key={k} def={LOG_DEFS[k]} value={log[k]} onChange={(patch) => onChange({ ...log, [k]: { ...log[k], ...patch } })} />
      ))}
    </div>
    <div className={`flex ${wide ? 'flex-col w-[104px] pt-6 gap-3' : 'gap-4 [&>*]:flex-1'} shrink-0`}>
      <Knob label="Low" title="Shadow works under this" value={log.low} min={0.05} max={0.9} none={NEUTRAL_LOG.low} onChange={(low) => onChange({ ...log, low, top: Math.max(log.top, low + 0.05) })} />
      <Knob label="High" title="Highlight works over this" value={log.top} min={0.1} max={0.95} none={NEUTRAL_LOG.top} onChange={(top) => onChange({ ...log, top, low: Math.min(log.low, top - 0.05) })} />
    </div>
  </div>
);

const HdrRow: React.FC<{ hdr: HdrWheels; onChange: (hdr: HdrWheels) => void; wide: boolean; tall: boolean }> = ({ hdr, onChange, wide, tall }) => {
  // Four zones at a time where they stand in a row, as Resolve's; the middle ones first.
  const [from, setFrom] = useState(1);
  const [picked, setPicked] = useState<ZoneId | 'global'>('dark');
  const shown: readonly ZoneId[] = wide ? ZONES.slice(from, from + 4) : ZONES;
  const zone = (z: ZoneId): HdrZone => hdr.zones[z] ?? plainZone(z);
  const set = (z: ZoneId, patch: Partial<HdrZone>) => onChange({ ...hdr, zones: { ...hdr.zones, [z]: { ...zone(z), ...patch } } });
  const part = picked === 'global' ? hdr.global : zone(picked);
  const wheelOf = (v: Pick<HdrZone, 'exposure' | 'color'>): GradeWheel => ({ master: v.exposure, color: v.color });
  const patchOf = (p: Partial<GradeWheel>) => ({ ...(p.master !== undefined && { exposure: p.master }), ...(p.color !== undefined && { color: p.color }) });
  const arrow = 'w-5 h-8 rounded grid place-items-center text-slate-400 hover:text-white disabled:opacity-25 cursor-default';
  return (
    <div className={wide ? 'flex gap-3' : 'flex flex-col gap-3'}>
      {wide && (
        <button type="button" disabled={from === 0} onClick={() => setFrom(from - 1)} title="The darker zones" aria-label="The darker zones" className={`${arrow} self-center shrink-0`}>
          <ChevronLeft className="w-4 h-4" />
        </button>
      )}
      <div className={`flex-1 min-w-0 grid ${tall ? TALL : ''} ${wide ? 'grid-cols-5 gap-3' : 'grid-cols-2 gap-3'}`}>
        {shown.map((z) => {
          const v = zone(z);
          return (
            <Wheel
              key={z}
              def={{ ...EXPOSURE, label: ZONE_NAMES[z][0], hint: `${ZONE_NAMES[z][1]}: ${isLow(z) ? 'under' : 'over'} ${stops(v.range)} stops of mid-grey` }}
              value={wheelOf(v)}
              lit={v.sat !== 1}
              picked={picked === z}
              onPick={() => setPicked(z)}
              onChange={(p) => set(z, patchOf(p))}
              onReset={() => {
                const { [z]: _gone, ...zones } = hdr.zones;
                onChange({ ...hdr, zones });
              }}
            />
          );
        })}
        <Wheel
          def={{ ...EXPOSURE, label: 'Global', hint: 'Everything' }}
          value={wheelOf(hdr.global)}
          lit={hdr.global.sat !== 1}
          picked={picked === 'global'}
          onPick={() => setPicked('global')}
          onChange={(p) => onChange({ ...hdr, global: { ...hdr.global, ...patchOf(p) } })}
          onReset={() => onChange({ ...hdr, global: NEUTRAL_HDR.global })}
        />
      </div>
      {wide && (
        <button type="button" disabled={from >= ZONES.length - 4} onClick={() => setFrom(from + 1)} title="The lighter zones" aria-label="The lighter zones" className={`${arrow} self-center shrink-0`}>
          <ChevronRight className="w-4 h-4" />
        </button>
      )}
      <div className={`flex flex-col gap-2 shrink-0 ${wide ? 'w-[104px]' : ''}`}>
        <span className="text-[11px] text-slate-300">{picked === 'global' ? 'Global' : ZONE_NAMES[picked][0]}</span>
        <Knob label="Saturation" title="How strong the colours are there" value={part.sat} min={0} max={2} none={1} onChange={(sat) => (picked === 'global' ? onChange({ ...hdr, global: { ...hdr.global, sat } }) : set(picked, { sat }))} />
        {picked !== 'global' && (
          <>
            <Knob label="Range" title="Where the zone ends, in stops from mid-grey" value={zone(picked).range} min={-6} max={3} none={plainZone(picked).range} onChange={(range) => set(picked, { range })} />
            <Knob label="Soft edge" title="How gently it ends" value={zone(picked).fall} min={0} max={1} none={0.25} onChange={(fall) => set(picked, { fall })} />
          </>
        )}
      </div>
    </div>
  );
};

/** What the Warper needs besides the grade: the picture's colours, and a click on it. */
export interface WarperNeeds {
  colours?: ColoursUnder;
  pickInput?: PickColour;
  picking?: boolean;
}
/** The wheels of a mode (or the Mixer, or the Warper), on the same grade: they work one after another. */
export const WheelsOf: React.FC<{ mode: WheelMode; grade: LookGrade; onChange: (grade: LookGrade) => void; wide?: boolean; tall?: boolean } & WarperNeeds> = ({ mode, grade, onChange, wide = false, tall = false, ...needs }) =>
  mode === 'mixer' ? (
    <MixerPanel mix={grade.mix} onChange={(mix) => onChange({ ...grade, mix })} wide={wide} />
  ) : mode === 'warper' ? (
    <WarperPanel grade={grade} onChange={(warp) => onChange({ ...grade, warp })} wide={wide} {...needs} />
  ) : mode === 'log' ? (
    <LogRow log={grade.log ?? NEUTRAL_LOG} onChange={(log) => onChange({ ...grade, log })} wide={wide} tall={tall} />
  ) : mode === 'hdr' ? (
    <HdrRow hdr={grade.hdr ?? NEUTRAL_HDR} onChange={(hdr) => onChange({ ...grade, hdr })} wide={wide} tall={tall} />
  ) : (
    <GradeWheels grade={grade} onChange={onChange} wide={wide} tall={tall} />
  );

/** The modes side by side; a dot on one that does something. */
export const WheelModes: React.FC<{ mode: WheelMode; onMode: (mode: WheelMode) => void; grade: LookGrade }> = ({ mode, onMode, grade }) => (
  <span role="tablist" aria-label="Wheels" className="flex items-center gap-3">
    {WHEEL_MODES.map((m) => (
      <button
        key={m.id}
        type="button"
        role="tab"
        aria-selected={mode === m.id}
        title={m.hint}
        onClick={() => onMode(m.id)}
        className={`relative h-6 text-[12px] whitespace-nowrap cursor-default ${mode === m.id ? 'font-semibold text-white' : 'font-normal text-slate-400 hover:text-slate-200'}`}
      >
        {m.label}
        {modeChanged(grade, m.id) && <span aria-label="set" className="absolute -right-1.5 top-1 w-1 h-1 rounded-full bg-indigo-400" />}
      </button>
    ))}
  </span>
);
